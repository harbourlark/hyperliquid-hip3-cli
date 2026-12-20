/**
 * HIP-3 helpers: builder-deployed perpetual DEXs use "dex:COIN" market names and
 * asset ids of 100000 + dexIndex * 10000 + indexInDexUniverse.
 */
import type { PerpAsset, PerpAssetContext, PerpDex, PerpMeta } from '@siebly/hyperliquid-api';
import type { RestClient } from '@siebly/hyperliquid-api';

/** HIP-3 asset ids start at 100000, with 10000 ids reserved per builder-deployed DEX. */
export const HIP3_ASSET_OFFSET = 100_000;
export const HIP3_DEX_OFFSET = 10_000;

export interface ParsedHip3Coin {
  dex: string;
  coin: string;
}

const NAME_PATTERN = /^[A-Za-z0-9_$.\-]+$/;

/** Parses a "dex:COIN" market name. Throws a clear error for any other shape. */
export function parseHip3Coin(input: string): ParsedHip3Coin {
  const text = input.trim();
  const parts = text.split(':');
  if (parts.length !== 2) {
    throw new Error(
      'Invalid HIP-3 market "' + text + '". Use the dex:COIN format, for example xyz:TSLA.',
    );
  }
  const [dex = '', coin = ''] = parts;
  if (!dex || !coin || !NAME_PATTERN.test(dex) || !NAME_PATTERN.test(coin)) {
    throw new Error(
      'Invalid HIP-3 market "' + text + '". Use the dex:COIN format, for example xyz:TSLA.',
    );
  }
  return { dex, coin };
}

/** Asset id for a HIP-3 market from its DEX index in perpDexs and its index in that DEX universe. */
export function hip3AssetId(dexIndex: number, assetIndex: number): number {
  if (!Number.isInteger(dexIndex) || dexIndex < 1) {
    throw new Error('HIP-3 DEX index must be an integer of 1 or more, received ' + dexIndex);
  }
  if (!Number.isInteger(assetIndex) || assetIndex < 0) {
    throw new Error('Asset index must be a non-negative integer, received ' + assetIndex);
  }
  return HIP3_ASSET_OFFSET + dexIndex * HIP3_DEX_OFFSET + assetIndex;
}

/** Full "dex:COIN" name, adding the prefix when metadata omits it. */
export function fullCoinName(dex: string, name: string): string {
  return name.startsWith(dex + ':') ? name : dex + ':' + name;
}

export interface Hip3Dex {
  /** Index in the perpDexs response. Index 0 is the default perp DEX. */
  dexIndex: number;
  name: string;
  fullName: string;
  deployer: string;
  oracleUpdater: string | null;
  feeRecipient: string | null;
  meta: PerpMeta;
}

export interface Hip3Market {
  dex: Hip3Dex;
  /** Full "dex:COIN" name. */
  name: string;
  /** Index within the DEX universe. */
  assetIndex: number;
  assetId: number;
  asset: PerpAsset;
  context: PerpAssetContext | undefined;
}

/** Loads every builder-deployed HIP-3 DEX with its metadata, aligned by perpDexs index. */
export async function loadHip3Dexs(client: RestClient): Promise<Hip3Dex[]> {
  const [dexs, metas] = await Promise.all([client.getPerpDexs(), client.getAllPerpMetadata()]);
  const result: Hip3Dex[] = [];
  dexs.forEach((entry: PerpDex | null, dexIndex: number) => {
    if (dexIndex === 0 || !entry) {
      return;
    }
    const meta = metas[dexIndex];
    if (!meta) {
      return;
    }
    result.push({
      dexIndex,
      name: entry.name,
      fullName: entry.fullName,
      deployer: entry.deployer,
      oracleUpdater: entry.oracleUpdater,
      feeRecipient: entry.feeRecipient,
      meta,
    });
  });
  return result;
}

/** Finds a HIP-3 DEX by name, exactly first and then case-insensitively. */
export function findDex(dexs: Hip3Dex[], name: string): Hip3Dex {
  const wanted = name.trim();
  const exact = dexs.find((dex) => dex.name === wanted);
  if (exact) {
    return exact;
  }
  const lower = wanted.toLowerCase();
  const matches = dexs.filter((dex) => dex.name.toLowerCase() === lower);
  if (matches.length === 1 && matches[0]) {
    return matches[0];
  }
  const available = dexs.slice(0, 12).map((dex) => dex.name).join(', ');
  throw new Error(
    'Unknown HIP-3 DEX "' + wanted + '". Run the dexs command to list them' +
      (available ? ', for example ' + available : '') + '.',
  );
}

export function marketsOfDex(
  dex: Hip3Dex,
  contexts: PerpAssetContext[] | undefined,
  includeDelisted = false,
): Hip3Market[] {
  const markets: Hip3Market[] = [];
  dex.meta.universe.forEach((asset, assetIndex) => {
    if (asset.isDelisted && !includeDelisted) {
      return;
    }
    markets.push({
      dex,
      name: fullCoinName(dex.name, asset.name),
      assetIndex,
      assetId: hip3AssetId(dex.dexIndex, assetIndex),
      asset,
      context: contexts?.[assetIndex],
    });
  });
  return markets;
}

/** Resolves a "dex:COIN" name to its market, including delisted markets. */
export async function resolveHip3Market(client: RestClient, coin: string): Promise<Hip3Market> {
  const parsed = parseHip3Coin(coin);
  const dexs = await loadHip3Dexs(client);
  const dex = findDex(dexs, parsed.dex);
  const [meta, contexts] = await client.getPerpAssetContexts({ dex: dex.name });
  const withFreshMeta: Hip3Dex = { ...dex, meta };
  const markets = marketsOfDex(withFreshMeta, contexts, true);
  const wanted = fullCoinName(dex.name, parsed.coin);
  const exact = markets.find((market) => market.name === wanted);
  if (exact) {
    return exact;
  }
  const lower = wanted.toLowerCase();
  const matches = markets.filter((market) => market.name.toLowerCase() === lower);
  if (matches.length === 1 && matches[0]) {
    return matches[0];
  }
  const examples = markets.filter((m) => !m.asset.isDelisted).slice(0, 6).map((m) => m.name).join(', ');
  throw new Error(
    'Unknown market "' + coin + '" on HIP-3 DEX "' + dex.name + '". Run markets --dex ' + dex.name +
      ' to list them' + (examples ? ', for example ' + examples : '') + '.',
  );
}

export function midOf(market: Hip3Market): number | undefined {
  const ctx = market.context;
  if (!ctx) {
    return undefined;
  }
  const value = Number(ctx.midPx ?? ctx.markPx);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Runs tasks with limited concurrency, keeping result order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index] as T, index);
    }
  });
  await Promise.all(workers);
  return results;
}
