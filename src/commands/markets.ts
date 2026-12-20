import type { MarketsOptions } from '../args.js';
import { createRestClient, networkLabel } from '../client.js';
import { findDex, loadHip3Dexs, mapLimit, marketsOfDex, type Hip3Market } from '../hip3.js';
import { formatCompact, formatFunding, formatPx, padTable, printJson } from '../table.js';

function toJson(market: Hip3Market) {
  const ctx = market.context;
  return {
    market: market.name,
    dex: market.dex.name,
    assetId: market.assetId,
    markPx: ctx?.markPx ?? null,
    midPx: ctx?.midPx ?? null,
    oraclePx: ctx?.oraclePx ?? null,
    funding: ctx?.funding ?? null,
    openInterest: ctx?.openInterest ?? null,
    openInterestUsd: ctx ? Number(ctx.openInterest) * Number(ctx.markPx) : null,
    dayVolumeUsd: ctx ? Number(ctx.dayNtlVlm) : null,
    maxLeverage: market.asset.maxLeverage,
    szDecimals: market.asset.szDecimals,
    marginMode: market.asset.marginMode ?? 'cross',
    delisted: market.asset.isDelisted === true,
  };
}

export async function runMarkets(options: MarketsOptions): Promise<void> {
  const client = createRestClient(options.testnet);
  const dexs = await loadHip3Dexs(client);
  const selected = options.all ? dexs : [findDex(dexs, options.dex ?? '')];
  const loaded = await mapLimit(selected, 6, async (dex) => {
    const [meta, contexts] = await client.getPerpAssetContexts({ dex: dex.name });
    return marketsOfDex({ ...dex, meta }, contexts, options.includeDelisted);
  });
  const markets = loaded.flat();
  const volume = (m: Hip3Market) => Number(m.context?.dayNtlVlm ?? 0);
  const oiUsd = (m: Hip3Market) => Number(m.context?.openInterest ?? 0) * Number(m.context?.markPx ?? 0);
  markets.sort((a, b) => {
    switch (options.sort) {
      case 'oi':
        return oiUsd(b) - oiUsd(a);
      case 'funding':
        return Number(b.context?.funding ?? 0) - Number(a.context?.funding ?? 0);
      case 'name':
        return a.name.localeCompare(b.name);
      default:
        return volume(b) - volume(a) || oiUsd(b) - oiUsd(a);
    }
  });
  const shown = options.limit ? markets.slice(0, options.limit) : markets;

  if (options.json) {
    printJson({
      network: networkLabel(options.testnet),
      dex: options.all ? 'all' : selected[0]?.name,
      count: markets.length,
      markets: shown.map(toJson),
    });
    return;
  }
  const scope = options.all ? 'all HIP-3 DEXs' : 'HIP-3 DEX ' + (selected[0]?.name ?? '') + ' (' + (selected[0]?.fullName ?? '') + ')';
  console.log(
    markets.length + ' markets on ' + scope + ', Hyperliquid ' + networkLabel(options.testnet) +
      (shown.length < markets.length ? ' (showing ' + shown.length + ')' : ''),
  );
  const table = [['Market', 'Asset id', 'Mark', 'Mid', 'Funding/h', 'Open interest', 'OI (USD)', 'Day volume', 'Max lev', 'Sz dec']];
  for (const m of shown) {
    const ctx = m.context;
    table.push([
      m.name + (m.asset.isDelisted ? ' (delisted)' : ''),
      String(m.assetId),
      formatPx(ctx?.markPx),
      formatPx(ctx?.midPx),
      formatFunding(ctx?.funding),
      ctx ? formatCompact(Number(ctx.openInterest)) : '-',
      formatCompact(oiUsd(m)),
      ctx ? formatCompact(Number(ctx.dayNtlVlm)) : '-',
      m.asset.maxLeverage + 'x',
      String(m.asset.szDecimals),
    ]);
  }
  console.log(padTable(table, [1, 2, 3, 4, 5, 6, 7, 8, 9]));
}
