import type { OrderOptions } from '../args.js';
import { createRestClient, networkLabel, requirePrivateKey } from '../client.js';
import { resolveHip3Market } from '../hip3.js';
import { describeOrderResponse, prepareOrder } from '../orders.js';
import { formatPx, printJson } from '../table.js';

export async function runOrder(options: OrderOptions): Promise<void> {
  const privateKey = options.live ? requirePrivateKey() : undefined;
  const client = createRestClient(options.testnet, privateKey);
  const market = await resolveHip3Market(client, options.coin);
  const ctx = market.context;
  const reference = ctx?.midPx ?? ctx?.markPx ?? undefined;
  const prepared = prepareOrder(
    market,
    {
      side: options.side,
      ...(options.size !== undefined ? { size: options.size } : {}),
      ...(options.usd !== undefined ? { usd: options.usd } : {}),
      ...(options.price !== undefined ? { price: options.price } : {}),
      tif: options.tif,
      reduceOnly: options.reduceOnly,
      slippage: options.slippage,
    },
    reference,
  );
  const network = networkLabel(options.testnet);

  if (!options.live) {
    if (options.json) {
      printJson({ mode: 'dry-run', network, ...prepared, markPx: ctx?.markPx ?? null, midPx: ctx?.midPx ?? null });
      return;
    }
    console.log('Dry run on Hyperliquid ' + network + ': nothing was submitted. Add --live to place this order.');
    console.log(
      'Market ' + prepared.market + ' on HIP-3 DEX ' + market.dex.name + ' (DEX index ' + market.dex.dexIndex +
        ', index in DEX ' + market.assetIndex + '), asset id ' + prepared.assetId,
    );
    console.log(
      'Mark ' + formatPx(ctx?.markPx) + ', mid ' + formatPx(ctx?.midPx) + ', szDecimals ' + market.asset.szDecimals +
        ', max leverage ' + market.asset.maxLeverage + 'x',
    );
    console.log(
      prepared.side + ' ' + prepared.size + ' ' + prepared.market + ' at ' + prepared.price + ' (' + prepared.orderType +
        '), notional ' + Number(prepared.notionalUsd).toFixed(2) + ' USD',
    );
    console.log('Order payload:');
    console.log(JSON.stringify(prepared.payload, null, 2));
    return;
  }

  const response = await client.submitOrder(prepared.payload);
  const outcomes = describeOrderResponse(response);
  if (options.json) {
    printJson({ mode: 'live', network, ...prepared, outcomes, response });
    return;
  }
  console.log(
    'Submitted ' + prepared.side + ' ' + prepared.size + ' ' + prepared.market + ' at ' + prepared.price +
      ' on Hyperliquid ' + network + ':',
  );
  for (const outcome of outcomes) {
    console.log('  ' + outcome);
  }
}
