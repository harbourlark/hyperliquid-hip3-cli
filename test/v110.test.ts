import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { PerpAsset, PerpAssetContext } from '@siebly/hyperliquid-api';
import { parseCliArgs } from '../src/args.js';
import {
  csvEscape,
  parseExportFormat,
  resolveExportFormat,
  serialiseExport,
  toCsv,
  toJsonl,
  writeExportFile,
} from '../src/export.js';
import { marketsOfDex, type Hip3Dex } from '../src/hip3.js';
import {
  computeLiquidityMetrics,
  computeSpreadBps,
  fetchOrderBooks,
  passesLiquidityFilters,
} from '../src/orderbook.js';
import {
  BASE_EXPORT_COLUMNS,
  BOOK_EXPORT_COLUMNS,
  aggregateScanRows,
  changePct,
  filterScanRows,
  fundingAprPct,
  sortScanRows,
  summariseByDex,
  toExportRow,
  toScanRow,
} from '../src/scan.js';

function dex(dexIndex: number, name: string, assets: Array<Partial<PerpAsset> & { name: string }>): Hip3Dex {
  return {
    dexIndex,
    name,
    fullName: name.toUpperCase() + ' Exchange',
    deployer: '0x' + '1'.repeat(40),
    oracleUpdater: null,
    feeRecipient: null,
    meta: {
      collateralToken: 0,
      marginTables: [],
      universe: assets.map((a) => ({ szDecimals: 2, maxLeverage: 10, marginTableId: 10, ...a })),
    },
  };
}

function ctx(markPx: string, extra: Partial<PerpAssetContext> = {}): PerpAssetContext {
  return {
    dayBaseVlm: '0',
    dayNtlVlm: '0',
    funding: '0.0000125',
    impactPxs: null,
    markPx,
    midPx: markPx,
    openInterest: '0',
    oraclePx: markPx,
    premium: null,
    prevDayPx: markPx,
    ...extra,
  };
}

const xyz = dex(1, 'xyz', [{ name: 'xyz:TSLA' }, { name: 'xyz:GOLD' }, { name: 'xyz:OLD', isDelisted: true }]);
const io = dex(10, 'io', [{ name: 'io:ANTH' }, { name: 'io:GOLDX' }]);

const xyzRows = marketsOfDex(xyz, [
  ctx('250', { dayNtlVlm: '5000000', openInterest: '10000', funding: '0.0000125', prevDayPx: '200' }),
  ctx('3500', { dayNtlVlm: '20000000', openInterest: '1000', funding: '-0.00005', prevDayPx: '3500' }),
  ctx('1'),
]);
const ioRows = marketsOfDex(io, [
  ctx('2500', { dayNtlVlm: '8000000', openInterest: '2000', funding: '0.0001', prevDayPx: '2400' }),
  ctx('10', { dayNtlVlm: '100000', openInterest: '500', funding: '0.0000125', prevDayPx: '11' }),
]);
const rows = aggregateScanRows([xyzRows, ioRows]);

describe('cross-DEX aggregation', () => {
  it('combines markets from every HIP-3 DEX with asset ids', () => {
    assert.deepEqual(rows.map((r) => [r.market, r.dex, r.assetId]), [
      ['xyz:TSLA', 'xyz', 110000],
      ['xyz:GOLD', 'xyz', 110001],
      ['io:ANTH', 'io', 200000],
      ['io:GOLDX', 'io', 200001],
    ]);
  });
  it('computes open interest in USD, volume and 24 hour change', () => {
    const tsla = rows[0]!;
    assert.equal(tsla.openInterestUsd, 2_500_000);
    assert.equal(tsla.dayVolumeUsd, 5_000_000);
    assert.equal(tsla.changePct, 25);
    assert.equal(rows[3]!.changePct, changePct(11, 10));
  });
  it('annualises hourly funding to APR in percent', () => {
    assert.equal(fundingAprPct(0.0000125), 10.95);
    assert.equal(fundingAprPct(-0.00005), -43.8);
    assert.equal(fundingAprPct(null), null);
    assert.equal(rows[2]!.fundingAprPct, 87.6);
  });
  it('handles missing contexts', () => {
    const [row] = marketsOfDex(io, undefined).map(toScanRow);
    assert.equal(row!.markPx, null);
    assert.equal(row!.fundingAprPct, null);
    assert.equal(row!.dayVolumeUsd, 0);
  });
  it('summarises matched markets by DEX, largest volume first', () => {
    assert.deepEqual(summariseByDex(rows), [
      { dex: 'xyz', markets: 2, dayVolumeUsd: 25_000_000, openInterestUsd: 6_000_000 },
      { dex: 'io', markets: 2, dayVolumeUsd: 8_100_000, openInterestUsd: 5_005_000 },
    ]);
  });
});

