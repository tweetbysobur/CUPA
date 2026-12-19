// CoinGecko on-chain adapter (Pro API). Serves balances, holdings, USD valuation,
// token transfers and DEX trades for the CUPA networks (Monad: balances and market data only). Validated live on
// 7 December 2026 (API_INTEGRATION.md 5.1).
//
// Boundaries:
// - The API key lives in this closure and is sent only in the
//   x-cg-pro-api-key header. It is never put in a URL, an error or a result.
// - balance_raw and decimals are the source of truth for amounts. USD figures
//   are kept separately and are unavailable when CoinGecko gives none.
// - Token transfers cover tokens only. CoinGecko does not return native coin
//   transfers, so activity is always reported as incomplete.
// - Trade anomaly flags are external evidence, never a CUPA finding or score.
// - Every failure is a ProviderError with a fixed safe message.
import { ProviderError } from './provider-error.js';

export const COINGECKO_PROVIDER_ID = 'coingecko';
export const COINGECKO_BASE_URL = 'https://pro-api.coingecko.com/api/v3';

// CUPA network id -> CoinGecko network id. chainId and ecosystem are checked
// against the network row so a mismatched network is never queried.
export const COINGECKO_NETWORKS = Object.freeze({
  ethereum: Object.freeze({ cg: 'eth', platform: 'ethereum', ecosystem: 'evm', chainId: 1, symbol: 'ETH', decimals: 18 }),
  base: Object.freeze({ cg: 'base', platform: 'base', ecosystem: 'evm', chainId: 8453, symbol: 'ETH', decimals: 18 }),
  'bnb-smart-chain': Object.freeze({ cg: 'bsc', platform: 'binance-smart-chain', ecosystem: 'evm', chainId: 56, symbol: 'BNB', decimals: 18 }),
  arbitrum: Object.freeze({ cg: 'arbitrum', platform: 'arbitrum-one', ecosystem: 'evm', chainId: 42161, symbol: 'ETH', decimals: 18 }),
  polygon: Object.freeze({ cg: 'polygon_pos', platform: 'polygon-pos', ecosystem: 'evm', chainId: 137, symbol: 'POL', decimals: 18 }),
  'solana-mainnet': Object.freeze({ cg: 'solana', platform: 'solana', ecosystem: 'solana', chainId: null, symbol: 'SOL', decimals: 9 }),
  // Monad added 19 December 2026 from CoinGecko's docs: the wallet balances endpoint lists
  // `monad`, the token transfers endpoint does not, and the trades endpoint names no networks.
  // So only balances and token market data are claimed. No coin platform id for Monad is
  // documented, so market data goes straight to the on-chain token endpoint (platform null).
  // Not yet confirmed with a live call.
  monad: Object.freeze({
    cg: 'monad', platform: null, ecosystem: 'evm', chainId: 143, symbol: 'MON', decimals: 18,
    capabilities: Object.freeze(['native_balance', 'token_balances', 'token_market']),
  }),
});

export const COINGECKO_CAPABILITIES = Object.freeze(['native_balance', 'token_balances', 'activity', 'dex_trades', 'token_market']);
// What CoinGecko serves on one network. A network lists its own when it covers less.
export const coingeckoCapabilities = (id) => [...(COINGECKO_NETWORKS[id]?.capabilities ?? COINGECKO_CAPABILITIES)];

// Token market data cache. One entry per network and token. Keeps repeat lookups off the provider.
const MARKET_TTL_MS = 60_000;
const MARKET_CACHE_MAX = 500;
// Token logos. Image addresses only, never market or security evidence.
// Natives use CoinGecko's own coin for the network's gas token.
export const NATIVE_COIN_IDS = Object.freeze({
  ethereum: 'ethereum',
  base: 'ethereum',
  arbitrum: 'ethereum',
  'bnb-smart-chain': 'binancecoin',
  polygon: 'polygon-ecosystem-token',
  'solana-mainnet': 'solana',
  monad: 'monad',
});
// Only CoinGecko's own image hosts are accepted, so a response can never point the app elsewhere.
const LOGO_HOSTS = new Set(['assets.coingecko.com', 'coin-images.coingecko.com', 'assets.geckoterminal.com']);
const LOGO_TTL_MS = 24 * 60 * 60 * 1000;
const LOGO_MISS_TTL_MS = 6 * 60 * 60 * 1000; // a token with no logo is asked about again sooner
const LOGO_CACHE_MAX = 5000;
const MARKETS_BATCH = 250; // documented per_page maximum
const ONCHAIN_BATCH = 30; // documented address limit for tokens/multi
const COIN_ID_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;

