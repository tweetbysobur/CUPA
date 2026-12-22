// GoPlus Security adapter (API_INTEGRATION.md 5.5, verified live on 7 December 2026).
// Serves token security, address security and ERC-20 approval signals.
//
// GoPlus signals are external evidence only. This adapter reports what GoPlus
// returned, signal by signal, with the raw value. It never scores, never
// decides a finding and never reads a missing or "0" signal as safe.
//   "1" -> true, "0" -> false, missing or anything else -> null (unknown).
// Unrecognised fields are kept raw and not interpreted.
//
// Endpoints (public, no key needed; an access token is optional and not used yet):
//   GET /api/v1/token_security/{chainId}?contract_addresses=
//   GET /api/v1/solana/token_security?contract_addresses=
//   GET /api/v1/address_security/{address}?chain_id=
//   GET /api/v2/token_approval_security/{chainId}?addresses=
// Envelope: { code, message, result }. code 1 is success. code 2018 and 2022 are an
// unsupported chain. code 2 is a partial answer (GoPlus is still indexing; its status
// code page says to ask again in about 15 seconds): reported as partial, never as clean.
// Any other code is a provider error.
import { createHash } from 'node:crypto';
import { ProviderError } from './provider-error.js';

export const GOPLUS_BASE_URL = 'https://api.gopluslabs.io/api';
const RETRY_DELAY_MS = 500;
const DEFAULT_COOLDOWN_MS = 60_000;

const EVM = ['token_security', 'address_security', 'approvals'];
// GoPlus answered address checks on Solana with a system error during
// verification, and has no Solana approval endpoint, so only token checks are claimed.
export const GOPLUS_NETWORKS = {
  ethereum: { ecosystem: 'evm', chainId: 1, capabilities: EVM },
  base: { ecosystem: 'evm', chainId: 8453, capabilities: EVM },
  'bnb-smart-chain': { ecosystem: 'evm', chainId: 56, capabilities: EVM },
  arbitrum: { ecosystem: 'evm', chainId: 42161, capabilities: EVM },
  polygon: { ecosystem: 'evm', chainId: 137, capabilities: EVM },
  // Monad (chain 143) added 19 December 2026 from GoPlus's own chain list, which names
  // Monad. Token and address checks answered live on Monad. Approvals do not: on
  // 22 December 2026 GoPlus answered code 2018 ("ChainID not supported") for chain 143,
  // and its supported_chains list for token_approval_security names only Ethereum,
  // BNB Smart Chain, Arbitrum, Polygon and Base. So approvals are not claimed on Monad.
  monad: { ecosystem: 'evm', chainId: 143, capabilities: ['token_security', 'address_security'] },
  'solana-mainnet': { ecosystem: 'solana', chainId: null, capabilities: ['token_security'] },
};

// Recognised boolean signals. Names are GoPlus's own.
const EVM_TOKEN_FLAGS = [
  'is_honeypot', 'honeypot_with_same_creator', 'is_open_source', 'is_proxy', 'is_mintable', 'can_take_back_ownership',
  'owner_change_balance', 'hidden_owner', 'selfdestruct', 'external_call', 'gas_abuse', 'cannot_buy', 'cannot_sell_all',
  'slippage_modifiable', 'personal_slippage_modifiable', 'trading_cooldown', 'transfer_pausable', 'is_blacklisted',
  'is_whitelisted', 'is_anti_whale', 'anti_whale_modifiable', 'is_in_dex', 'is_airdrop_scam', 'is_true_token', 'trust_list',
];
const EVM_TOKEN_ATTRIBUTES = [
  'token_name', 'token_symbol', 'total_supply', 'holder_count', 'lp_holder_count', 'buy_tax', 'sell_tax', 'transfer_tax',
  'owner_address', 'creator_address', 'note', 'other_potential_risks',
];
const EVM_TOKEN_STRUCTURED = ['holders', 'lp_holders', 'dex', 'owner_balance', 'owner_percent', 'creator_balance', 'creator_percent', 'lp_total_supply', 'fake_token', 'is_true_token_note'];
const SOLANA_TOKEN_STATUS = [
  'balance_mutable_authority', 'closable', 'default_account_state_upgradable', 'freezable', 'metadata_mutable', 'mintable',
  'transfer_fee_upgradable', 'transfer_hook_upgradable',
];
const SOLANA_TOKEN_ATTRIBUTES = ['default_account_state', 'none_transferable', 'trusted_token', 'transfer_fee', 'transfer_hook', 'metadata', 'creators', 'dex', 'holders', 'lp_holders', 'total_supply', 'holder_count'];
const ADDRESS_FLAGS = [
  'cybercrime', 'money_laundering', 'financial_crime', 'darkweb_transactions', 'phishing_activities', 'fake_kyc',
  'blacklist_doubt', 'fake_standard_interface', 'stealing_attack', 'blackmail_activities', 'sanctioned',
  'malicious_mining_activities', 'mixer', 'fake_token', 'honeypot_related_address', 'reinit', 'gas_abuse', 'contract_address',
];

