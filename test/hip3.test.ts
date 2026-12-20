import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PerpAsset, PerpAssetContext } from '@siebly/hyperliquid-api';
import { parseCliArgs } from '../src/args.js';
import { findDex, hip3AssetId, marketsOfDex, parseHip3Coin, type Hip3Dex } from '../src/hip3.js';
import { prepareOrder } from '../src/orders.js';
import { formatPrice, formatSize } from '../src/precision.js';
import { formatCompact, formatFunding, padTable } from '../src/table.js';

function dex(dexIndex: number, name: string, assets: Array<Partial<PerpAsset> & { name: string }>): Hip3Dex {
  return {
    dexIndex,
    name,
    fullName: name.toUpperCase(),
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

const ctx = (markPx: string): PerpAssetContext => ({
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
});

describe('parseHip3Coin', () => {
  it('splits dex:COIN', () => {
    assert.deepEqual(parseHip3Coin('xyz:TSLA'), { dex: 'xyz', coin: 'TSLA' });
    assert.deepEqual(parseHip3Coin('  io:ANTH '), { dex: 'io', coin: 'ANTH' });
  });
  it('rejects names without a DEX prefix', () => {
    assert.throws(() => parseHip3Coin('TSLA'), /dex:COIN/);
  });
  it('rejects empty parts and extra colons', () => {
    assert.throws(() => parseHip3Coin('xyz:'), /dex:COIN/);
    assert.throws(() => parseHip3Coin(':TSLA'), /dex:COIN/);
    assert.throws(() => parseHip3Coin('a:b:c'), /dex:COIN/);
    assert.throws(() => parseHip3Coin('xy z:TSLA'), /dex:COIN/);
  });
});

describe('hip3AssetId', () => {
  it('computes 100000 + dexIndex * 10000 + index', () => {
    assert.equal(hip3AssetId(1, 0), 110000);
    assert.equal(hip3AssetId(1, 5), 110005);
    assert.equal(hip3AssetId(10, 3), 200003);
    assert.equal(hip3AssetId(65, 2), 750002);
  });
  it('rejects the default DEX index and negative indexes', () => {
    assert.throws(() => hip3AssetId(0, 0));
    assert.throws(() => hip3AssetId(1, -1));
  });
});

describe('marketsOfDex and findDex', () => {
  const xyz = dex(1, 'xyz', [{ name: 'xyz:TSLA' }, { name: 'NVDA' }, { name: 'xyz:OLD', isDelisted: true }]);
  it('builds full names and asset ids', () => {
    const markets = marketsOfDex(xyz, [ctx('250'), ctx('140'), ctx('1')]);
    assert.deepEqual(markets.map((m) => [m.name, m.assetId]), [['xyz:TSLA', 110000], ['xyz:NVDA', 110001]]);
  });
  it('includes delisted markets on request', () => {
    assert.equal(marketsOfDex(xyz, undefined, true).length, 3);
  });
  it('finds DEXs case-insensitively', () => {
    const toon = dex(7, 'TOON', [{ name: 'TOON:UPSIDE' }]);
    assert.equal(findDex([xyz, toon], 'toon').name, 'TOON');
    assert.equal(findDex([xyz, toon], 'xyz').dexIndex, 1);
  });
  it('reports unknown DEXs', () => {
    assert.throws(() => findDex([xyz], 'nope'), /Unknown HIP-3 DEX/);
  });
});

describe('precision', () => {
  it('rounds prices to 5 significant figures and 6 - szDecimals decimals', () => {
    assert.equal(formatPrice('151.2937', 2), '151.29');
    assert.equal(formatPrice('1234.56', 0), '1234.6');
    assert.equal(formatPrice('0.0123456', 0), '0.012346');
    assert.equal(formatPrice('7306.14', 3), '7306.1');
  });
  it('rounds sizes down to szDecimals', () => {
    assert.equal(formatSize('1.23456', 2), '1.23');
    assert.equal(formatSize('5.9', 0), '5');
  });
});

describe('prepareOrder', () => {
  const xyz = dex(1, 'xyz', [{ name: 'xyz:TSLA', szDecimals: 3 }, { name: 'xyz:OLD', isDelisted: true }]);
  const [tsla, old] = marketsOfDex(xyz, [ctx('250.123'), ctx('1')], true);
  const base = { side: 'buy' as const, tif: 'Gtc' as const, reduceOnly: false, slippage: 0.02 };

  it('builds a limit order payload with the HIP-3 asset id', () => {
    const prepared = prepareOrder(tsla!, { ...base, usd: '100', price: '249.9876' }, '250.123');
    assert.deepEqual(prepared.payload, {
      orders: [{ a: 110000, b: true, p: '249.99', s: '0.4', r: false, t: { limit: { tif: 'Gtc' } } }],
      grouping: 'na',
    });
    assert.equal(prepared.orderType, 'limit');
  });
  it('builds a sell market style IOC order below the reference price', () => {
    const prepared = prepareOrder(tsla!, { ...base, side: 'sell', size: '0.5' }, '250');
    assert.equal(prepared.orderType, 'market');
    assert.equal(prepared.price, '245');
    assert.deepEqual(prepared.payload.orders[0]?.t, { limit: { tif: 'Ioc' } });
    assert.equal(prepared.payload.orders[0]?.b, false);
  });
  it('rejects notionals below 10 USD', () => {
    assert.throws(() => prepareOrder(tsla!, { ...base, usd: '5', price: '250' }, '250'), /below the 10 USD minimum/);
    assert.throws(() => prepareOrder(tsla!, { ...base, size: '0.01', price: '250' }, '250'), /below the 10 USD minimum/);
  });
  it('allows small reduce-only orders', () => {
    const prepared = prepareOrder(tsla!, { ...base, size: '0.01', price: '250', reduceOnly: true }, '250');
    assert.equal(prepared.payload.orders[0]?.r, true);
  });
  it('requires exactly one of size or usd', () => {
    assert.throws(() => prepareOrder(tsla!, { ...base, price: '250' }, '250'), /exactly one/);
    assert.throws(() => prepareOrder(tsla!, { ...base, size: '1', usd: '100', price: '250' }, '250'), /exactly one/);
  });
  it('rejects delisted markets', () => {
    assert.throws(() => prepareOrder(old!, { ...base, usd: '100', price: '1' }, '1'), /delisted/);
  });
});

describe('formatting', () => {
  it('formats compact numbers and funding', () => {
    assert.equal(formatCompact(321_983_427), '321.98M');
    assert.equal(formatCompact(4_502_347_380), '4.50B');
    assert.equal(formatFunding('0.0000125'), '+0.0013%');
  });
  it('pads tables', () => {
    assert.equal(padTable([['a', 'bb'], ['ccc', 'd']]), 'a    bb\nccc  d');
  });
});

describe('parseCliArgs', () => {
  it('parses dexs and markets', () => {
    assert.equal(parseCliArgs(['dexs', '--testnet', '--json']).command, 'dexs');
    const markets = parseCliArgs(['markets', '--dex', 'xyz', '--limit', '5']);
    assert.equal(markets.command, 'markets');
    assert.throws(() => parseCliArgs(['markets']), /--dex/);
  });
  it('parses orders and keeps --live off by default', () => {
    const parsed = parseCliArgs(['order', '--coin', 'xyz:TSLA', '--side', 'buy', '--usd', '25', '--price', '240']);
    assert.equal(parsed.command, 'order');
    if (parsed.command === 'order') {
      assert.equal(parsed.options.live, false);
      assert.equal(parsed.options.tif, 'Gtc');
    }
  });
  it('rejects unknown options and commands', () => {
    assert.throws(() => parseCliArgs(['dexs', '--bogus']), /Unknown option/);
    assert.throws(() => parseCliArgs(['nope']), /Unknown command/);
  });
});
