import type { Side, Tif } from './orders.js';
import { parseExportFormat, type ExportFormat } from './export.js';
import { DEFAULT_DEPTH_BAND_BPS } from './orderbook.js';
import { SCAN_SORTS, type ScanSort } from './scan.js';

export const USAGE = `hyperliquid-hip3-cli: explore and trade Hyperliquid HIP-3 builder-deployed perpetual DEXs

Usage:
  hl-hip3 dexs                                   List HIP-3 DEXs with deployers, limits, deposits and market counts
  hl-hip3 markets --dex <name> | --all           List HIP-3 markets with prices, funding, open interest and leverage
  hl-hip3 scan [--dex <name>]                    Scan markets across every HIP-3 DEX, ranked by volume, open interest or funding
  hl-hip3 book --coin <dex:COIN>                 Show the order book for a HIP-3 market
  hl-hip3 stream [--dex <name>] [--coin <dex:COIN>]  Stream live HIP-3 prices, best bid and offer, or trades
  hl-hip3 positions --address 0x... [--dex <name> | --all]  Show a wallet's HIP-3 positions and margin
  hl-hip3 order --coin <dex:COIN> --side buy|sell (--size <coins> | --usd <n>) [--price <px>]
                                                 Prepare an order (dry-run by default, --live submits it)

Options:
  --dex <name>          HIP-3 DEX name, for example xyz
  --all                 markets: every HIP-3 DEX; positions: every DEX including the default perp DEX
  --coin <dex:COIN>     HIP-3 market, for example xyz:TSLA
  --address <0x...>     Wallet address (or HYPERLIQUID_ACCOUNT_ADDRESS)
  --sort <field>        dexs: volume | markets | deposit | name (default volume)
                        markets: volume | oi | funding | name (default volume)
                        scan: volume | oi | funding | change | spread | depth | name (default volume)
  --min-volume <usd>    scan: minimum 24 hour volume in USD
  --min-oi <usd>        scan: minimum open interest in USD
  --min-funding-apr <p> scan: minimum absolute annualised funding APR in percent
  --search <term>       scan: market name or DEX name contains this text
  --book                scan: add live L2 spread, top-of-book depth, band depth and imbalance
  --max-spread-bps <n>  scan: keep markets with a spread of at most this many bps (implies --book)
  --min-depth-usd <n>   scan: keep markets with at least this much USD depth in the band (implies --book)
  --depth-bps <n>       scan: depth band around the book mid in bps (default 50)
  --book-limit <n>      scan: maximum number of L2 books to fetch
  --out <file>          scan: write the shown rows to a file
  --format <fmt>        scan --out: csv | json | jsonl (default: from the file extension, otherwise jsonl)
  --limit <n>           Maximum rows to print
  --depth <n>           book: levels per side (default 10)
  --watch               book: keep updating from the live l2Book WebSocket feed
  --duration <seconds>  stream, book --watch: stop after this many seconds
  --include-delisted    markets: include delisted markets
  --details             dexs: also fetch limits and deposits when listing many DEXs
  --side <buy|sell>     order side
  --size <coins>        order size in coins
  --usd <notional>      order notional in USD (minimum 10)
  --price <px>          limit price; omitted places a market style IOC order
  --tif <Gtc|Ioc|Alo>   limit order time in force (default Gtc)
  --reduce-only         order can only reduce an existing position
  --slippage <fraction> market style order slippage (default 0.02)

Modes:
  --live                order: submit the order (needs HYPERLIQUID_PRIVATE_KEY)
  --testnet             Use Hyperliquid testnet
  --json                Print JSON
  -h, --help            Show this help`;

export interface CommonOptions {
  testnet: boolean;
  json: boolean;
}

export interface DexsOptions extends CommonOptions {
  sort: 'volume' | 'markets' | 'deposit' | 'name';
  limit?: number;
  details: boolean;
}

export interface MarketsOptions extends CommonOptions {
  dex?: string;
  all: boolean;
  sort: 'volume' | 'oi' | 'funding' | 'name';
  limit?: number;
  includeDelisted: boolean;
}

export interface ScanOptions extends CommonOptions {
  dex?: string;
  sort: ScanSort;
  limit?: number;
  includeDelisted: boolean;
  minVolume?: number;
  minOi?: number;
  minFundingApr?: number;
  search?: string;
  book: boolean;
  maxSpreadBps?: number;
  minDepthUsd?: number;
  depthBps: number;
  bookLimit?: number;
  out?: string;
  format?: ExportFormat;
}

export interface BookOptions extends CommonOptions {
  coin: string;
  depth: number;
  watch: boolean;
  duration?: number;
}

export interface StreamOptions extends CommonOptions {
  dex?: string;
  coin?: string;
  duration?: number;
  limit?: number;
}

export interface PositionsOptions extends CommonOptions {
  address?: string;
  dex?: string;
  all: boolean;
}