const fail = (type, message) => new ProviderError(type, message);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function flag(raw) {
  if (raw === '1' || raw === 1) return true;
  if (raw === '0' || raw === 0) return false;
  return null;
}

function signals(source, names) {
  return names.map((name) => ({ name, value: flag(source[name]), raw: source[name] === undefined ? null : source[name] }));
}

function pick(source, names) {
  const out = {};
  for (const n of names) out[n] = source[n] === undefined ? null : source[n];
  return out;
}

function unrecognised(source, known) {
  const set = new Set(known);
  const out = {};
  for (const [k, v] of Object.entries(source)) if (!set.has(k)) out[k] = v;
  return out;
}

const sameEvm = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

export function normaliseEvmToken(result, tokenAddress) {
  if (!isObject(result)) throw fail('invalid_response', 'GoPlus returned an unreadable token result.');
  const keys = Object.keys(result);
  if (keys.length === 0) throw fail('missing_data', 'GoPlus has no security data for this token.');
  const key = keys.find((k) => sameEvm(k, tokenAddress));
  if (!key || keys.length !== 1 || !isObject(result[key])) throw fail('invalid_response', 'GoPlus returned data for a different token.');
  const row = result[key];
  const known = [...EVM_TOKEN_FLAGS, ...EVM_TOKEN_ATTRIBUTES, ...EVM_TOKEN_STRUCTURED];
  return {
    kind: 'token_security',
    target: tokenAddress,
    signals: signals(row, EVM_TOKEN_FLAGS),
    attributes: pick(row, [...EVM_TOKEN_ATTRIBUTES, ...EVM_TOKEN_STRUCTURED]),
    unrecognised: unrecognised(row, known),
  };
}

export function normaliseSolanaToken(result, mint) {
  if (!isObject(result)) throw fail('invalid_response', 'GoPlus returned an unreadable token result.');
  const keys = Object.keys(result);
  if (keys.length === 0) throw fail('missing_data', 'GoPlus has no security data for this token.');
  // Solana keys are case sensitive.
  if (keys.length !== 1 || keys[0] !== mint || !isObject(result[mint])) throw fail('invalid_response', 'GoPlus returned data for a different token.');
  const row = result[mint];
  const status = SOLANA_TOKEN_STATUS.map((name) => {
    const v = row[name];
    return { name, value: isObject(v) ? flag(v.status) : null, raw: v === undefined ? null : v };
  });
  return {
    kind: 'token_security',
    target: mint,
    signals: status,
    attributes: pick(row, SOLANA_TOKEN_ATTRIBUTES),
    unrecognised: unrecognised(row, [...SOLANA_TOKEN_STATUS, ...SOLANA_TOKEN_ATTRIBUTES]),
  };
}

export function normaliseAddress(result, address) {
  if (!isObject(result)) throw fail('invalid_response', 'GoPlus returned an unreadable address result.');
  if (!ADDRESS_FLAGS.some((f) => f in result)) throw fail('missing_data', 'GoPlus has no address data.');
  return {
    kind: 'address_security',
    target: address,
    signals: signals(result, ADDRESS_FLAGS),
    // GoPlus's named data sources for any flag, e.g. "SlowMist,BlockSec". Empty when none.
    dataSources: typeof result.data_source === 'string' && result.data_source ? result.data_source.split(',').map((s) => s.trim()).filter(Boolean) : [],
    unrecognised: unrecognised(result, [...ADDRESS_FLAGS, 'data_source']),
  };
}