describe('scan filtering and sorting', () => {
  it('filters by minimum volume and open interest', () => {
    assert.deepEqual(filterScanRows(rows, { minVolume: 6_000_000 }).map((r) => r.market), ['xyz:GOLD', 'io:ANTH']);
    assert.deepEqual(filterScanRows(rows, { minOi: 3_000_000 }).map((r) => r.market), ['xyz:GOLD', 'io:ANTH']);
  });
  it('filters by absolute funding APR so negative funding is kept', () => {
    assert.deepEqual(filterScanRows(rows, { minFundingApr: 40 }).map((r) => r.market), ['xyz:GOLD', 'io:ANTH']);
  });
  it('searches market and DEX names case-insensitively and filters by DEX', () => {
    assert.deepEqual(filterScanRows(rows, { search: 'gold' }).map((r) => r.market), ['xyz:GOLD', 'io:GOLDX']);
    assert.deepEqual(filterScanRows(rows, { search: 'IO EXCHANGE' }).map((r) => r.market), ['io:ANTH', 'io:GOLDX']);
    assert.deepEqual(filterScanRows(rows, { dex: 'IO' }).map((r) => r.market), ['io:ANTH', 'io:GOLDX']);
  });
  it('combines filters', () => {
    assert.deepEqual(filterScanRows(rows, { search: 'gold', minVolume: 1_000_000 }).map((r) => r.market), ['xyz:GOLD']);
  });
  it('sorts by volume, open interest, absolute funding, change and name', () => {
    assert.deepEqual(sortScanRows(rows, 'volume').map((r) => r.market), ['xyz:GOLD', 'io:ANTH', 'xyz:TSLA', 'io:GOLDX']);
    assert.deepEqual(sortScanRows(rows, 'oi').map((r) => r.market), ['io:ANTH', 'xyz:GOLD', 'xyz:TSLA', 'io:GOLDX']);
    assert.deepEqual(sortScanRows(rows, 'funding').map((r) => r.market), ['io:ANTH', 'xyz:GOLD', 'xyz:TSLA', 'io:GOLDX']);
    assert.deepEqual(sortScanRows(rows, 'change').map((r) => r.market), ['xyz:TSLA', 'io:GOLDX', 'io:ANTH', 'xyz:GOLD']);
    assert.deepEqual(sortScanRows(rows, 'name').map((r) => r.market), ['io:ANTH', 'io:GOLDX', 'xyz:GOLD', 'xyz:TSLA']);
  });
  it('does not mutate the input when sorting', () => {
    const before = rows.map((r) => r.market);
    sortScanRows(rows, 'name');
    assert.deepEqual(rows.map((r) => r.market), before);
  });
  it('sorts by spread and depth when books are attached, missing books last', () => {
    const withBooks = rows.map((r, i) => ({
      ...r,
      liquidity: computeLiquidityMetrics(
        i === 3
          ? null
          : { levels: [[{ px: String(100 - i), sz: String(10 * (i + 1)) }], [{ px: '100', sz: '5' }]] },
      ),
    }));
    const bySpread = sortScanRows(withBooks, 'spread').map((r) => r.market);
    assert.equal(bySpread[bySpread.length - 1], 'io:GOLDX');
    const byDepth = sortScanRows(withBooks, 'depth').map((r) => r.liquidity!.depthUsd);
    assert.deepEqual([...byDepth].sort((a, b) => b - a), byDepth);
  });
});

