import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { RestClient, WebsocketClient } from '@siebly/hyperliquid-api';

export function loadDotEnv(): void {
  if (existsSync('.env')) {
    try {
      loadEnvFile('.env');
    } catch {
      // Explicit environment variables still apply when .env cannot be read.
    }
  }
}

export function createRestClient(testnet: boolean, privateKey?: string): RestClient {
  return new RestClient({ testnet, ...(privateKey ? { privateKey } : {}) });
}

const quietLogger = {
  trace: () => undefined,
  debug: () => undefined,
  info: () => undefined,
  warning: () => undefined,
  error: (...params: unknown[]) => {
    console.error(...params);
  },
};

/** WebSocket client with a 10 second connection timeout for reliable connections on slower links. */
export function createWebsocketClient(testnet: boolean): WebsocketClient {
  return new WebsocketClient({ testnet, connectionTimeout: 10_000 }, quietLogger);
}

export function requirePrivateKey(): string {
  const key = process.env.HYPERLIQUID_PRIVATE_KEY?.trim();
  if (!key) {
    throw new Error(
      'HYPERLIQUID_PRIVATE_KEY is required with --live. Use a dedicated Hyperliquid API Wallet (Agent Wallet), never your main wallet.',
    );
  }
  if (!/^(0x)?[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error('HYPERLIQUID_PRIVATE_KEY must be a 32 byte hex private key');
  }
  return key;
}

export function normaliseAddress(value: string | undefined, label = 'Address'): string {
  const address = value?.trim();
  if (!address) {
    throw new Error(label + ' is required. Pass --address 0x... or set HYPERLIQUID_ACCOUNT_ADDRESS.');
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    throw new Error(label + ' must be a 42 character hex address starting with 0x');
  }
  return address.toLowerCase();
}

export function networkLabel(testnet: boolean): string {
  return testnet ? 'testnet' : 'mainnet';
}