export interface OrderOptions extends CommonOptions {
  coin: string;
  side: Side;
  size?: string;
  usd?: string;
  price?: string;
  tif: Tif;
  reduceOnly: boolean;
  slippage: number;
  live: boolean;
}

export type ParsedArgs =
  | { command: 'help' }
  | { command: 'dexs'; options: DexsOptions }
  | { command: 'markets'; options: MarketsOptions }
  | { command: 'scan'; options: ScanOptions }
  | { command: 'book'; options: BookOptions }
  | { command: 'stream'; options: StreamOptions }
  | { command: 'positions'; options: PositionsOptions }
  | { command: 'order'; options: OrderOptions };

const BOOLEAN_FLAGS = new Set([
  'live', 'testnet', 'json', 'help', 'h', 'all', 'watch', 'include-delisted', 'details', 'reduce-only', 'book',
]);

const KNOWN = new Set([
  'dex', 'coin', 'address', 'sort', 'limit', 'depth', 'duration', 'side', 'size', 'usd', 'price', 'tif', 'slippage',
  'min-volume', 'min-oi', 'min-funding-apr', 'search', 'max-spread-bps', 'min-depth-usd', 'depth-bps', 'book-limit',
  'out', 'format',
]);

interface RawFlags {
  values: Map<string, string>;
  booleans: Set<string>;
}

function readFlags(argv: string[]): RawFlags {
  const values = new Map<string, string>();
  const booleans = new Set<string>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (!arg.startsWith('-')) {
      throw new Error('Unexpected argument "' + arg + '". Options start with --.');
    }
    let name = arg.replace(/^--?/, '');
    let inline: string | undefined;
    const eq = name.indexOf('=');
    if (eq >= 0) {
      inline = name.slice(eq + 1);
      name = name.slice(0, eq);
    }
    if (BOOLEAN_FLAGS.has(name)) {
      booleans.add(name === 'h' ? 'help' : name);
      continue;
    }
    if (!KNOWN.has(name)) {
      throw new Error('Unknown option --' + name + '. Run with --help to see the options.');
    }
    const value = inline ?? argv[i + 1];
    if (inline === undefined) {
      i += 1;
    }
    if (value === undefined || (value.startsWith('--') && !/^--?\d/.test(value))) {
      throw new Error('Option --' + name + ' needs a value');
    }
    values.set(name, value);
  }
  return { values, booleans };
}

function numberFlag(flags: RawFlags, name: string): number | undefined {
  const raw = flags.values.get(name);
  if (raw === undefined) {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error('--' + name + ' must be a number, received "' + raw + '"');
  }
  return value;
}

function positiveInt(flags: RawFlags, name: string): number | undefined {
  const value = numberFlag(flags, name);
  if (value === undefined) {
    return undefined;
  }
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('--' + name + ' must be a positive whole number');
  }
  return value;
}

function choice<T extends string>(flags: RawFlags, name: string, allowed: readonly T[], fallback: T): T {
  const raw = flags.values.get(name);
  if (raw === undefined) {
    return fallback;
  }
  const match = allowed.find((item) => item.toLowerCase() === raw.toLowerCase());
  if (!match) {
    throw new Error('--' + name + ' must be one of ' + allowed.join(', ') + ', received "' + raw + '"');
  }
  return match;
}

function common(flags: RawFlags): CommonOptions {
  return { testnet: flags.booleans.has('testnet'), json: flags.booleans.has('json') };
}

function nonNegative(flags: RawFlags, name: string): number | undefined {
  const value = numberFlag(flags, name);
  if (value !== undefined && value < 0) {
    throw new Error('--' + name + ' must be 0 or greater');
  }
  return value;
}

function duration(flags: RawFlags): number | undefined {
  const value = numberFlag(flags, 'duration');
  if (value !== undefined && value <= 0) {
    throw new Error('--duration must be a positive number of seconds');
  }
  return value;
}

