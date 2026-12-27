# hyperliquid-hip3-cli

![Hyperliquid HIP-3 CLI terminal demo](https://raw.githubusercontent.com/harbourlark/hyperliquid-hip3-cli/main/assets/demo.gif)

A TypeScript command line tool for Hyperliquid HIP-3 builder-deployed perpetual DEXs, built on the Siebly Hyperliquid SDK [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api), the leading community maintained open-source SDK for Hyperliquid.

HIP-3 lets builders deploy their own perpetual DEXs on Hyperliquid. Their markets use `dex:COIN` names such as `xyz:TSLA`, and orders use asset ids from 100000 upwards. This tool lists those DEXs and markets, scans markets and funding across every HIP-3 DEX with live order book liquidity, inspects order books, streams live prices over WebSocket, shows a wallet's HIP-3 positions, and prepares HIP-3 orders.

## Setup

From npm, with Node.js 20 or newer:

```bash
# Run without installing
npx --yes hyperliquid-hip3-cli --help

# Or install globally, which adds the hl-hip3 command
npm install -g hyperliquid-hip3-cli
hl-hip3 --help
```

Or from a clone of this repository:

```bash
git clone https://github.com/harbourlark/hyperliquid-hip3-cli.git
cd hyperliquid-hip3-cli
npm install
npm run build
node dist/cli.js dexs
```

Requires Node.js 20 or newer. Public market data and positions need no keys. Orders are dry runs by default.

## Commands

```bash
# List HIP-3 DEXs with deployers, market counts, volume, open interest caps and net deposits
node dist/cli.js dexs
node dist/cli.js dexs --testnet --details --sort deposit --limit 10

# List markets on one HIP-3 DEX, or across every HIP-3 DEX
node dist/cli.js markets --dex xyz
node dist/cli.js markets --all --json

# Scan markets and funding across every HIP-3 DEX, with filters, live L2 liquidity and exports
node dist/cli.js scan --limit 10
node dist/cli.js scan --sort funding --min-volume 1000000 --limit 10
node dist/cli.js scan --book --limit 10
node dist/cli.js scan --min-volume 5000000 --book --out hip3-scan.csv

# Order book snapshot, or live updates from the l2Book WebSocket feed
node dist/cli.js book --coin xyz:TSLA
node dist/cli.js book --coin xyz:TSLA --watch --duration 30

# Stream live best bid and offer plus trades, DEX mids, or mids across every HIP-3 DEX
node dist/cli.js stream --coin xyz:TSLA
node dist/cli.js stream --dex xyz
node dist/cli.js stream

# A wallet's HIP-3 positions and margin
node dist/cli.js positions --address 0x... --dex xyz
node dist/cli.js positions --address 0x...

# Prepare an order (dry run). Prints the resolved asset id, rounded price and size, and the order payload
node dist/cli.js order --coin xyz:TSLA --side buy --usd 100 --price 380
```

Add `--testnet` to use Hyperliquid testnet and `--json` for machine readable output.

## Cross-DEX scanner

The `scan` command uses the SDK's native HIP-3 support (`getPerpDexs`, `getAllPerpMetadata` and `getPerpAssetContexts` with a `dex` parameter) to gather every market on every HIP-3 builder-deployed DEX into one table. Each row shows the mark price, 24 hour change, hourly funding, annualised funding APR (hourly funding times 24 times 365), open interest in USD and 24 hour volume, followed by a per-DEX summary of matched markets.

```bash
# Rank every HIP-3 market by 24 hour volume
node dist/cli.js scan --limit 10

# Rank by open interest, absolute funding APR, absolute 24 hour change or name
node dist/cli.js scan --sort oi --limit 10
node dist/cli.js scan --sort funding --min-volume 1000000 --limit 10

# Filter by volume, open interest, funding APR, search term or a single DEX
node dist/cli.js scan --min-oi 50000000 --min-funding-apr 10 --sort funding
node dist/cli.js scan --search nvda
node dist/cli.js scan --dex io --sort change
```

Example output of `node dist/cli.js scan --limit 10` on Hyperliquid mainnet:

```text
HIP-3 scan across all 10 HIP-3 DEXs on Hyperliquid mainnet: 201 markets, 201 matched (showing 10)
By DEX: xyz 140 (2.88B volume, 4.52B OI), io 26 (60.64M volume, 74.72M OI), para 34 (5.67M volume, 10.15M OI), mkts 1 (25.6K volume, 171.6K OI)
Market      Asset id     Mark  24h chg  Funding/h  Funding APR  OI (USD)  Day volume
xyz:ANT       110138   145.13   -4.41%   -0.0032%      -28.02%   682.34M     716.25M
xyz:XYZ100    110000   27,557   -1.58%   -0.0020%      -17.40%   721.29M     391.79M
xyz:SP500     110052  7,317.3   -0.20%   -0.0015%      -12.79%   485.41M     279.65M
xyz:NVDA      110002   135.31   -6.84%   +0.0008%       +6.98%   352.29M     192.77M
xyz:SOXL      110107   38.952  -14.98%   +0.0031%      +27.05%   100.64M     154.27M
xyz:SKHX      110022   877.67   -6.42%   +0.0094%      +82.03%   163.56M     105.84M
xyz:MU        110015   771.63   -5.59%   +0.0013%      +11.59%    91.99M      87.39M
xyz:GOOGL     110012   288.08   -1.62%   +0.0006%       +5.47%   246.70M      77.97M
xyz:SPCX      110076   152.64   -2.02%   +0.0006%       +5.47%   140.17M      64.54M
xyz:CL        110029    82.51   +2.58%   +0.0006%       +5.47%   105.95M      60.78M
```

Example output of `node dist/cli.js scan --sort funding --min-volume 1000000 --limit 10`, which ranks the largest absolute funding rates first:

```text
HIP-3 scan across all 10 HIP-3 DEXs on Hyperliquid mainnet: 201 markets, 95 matched (showing 10)
By DEX: xyz 83 (2.87B volume, 4.48B OI), io 10 (54.53M volume, 63.37M OI), para 2 (3.40M volume, 1.60M OI)
Market        Asset id     Mark  24h chg  Funding/h  Funding APR  OI (USD)  Day volume
xyz:SOFTBANK    110043   26.749   -6.06%   -0.0294%     -257.51%     2.35M       1.81M
xyz:KIOXIA      110046   56.165   -3.10%   +0.0195%     +171.23%     9.17M       9.06M
xyz:SMSN        110034   132.62   -4.83%   -0.0167%     -146.12%    47.26M      49.33M
xyz:HYUNDAI     110045   234.52   -0.56%   +0.0152%     +132.84%     1.14M       5.13M
xyz:PURRDAT     110060   8.1009   -1.36%   +0.0146%     +128.09%    16.65M       5.73M
xyz:HIMS        110051   13.197   -2.51%   +0.0108%      +94.63%     1.42M       3.01M
xyz:SKHX        110022   877.67   -6.42%   +0.0094%      +82.03%   163.56M     105.84M
xyz:PLATINUM    110035  1,316.3   -1.06%   +0.0091%      +79.93%     1.71M       1.49M
xyz:CRWD        110111   251.67   -4.31%   -0.0084%      -73.77%     1.23M       1.55M
xyz:CBRS        110066   134.47   -6.06%   -0.0071%      -62.57%    27.30M       6.47M
```

`--min-funding-apr` compares the absolute annualised APR, so markets with strongly negative funding are kept as well.

### Live order book liquidity

Add `--book` to enrich the scan with live L2 order books from `RestClient.getOrderBook()`. For each market the table adds the bid-ask spread in basis points, top-of-book depth in USD (best bid plus best ask), depth within 50 bps of the book mid (change the band with `--depth-bps`), and book imbalance from -1 (all asks) to +1 (all bids). A `*` after the band depth means the 20 levels returned by the API end inside the band, so the depth may be understated.

`--max-spread-bps` and `--min-depth-usd` keep only markets whose book meets those limits, and `--sort spread` or `--sort depth` ranks by the tightest spread or the deepest band. Books are fetched with bounded concurrency, and `--book-limit` caps how many books are requested.

```bash
node dist/cli.js scan --book --limit 10
node dist/cli.js scan --min-volume 1000000 --book --max-spread-bps 1 --min-depth-usd 250000 --sort spread --limit 12
```

Example output of `node dist/cli.js scan --book --limit 10`:

```text
HIP-3 scan across all 10 HIP-3 DEXs on Hyperliquid mainnet: 201 markets, 201 matched
L2 books checked: 10, depth band 50 bps
By DEX: xyz 140 (2.88B volume, 4.52B OI), io 26 (60.64M volume, 74.72M OI), para 34 (5.67M volume, 10.15M OI), mkts 1 (25.6K volume, 171.6K OI)
Market      Asset id     Mark  24h chg  Funding/h  Funding APR  OI (USD)  Day volume  Spread bps  Top depth  Depth 50bps  Imbalance
xyz:ANT       110138   145.11   -4.42%   -0.0032%      -28.02%   682.47M     716.39M        0.69      96.6K       3.06M*      -0.12
xyz:XYZ100    110000   27,558   -1.58%   -0.0020%      -17.40%   721.32M     391.79M        0.36     160.3K      12.17M*      -0.04
xyz:SP500     110052  7,317.3   -0.20%   -0.0015%      -12.79%   485.41M     279.65M        0.14      45.6K       5.92M*      +0.18
xyz:NVDA      110002   135.34   -6.82%   +0.0008%       +6.98%   352.37M     192.77M        0.74      18.8K       4.34M*      -0.24
xyz:SOXL      110107   38.959  -14.97%   +0.0031%      +27.05%   100.66M     154.27M        0.26      20.1K      450.1K*      -0.03
xyz:SKHX      110022   877.69   -6.42%   +0.0094%      +82.03%   163.57M     105.84M        0.11      27.0K      312.9K*      +0.29
xyz:MU        110015   771.66   -5.58%   +0.0013%      +11.59%    91.99M      87.39M        0.65       5.0K      382.4K*      +0.15
xyz:GOOGL     110012   288.05   -1.63%   +0.0006%       +5.47%   246.68M      77.97M        0.69       4.3K      884.7K*      -0.16
xyz:SPCX      110076   152.64   -2.02%   +0.0006%       +5.47%   140.17M      64.54M        0.66      51.4K       3.59M*      -0.00
xyz:CL        110029   82.496   +2.56%   +0.0006%       +5.47%   105.93M      60.78M        0.12       1.2K      839.5K*      -0.07
* the 20 returned levels end inside the depth band, so depth may be understated
```

Example output of `node dist/cli.js scan --min-volume 1000000 --book --max-spread-bps 1 --min-depth-usd 250000 --sort spread --limit 12`:

```text
HIP-3 scan across all 10 HIP-3 DEXs on Hyperliquid mainnet: 201 markets, 25 matched (showing 12)
L2 books checked: 95, depth band 50 bps
By DEX: xyz 25 (2.34B volume, 3.71B OI)
Market      Asset id     Mark  24h chg  Funding/h  Funding APR  OI (USD)  Day volume  Spread bps  Top depth  Depth 50bps  Imbalance
xyz:SP500     110052  7,317.3   -0.20%   -0.0015%      -12.70%   485.41M     279.65M        0.14      45.6K       4.73M*      -0.02
xyz:SILVER    110026   41.186   -3.82%   +0.0008%       +7.19%   102.61M      41.96M        0.24      44.8K       2.50M*      -0.13
xyz:DRAM      110065   40.176   -5.69%   +0.0010%       +8.65%    60.75M      28.10M        0.25     184.83      613.6K*      -0.27
xyz:GOLD      110003  3,589.1   -1.69%   +0.0012%      +10.24%   221.13M      43.18M        0.28      63.8K       3.86M*      -0.19
xyz:NATGAS    110031   3.2232   +4.29%   -0.0001%       -0.89%    13.44M      11.29M        0.31       3.8K      348.3K*      -0.23
xyz:GOOGL     110012   288.06   -1.63%   +0.0006%       +5.47%   246.68M      77.97M        0.35       5.1K      854.8K*      -0.15
xyz:XYZ100    110000   27,558   -1.58%   -0.0020%      -17.30%   721.32M     391.79M        0.36      61.5K      12.18M*      +0.04
xyz:CL        110029   82.507   +2.57%   +0.0006%       +5.47%   105.95M      60.78M        0.36      11.3K       1.04M*      -0.28
xyz:META      110008   726.75   +0.08%   -0.0020%      -17.83%    36.56M      20.22M        0.41      19.2K      378.7K*      -0.00
xyz:SNDK      110016   87.566   -6.42%   +0.0006%       +5.47%    37.58M      50.93M        0.46       3.0K      303.3K*      +0.35
xyz:SOXL      110107   38.965  -14.96%   +0.0032%      +27.97%   100.67M     154.27M        0.51      17.0K      575.0K*      -0.13
xyz:AAPL      110009   343.87   +2.16%   -0.0001%       -0.56%    69.68M      22.09M        0.58       1.0K      633.4K*      +0.13
* the 20 returned levels end inside the depth band, so depth may be understated
```

### Exports

`--out <file>` writes the rows shown on screen to a file. The format is CSV, JSON or JSONL, chosen with `--format` or from the file extension (`.csv`, `.json`, otherwise JSONL). CSV output follows RFC 4180, JSONL writes one market per line, and JSON writes a document with the network, generation time, scope and markets.

```bash
node dist/cli.js scan --min-volume 5000000 --book --out hip3-scan.csv
node dist/cli.js scan --dex io --out io-scan.jsonl
node dist/cli.js scan --search nvda --out nvda.json --format json
```

Example output of `node dist/cli.js scan --min-volume 5000000 --book --out hip3-scan.csv` ends with:

```text
Wrote 52 rows to hip3-scan.csv (csv)
```

The first rows of `hip3-scan.csv`:

```csv
market,dex,assetId,markPx,midPx,oraclePx,prevDayPx,changePct,fundingHourly,fundingAprPct,openInterest,openInterestUsd,dayVolumeUsd,maxLeverage,delisted,bestBidPx,bestAskPx,spreadBps,topDepthUsd,bidDepthUsd,askDepthUsd,depthUsd,imbalance,depthBandBps,bandTruncated
xyz:ANT,xyz,110138,144.98,144.955,145.09,151.82,-4.5053,-0.0000331599,-29.0481,4702861.32,681820834.17,716619961.58,10,false,144.96,144.97,0.6898,55496.2,2025391.93,1714113.84,3739505.77,0.0832,50,true
xyz:XYZ100,xyz,110000,27558,27556.5,27575,27999,-1.5751,-0.0000196756,-17.2358,26174.5058,721317030.84,391791283.57,30,false,27558,27559,0.3629,121266.52,5843397.04,7943922.27,13787319.31,-0.1524,50,true
```

The first line of `io-scan.jsonl`:

```json
{"market":"io:NVDA","dex":"io","assetId":200014,"markPx":135.32,"midPx":135.38,"oraclePx":135.32,"prevDayPx":145.27,"changePct":-6.8493,"fundingHourly":0.00000625,"fundingAprPct":5.475,"openInterest":58341.898,"openInterestUsd":7894825.64,"dayVolumeUsd":18088901.09,"maxLeverage":25,"delisted":false}
```

## Orders

The `order` command resolves the `dex:COIN` asset id, rounds the price to Hyperliquid precision (5 significant figures and at most 6 minus szDecimals decimals), rounds the size down to szDecimals, and checks the 10 USD minimum order value. It prints the exact payload for `submitOrder`. Nothing is sent unless you add `--live` and set `HYPERLIQUID_PRIVATE_KEY` to a dedicated Hyperliquid API wallet key.

## WebSocket

Live feeds use the SDK `WebsocketClient` with a 10 second connection timeout: `l2Book` for `book --watch`, `bbo` and `trades` for `stream --coin`, `allMids` for `stream --dex`, and `allDexsAssetCtxs` for `stream` across every HIP-3 DEX.

## Links

- [Hyperliquid TypeScript SDK docs](https://docs.siebly.com/hyperliquid/)
- [Siebly](https://siebly.io)
- [Siebly SDKs](https://siebly.com)

## Licence

MIT