// A usable logo address, or null. CoinGecko's placeholder image counts as no logo.
export function logoUrlOrNull(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return null;
  let u;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !LOGO_HOSTS.has(u.hostname)) return null;
  if (/(^|\/)missing[_-]?(small|large|thumb)?\.png$/i.test(u.pathname)) return null;
  return u.toString();
}

const COIN_PARAMS = { localization: 'false', tickers: 'false', community_data: 'false', developer_data: 'false', sparkline: 'false' };

const BALANCE_PAGE_SIZE = 100; // documented maximum
const HISTORY_PAGE_SIZE = 100; // documented maximum is 300; 100 keeps responses small
export const MAX_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // documented and verified limit
export const DEFAULT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // CoinGecko's own default
const DEFAULT_COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_MS = 300_000;
const RETRY_DELAY_MS = 500;

const RAW_AMOUNT_RE = /^\d{1,78}$/;
const DECIMAL_RE = /^-?\d{1,78}(\.\d{1,78})?([eE][+-]?\d{1,3})?$/;
const CURSOR_RE = /^[A-Za-z0-9._~+/=-]{1,2048}$/;

const fail = (type, message) => new ProviderError(type, message);

function decimalOrNull(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && DECIMAL_RE.test(value)) return value;
  return null;
}

const textOrNull = (value) => (typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : null);

