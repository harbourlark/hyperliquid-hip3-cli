import type { DexsOptions } from '../args.js';
import { createRestClient, networkLabel } from '../client.js';
import { loadHip3Dexs, mapLimit, type Hip3Dex } from '../hip3.js';
import { formatCompact, padTable, printJson, shortAddress } from '../table.js';

interface DexRow {
  dexIndex: number;
  name: string;
  fullName: string;
  deployer: string;
  markets: number;
  liveMarkets: number;
  dayVolumeUsd: number;
  openInterestUsd: number;
  totalOiCap?: string;
  oiCapPerMarket?: string;
  maxTransferNotional?: string;
  marketsWithOiCap?: number;
  totalNetDeposit?: string;
}

/** Above this many DEXs, limits and deposits are fetched only with --details or --sort deposit. */
const DETAILS_THRESHOLD = 40;

async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  let delay = 1500;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt >= attempts || !/429|rate limit/i.test(message)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
}

async function buildRow(client: ReturnType<typeof createRestClient>, dex: Hip3Dex): Promise<DexRow> {
  const [meta, contexts] = await withRetry(() => client.getPerpAssetContexts({ dex: dex.name }));
  let dayVolumeUsd = 0;
  let openInterestUsd = 0;
  let liveMarkets = 0;
  meta.universe.forEach((asset, index) => {
    if (asset.isDelisted) return;
    liveMarkets += 1;
    const ctx = contexts[index];
    if (!ctx) return;
    dayVolumeUsd += Number(ctx.dayNtlVlm) || 0;
    openInterestUsd += (Number(ctx.openInterest) || 0) * (Number(ctx.markPx) || 0);
  });
  const row: DexRow = {
    dexIndex: dex.dexIndex,
    name: dex.name,
    fullName: dex.fullName,
    deployer: dex.deployer,
    markets: meta.universe.length,
    liveMarkets,
    dayVolumeUsd,
    openInterestUsd,
  };
  return row;
}

async function addDetails(client: ReturnType<typeof createRestClient>, row: DexRow): Promise<void> {
  {
    const [limits, status] = await Promise.all([
      withRetry(() => client.getPerpDexLimits({ dex: row.name })).catch(() => undefined),
      withRetry(() => client.getPerpDexStatus({ dex: row.name })).catch(() => undefined),
    ]);
    if (limits) {
      row.totalOiCap = limits.totalOiCap;
      row.oiCapPerMarket = limits.oiSzCapPerPerp;
      row.maxTransferNotional = limits.maxTransferNtl;
      row.marketsWithOiCap = limits.coinToOiCap.length;
    }
    if (status) {
      row.totalNetDeposit = status.totalNetDeposit;
    }
  }
}

export async function runDexs(options: DexsOptions): Promise<void> {
  const client = createRestClient(options.testnet);
  const dexs = await loadHip3Dexs(client);
  const details = options.details || dexs.length <= DETAILS_THRESHOLD || options.sort === 'deposit';
  const rows = await mapLimit(dexs, 3, (dex) => buildRow(client, dex));

  rows.sort((a, b) => {
    switch (options.sort) {
      case 'markets':
        return b.liveMarkets - a.liveMarkets || b.markets - a.markets;
      case 'deposit':
        return Number(b.totalNetDeposit ?? 0) - Number(a.totalNetDeposit ?? 0);
      case 'name':
        return a.name.localeCompare(b.name);
      default:
        return b.dayVolumeUsd - a.dayVolumeUsd || b.openInterestUsd - a.openInterestUsd;
    }
  });
  const shown = options.limit ? rows.slice(0, options.limit) : rows;
  if (details) {
    // Limits and deposits are only needed for the rows on screen, unless sorting by deposits.
    const targets = shown;
    await mapLimit(options.sort === 'deposit' ? rows : targets, 3, (row) => addDetails(client, row));
    if (options.sort === 'deposit') {
      rows.sort((a, b) => Number(b.totalNetDeposit ?? 0) - Number(a.totalNetDeposit ?? 0));
    }
  }
  const visible = options.limit ? rows.slice(0, options.limit) : rows;

  if (options.json) {
    printJson({ network: networkLabel(options.testnet), count: rows.length, dexs: visible });
    return;
  }
  console.log(
    'HIP-3 builder-deployed perpetual DEXs on Hyperliquid ' + networkLabel(options.testnet) + ': ' + rows.length +
      (visible.length < rows.length ? ' (showing ' + visible.length + ')' : ''),
  );
  const header = ['#', 'DEX', 'Full name', 'Deployer', 'Markets', 'Live', 'Day volume', 'Open interest'];
  if (details) {
    header.push('Total OI cap', 'OI cap/market', 'Net deposits');
  }
  const table = [header];
  for (const row of visible) {
    const cells = [
      String(row.dexIndex),
      row.name,
      row.fullName,
      shortAddress(row.deployer),
      String(row.markets),
      String(row.liveMarkets),
      formatCompact(row.dayVolumeUsd),
      formatCompact(row.openInterestUsd),
    ];
    if (details) {
      cells.push(
        row.totalOiCap ? formatCompact(Number(row.totalOiCap)) : '-',
        row.oiCapPerMarket ? formatCompact(Number(row.oiCapPerMarket)) : '-',
        row.totalNetDeposit ? formatCompact(Number(row.totalNetDeposit)) : '-',
      );
    }
    table.push(cells);
  }
  console.log(padTable(table, [0, 4, 5, 6, 7, 8, 9, 10]));
  if (!details) {
    console.log('\nAdd --details to include open interest caps and net deposits for every DEX.');
  }
}
