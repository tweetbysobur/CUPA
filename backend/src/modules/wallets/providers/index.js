// The configured provider adapters, shared by the API and the worker so both
// read wallet data the same way. Each capability is served by the first
// adapter covering it; CoinGecko, Alchemy and GoPlus stay independent.
import { createAlchemyAdapter } from './alchemy.js';
import { createCoinGeckoAdapter } from './coingecko.js';
import { createGoPlusAdapter } from './goplus.js';

export function createProviderAdapters(config) {
  return [
    ...(config.coingecko ? [createCoinGeckoAdapter(config.coingecko)] : []),
    ...(config.alchemy ? [createAlchemyAdapter(config.alchemy)] : []),
    createGoPlusAdapter(config.goplus ?? {}),
  ];
}
