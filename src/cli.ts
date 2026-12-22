#!/usr/bin/env node
import { USAGE, parseCliArgs } from './args.js';
import { loadDotEnv } from './client.js';
import { runBook } from './commands/book.js';
import { runDexs } from './commands/dexs.js';
import { runMarkets } from './commands/markets.js';
import { runOrder } from './commands/order.js';
import { runPositions } from './commands/positions.js';
import { runScan } from './commands/scan.js';
import { runStream } from './commands/stream.js';

async function main(): Promise<void> {
  loadDotEnv();
  const parsed = parseCliArgs(process.argv.slice(2));
  switch (parsed.command) {
    case 'help':
      console.log(USAGE);
      return;
    case 'dexs':
      await runDexs(parsed.options);
      return;
    case 'markets':
      await runMarkets(parsed.options);
      return;
    case 'scan':
      await runScan(parsed.options);
      return;
    case 'book':
      await runBook(parsed.options);
      return;
    case 'stream':
      await runStream(parsed.options);
      return;
    case 'positions':
      await runPositions(parsed.options);
      return;
    case 'order':
      await runOrder(parsed.options);
      return;
  }
}

main()
  .catch((error: unknown) => {
    console.error('Error: ' + (error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  })
  .finally(() => {
    // Close any open WebSocket handles once a timed stream finishes.
    setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref();
  });
