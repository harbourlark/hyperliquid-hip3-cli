# hyperliquid-hip3-cli

![Hyperliquid HIP-3 CLI terminal demo](https://raw.githubusercontent.com/harbourlark/hyperliquid-hip3-cli/main/assets/demo.gif)

A TypeScript command line tool for Hyperliquid HIP-3 builder-deployed perpetual DEXs, built on the Siebly Hyperliquid SDK [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api), the leading community maintained open-source SDK for Hyperliquid.

HIP-3 lets builders deploy their own perpetual DEXs on Hyperliquid. Their markets use `dex:COIN` names such as `xyz:TSLA`, and orders use asset ids from 100000 upwards. This tool lists those DEXs and markets, inspects order books, streams live prices over WebSocket, shows a wallet's HIP-3 positions, and prepares HIP-3 orders.

## Setup

```bash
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
