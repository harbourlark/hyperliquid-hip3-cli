import type { StreamOptions } from '../args.js';
import { createRestClient, createWebsocketClient, networkLabel } from '../client.js';
import { findDex, loadHip3Dexs, resolveHip3Market } from '../hip3.js';
import { formatPx, formatTime } from '../table.js';

export async function runStream(options: StreamOptions): Promise<void> {
  const client = createRestClient(options.testnet);
  const network = networkLabel(options.testnet);
  const ws = createWebsocketClient(options.testnet);
  if (!options.json) {
    const target = options.coin ? 'best bid and offer plus trades for ' + options.coin : options.dex ? 'mid prices for HIP-3 DEX ' + options.dex : 'mid prices across every HIP-3 DEX (allDexsAssetCtxs)';
    console.log('Streaming ' + target + ' on Hyperliquid ' + network + (options.duration ? ' for ' + options.duration + ' seconds' : ' (Ctrl+C to stop)'));
  }
  const emit = (record: Record<string, unknown>, line: string) => {
    console.log(options.json ? JSON.stringify({ network, ...record }) : line);
  };

  if (options.coin) {
    const market = await resolveHip3Market(client, options.coin);
    ws.on('message', (event) => {
      if (event.channel === 'bbo' && event.data.coin === market.name) {
        const [bid, ask] = event.data.bbo;
        emit(
          { type: 'bbo', market: market.name, time: event.data.time, bid: bid?.px ?? null, bidSize: bid?.sz ?? null, ask: ask?.px ?? null, askSize: ask?.sz ?? null },
          formatTime(event.data.time) + '  bbo    ' + market.name + '  bid ' + formatPx(bid?.px) + ' x ' + (bid?.sz ?? '-') +
            '  ask ' + formatPx(ask?.px) + ' x ' + (ask?.sz ?? '-'),
        );
      } else if (event.channel === 'trades') {
        for (const trade of event.data) {
          if (trade.coin !== market.name) continue;
          emit(
            { type: 'trade', market: trade.coin, time: trade.time, side: trade.side === 'B' ? 'buy' : 'sell', px: trade.px, sz: trade.sz },
            formatTime(trade.time) + '  trade  ' + trade.coin + '  ' + (trade.side === 'B' ? 'buy ' : 'sell') + ' ' + trade.sz + ' @ ' + formatPx(trade.px),
          );
        }
      }
    });
    await ws.subscribe([{ type: 'bbo', coin: market.name }, { type: 'trades', coin: market.name }]);
  } else if (options.dex) {
    const dex = findDex(await loadHip3Dexs(client), options.dex);
    let previous = new Map<string, string>();
    ws.on('message', (event) => {
      if (event.channel !== 'allMids') return;
      const mids = event.data.mids;
      const changed = Object.entries(mids).filter(([coin, px]) => previous.get(coin) !== px);
      previous = new Map(Object.entries(mids));
      if (changed.length === 0) return;
      const shown = options.limit ? changed.slice(0, options.limit) : changed;
      emit(
        { type: 'mids', dex: dex.name, mids: Object.fromEntries(shown) },
        formatTime() + '  mids   ' + dex.name + '  ' + shown.map(([coin, px]) => coin + ' ' + formatPx(px)).join('  ') +
          (shown.length < changed.length ? '  (+' + (changed.length - shown.length) + ' more)' : ''),
      );
    });
    await ws.subscribe({ type: 'allMids', dex: dex.name });
  } else {
    const names = new Map<string, string[]>();
    for (const dex of await loadHip3Dexs(client)) {
      names.set(dex.name, dex.meta.universe.map((asset) => asset.name));
    }
    const previous = new Map<string, string>();
    ws.on('message', (event) => {
      if (event.channel !== 'allDexsAssetCtxs') return;
      const updates: Array<[string, string]> = [];
      for (const [dexName, contexts] of event.data.ctxs) {
        if (!dexName) continue;
        const universe = names.get(dexName) ?? [];
        contexts.forEach((ctx, index) => {
          const mid = ctx.midPx ?? ctx.markPx;
          if (mid === undefined) return;
          const coin = universe[index] ?? dexName + ':' + index;
          const key = dexName + '/' + index;
          if (previous.get(key) !== mid) {
            previous.set(key, mid);
            updates.push([coin.includes(':') ? coin : dexName + ':' + coin, mid]);
          }
        });
      }
      if (updates.length === 0) return;
      const shown = updates.slice(0, options.limit ?? 12);
      emit(
        { type: 'allDexsMids', updates: Object.fromEntries(shown), changed: updates.length },
        formatTime() + '  mids   ' + shown.map(([coin, px]) => coin + ' ' + formatPx(px)).join('  ') +
          (shown.length < updates.length ? '  (+' + (updates.length - shown.length) + ' more)' : ''),
      );
    });
    await ws.subscribe({ type: 'allDexsAssetCtxs' });
  }

  await new Promise<void>((resolve) => {
    const finish = () => {
      ws.close();
      resolve();
    };
    process.once('SIGINT', finish);
    if (options.duration) {
      setTimeout(finish, options.duration * 1000);
    }
  });
}
