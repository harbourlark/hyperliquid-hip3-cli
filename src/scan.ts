/**
 * Cross-DEX HIP-3 market and funding scanner.
 *
 * Builds one row per HIP-3 builder-deployed market across every HIP-3 DEX, adds annualised
 * funding APR, 24 hour change and open interest in USD, then filters and ranks the rows.
 */
import type { Hip3Market } from './hip3.js';
import type { LiquidityMetrics } from './orderbook.js';

export type ScanSort = 'volume' | 'oi' | 'funding' | 'change' | 'spread' | 'depth' | 'name';

export const SCAN_SORTS: readonly ScanSort[] = ['volume', 'oi', 'funding', 'change', 'spread', 'depth', 'name'];

/** Hyperliquid funding is paid hourly, so a year has 24 * 365 funding intervals. */
export const FUNDING_INTERVALS_PER_YEAR = 24 * 365;

export interface ScanRow {
  market: string;
  dex: string;
  dexFullName: string;
  assetId: number;
  markPx: number | null;
  midPx: number | null;
  oraclePx: number | null;
  prevDayPx: number | null;
  changePct: number | null;
  fundingHourly: number | null;
  fundingAprPct: number | null;
  openInterest: number | null;
  openInterestUsd: number;
  dayVolumeUsd: number;
  maxLeverage: number;
  delisted: boolean;
  liquidity?: LiquidityMetrics;
}

export interface ScanFilters {
  dex?: string;
  minVolume?: number;
  minOi?: number;
  minFundingApr?: number;
  search?: string;
}

