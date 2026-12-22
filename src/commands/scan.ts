import type { ScanOptions } from '../args.js';
import { createRestClient, networkLabel } from '../client.js';
import { resolveExportFormat, serialiseExport, writeExportFile } from '../export.js';
import { findDex, loadHip3Dexs, mapLimit, marketsOfDex } from '../hip3.js';
import {
  computeLiquidityMetrics,
  fetchOrderBooks,
  passesLiquidityFilters,
  type LiquidityFilters,
} from '../orderbook.js';
import {
  BASE_EXPORT_COLUMNS,
  BOOK_EXPORT_COLUMNS,
  aggregateScanRows,
  filterScanRows,
  sortScanRows,
  summariseByDex,
  toExportRow,
  type ScanRow,
} from '../scan.js';
import { formatCompact, formatNumber, formatPx, padTable, printJson } from '../table.js';

const MAX_DEX_SUMMARY = 8;

function formatPct(value: number | null, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) {
    return '-';
  }
  return (value > 0 ? '+' : '') + value.toFixed(decimals) + '%';
}

function formatBps(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '-';
  }
  return value.toFixed(2);
}

function formatImbalance(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '-';
  }
  return (value > 0 ? '+' : '') + value.toFixed(2);
}

export async function runScan(options: ScanOptions): Promise<void> {
  const client = createRestClient(options.testnet);
  const dexs = await loadHip3Dexs(client);
  const selected = options.dex ? [findDex(dexs, options.dex)] : dexs;
  const loaded = await mapLimit(selected, 6, async (dex) => {
    const [meta, contexts] = await client.getPerpAssetContexts({ dex: dex.name });
    return marketsOfDex({ ...dex, meta }, contexts, options.includeDelisted);
  });

  const all = aggregateScanRows(loaded);
  const filters = {
    minVolume: options.minVolume,
    minOi: options.minOi,
    minFundingApr: options.minFundingApr,
    search: options.search,
  };
  let rows = filterScanRows(all, filters);
  const matchedBeforeBook = rows.length;
  let liquidityFiltered = false;

  const liquidityFilters: LiquidityFilters = {};
  if (options.maxSpreadBps !== undefined) liquidityFilters.maxSpreadBps = options.maxSpreadBps;
  if (options.minDepthUsd !== undefined) liquidityFilters.minDepthUsd = options.minDepthUsd;
  const needsBook = options.book || options.maxSpreadBps !== undefined || options.minDepthUsd !== undefined;

  // Pre-sort so that --book-limit keeps the most relevant markets when books are fetched.
  const preSort = options.sort === 'spread' || options.sort === 'depth' ? 'volume' : options.sort;
  rows = sortScanRows(rows, preSort);

  let booksChecked = 0;
  let bookErrors = 0;
  let summaryRows = rows;
  if (needsBook) {
    const liquidityFiltersSet = options.maxSpreadBps !== undefined || options.minDepthUsd !== undefined;
    const candidates =
      !liquidityFiltersSet && options.limit !== undefined && options.bookLimit === undefined && options.sort !== 'spread' && options.sort !== 'depth'
        ? rows.slice(0, options.limit)
        : options.bookLimit !== undefined
          ? rows.slice(0, options.bookLimit)
          : rows;
    const { books, errors } = await fetchOrderBooks(client, candidates.map((row) => row.market), 4);
    booksChecked = candidates.length;
    bookErrors = errors.size;
    rows = candidates.map((row) => ({
      ...row,
      liquidity: computeLiquidityMetrics(books.get(row.market) ?? null, options.depthBps),
    }));
    if (liquidityFiltersSet) {
      rows = rows.filter((row) => passesLiquidityFilters(row.liquidity, liquidityFilters));
      liquidityFiltered = true;
    } else {
      summaryRows = summaryRows.map((row) => ({
        ...row,
        liquidity: row.liquidity ?? computeLiquidityMetrics(books.get(row.market) ?? null, options.depthBps),
      }));
    }
  }

  rows = sortScanRows(rows, options.sort);
  const matched = rows.length;
  const shown = options.limit !== undefined ? rows.slice(0, options.limit) : rows;
  const network = networkLabel(options.testnet);
  const byDex = summariseByDex(liquidityFiltered ? rows : summaryRows);

  let exportInfo: { path: string; format: string; rows: number } | undefined;
  if (options.out) {
    const format = resolveExportFormat(options.out, options.format);
    const exportRows = shown.map((row) => toExportRow(row, needsBook));
    const columns = needsBook ? [...BASE_EXPORT_COLUMNS, ...BOOK_EXPORT_COLUMNS] : BASE_EXPORT_COLUMNS;
    const document = {
      network,
      generatedAt: new Date().toISOString(),
      scope: options.dex ? options.dex : 'all HIP-3 DEXs',
      sort: options.sort,
      count: liquidityFiltered ? matched : matchedBeforeBook,
      markets: exportRows,
    };
    writeExportFile(options.out, serialiseExport(exportRows, format, columns, document));
    exportInfo = { path: options.out, format, rows: exportRows.length };
  }

  if (options.json) {
    printJson({
      network,
      scope: options.dex ? options.dex : 'all HIP-3 DEXs',
      dexsScanned: selected.length,
      marketsScanned: all.length,
      matchedBeforeBook,
      count: liquidityFiltered ? matched : matchedBeforeBook,
      sort: options.sort,
      book: needsBook ? { checked: booksChecked, unavailable: bookErrors, depthBandBps: options.depthBps } : undefined,
      byDex,
      markets: shown.map((row) => toExportRow(row, needsBook)),
      export: exportInfo,
    });
    return;
  }

  const scope = options.dex ? 'HIP-3 DEX ' + (selected[0]?.name ?? options.dex) : 'all ' + selected.length + ' HIP-3 DEXs';
  console.log(
    'HIP-3 scan across ' + scope + ' on Hyperliquid ' + network + ': ' + all.length + ' markets, ' + (liquidityFiltered ? matched : matchedBeforeBook) + ' matched' +
      (shown.length < matched ? ' (showing ' + shown.length + ')' : ''),
  );
  if (needsBook) {
    console.log(
      'L2 books checked: ' + booksChecked + ', depth band ' + formatNumber(options.depthBps, 2) + ' bps' +
        (bookErrors ? ', ' + bookErrors + ' unavailable' : ''),
    );
  }
  if (byDex.length > 0) {
    const shownDexs = byDex.slice(0, MAX_DEX_SUMMARY);
    const hidden = byDex.length - shownDexs.length;
    console.log(
      'By DEX: ' +
        shownDexs
          .map((d) => d.dex + ' ' + d.markets + ' (' + formatCompact(d.dayVolumeUsd) + ' volume, ' + formatCompact(d.openInterestUsd) + ' OI)')
          .join(', ') +
        (hidden > 0 ? ', and ' + hidden + ' more' : ''),
    );
  }

  const header = ['Market', 'Asset id', 'Mark', '24h chg', 'Funding/h', 'Funding APR', 'OI (USD)', 'Day volume'];
  if (needsBook) {
    header.push('Spread bps', 'Top depth', 'Depth ' + formatNumber(options.depthBps, 0) + 'bps', 'Imbalance');
  }
  const table = [header];
  for (const row of shown) {
    const cells = [
      row.market + (row.delisted ? ' (delisted)' : ''),
      String(row.assetId),
      formatPx(row.markPx),
      formatPct(row.changePct),
      row.fundingHourly === null ? '-' : formatPct(row.fundingHourly * 100, 4),
      formatPct(row.fundingAprPct),
      formatCompact(row.openInterestUsd),
      formatCompact(row.dayVolumeUsd),
    ];
    if (needsBook) {
      const liq = row.liquidity;
      cells.push(
        formatBps(liq?.spreadBps),
        liq ? formatCompact(liq.topDepthUsd) : '-',
        liq ? formatCompact(liq.depthUsd) + (liq.bandTruncated ? '*' : '') : '-',
        formatImbalance(liq?.imbalance),
      );
    }
    table.push(cells);
  }
  const rightAlign = header.map((_, i) => i).filter((i) => i > 0);
  console.log(padTable(table, rightAlign));
  if (needsBook && shown.some((row: ScanRow) => row.liquidity?.bandTruncated)) {
    console.log('* the 20 returned levels end inside the depth band, so depth may be understated');
  }
  if (exportInfo) {
    console.log('Wrote ' + exportInfo.rows + ' rows to ' + exportInfo.path + ' (' + exportInfo.format + ')');
  }
}