function isoOrNull(value) {
  if (typeof value !== 'string') return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

function blockNumber(value) {
  if (Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^\d{1,20}$/.test(value)) return value;
  return null;
}

const stripZeros = (raw) => raw.replace(/^0+(?=\d)/, '');

// CoinGecko sends decimals: null for tokens it cannot identify. The raw amount
// is still exact, so the row is kept with decimals null (amount not scalable).
// Anything else that is not an integer from 0 to 255 is malformed.
const UNKNOWN = Symbol('unknown');
function decimalsOf(value) {
  if (value === null) return UNKNOWN;
  return Number.isInteger(value) && value >= 0 && value <= 255 ? value : undefined;
}

function sameAddress(a, b, ecosystem) {
  if (typeof a !== 'string') return false;
  return ecosystem === 'evm' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

export function parseRetryAfter(header, nowMs) {
  if (!header) return DEFAULT_COOLDOWN_MS;
  const seconds = Number(header);
  let ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) ms = DEFAULT_COOLDOWN_MS;
  return Math.min(Math.max(ms, 1000), MAX_COOLDOWN_MS);
}

// One balance row. Returns null for a malformed row, which makes the result incomplete.
export function normaliseBalance(row) {
  if (!row || typeof row !== 'object') return null;
  if (typeof row.balance_raw !== 'string' || !RAW_AMOUNT_RE.test(row.balance_raw)) return null;
  const decimals = decimalsOf(row.decimals);
  if (decimals === undefined) return null;
  if (typeof row.token_type !== 'string' || typeof row.address !== 'string') return null;
  const isNative = row.token_type === 'native';
  const priceUsd = decimalOrNull(row.price_usd);
  const valueUsd = decimalOrNull(row.value_usd);
  return {
    contract: isNative ? null : row.address,
    providerTokenAddress: row.address,
    tokenType: row.token_type,
    isNative,
    rawAmount: stripZeros(row.balance_raw),
    decimals: decimals === UNKNOWN ? null : decimals,
    decimalsKnown: decimals !== UNKNOWN,
    symbol: textOrNull(row.symbol),
    name: textOrNull(row.name),
    coingeckoCoinId: textOrNull(row.coingecko_coin_id),
    // Market data, kept apart from the amount. Never security evidence.
    valuation: { priceUsd, valueUsd, status: priceUsd !== null && valueUsd !== null ? 'available' : 'unavailable' },
  };
}

export function normaliseTransfer(a) {
  if (!a || typeof a !== 'object') return null;
  const block = blockNumber(a.block_number);
  const timestamp = isoOrNull(a.block_timestamp);
  if (typeof a.tx_hash !== 'string' || !block || !timestamp) return null;
  if (!['in', 'out'].includes(a.direction)) return null;
  if (typeof a.from_address !== 'string' || typeof a.to_address !== 'string' || typeof a.token_address !== 'string') return null;
  if (typeof a.amount_raw !== 'string' || !RAW_AMOUNT_RE.test(a.amount_raw)) return null;
  const decimals = decimalsOf(a.decimals);
  if (decimals === undefined) return null;
  return {
    txHash: a.tx_hash,
    blockNumber: block,
    timestamp,
    direction: a.direction,
    from: a.from_address,
    to: a.to_address,
    token: { address: a.token_address, symbol: textOrNull(a.symbol), name: textOrNull(a.name), decimals: decimals === UNKNOWN ? null : decimals, decimalsKnown: decimals !== UNKNOWN },
    rawAmount: stripZeros(a.amount_raw),
  };
}

export function normaliseTrade(a) {
  if (!a || typeof a !== 'object') return null;
  const block = blockNumber(a.block_number);
  const timestamp = isoOrNull(a.block_timestamp);
  if (typeof a.tx_hash !== 'string' || !block || !timestamp) return null;
  if (typeof a.pool_address !== 'string' || typeof a.from_token_address !== 'string' || typeof a.to_token_address !== 'string') return null;
  const fromAmount = decimalOrNull(a.from_token_amount);
  const toAmount = decimalOrNull(a.to_token_amount);
  if (fromAmount === null || toAmount === null) return null;
  return {
    txHash: a.tx_hash,
    blockNumber: block,
    timestamp,
    txFrom: textOrNull(a.tx_from_address),
    kind: textOrNull(a.kind),
    pool: { address: a.pool_address, dex: textOrNull(a.pool_dex) },
    // CoinGecko gives decimal amounts for trades, not raw integers.
    from: { token: a.from_token_address, amount: fromAmount, priceUsd: decimalOrNull(a.price_from_in_usd) },
    to: { token: a.to_token_address, amount: toAmount, priceUsd: decimalOrNull(a.price_to_in_usd) },
    volumeUsd: decimalOrNull(a.volume_in_usd),
    // External evidence only. null means CoinGecko did not say.
    providerFlags: { anomalous: typeof a.is_anomalous === 'boolean' ? a.is_anomalous : null, source: COINGECKO_PROVIDER_ID },
  };
}

export function resolveWindow(window, nowMs) {
  const to = window?.to ? new Date(window.to).getTime() : nowMs;
  const from = window?.from ? new Date(window.from).getTime() : to - DEFAULT_WINDOW_MS;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to || to - from > MAX_WINDOW_MS) {
    throw fail('invalid_response', 'The requested history window is not supported.');
  }
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), fromSec: Math.floor(from / 1000), toSec: Math.floor(to / 1000) };
}

/**
 * @param {{ apiKey: string, baseUrl?: string, fetchImpl?: typeof fetch, maxBalancePages?: number,
 *           retries?: number, now?: () => number, sleep?: (ms: number) => Promise<void> }} options
 */
