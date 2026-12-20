import type { OpenOrder, PerpAccountSummaryResponse } from '@siebly/hyperliquid-api';
import type { PositionsOptions } from '../args.js';
import { createRestClient, networkLabel, normaliseAddress } from '../client.js';
import { findDex, loadHip3Dexs, mapLimit } from '../hip3.js';
import { formatNumber, formatPx, padTable, printJson } from '../table.js';

interface DexState {
  dex: string;
  summary: PerpAccountSummaryResponse;
  openOrders: OpenOrder[];
}

function positionJson(dex: string, state: PerpAccountSummaryResponse) {
  return {
    dex: dex || 'default',
    accountValue: state.marginSummary.accountValue,
    totalMarginUsed: state.marginSummary.totalMarginUsed,
    totalNotional: state.marginSummary.totalNtlPos,
    withdrawable: state.withdrawable,
    positions: state.assetPositions.map(({ position }) => ({
      market: position.coin,
      size: position.szi,
      side: Number(position.szi) >= 0 ? 'long' : 'short',
      entryPx: position.entryPx,
      positionValue: position.positionValue,
      unrealizedPnl: position.unrealizedPnl,
      returnOnEquity: position.returnOnEquity,
      leverage: position.leverage.value + 'x ' + position.leverage.type,
      liquidationPx: position.liquidationPx,
      marginUsed: position.marginUsed,
    })),
  };
}

export async function runPositions(options: PositionsOptions): Promise<void> {
  const address = normaliseAddress(options.address ?? process.env.HYPERLIQUID_ACCOUNT_ADDRESS);
  const client = createRestClient(options.testnet);
  const dexs = await loadHip3Dexs(client);
  let targets: string[];
  if (options.dex) {
    targets = [findDex(dexs, options.dex).name];
  } else if (options.all) {
    targets = ['', ...dexs.map((dex) => dex.name)];
  } else {
    targets = dexs.map((dex) => dex.name);
  }

  const states = await mapLimit(targets, 5, async (dex): Promise<DexState> => {
    const [summary, openOrders] = await Promise.all([
      client.getPerpAccountSummary({ user: address, dex }),
      client.getOpenOrders({ user: address, dex }),
    ]);
    return { dex, summary, openOrders };
  });

  const withActivity = states.filter((s) => s.summary.assetPositions.length > 0 || s.openOrders.length > 0 || Number(s.summary.marginSummary.accountValue) !== 0);
  const network = networkLabel(options.testnet);

  if (options.json) {
    printJson({
      network,
      address,
      dexs: (options.dex ? states : withActivity).map((s) => ({ ...positionJson(s.dex, s.summary), openOrders: s.openOrders })),
    });
    return;
  }

  const scope = options.dex ? 'HIP-3 DEX ' + options.dex : options.all ? 'every DEX' : 'all HIP-3 DEXs';
  console.log('Positions for ' + address + ' on ' + scope + ', Hyperliquid ' + network);
  const visible = options.dex ? states : withActivity;
  if (visible.length === 0) {
    console.log('No HIP-3 positions, margin or open orders found for this wallet.');
    return;
  }
  for (const state of visible) {
    const s = state.summary;
    console.log(
      '\n' + (state.dex || 'default perp DEX') + ': account value ' + formatNumber(Number(s.marginSummary.accountValue)) +
        ', margin used ' + formatNumber(Number(s.marginSummary.totalMarginUsed)) +
        ', position notional ' + formatNumber(Number(s.marginSummary.totalNtlPos)) +
        ', withdrawable ' + formatNumber(Number(s.withdrawable)),
    );
    if (s.assetPositions.length === 0) {
      console.log('  No open positions.');
    } else {
      const rows = [['  Market', 'Side', 'Size', 'Entry', 'Value', 'uPnL', 'ROE', 'Leverage', 'Liq. price', 'Margin']];
      for (const { position: p } of s.assetPositions) {
        const size = Number(p.szi);
        rows.push([
          '  ' + p.coin,
          size >= 0 ? 'long' : 'short',
          p.szi,
          formatPx(p.entryPx),
          formatNumber(Number(p.positionValue)),
          formatNumber(Number(p.unrealizedPnl)),
          formatNumber(Number(p.returnOnEquity) * 100) + '%',
          p.leverage.value + 'x ' + p.leverage.type,
          formatPx(p.liquidationPx),
          formatNumber(Number(p.marginUsed)),
        ]);
      }
      console.log(padTable(rows, [2, 3, 4, 5, 6, 9]));
    }
    if (state.openOrders.length > 0) {
      const rows = [['  Open order', 'Side', 'Size', 'Price']];
      for (const order of state.openOrders) {
        rows.push(['  ' + order.coin + ' #' + order.oid, order.side === 'B' ? 'buy' : 'sell', order.sz, order.limitPx]);
      }
      console.log(padTable(rows, [2, 3]));
    }
  }
}
