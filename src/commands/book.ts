import type { OrderBookLevel } from '@siebly/hyperliquid-api';
import type { BookOptions } from '../args.js';
import { createRestClient, createWebsocketClient, networkLabel } from '../client.js';
import { resolveHip3Market } from '../hip3.js';
import { formatPx, formatTime, padTable, printJson } from '../table.js';

interface BookView {
  coin: string;
  time: number;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
}

function render(book: BookView, depth: number, market: { assetId: number }, json: boolean, network: string): void {
  const bids = book.bids.slice(0, depth);
  const asks = book.asks.slice(0, depth);
  const bestBid = bids[0] ? Number(bids[0].px) : undefined;
  const bestAsk = asks[0] ? Number(asks[0].px) : undefined;
  const spread = bestBid !== undefined && bestAsk !== undefined ? bestAsk - bestBid : undefined;
  const mid = bestBid !== undefined && bestAsk !== undefined ? (bestBid + bestAsk) / 2 : undefined;
  if (json) {
    printJson({
      network,
      market: book.coin,
      assetId: market.assetId,
      time: book.time,
      bestBid: bestBid ?? null,
      bestAsk: bestAsk ?? null,
      spread: spread !== undefined ? Number(spread.toFixed(8)) : null,
      mid: mid ?? null,
      bids,
      asks,
    });
    return;
  }
  console.log(
    book.coin + ' (asset id ' + market.assetId + ') on Hyperliquid ' + network + ' at ' + formatTime(book.time) +
      ' UTC, mid ' + formatPx(mid) + ', spread ' + (spread !== undefined ? formatPx(spread) : '-'),
  );
  const rows = [['Bid size', 'Bid', 'Ask', 'Ask size']];
  for (let i = 0; i < Math.max(bids.length, asks.length); i += 1) {
    const bid = bids[i];
    const ask = asks[i];
    rows.push([bid ? bid.sz : '', bid ? bid.px : '', ask ? ask.px : '', ask ? ask.sz : '']);
  }
  console.log(padTable(rows, [0, 1, 2, 3]));
}

export async function runBook(options: BookOptions): Promise<void> {
  const client = createRestClient(options.testnet);
  const market = await resolveHip3Market(client, options.coin);
  const network = networkLabel(options.testnet);

  if (!options.watch) {
    const book = await client.getOrderBook({ coin: market.name });
    if (!book) {
      throw new Error('No order book is available for ' + market.name + '.');
    }
    render({ coin: market.name, time: book.time, bids: book.levels[0], asks: book.levels[1] }, options.depth, market, options.json, network);
    return;
  }

  const ws = createWebsocketClient(options.testnet);
  let updates = 0;
  await new Promise<void>((resolve, reject) => {
    let timer: NodeJS.Timeout | undefined;
    const finish = () => {
      if (timer) clearTimeout(timer);
      ws.close();
      resolve();
    };
    ws.on('message', (event) => {
      if (event.channel !== 'l2Book') return;
      const data = event.data;
      if (!('levels' in data) || data.coin !== market.name) return;
      updates += 1;
      if (!options.json) console.log('');
      render({ coin: data.coin, time: data.time, bids: data.levels[0], asks: data.levels[1] }, options.depth, market, options.json, network);
    });
    ws.on('exception', (event) => {
      console.error('WebSocket notice: ' + JSON.stringify(event.event ?? event));
    });
    process.once('SIGINT', finish);
    if (options.duration) {
      timer = setTimeout(finish, options.duration * 1000);
    }
    ws.subscribe({ type: 'l2Book', coin: market.name }).catch(reject);
  });
  if (!options.json) {
    console.log('\nReceived ' + updates + ' live order book updates for ' + market.name + '.');
  }
}