export function createCoinGeckoAdapter({
  apiKey,
  baseUrl = COINGECKO_BASE_URL,
  fetchImpl = globalThis.fetch,
  maxBalancePages = 5,
  retries = 1,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  if (typeof apiKey !== 'string' || apiKey.length === 0) throw new Error('CoinGecko adapter needs an API key');
  const root = baseUrl.replace(/\/+$/, '');
  let cooldownUntil = 0;

  async function getJson(path, params, signal) {
    if (now() < cooldownUntil) throw fail('rate_limited', 'CoinGecko rate limit reached. Try again later.');
    const url = new URL(root + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    for (let attempt = 0; ; attempt += 1) {
      let res;
      try {
        res = await fetchImpl(url, { method: 'GET', headers: { accept: 'application/json', 'x-cg-pro-api-key': apiKey }, signal, redirect: 'error' });
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError' || err?.name === 'TimeoutError') throw fail('timeout', 'CoinGecko did not answer in time.');
        if (attempt < retries) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw fail('outage', 'CoinGecko could not be reached.');
      }
      if (res.status === 429) {
        cooldownUntil = now() + parseRetryAfter(res.headers?.get?.('retry-after'), now());
        throw fail('rate_limited', 'CoinGecko rate limit reached. Try again later.');
      }
      if (res.status === 401 || res.status === 403) throw fail('auth_failed', 'CoinGecko refused the request.');
      if (res.status === 408) throw fail('timeout', 'CoinGecko did not answer in time.');
      if (res.status >= 500) {
        if (attempt < retries && !signal?.aborted) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw fail('outage', 'CoinGecko is unavailable.');
      }
      let body;
      try {
        body = await res.json();
      } catch {
        throw fail('invalid_response', 'CoinGecko returned an unreadable response.');
      }
      if (res.status === 400) {
        const message = typeof body?.status?.error_message === 'string' ? body.status.error_message : '';
        if (/invalid network/i.test(message)) throw fail('unsupported_network', 'CoinGecko does not support this network.');
        throw fail('invalid_response', 'CoinGecko rejected the request.');
      }
      if (res.status === 404) throw fail('missing_data', 'CoinGecko has no data for this request.');
      if (!res.ok) throw fail('invalid_response', 'CoinGecko returned an unexpected status.');
      return body;
    }
  }

  function target(network) {
    const m = COINGECKO_NETWORKS[network?.id];
    if (!m || m.ecosystem !== network.ecosystem || (network.chainId ?? null) !== m.chainId) {
      throw fail('unsupported_network', 'CoinGecko does not support this network.');
    }
    return m;
  }

  // Token identity per network: EVM contract addresses compare case-insensitively,
  // Solana mint addresses are base58 and case-sensitive.
  const tokenKey = (m, tokenAddress) => (m.ecosystem === 'evm' ? tokenAddress.toLowerCase() : tokenAddress);

  // Pages one network's balances. Completeness is checked against the holdings
  // count CoinGecko reports for that network.
  async function balances(m, address, tokenType, signal, pageLimit) {
    const items = [];
    let reported = null;
    let dataTimestamp = null;
    let networkValueUsd = null;
    let malformed = 0;
    let duplicates = 0;
    const seen = new Set();
    let pagesExhausted = false;
    for (let page = 1; page <= pageLimit; page += 1) {
      const body = await getJson(
        `/onchain/wallets/${encodeURIComponent(address)}/balances`,
        { networks: m.cg, token_type: tokenType, page, per_page: BALANCE_PAGE_SIZE },
        signal,
      );
      const a = body?.data?.attributes;
      if (!a || !Array.isArray(a.networks) || !Array.isArray(a.balances)) throw fail('invalid_response', 'CoinGecko returned an unexpected balance response.');
      if (!sameAddress(a.wallet_address, address, m.ecosystem)) throw fail('invalid_response', 'CoinGecko answered for a different address.');
      if (a.networks.some((n) => n?.network !== m.cg) || a.balances.some((b) => b?.network !== m.cg)) {
        throw fail('invalid_response', 'CoinGecko answered for a different network.');
      }
      if (page === 1) {
        const net = a.networks[0];
        if (!net) throw fail('missing_data', 'CoinGecko returned no balance data for this network.');
        if (!Number.isInteger(net.holdings) || net.holdings < 0) throw fail('invalid_response', 'CoinGecko returned an unexpected balance response.');
        reported = net.holdings;
        dataTimestamp = isoOrNull(net.last_updated_at);
        networkValueUsd = decimalOrNull(net.value_usd);
      }
      for (const row of a.balances) {
        const n = normaliseBalance(row);
        if (!n || n.isNative !== (tokenType === 'native')) malformed += 1;
        // Prices can move between page requests, so a row can repeat. A repeat
        // is dropped and makes the list partial, never counted toward complete.
        else if (seen.has(tokenKey(m, n.providerTokenAddress))) duplicates += 1;
        else {
          seen.add(tokenKey(m, n.providerTokenAddress));
          items.push(n);
        }
      }
      if (a.balances.length < BALANCE_PAGE_SIZE || items.length + malformed + duplicates >= reported) {
        pagesExhausted = true;
        break;
      }
    }
    // Without a provider timestamp freshness is unknown, so the result is not complete.
    const freshness = dataTimestamp ? 'provider_timestamp' : 'unknown';
    const complete = pagesExhausted && malformed === 0 && duplicates === 0 && items.length === reported && freshness !== 'unknown';
    return { items, reported, dataTimestamp, freshness, networkValueUsd, malformed, duplicates, complete };
  }

  async function history(kind, { network, address, signal, window, cursor }) {
    const m = target(network);
    if (!coingeckoCapabilities(network.id).includes(kind === 'trades' ? 'dex_trades' : 'activity')) {
      throw fail('unsupported_network', 'CoinGecko does not cover this history on this network.');
    }
    const w = resolveWindow(window, now());
    if (cursor !== undefined && cursor !== null && (typeof cursor !== 'string' || !CURSOR_RE.test(cursor))) {
      throw fail('invalid_response', 'The page cursor is not valid.');
    }
    const path = `/onchain/networks/${m.cg}/wallets/${encodeURIComponent(address)}/${kind === 'trades' ? 'trades' : 'transfers'}`;
    const params = { from: w.fromSec, to: w.toSec, per_page: HISTORY_PAGE_SIZE };
    if (kind === 'trades') params.include_anomalous = 'true';
    if (cursor) params.cursor = cursor;
    const body = await getJson(path, params, signal);
    if (!Array.isArray(body?.data)) throw fail('invalid_response', 'CoinGecko returned an unexpected history response.');
    const normalise = kind === 'trades' ? normaliseTrade : normaliseTransfer;
    // Transfers must involve the requested wallet on the side their direction
    // names (documented by CoinGecko). Unrelated transfers are dropped, counted
    // and make the window incomplete.
    // Trades are all kept. CoinGecko documents tx_from_address only as the
    // transaction sender, not as the queried wallet, so a trade sent by a relayer
    // or smart wallet is valid. walletRole records whether the sender matches:
    // provider evidence only, never ownership, authorization or a CUPA finding.
    const involves = kind === 'trades'
      ? (t) => {
          t.walletRole = sameAddress(t.txFrom, address, m.ecosystem) ? 'tx_sender' : 'unconfirmed';
          return true;
        }
      : (t) => sameAddress(t.direction === 'in' ? t.to : t.from, address, m.ecosystem);
    const items = [];
    let malformed = 0;
    let unrelated = 0;
    for (const d of body.data) {
      const n = normalise(d?.attributes);
      if (!n) malformed += 1;
      else if (!involves(n)) unrelated += 1;
      else items.push(n);
    }
    const hasMeta = Boolean(body.meta && typeof body.meta === 'object' && 'next_cursor' in body.meta);
    const nextCursor = hasMeta && typeof body.meta.next_cursor === 'string' && body.meta.next_cursor ? body.meta.next_cursor : null;
    const limitations = [];
    if (kind === 'transfers') limitations.push('native_transfers_not_covered');
    if (nextCursor) limitations.push('more_pages');
    if (!hasMeta) limitations.push('pagination_unknown');
    if (malformed) limitations.push('malformed_rows_skipped');
    if (unrelated) limitations.push('unrelated_rows_skipped');
    // A successful empty page means nothing was found in this window. It is not unavailable.
    const windowComplete = hasMeta && !nextCursor && malformed === 0 && unrelated === 0;
    return {
      kind: kind === 'trades' ? 'dex_trades' : 'token_transfers',
      window: { from: w.from, to: w.to },
      items,
      nextCursor,
      windowComplete,
      malformedRows: malformed,
      unrelatedRows: unrelated,
      coverage: kind === 'trades' ? { dexTrades: true } : { tokenTransfers: true, nativeTransfers: false },
      limitations,
      // Token transfers never claim complete activity: native transfers are missing.
      complete: kind === 'trades' ? windowComplete : false,
    };
  }

  // Market data for one token, held or not.
  //   1. /coins/{platform}/contract/{address}: the CoinGecko coin. Price, market cap, a provider timestamp.
  //   2. 404 there: /onchain/networks/{network}/tokens/{address}: a DEX derived price. It has no
  //      update timestamp, so only the retrieval time is shown. Market cap is estimated or absent.
  //   Both 404: CoinGecko has no market data for this token. That is unavailable, never zero.
  // A reported market cap of 0 is "not reported", not a value.
  const marketCache = new Map();
  const positive = (v) => {
    const d = decimalOrNull(v);
    return d !== null && Number(d) > 0 ? d : null;
  };
  async function fetchMarket(m, network, tokenAddress, signal) {
    const addr = m.ecosystem === 'evm' ? tokenAddress.toLowerCase() : tokenAddress;
    // A network with no documented coin platform goes straight to the on-chain lookup.
    if (m.platform) {
      try {
        const c = await getJson(`/coins/${m.platform}/contract/${encodeURIComponent(addr)}`, COIN_PARAMS, signal);
        const md = c?.market_data;
        if (!md || typeof md !== 'object') throw fail('invalid_response', 'CoinGecko returned an unexpected market response.');
        const price = positive(md.current_price?.usd);
        if (price === null) throw fail('missing_data', 'CoinGecko has no USD price for this token.');
        return {
          source: 'coingecko_coin',
          coinId: textOrNull(c.id),
          symbol: textOrNull(c.symbol),
          name: textOrNull(c.name),
          priceUsd: price,
          marketCapUsd: positive(md.market_cap?.usd),
          // CoinGecko reports one market cap per coin. A token on several chains shows the same figure on each.
          marketCapBasis: 'coin_total',
          fullyDilutedValueUsd: positive(md.fully_diluted_valuation?.usd),
          marketCapRank: Number.isInteger(c.market_cap_rank) ? c.market_cap_rank : null,
          lastUpdatedAt: isoOrNull(c.last_updated ?? md.last_updated),
          complete: true,
        };
      } catch (err) {
        if (!(err instanceof ProviderError) || err.errorType !== 'missing_data') throw err;
      }
    }
    const o = await getJson(`/onchain/networks/${m.cg}/tokens/${encodeURIComponent(addr)}`, {}, signal);
    const a = o?.data?.attributes;
    if (!a || typeof a !== 'object') throw fail('invalid_response', 'CoinGecko returned an unexpected market response.');
    const price = positive(a.price_usd);
    if (price === null) throw fail('missing_data', 'CoinGecko has no USD price for this token.');
    return {
      source: 'coingecko_onchain',
      coinId: null,
      symbol: textOrNull(a.symbol),
      name: textOrNull(a.name),
      priceUsd: price,
      marketCapUsd: positive(a.market_cap_usd),
      marketCapBasis: 'dex_estimate',
      fullyDilutedValueUsd: positive(a.fdv_usd),
      marketCapRank: null,
      lastUpdatedAt: null,
      complete: true,
    };
  }

  // Logo cache, keyed by network and token. Failures are never cached.
  const logoCache = new Map();
  const logoKey = (networkId, native, contract) => `${networkId}:${native ? 'native' : String(contract).toLowerCase()}`;
  function rememberLogo(key, url) {
    logoCache.delete(key);
    logoCache.set(key, { at: now(), url });
    while (logoCache.size > LOGO_CACHE_MAX) logoCache.delete(logoCache.keys().next().value);
  }
  function cachedLogo(key) {
    const hit = logoCache.get(key);
    if (!hit) return undefined;
    if (now() - hit.at >= (hit.url ? LOGO_TTL_MS : LOGO_MISS_TTL_MS)) {
      logoCache.delete(key);
      return undefined;
    }
    return hit.url;
  }
  const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

  // coin id -> logo, from /coins/markets. Ids CoinGecko does not return are absent from the map.
  async function marketImages(ids, signal) {
    const out = new Map();
    for (const batch of chunks(ids, MARKETS_BATCH)) {
      const body = await getJson('/coins/markets', { vs_currency: 'usd', ids: batch.join(','), per_page: MARKETS_BATCH, page: 1, sparkline: 'false' }, signal);
      if (!Array.isArray(body)) throw fail('invalid_response', 'CoinGecko returned an unexpected markets response.');
      for (const c of body) if (typeof c?.id === 'string') out.set(c.id, logoUrlOrNull(c.image));
    }
    return out;
  }

  // token address -> logo on one network, from /onchain/networks/{network}/tokens/multi.
  async function onchainImages(m, addresses, signal) {
    const out = new Map();
    for (const batch of chunks(addresses, ONCHAIN_BATCH)) {
      const body = await getJson(`/onchain/networks/${m.cg}/tokens/multi/${batch.map(encodeURIComponent).join(',')}`, {}, signal);
      if (!Array.isArray(body?.data)) throw fail('invalid_response', 'CoinGecko returned an unexpected token response.');
      for (const t of body.data) {
        const a = t?.attributes;
        if (typeof a?.address === 'string') out.set(tokenKey(m, a.address), logoUrlOrNull(a.image_url));
      }
    }
    return out;
  }

  const coverage = Object.fromEntries(Object.keys(COINGECKO_NETWORKS).map((id) => [id, coingeckoCapabilities(id)]));

  return Object.freeze({
    id: COINGECKO_PROVIDER_ID,
    coverage,

    // A native balance is returned only from a native balance row. A zero is
    // returned only when that row's balance_raw is 0. No row (holdings 0 or an
    // empty list) is not proof of a zero balance, so it is unavailable.
    async nativeBalance({ network, address, signal }) {
      const m = target(network);
      const r = await balances(m, address, 'native', signal, 1);
      if (r.malformed > 0) throw fail('invalid_response', 'CoinGecko returned a malformed native balance.');
      if (r.reported > 1 || r.items.length > 1) throw fail('invalid_response', 'CoinGecko returned more than one native balance.');
      if (r.items.length === 0) throw fail('missing_data', 'CoinGecko did not return a native balance for this network.');
      if (r.duplicates > 0) throw fail('invalid_response', 'CoinGecko returned more than one native balance.');
      const row = r.items[0];
      return {
        rawAmount: row.rawAmount,
        // Native decimals are fixed per network, so the mapping fills an unknown value.
        decimals: row.decimals ?? m.decimals,
        symbol: row.symbol ?? m.symbol,
        valuation: row.valuation,
        blockRef: null,
        dataTimestamp: r.dataTimestamp,
        freshness: r.freshness,
        // Unknown freshness is reported partial, not as a current balance.
        complete: r.freshness !== 'unknown',
      };
    },

    async tokenBalances({ network, address, signal }) {
      const m = target(network);
      const r = await balances(m, address, 'non_native', signal, maxBalancePages);
      return {
        items: r.items,
        // Shown to clients so a partial list is never read as the whole portfolio.
        holdingsStatus: r.complete ? 'complete' : 'partial',
        holdingsReported: r.reported,
        holdingsReturned: r.items.length,
        malformedRows: r.malformed,
        duplicateRows: r.duplicates,
        freshness: r.freshness,
        networkValueUsd: r.networkValueUsd,
        dataTimestamp: r.dataTimestamp,
        blockRef: null,
        complete: r.complete,
      };
    },

    async tokenMarket({ network, address, signal }) {
      const m = target(network);
      if (typeof address !== 'string' || address.length === 0) throw fail('invalid_response', 'The token address is not valid.');
      const key = `${network.id}:${m.ecosystem === 'evm' ? address.toLowerCase() : address}`;
      const hit = marketCache.get(key);
      if (hit && now() - hit.at < MARKET_TTL_MS) return hit.promise;
      const promise = fetchMarket(m, network, address, signal);
      marketCache.set(key, { at: now(), promise });
      if (marketCache.size > MARKET_CACHE_MAX) marketCache.delete(marketCache.keys().next().value);
      // A failure is not cached, so a retry after an outage asks the provider again.
      promise.catch(() => { if (marketCache.get(key)?.promise === promise) marketCache.delete(key); });
      return promise;
    },

    // tokens: [{ networkId, native, contract, coinId }]. Returns Map(key -> https logo or null), key as
    // `${networkId}:native` or `${networkId}:${contract lowercased}`. Best effort: a token whose lookup
    // failed is left out of the map, so the caller shows its fallback and asks again next time.
    async tokenLogos({ tokens, signal }) {
      const result = new Map();
      const byCoin = new Map(); // coin id -> keys
      const byNetwork = new Map(); // network id -> { m, addresses, keys }
      for (const t of Array.isArray(tokens) ? tokens : []) {
        const m = COINGECKO_NETWORKS[t?.networkId];
        if (!m) continue;
        const native = t.native === true;
        if (!native && (typeof t.contract !== 'string' || t.contract.length === 0 || t.contract.length > 128)) continue;
        const key = logoKey(t.networkId, native, t.contract);
        if (result.has(key)) continue;
        const cached = cachedLogo(key);
        if (cached !== undefined) {
          result.set(key, cached);
          continue;
        }
        const coinId = native ? NATIVE_COIN_IDS[t.networkId] : (typeof t.coinId === 'string' && COIN_ID_RE.test(t.coinId) ? t.coinId : null);
        if (coinId) {
          byCoin.set(coinId, [...(byCoin.get(coinId) ?? []), { key, m, contract: native ? null : t.contract }]);
        } else {
          const n = byNetwork.get(t.networkId) ?? { m, entries: [] };
          n.entries.push({ key, contract: t.contract });
          byNetwork.set(t.networkId, n);
        }
      }

      const jobs = [];
      if (byCoin.size > 0) {
        jobs.push(marketImages([...byCoin.keys()], signal).then((images) => {
          for (const [coinId, entries] of byCoin) {
            for (const e of entries) {
              if (images.has(coinId)) {
                rememberLogo(e.key, images.get(coinId));
                result.set(e.key, images.get(coinId));
              } else if (e.contract) {
                // Unknown coin id: fall back to the on-chain lookup by address.
                const n = byNetwork.get(e.key.split(':')[0]) ?? { m: e.m, entries: [] };
                n.entries.push({ key: e.key, contract: e.contract });
                byNetwork.set(e.key.split(':')[0], n);
              }
            }
          }
        }));
      }
      await Promise.allSettled(jobs);
      const onchain = [...byNetwork.values()].map(async ({ m, entries }) => {
        const seen = new Map();
        for (const e of entries) seen.set(tokenKey(m, e.contract), e);
        const images = await onchainImages(m, [...seen.keys()], signal);
        for (const [addr, e] of seen) {
          const url = images.get(addr) ?? null; // CoinGecko answered and has no image for it
          rememberLogo(e.key, url);
          result.set(e.key, url);
        }
      });
      await Promise.allSettled(onchain);
      return result;
    },

    activity: (args) => history('transfers', args),
    dexTrades: (args) => history('trades', args),
  });
}