function num(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Annualised funding rate in percent from the hourly funding rate. */
export function fundingAprPct(hourly: number | null): number | null {
  if (hourly === null || !Number.isFinite(hourly)) {
    return null;
  }
  return round(hourly * FUNDING_INTERVALS_PER_YEAR * 100, 4);
}

/** Percentage change from the previous day's price to the mark price. */
export function changePct(prevDayPx: number | null, markPx: number | null): number | null {
  if (prevDayPx === null || markPx === null || !(prevDayPx > 0)) {
    return null;
  }
  return round(((markPx - prevDayPx) / prevDayPx) * 100, 4);
}

export function toScanRow(market: Hip3Market): ScanRow {
  const ctx = market.context;
  const markPx = num(ctx?.markPx);
  const prevDayPx = num(ctx?.prevDayPx);
  const fundingHourly = num(ctx?.funding);
  const openInterest = num(ctx?.openInterest);
  return {
    market: market.name,
    dex: market.dex.name,
    dexFullName: market.dex.fullName,
    assetId: market.assetId,
    markPx,
    midPx: num(ctx?.midPx),
    oraclePx: num(ctx?.oraclePx),
    prevDayPx,
    changePct: changePct(prevDayPx, markPx),
    fundingHourly,
    fundingAprPct: fundingAprPct(fundingHourly),
    openInterest: openInterest === null ? null : round(openInterest, 8),
    openInterestUsd: round((openInterest ?? 0) * (markPx ?? 0), 2),
    dayVolumeUsd: round(num(ctx?.dayNtlVlm) ?? 0, 2),
    maxLeverage: market.asset.maxLeverage,
    delisted: market.asset.isDelisted === true,
  };
}

/** Aggregates markets from every selected HIP-3 DEX into scan rows. */
export function aggregateScanRows(marketsByDex: Hip3Market[][]): ScanRow[] {
  return marketsByDex.flat().map(toScanRow);
}

/**
 * Applies DEX, volume, open interest, funding APR and search filters.
 * --min-funding-apr compares the absolute annualised APR, so strongly negative funding is kept too.
 */
export function filterScanRows(rows: ScanRow[], filters: ScanFilters): ScanRow[] {
  const dex = filters.dex?.trim().toLowerCase();
  const search = filters.search?.trim().toLowerCase();
  return rows.filter((row) => {
    if (dex && row.dex.toLowerCase() !== dex) {
      return false;
    }
    if (filters.minVolume !== undefined && row.dayVolumeUsd < filters.minVolume) {
      return false;
    }
    if (filters.minOi !== undefined && row.openInterestUsd < filters.minOi) {
      return false;
    }
    if (filters.minFundingApr !== undefined) {
      if (row.fundingAprPct === null || Math.abs(row.fundingAprPct) < filters.minFundingApr) {
        return false;
      }
    }
    if (search) {
      const haystack = (row.market + ' ' + row.dexFullName).toLowerCase();
      if (!haystack.includes(search)) {
        return false;
      }
    }
    return true;
  });
}

function desc(a: number | null | undefined, b: number | null | undefined): number {
  const av = a ?? Number.NEGATIVE_INFINITY;
  const bv = b ?? Number.NEGATIVE_INFINITY;
  return bv - av;
}

/** Sorts rows in place-safe fashion (returns a new array). Funding sorts by absolute APR. */
export function sortScanRows(rows: ScanRow[], sort: ScanSort): ScanRow[] {
  const sorted = [...rows];
  switch (sort) {
    case 'oi':
      sorted.sort((a, b) => desc(a.openInterestUsd, b.openInterestUsd) || desc(a.dayVolumeUsd, b.dayVolumeUsd));
      break;
    case 'funding':
      sorted.sort(
        (a, b) =>
          desc(a.fundingAprPct === null ? null : Math.abs(a.fundingAprPct), b.fundingAprPct === null ? null : Math.abs(b.fundingAprPct)) ||
          desc(a.dayVolumeUsd, b.dayVolumeUsd),
      );
      break;
    case 'change':
      sorted.sort(
        (a, b) =>
          desc(a.changePct === null ? null : Math.abs(a.changePct), b.changePct === null ? null : Math.abs(b.changePct)) ||
          desc(a.dayVolumeUsd, b.dayVolumeUsd),
      );
      break;
    case 'spread':
      // Tightest spread first; markets without a two-sided book go last.
      sorted.sort((a, b) => {
        const av = a.liquidity?.spreadBps ?? Number.POSITIVE_INFINITY;
        const bv = b.liquidity?.spreadBps ?? Number.POSITIVE_INFINITY;
        return av - bv || desc(a.dayVolumeUsd, b.dayVolumeUsd);
      });
      break;
    case 'depth':
      sorted.sort((a, b) => desc(a.liquidity?.depthUsd ?? null, b.liquidity?.depthUsd ?? null) || desc(a.dayVolumeUsd, b.dayVolumeUsd));
      break;
    case 'name':
      sorted.sort((a, b) => a.market.localeCompare(b.market));
      break;
    default:
      sorted.sort((a, b) => desc(a.dayVolumeUsd, b.dayVolumeUsd) || desc(a.openInterestUsd, b.openInterestUsd));
  }
  return sorted;
}

export interface DexSummary {
  dex: string;
  markets: number;
  dayVolumeUsd: number;
  openInterestUsd: number;
}

/** Per-DEX totals for the markets that remain after filtering. */
export function summariseByDex(rows: ScanRow[]): DexSummary[] {
  const map = new Map<string, DexSummary>();
  for (const row of rows) {
    const entry = map.get(row.dex) ?? { dex: row.dex, markets: 0, dayVolumeUsd: 0, openInterestUsd: 0 };
    entry.markets += 1;
    entry.dayVolumeUsd += row.dayVolumeUsd;
    entry.openInterestUsd += row.openInterestUsd;
    map.set(row.dex, entry);
  }
  return [...map.values()]
    .map((entry) => ({ ...entry, dayVolumeUsd: round(entry.dayVolumeUsd, 2), openInterestUsd: round(entry.openInterestUsd, 2) }))
    .sort((a, b) => b.dayVolumeUsd - a.dayVolumeUsd || a.dex.localeCompare(b.dex));
}

export const BASE_EXPORT_COLUMNS = [
  'market',
  'dex',
  'assetId',
  'markPx',
  'midPx',
  'oraclePx',
  'prevDayPx',
  'changePct',
  'fundingHourly',
  'fundingAprPct',
  'openInterest',
  'openInterestUsd',
  'dayVolumeUsd',
  'maxLeverage',
  'delisted',
];

export const BOOK_EXPORT_COLUMNS = [
  'bestBidPx',
  'bestAskPx',
  'spreadBps',
  'topDepthUsd',
  'bidDepthUsd',
  'askDepthUsd',
  'depthUsd',
  'imbalance',
  'depthBandBps',
  'bandTruncated',
];

/** Flat export row for CSV, JSON and JSONL output. */
export function toExportRow(row: ScanRow, withBook: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    market: row.market,
    dex: row.dex,
    assetId: row.assetId,
    markPx: row.markPx,
    midPx: row.midPx,
    oraclePx: row.oraclePx,
    prevDayPx: row.prevDayPx,
    changePct: row.changePct,
    fundingHourly: row.fundingHourly,
    fundingAprPct: row.fundingAprPct,
    openInterest: row.openInterest,
    openInterestUsd: row.openInterestUsd,
    dayVolumeUsd: row.dayVolumeUsd,
    maxLeverage: row.maxLeverage,
    delisted: row.delisted,
  };
  if (!withBook) {
    return base;
  }
  const liq = row.liquidity;
  return {
    ...base,
    bestBidPx: liq?.bestBidPx ?? null,
    bestAskPx: liq?.bestAskPx ?? null,
    spreadBps: liq?.spreadBps ?? null,
    topDepthUsd: liq?.topDepthUsd ?? null,
    bidDepthUsd: liq?.bidDepthUsd ?? null,
    askDepthUsd: liq?.askDepthUsd ?? null,
    depthUsd: liq?.depthUsd ?? null,
    imbalance: liq?.imbalance ?? null,
    depthBandBps: liq?.depthBandBps ?? null,
    bandTruncated: liq?.bandTruncated ?? null,
  };
}