describe('L2 liquidity metrics', () => {
  const book = {
    coin: 'xyz:TSLA',
    time: 1_700_000_000_000,
    levels: [
      [
        { px: '99.95', sz: '10', n: 3 },
        { px: '99.90', sz: '20', n: 2 },
        { px: '99.00', sz: '100', n: 1 },
      ],
      [
        { px: '100.05', sz: '5', n: 2 },
        { px: '100.20', sz: '10', n: 4 },
        { px: '101.00', sz: '50', n: 1 },
      ],
    ] as [{ px: string; sz: string; n: number }[], { px: string; sz: string; n: number }[]],
  };

  it('computes spread in bps relative to the mid', () => {
    assert.ok(Math.abs((computeSpreadBps(99.95, 100.05) ?? 0) - 10) < 1e-9);
    assert.equal(computeSpreadBps(0, 100), null);
  });
  it('computes top-of-book depth, 50 bps band depth and imbalance', () => {
    const m = computeLiquidityMetrics(book);
    assert.equal(m.bestBidPx, 99.95);
    assert.equal(m.bestAskPx, 100.05);
    assert.equal(m.bookMidPx, 100);
    assert.equal(m.spreadBps, 10);
    assert.equal(m.topBidDepthUsd, 999.5);
    assert.equal(m.topAskDepthUsd, 500.25);
    assert.equal(m.topDepthUsd, 1499.75);
    // Band is 99.5 to 100.5: bids 99.95 and 99.90, asks 100.05 and 100.20.
    assert.equal(m.bidDepthUsd, 2997.5);
    assert.equal(m.askDepthUsd, 1502.25);
    assert.equal(m.depthUsd, 4499.75);
    assert.equal(m.imbalance, 0.3323);
    assert.equal(m.bandTruncated, false);
    assert.equal(m.bookTime, 1_700_000_000_000);
  });
  it('marks the band as truncated when the deepest level is still inside it', () => {
    const m = computeLiquidityMetrics(book, 200);
    assert.equal(m.bandTruncated, true);
    assert.equal(m.depthUsd, 2997.5 + 9900 + 1502.25 + 5050);
  });
  it('handles one-sided and missing books', () => {
    const oneSided = computeLiquidityMetrics({ levels: [[{ px: '10', sz: '2' }], []] });
    assert.equal(oneSided.spreadBps, null);
    assert.equal(oneSided.topBidDepthUsd, 20);
    assert.equal(oneSided.imbalance, null);
    const missing = computeLiquidityMetrics(null);
    assert.equal(missing.spreadBps, null);
    assert.equal(missing.depthUsd, 0);
  });
  it('applies spread and depth filters', () => {
    const m = computeLiquidityMetrics(book);
    assert.equal(passesLiquidityFilters(m, {}), true);
    assert.equal(passesLiquidityFilters(m, { maxSpreadBps: 10 }), true);
    assert.equal(passesLiquidityFilters(m, { maxSpreadBps: 5 }), false);
    assert.equal(passesLiquidityFilters(m, { minDepthUsd: 4000 }), true);
    assert.equal(passesLiquidityFilters(m, { minDepthUsd: 5000 }), false);
    assert.equal(passesLiquidityFilters(computeLiquidityMetrics(null), { maxSpreadBps: 100 }), false);
    assert.throws(() => passesLiquidityFilters(m, { maxSpreadBps: -1 }), /max-spread-bps/);
  });
  it('fetches books with bounded concurrency and records failures', async () => {
    let active = 0;
    let peak = 0;
    const client = {
      async getOrderBook({ coin }: { coin: string }) {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        if (coin === 'io:BAD') throw new Error('boom');
        return { coin, levels: [[], []] as [{ px: string; sz: string }[], { px: string; sz: string }[]], time: 1 };
      },
    };
    const coins = ['a', 'b', 'c', 'd', 'e', 'io:BAD'];
    const result = await fetchOrderBooks(client, coins, 2);
    assert.equal(result.books.size, 6);
    assert.equal(result.books.get('io:BAD'), null);
    assert.equal(result.errors.get('io:BAD'), 'boom');
    assert.ok(peak <= 2);
  });
});