const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function normaliseApprovals(result, chainId, owner) {
  if (!Array.isArray(result)) throw fail('invalid_response', 'GoPlus returned an unreadable approval result.');
  const items = [];
  let malformedRows = 0;
  for (const t of result) {
    if (!isObject(t) || !EVM_ADDRESS_RE.test(t.token_address ?? '') || String(t.chain_id) !== String(chainId) || !Array.isArray(t.approved_list)) {
      if (isObject(t) && t.chain_id !== undefined && String(t.chain_id) !== String(chainId)) {
        throw fail('invalid_response', 'GoPlus returned approvals for a different network.');
      }
      malformedRows += 1;
      continue;
    }
    for (const a of t.approved_list) {
      if (!isObject(a) || !EVM_ADDRESS_RE.test(a.approved_contract ?? '')) {
        malformedRows += 1;
        continue;
      }
      const info = isObject(a.address_info) ? a.address_info : {};
      items.push({
        token: {
          address: t.token_address.toLowerCase(),
          symbol: typeof t.token_symbol === 'string' ? t.token_symbol : null,
          name: typeof t.token_name === 'string' ? t.token_name : null,
          decimals: Number.isInteger(t.decimals) ? t.decimals : null,
          signals: [
            { name: 'malicious_address', value: flag(t.malicious_address), raw: t.malicious_address ?? null },
            { name: 'is_open_source', value: flag(t.is_open_source), raw: t.is_open_source ?? null },
          ],
          maliciousBehavior: Array.isArray(t.malicious_behavior) ? t.malicious_behavior.filter((s) => typeof s === 'string') : [],
        },
        spender: {
          address: a.approved_contract.toLowerCase(),
          name: typeof info.contract_name === 'string' && info.contract_name ? info.contract_name : null,
          tag: typeof info.tag === 'string' && info.tag ? info.tag : null,
          signals: [
            { name: 'is_contract', value: flag(info.is_contract), raw: info.is_contract ?? null },
            { name: 'is_open_source', value: flag(info.is_open_source), raw: info.is_open_source ?? null },
            { name: 'doubt_list', value: flag(info.doubt_list), raw: info.doubt_list ?? null },
            { name: 'trust_list', value: flag(info.trust_list), raw: info.trust_list ?? null },
          ],
          maliciousBehavior: Array.isArray(info.malicious_behavior) ? info.malicious_behavior.filter((s) => typeof s === 'string') : [],
        },
        // As GoPlus reports it: a decimal string in token units, or a word such as "Unlimited".
        // Not an on-chain allowance read. CUPA does not treat it as verified.
        amountAsReported: a.approved_amount === undefined || a.approved_amount === null ? null : String(a.approved_amount),
        approvedAt: Number.isFinite(Number(a.approved_time)) && a.approved_time !== null ? new Date(Number(a.approved_time) * 1000).toISOString() : null,
        txHash: typeof a.hash === 'string' ? a.hash : null,
      });
    }
  }
  return {
    kind: 'approvals',
    owner,
    items,
    malformedRows,
    // GoPlus's approval index is not verified against the chain. An empty list
    // means GoPlus reported none, not that the wallet has none.
    limitations: ['provider_index_not_verified', ...(malformedRows ? ['malformed_rows_skipped'] : [])],
    complete: false,
  };
}

/**
 * @param {{ baseUrl?: string, fetchImpl?: typeof fetch, retries?: number, now?: () => number, sleep?: (ms: number) => Promise<void> }} options
 */
