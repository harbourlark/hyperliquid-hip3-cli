import type { ExchangeResponse, OrderResponseData, OrderWireInput } from '@siebly/hyperliquid-api';
import {
  compareDecimal,
  decimalToString,
  divideDecimal,
  multiplyDecimal,
  parseDecimal,
} from './decimal.js';
import type { Hip3Market } from './hip3.js';
import { formatPrice, formatSize } from './precision.js';

export const MIN_ORDER_NOTIONAL_USD = 10;

export type Side = 'buy' | 'sell';
export type Tif = 'Gtc' | 'Ioc' | 'Alo';

export interface OrderRequest {
  side: Side;
  /** Size in coins. Mutually exclusive with usd. */
  size?: string;
  /** Notional in USD, converted to size at the order price. */
  usd?: string;
  /** Limit price. Omitted means a market style IOC order around the reference price. */
  price?: string;
  tif: Tif;
  reduceOnly: boolean;
  slippage: number;
}

export interface PreparedOrder {
  market: string;
  assetId: number;
  side: Side;
  price: string;
  size: string;
  notionalUsd: string;
  orderType: 'limit' | 'market';
  payload: { orders: OrderWireInput[]; grouping: 'na' };
}

function positiveDecimal(value: string, label: string) {
  let parsed;
  try {
    parsed = parseDecimal(value);
  } catch {
    throw new Error(label + ' must be a number, received "' + value + '"');
  }
  if (parsed.units <= 0n) {
    throw new Error(label + ' must be greater than zero, received "' + value + '"');
  }
  return parsed;
}

/** Builds and validates the exact order payload for a HIP-3 market. */
export function prepareOrder(market: Hip3Market, request: OrderRequest, referencePrice: string | undefined): PreparedOrder {
  if (market.asset.isDelisted) {
    throw new Error(market.name + ' is delisted on ' + market.dex.name + ', so new orders are not accepted.');
  }
  if ((request.size === undefined) === (request.usd === undefined)) {
    throw new Error('Pass exactly one of --size <coins> or --usd <notional>.');
  }
  if (!Number.isFinite(request.slippage) || request.slippage < 0 || request.slippage >= 0.5) {
    throw new Error('--slippage must be a fraction from 0 to below 0.5, for example 0.02');
  }
  const szDecimals = market.asset.szDecimals;
  const isMarket = request.price === undefined;
  let priceText: string;
  if (isMarket) {
    if (!referencePrice) {
      throw new Error('No reference price is available for ' + market.name + '. Pass --price to place a limit order.');
    }
    const ref = positiveDecimal(referencePrice, 'Reference price');
    const factor = request.side === 'buy' ? 1 + request.slippage : 1 - request.slippage;
    const slipped = multiplyDecimal(ref, parseDecimal(factor.toFixed(6)));
    priceText = formatPrice(slipped, szDecimals, request.side === 'buy' ? 'down' : 'up');
  } else {
    priceText = formatPrice(positiveDecimal(request.price ?? '', '--price'), szDecimals, 'nearest');
  }
  const price = parseDecimal(priceText);

  let sizeText: string;
  if (request.size !== undefined) {
    sizeText = formatSize(positiveDecimal(request.size, '--size'), szDecimals, 'down');
  } else {
    const usd = positiveDecimal(request.usd ?? '', '--usd');
    sizeText = formatSize(divideDecimal(usd, price, szDecimals + 6), szDecimals, 'down');
  }
  const notional = multiplyDecimal(price, parseDecimal(sizeText));
  if (!request.reduceOnly && compareDecimal(notional, parseDecimal(MIN_ORDER_NOTIONAL_USD)) < 0) {
    throw new Error(
      'Order notional ' + decimalToString(notional) + ' USD is below the 10 USD minimum. Increase --size or --usd.',
    );
  }

  const wire: OrderWireInput = {
    a: market.assetId,
    b: request.side === 'buy',
    p: priceText,
    s: sizeText,
    r: request.reduceOnly,
    t: { limit: { tif: isMarket ? 'Ioc' : request.tif } },
  };
  return {
    market: market.name,
    assetId: market.assetId,
    side: request.side,
    price: priceText,
    size: sizeText,
    notionalUsd: decimalToString(notional),
    orderType: isMarket ? 'market' : 'limit',
    payload: { orders: [wire], grouping: 'na' },
  };
}

export function describeOrderResponse(response: ExchangeResponse<OrderResponseData>): string[] {
  if (response.status === 'err') {
    return ['rejected: ' + response.response];
  }
  return response.response.data.statuses.map((entry) => {
    if (typeof entry === 'string') {
      return entry;
    }
    if ('error' in entry) {
      return 'rejected: ' + entry.error;
    }
    if ('resting' in entry) {
      return 'resting (oid ' + entry.resting.oid + ')';
    }
    if ('filled' in entry) {
      return 'filled ' + entry.filled.totalSz + ' at ' + entry.filled.avgPx + ' (oid ' + entry.filled.oid + ')';
    }
    return JSON.stringify(entry);
  });
}