export function parseCliArgs(argv: string[]): ParsedArgs {
  const [command, ...rest] = argv;
  if (command === undefined || command === 'help' || command === '--help' || command === '-h') {
    return { command: 'help' };
  }
  const flags = readFlags(rest);
  if (flags.booleans.has('help')) {
    return { command: 'help' };
  }
  const base = common(flags);

  switch (command) {
    case 'dexs': {
      const options: DexsOptions = {
        ...base,
        sort: choice(flags, 'sort', ['volume', 'markets', 'deposit', 'name'] as const, 'volume'),
        details: flags.booleans.has('details'),
      };
      const limit = positiveInt(flags, 'limit');
      if (limit !== undefined) options.limit = limit;
      return { command: 'dexs', options };
    }
    case 'markets': {
      const dex = flags.values.get('dex')?.trim();
      const all = flags.booleans.has('all');
      if (!dex && !all) {
        throw new Error('markets needs --dex <name> or --all. Run dexs to list the HIP-3 DEXs.');
      }
      if (dex && all) {
        throw new Error('Use either --dex <name> or --all, not both.');
      }
      const options: MarketsOptions = {
        ...base,
        all,
        sort: choice(flags, 'sort', ['volume', 'oi', 'funding', 'name'] as const, 'volume'),
        includeDelisted: flags.booleans.has('include-delisted'),
      };
      if (dex) options.dex = dex;
      const limit = positiveInt(flags, 'limit');
      if (limit !== undefined) options.limit = limit;
      return { command: 'markets', options };
    }
    case 'scan': {
      const options: ScanOptions = {
        ...base,
        sort: choice(flags, 'sort', SCAN_SORTS, 'volume'),
        includeDelisted: flags.booleans.has('include-delisted'),
        book: flags.booleans.has('book'),
        depthBps: numberFlag(flags, 'depth-bps') ?? DEFAULT_DEPTH_BAND_BPS,
      };
      if (!(options.depthBps > 0)) {
        throw new Error('--depth-bps must be greater than 0');
      }
      const dex = flags.values.get('dex')?.trim();
      if (dex) options.dex = dex;
      const limit = positiveInt(flags, 'limit');
      if (limit !== undefined) options.limit = limit;
      const minVolume = nonNegative(flags, 'min-volume');
      if (minVolume !== undefined) options.minVolume = minVolume;
      const minOi = nonNegative(flags, 'min-oi');
      if (minOi !== undefined) options.minOi = minOi;
      const minFundingApr = nonNegative(flags, 'min-funding-apr');
      if (minFundingApr !== undefined) options.minFundingApr = minFundingApr;
      const search = flags.values.get('search')?.trim();
      if (search) options.search = search;
      const maxSpread = nonNegative(flags, 'max-spread-bps');
      if (maxSpread !== undefined) options.maxSpreadBps = maxSpread;
      const minDepth = nonNegative(flags, 'min-depth-usd');
      if (minDepth !== undefined) options.minDepthUsd = minDepth;
      const bookLimit = positiveInt(flags, 'book-limit');
      if (bookLimit !== undefined) options.bookLimit = bookLimit;
      const out = flags.values.get('out')?.trim();
      if (out) options.out = out;
      const format = parseExportFormat(flags.values.get('format'));
      if (format !== undefined) {
        if (!out) {
          throw new Error('--format needs --out <file>');
        }
        options.format = format;
      }
      if ((options.sort === 'spread' || options.sort === 'depth') && !options.book && maxSpread === undefined && minDepth === undefined) {
        options.book = true;
      }
      return { command: 'scan', options };
    }
    case 'book': {
      const coin = flags.values.get('coin')?.trim();
      if (!coin) {
        throw new Error('book needs --coin <dex:COIN>, for example --coin xyz:TSLA');
      }
      const options: BookOptions = {
        ...base,
        coin,
        depth: positiveInt(flags, 'depth') ?? 10,
        watch: flags.booleans.has('watch'),
      };
      const d = duration(flags);
      if (d !== undefined) options.duration = d;
      return { command: 'book', options };
    }
    case 'stream': {
      const options: StreamOptions = { ...base };
      const dex = flags.values.get('dex')?.trim();
      const coin = flags.values.get('coin')?.trim();
      if (dex) options.dex = dex;
      if (coin) options.coin = coin;
      const d = duration(flags);
      if (d !== undefined) options.duration = d;
      const limit = positiveInt(flags, 'limit');
      if (limit !== undefined) options.limit = limit;
      return { command: 'stream', options };
    }
    case 'positions': {
      const options: PositionsOptions = { ...base, all: flags.booleans.has('all') };
      const address = flags.values.get('address')?.trim();
      const dex = flags.values.get('dex')?.trim();
      if (address) options.address = address;
      if (dex) options.dex = dex;
      if (dex && options.all) {
        throw new Error('Use either --dex <name> or --all, not both.');
      }
      return { command: 'positions', options };
    }
    case 'order': {
      const coin = flags.values.get('coin')?.trim();
      if (!coin) {
        throw new Error('order needs --coin <dex:COIN>, for example --coin xyz:TSLA');
      }
      if (!flags.values.has('side')) {
        throw new Error('order needs --side buy or --side sell');
      }
      const options: OrderOptions = {
        ...base,
        coin,
        side: choice(flags, 'side', ['buy', 'sell'] as const, 'buy'),
        tif: choice(flags, 'tif', ['Gtc', 'Ioc', 'Alo'] as const, 'Gtc'),
        reduceOnly: flags.booleans.has('reduce-only'),
        slippage: numberFlag(flags, 'slippage') ?? 0.02,
        live: flags.booleans.has('live'),
      };
      const size = flags.values.get('size');
      const usd = flags.values.get('usd');
      const price = flags.values.get('price');
      if (size !== undefined) options.size = size;
      if (usd !== undefined) options.usd = usd;
      if (price !== undefined) options.price = price;
      return { command: 'order', options };
    }
    default:
      throw new Error('Unknown command "' + command + '". Run with --help to see the commands.');
  }
}