export function createGoPlusAdapter({
  baseUrl = GOPLUS_BASE_URL,
  fetchImpl = globalThis.fetch,
  retries = 1,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  appKey = null,
  appSecret = null,
  // Spacing between requests from this process. Keyless GoPlus rate-limits bursts,
  // so requests are queued and sent one at a time at most this often.
  minIntervalMs = appKey && appSecret ? 200 : 2000,
} = {}) {
  const root = baseUrl.replace(/\/+$/, '');
  let slot = Promise.resolve();
  let lastSentAt = 0;
  // Waits for this request's turn. Aborting while queued gives a timeout, never a call.
  function pace(signal) {
    const turn = slot.then(async () => {
      const wait = lastSentAt + minIntervalMs - now();
      if (wait > 0) await sleep(wait);
      lastSentAt = now();
    });
    slot = turn.catch(() => {});
    return turn.then(() => {
      if (signal?.aborted) throw fail('timeout', 'GoPlus did not answer in time.');
    });
  }
  let cooldownUntil = 0;
  let token = null; // { value, expiresAt }
  let tokenRetryAt = 0;

  // Optional access token. Any failure falls back to keyless calls, which
  // GoPlus serves at a lower rate limit. The secret is only used to sign.
  async function accessToken(signal) {
    if (!appKey || !appSecret) return null;
    if (token && now() < token.expiresAt) return token.value;
    if (now() < tokenRetryAt) return null;
    const time = Math.floor(now() / 1000);
    const sign = createHash('sha1').update(`${appKey}${time}${appSecret}`).digest('hex');
    try {
      const res = await fetchImpl(`${root}/v1/token`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ app_key: appKey, time, sign }),
        signal,
        redirect: 'error',
      });
      const body = res.ok ? await res.json() : null;
      const value = body?.code === 1 ? body.result?.access_token : null;
      const ttl = Number(body?.result?.expires_in);
      if (typeof value === 'string' && /^[\x21-\x7e]{1,2048}$/.test(value) && Number.isFinite(ttl) && ttl > 0) {
        token = { value, expiresAt: now() + Math.max(ttl - 60, 1) * 1000 };
        return value;
      }
    } catch {
      if (signal?.aborted) throw fail('timeout', 'GoPlus did not answer in time.');
    }
    token = null;
    tokenRetryAt = now() + DEFAULT_COOLDOWN_MS;
    return null;
  }

  async function getResult(path, params, signal) {
    if (now() < cooldownUntil) throw fail('rate_limited', 'GoPlus rate limit reached. Try again later.');
    const url = new URL(root + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    for (let attempt = 0; ; attempt += 1) {
      let res;
      await pace(signal);
      try {
        const bearer = await accessToken(signal);
        const headers = bearer ? { accept: 'application/json', authorization: `Bearer ${bearer}` } : { accept: 'application/json' };
        res = await fetchImpl(url, { method: 'GET', headers, signal, redirect: 'error' });
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError' || err?.name === 'TimeoutError') throw fail('timeout', 'GoPlus did not answer in time.');
        if (attempt < retries) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw fail('outage', 'GoPlus could not be reached.');
      }
      if (res.status === 429) {
        const s = Number(res.headers?.get?.('retry-after'));
        cooldownUntil = now() + (Number.isFinite(s) && s > 0 ? Math.min(s, 300) * 1000 : DEFAULT_COOLDOWN_MS);
        throw fail('rate_limited', 'GoPlus rate limit reached. Try again later.');
      }
      if (res.status === 401 || res.status === 403) {
        token = null; // a rejected token is fetched again next time
        throw fail('auth_failed', 'GoPlus refused the request.');
      }
      if (res.status >= 500) {
        if (attempt < retries && !signal?.aborted) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw fail('outage', 'GoPlus is unavailable.');
      }
      if (!res.ok) throw fail('invalid_response', 'GoPlus returned an unexpected status.');
      let body;
      try {
        body = await res.json();
      } catch {
        throw fail('invalid_response', 'GoPlus returned an unreadable response.');
      }
      if (!isObject(body) || typeof body.code !== 'number') throw fail('invalid_response', 'GoPlus returned an unexpected response.');
      if (body.code === 1) return body.result;
      if (body.code === 2022 || body.code === 2018) throw fail('unsupported_network', 'GoPlus does not support this network.');
      // Partial: GoPlus has not finished indexing this address. Whatever rows came back
      // may be missing some, so none are used. Not retried here: GoPlus asks for about
      // 15 seconds, longer than one check may wait. The next scheduled check asks again.
      if (body.code === 2) throw fail('partial_response', 'GoPlus has only part of the data for this address right now.');
      if (body.code === 4029 || /too many|rate limit/i.test(String(body.message ?? ''))) {
        cooldownUntil = now() + DEFAULT_COOLDOWN_MS;
        throw fail('rate_limited', 'GoPlus rate limit reached. Try again later.');
      }
      // code 5000 ("system error") and anything else undocumented. GoPlus sends 5000 now and then for a request
      // that works a moment later, so it gets the same single retry as an HTTP 5xx.
      if (attempt < retries && !signal?.aborted) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      throw fail('outage', 'GoPlus returned an error.');
    }
  }

  function target(network, capability) {
    const m = GOPLUS_NETWORKS[network?.id];
    if (!m || m.ecosystem !== network.ecosystem || (network.chainId ?? null) !== m.chainId || !m.capabilities.includes(capability)) {
      throw fail('unsupported_network', 'GoPlus does not support this check on this network.');
    }
    return m;
  }

  const coverage = Object.fromEntries(Object.entries(GOPLUS_NETWORKS).map(([id, m]) => [id, [...m.capabilities]]));

  return {
    id: 'goplus',
    coverage,

    // address: the token contract (EVM) or mint (Solana), already validated.
    async tokenSecurity({ network, address, signal }) {
      const m = target(network, 'token_security');
      const result =
        m.ecosystem === 'solana'
          ? await getResult('/v1/solana/token_security', { contract_addresses: address }, signal)
          : await getResult(`/v1/token_security/${m.chainId}`, { contract_addresses: address.toLowerCase() }, signal);
      const data = m.ecosystem === 'solana' ? normaliseSolanaToken(result, address) : normaliseEvmToken(result, address.toLowerCase());
      return { ...data, complete: true };
    },

    async addressSecurity({ network, address, signal }) {
      const m = target(network, 'address_security');
      const result = await getResult(`/v1/address_security/${address}`, { chain_id: m.chainId }, signal);
      return { ...normaliseAddress(result, address), complete: true };
    },

    async approvals({ network, address, signal }) {
      const m = target(network, 'approvals');
      const result = await getResult(`/v2/token_approval_security/${m.chainId}`, { addresses: address }, signal);
      return normaliseApprovals(result, m.chainId, address);
    },
  };
}