describe('structured exports', () => {
  it('resolves the format from --format or the extension', () => {
    assert.equal(resolveExportFormat('a.csv'), 'csv');
    assert.equal(resolveExportFormat('a.json'), 'json');
    assert.equal(resolveExportFormat('a.txt'), 'jsonl');
    assert.equal(resolveExportFormat('a.csv', 'jsonl'), 'jsonl');
    assert.equal(parseExportFormat('CSV'), 'csv');
    assert.equal(parseExportFormat('ndjson'), 'jsonl');
    assert.equal(parseExportFormat(undefined), undefined);
    assert.throws(() => parseExportFormat('xml'), /--format/);
  });
  it('escapes CSV fields per RFC 4180', () => {
    assert.equal(csvEscape('a,b'), '"a,b"');
    assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
    assert.equal(csvEscape(null), '');
  });
  it('writes CSV, JSONL and JSON with and without book columns', () => {
    const plain = rows.map((r) => toExportRow(r, false));
    const csv = toCsv(plain, BASE_EXPORT_COLUMNS);
    const lines = csv.trimEnd().split('\n');
    assert.equal(lines[0], BASE_EXPORT_COLUMNS.join(','));
    assert.equal(lines.length, 5);
    assert.ok(lines[1]!.startsWith('xyz:TSLA,xyz,110000,250,'));

    const withBook = rows.map((r) => ({ ...r, liquidity: computeLiquidityMetrics({ levels: [[{ px: '1', sz: '1' }], [{ px: '1.001', sz: '1' }]] }) }));
    const bookRows = withBook.map((r) => toExportRow(r, true));
    const bookCsv = toCsv(bookRows, [...BASE_EXPORT_COLUMNS, ...BOOK_EXPORT_COLUMNS]);
    assert.equal(bookCsv.split('\n')[0], [...BASE_EXPORT_COLUMNS, ...BOOK_EXPORT_COLUMNS].join(','));

    const jsonl = toJsonl(plain);
    const parsed = jsonl.trimEnd().split('\n').map((line) => JSON.parse(line));
    assert.equal(parsed.length, 4);
    assert.equal(parsed[2].market, 'io:ANTH');

    const json = JSON.parse(serialiseExport(plain, 'json', undefined, { markets: plain }));
    assert.equal(json.markets.length, 4);
    assert.equal(toJsonl([]), '');
  });
  it('creates parent directories when writing export files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-hip3-'));
    const target = join(dir, 'nested', 'scan.jsonl');
    writeExportFile(target, toJsonl(rows.map((r) => toExportRow(r, false))));
    assert.equal(readFileSync(target, 'utf8').trimEnd().split('\n').length, 4);
  });
});

describe('scan argument parsing', () => {
  it('parses scan defaults', () => {
    const parsed = parseCliArgs(['scan']);
    assert.equal(parsed.command, 'scan');
    if (parsed.command === 'scan') {
      assert.equal(parsed.options.sort, 'volume');
      assert.equal(parsed.options.book, false);
      assert.equal(parsed.options.depthBps, 50);
    }
  });
  it('parses filters, book options and exports', () => {
    const parsed = parseCliArgs([
      'scan', '--min-volume', '1000000', '--min-oi', '500000', '--min-funding-apr', '20', '--search', 'gold',
      '--book', '--max-spread-bps', '5', '--min-depth-usd', '10000', '--depth-bps', '25', '--book-limit', '40',
      '--sort', 'spread', '--limit', '10', '--out', 'hip3.csv', '--format', 'csv', '--dex', 'xyz',
    ]);
    assert.equal(parsed.command, 'scan');
    if (parsed.command === 'scan') {
      assert.deepEqual(
        { ...parsed.options },
        {
          testnet: false, json: false, sort: 'spread', includeDelisted: false, book: true, depthBps: 25, dex: 'xyz',
          limit: 10, minVolume: 1_000_000, minOi: 500_000, minFundingApr: 20, search: 'gold', maxSpreadBps: 5,
          minDepthUsd: 10_000, bookLimit: 40, out: 'hip3.csv', format: 'csv',
        },
      );
    }
  });
  it('turns on book data for spread and depth sorting', () => {
    const parsed = parseCliArgs(['scan', '--sort', 'depth']);
    assert.ok(parsed.command === 'scan' && parsed.options.book);
  });
  it('rejects invalid scan options', () => {
    assert.throws(() => parseCliArgs(['scan', '--min-volume', '-1']), /0 or greater/);
    assert.throws(() => parseCliArgs(['scan', '--depth-bps', '0']), /greater than 0/);
    assert.throws(() => parseCliArgs(['scan', '--format', 'csv']), /--out/);
    assert.throws(() => parseCliArgs(['scan', '--format', 'xml', '--out', 'a']), /--format/);
    assert.throws(() => parseCliArgs(['scan', '--sort', 'price']), /--sort/);
  });
  it('keeps existing commands working', () => {
    assert.equal(parseCliArgs(['markets', '--all']).command, 'markets');
    assert.equal(parseCliArgs(['dexs']).command, 'dexs');
  });
});
