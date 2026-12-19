// Alchemy adapter: native coin transfers on EVM networks (API_INTEGRATION.md 5.4).
// Method: alchemy_getAssetTransfers (JSON-RPC POST to https://{subdomain}.g.alchemy.com/v2,
// key in the Authorization: Bearer header, verified live on 7 December 2026).
//
// Covered networks: Ethereum, Base, Arbitrum, Polygon, BNB Smart Chain and Monad,
// plus Solana as SOL balance changes (getSignaturesForAddress, then batched
// getTransaction), verified live on 7 December 2026.
// Block timestamps (withMetadata) and internal transfers were verified live on
// BNB Smart Chain on 7 December 2026. Alchemy does not index internal
// (contract-initiated) transfers on Arbitrum, so Arbitrum results are always partial.
//
// Monad (chain 143, monad-mainnet) added 19 December 2026 from Alchemy's Monad
// network page, which lists the Transfers API and no Trace API. Not yet confirmed
// with a live call. Alchemy lists no internal transfers on Monad, so Monad results
// are always partial, as on Arbitrum. Monad is not on Alchemy's asset-change
// simulation list, so a simulation there may fall back to the plain eth_call
// revert check below, which says it lists no asset changes.
//
// Amounts come from rawContract.value (raw hex), never from the float `value`.
// The key is sent only in the Authorization header, never in the URL, and is never logged or returned.
import { ProviderError } from './provider-error.js';
import { resolveWindow } from './coingecko.js';
import { normaliseMint, normaliseTokenAccount, PUBKEY_RE, TOKEN_PROGRAMS } from './solana-token.js';

export const ALCHEMY_NETWORKS = {
  ethereum: { subdomain: 'eth-mainnet', chainId: 1, symbol: 'ETH', internal: true },
  base: { subdomain: 'base-mainnet', chainId: 8453, symbol: 'ETH', internal: true },
  arbitrum: { subdomain: 'arb-mainnet', chainId: 42161, symbol: 'ETH', internal: false },
  polygon: { subdomain: 'polygon-mainnet', chainId: 137, symbol: 'POL', internal: true },
  'bnb-smart-chain': { subdomain: 'bnb-mainnet', chainId: 56, symbol: 'BNB', internal: true },
  monad: { subdomain: 'monad-mainnet', chainId: 143, symbol: 'MON', internal: false },
};
const SOLANA = { subdomain: 'solana-mainnet', symbol: 'SOL' };
const SOLANA_PAGE_SIZE = 50;
const SOL_DECIMALS = 9;
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const DECIMALS = 18;
const PAGE_SIZE = 100;
const RETRY_DELAY_MS = 500;
const DEFAULT_COOLDOWN_MS = 60_000;
const HEX_RE = /^0x[0-9a-fA-F]+$/;
const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;


// Slot defined by EIP-1967: keccak256("eip1967.proxy.implementation") - 1.
const EIP1967_IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
// Slot used by the older OpenZeppelin proxies, which Circle's USDC proxies still use: keccak256("org.zeppelinos.proxy.implementation").
const LEGACY_IMPLEMENTATION_SLOT = '0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3';
const EIP1167_RE = /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/i;

// A proxy is only reported when its bytecode or its implementation slot proves it.
export function proxyOf(code, slotValue, legacySlotValue = null) {
  const m = EIP1167_RE.exec(code);
  if (m) return { kind: 'eip1167', implementation: `0x${m[1].toLowerCase()}` };
  for (const [kind, value] of [['eip1967', slotValue], ['legacy_slot', legacySlotValue]]) {
    if (typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value)) {
      const impl = `0x${value.slice(26).toLowerCase()}`;
      if (impl !== `0x${'0'.repeat(40)}`) return { kind, implementation: impl };
    }
  }
  return null;
}

const fail = (type, message) => new ProviderError(type, message);

// Cursor: one Alchemy pageKey per direction, or "done" when that direction
// has passed the start of the window or has no more pages.
export function encodeCursor(state) {
  return Buffer.from(JSON.stringify(state)).toString('base64url');
}
export function decodeCursor(cursor) {
  try {
    const s = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const ok = (v) => v === null || v === 'done' || (typeof v === 'string' && /^[A-Za-z0-9-]{1,128}$/.test(v));
    if (s && ok(s.out) && ok(s.in)) return s;
  } catch {
    // fall through
  }
  throw fail('invalid_response', 'The history cursor is not valid for this provider.');
}

function decodeSolanaCursor(cursor) {
  try {
    const s = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (s && SIG_RE.test(s.before ?? '')) return s.before;
  } catch {
    // fall through
  }
  throw fail('invalid_response', 'The history cursor is not valid for this provider.');
}

export function normaliseSolanaChange(tx, sig, wallet) {
  const meta = tx?.meta;
  const msg = tx?.transaction?.message;
  if (!meta || !Array.isArray(msg?.accountKeys) || !Array.isArray(meta.preBalances) || !Array.isArray(meta.postBalances)) return { skip: 'malformed' };
  const keys = [...msg.accountKeys, ...(meta.loadedAddresses?.writable ?? []), ...(meta.loadedAddresses?.readonly ?? [])];
  if (keys.length !== meta.preBalances.length || keys.length !== meta.postBalances.length) return { skip: 'malformed' };
  if (tx.slot !== sig.slot || !Number.isInteger(meta.fee)) return { skip: 'malformed' };
  const i = keys.indexOf(wallet);
  if (i < 0) return { skip: 'unrelated' };
  const pre = meta.preBalances[i];
  const post = meta.postBalances[i];
  if (!Number.isSafeInteger(pre) || !Number.isSafeInteger(post)) return { skip: 'malformed' };
  const delta = BigInt(post) - BigInt(pre);
  if (delta === 0n) return { skip: 'unchanged' };
  return {
    item: {
      txHash: sig.signature,
      blockNumber: sig.slot,
      timestamp: new Date(sig.blockTime * 1000).toISOString(),
      direction: delta > 0n ? 'in' : 'out',
      kind: 'balance_change',
      from: null,
      to: null,
      rawAmount: (delta < 0n ? -delta : delta).toString(),
      decimals: SOL_DECIMALS,
      feePaid: i === 0 ? String(meta.fee) : '0', // the fee payer is always account 0
      failed: meta.err !== null,
      uniqueId: sig.signature,
    },
  };
}

export function normaliseNativeTransfer(row, wallet, windowMs) {
  if (!row || (row.category !== 'external' && row.category !== 'internal')) return { skip: 'malformed' };
  const { from, to, hash, blockNum, rawContract, metadata } = row;
  if (!HASH_RE.test(hash ?? '') || !HEX_RE.test(blockNum ?? '') || !ADDR_RE.test(from ?? '') || !(to === null || ADDR_RE.test(to ?? ''))) return { skip: 'malformed' };
  if (!HEX_RE.test(rawContract?.value ?? '') || (rawContract.address !== null && rawContract.address !== undefined)) return { skip: 'malformed' };
  if (rawContract.decimal !== undefined && rawContract.decimal !== null && Number.parseInt(rawContract.decimal, 16) !== DECIMALS) return { skip: 'malformed' };
  const ts = Date.parse(metadata?.blockTimestamp ?? '');
  if (Number.isNaN(ts)) return { skip: 'malformed' };
  const w = wallet.toLowerCase();
  const out = from.toLowerCase() === w;
  const inn = (to ?? '').toLowerCase() === w;
  if (!out && !inn) return { skip: 'unrelated' };
  if (ts > windowMs.to) return { skip: 'outside' };
  if (ts < windowMs.from) return { skip: 'before' };
  return {
    item: {
      txHash: hash.toLowerCase(),
      blockNumber: Number.parseInt(blockNum, 16),
      timestamp: new Date(ts).toISOString(),
      direction: out && inn ? 'self' : out ? 'out' : 'in',
      kind: row.category, // external: sent by an account; internal: sent by a contract call
      from: from.toLowerCase(),
      to: to === null ? null : to.toLowerCase(),
      rawAmount: BigInt(rawContract.value).toString(),
      decimals: DECIMALS,
      uniqueId: typeof row.uniqueId === 'string' ? row.uniqueId : null,
    },
  };
}

/**
 * @param {{ apiKey: string, fetchImpl?: typeof fetch, retries?: number, now?: () => number, sleep?: (ms: number) => Promise<void> }} options
 */
export function createAlchemyAdapter({
  apiKey,
  fetchImpl = globalThis.fetch,
  retries = 1,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  if (typeof apiKey !== 'string' || apiKey.length === 0) throw new Error('Alchemy adapter needs an API key');
  const cooldownUntil = {};

  // One HTTP round trip. Returns the parsed JSON body (an object, or an array for a batch).
  async function post(m, payload, signal) {
    if (now() < (cooldownUntil[m.subdomain] ?? 0)) throw fail('rate_limited', 'Alchemy rate limit reached. Try again later.');
    const url = `https://${m.subdomain}.g.alchemy.com/v2`;
    for (let attempt = 0; ; attempt += 1) {
      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(payload),
          signal,
          redirect: 'error',
        });
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError' || err?.name === 'TimeoutError') throw fail('timeout', 'Alchemy did not answer in time.');
        if (attempt < retries) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw fail('outage', 'Alchemy could not be reached.');
      }
      if (res.status === 429) {
        const s = Number(res.headers?.get?.('retry-after'));
        cooldownUntil[m.subdomain] = now() + (Number.isFinite(s) && s > 0 ? Math.min(s, 300) * 1000 : DEFAULT_COOLDOWN_MS);
        throw fail('rate_limited', 'Alchemy rate limit reached. Try again later.');
      }
      if (res.status === 401 || res.status === 403) throw fail('auth_failed', 'Alchemy refused the request.');
      if (res.status >= 500) {
        if (attempt < retries && !signal?.aborted) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw fail('outage', 'Alchemy is unavailable.');
      }
      let body;
      try {
        body = await res.json();
      } catch {
        throw fail('invalid_response', 'Alchemy returned an unreadable response.');
      }
      if (!res.ok && !body?.error) throw fail('invalid_response', 'Alchemy returned an unexpected status.');
      return body;
    }
  }

  function unwrap(m, body, id) {
    if (body?.error) {
      const code = body.error.code;
      if (code === 429) {
        cooldownUntil[m.subdomain] = now() + DEFAULT_COOLDOWN_MS;
        throw fail('rate_limited', 'Alchemy rate limit reached. Try again later.');
      }
      if (code === -32601) throw fail('unsupported_network', 'Alchemy does not support this method on this network.');
      throw fail('invalid_response', 'Alchemy rejected the request.');
    }
    if (body?.id !== id || body?.result === undefined) throw fail('invalid_response', 'Alchemy returned an unexpected response.');
    return body.result;
  }

  async function rpc(m, method, params, signal) {
    return unwrap(m, await post(m, { jsonrpc: '2.0', id: 1, method, params }, signal), 1);
  }

  // Batched JSON-RPC; results come back in request order, matched by id.
  async function rpcBatch(m, calls, signal) {
    if (calls.length === 0) return [];
    const body = await post(m, calls.map(([method, params], i) => ({ jsonrpc: '2.0', id: i + 1, method, params })), signal);
    if (!Array.isArray(body)) {
      unwrap(m, body, 0); // a whole-batch error
      throw fail('invalid_response', 'Alchemy returned an unexpected batch response.');
    }
    const byId = new Map(body.map((r) => [r?.id, r]));
    return calls.map((_, i) => unwrap(m, byId.get(i + 1), i + 1));
  }

  // Like rpcBatch, but a failure of one call (for example eth_call on a contract with no such
  // function) is null for that call. A failure of the whole batch still throws.
  async function rpcBatchSettled(m, calls, signal) {
    const body = await post(m, calls.map(([method, params], i) => ({ jsonrpc: '2.0', id: i + 1, method, params })), signal);
    if (!Array.isArray(body)) {
      unwrap(m, body, 0);
      throw fail('invalid_response', 'Alchemy returned an unexpected batch response.');
    }
    const byId = new Map(body.map((r) => [r?.id, r]));
    return calls.map((_, i) => {
      const r = byId.get(i + 1);
      if (!r || r.error || !('result' in r)) return null;
      return r.result;
    });
  }

  // eth_call at the latest block. Success or a revert message. No asset changes.
  async function ethCallFallback(m, tx, signal) {
    const body = await post(m, { jsonrpc: '2.0', id: 1, method: 'eth_call', params: [tx, 'latest'] }, signal);
    if (body?.error && body.error.code === 429) throw fail('rate_limited', 'Alchemy rate limit reached. Try again later.');
    let error = null;
    if (body?.error) {
      if (body.error.code === -32601) throw fail('unsupported_network', 'Alchemy does not support this method on this network.');
      // A revert answers with an error that carries a message. Anything else is not a simulation result.
      const msg = typeof body.error.message === 'string' ? body.error.message : '';
      if (!/revert|execution|insufficient|out of gas|invalid opcode/i.test(msg)) throw fail('invalid_response', 'Alchemy could not run the call.');
      error = msg.slice(0, 200);
    } else if (typeof body?.result !== 'string' || !/^0x[0-9a-fA-F]*$/.test(body.result)) throw fail('invalid_response', 'Alchemy returned an unreadable call result.');
    return {
      kind: 'simulation',
      ecosystem: 'evm',
      success: error === null,
      error,
      logs: [],
      unitsConsumed: null,
      slot: null,
      changes: [],
      droppedChanges: 0,
      changesUnavailable: true,
      complete: false,
    };
  }

  function target(network) {
    if (network?.id === 'solana-mainnet' && network.ecosystem === 'solana') return SOLANA;
    const m = ALCHEMY_NETWORKS[network?.id];
    if (!m || network.ecosystem !== 'evm' || network.chainId !== m.chainId) throw fail('unsupported_network', 'Alchemy native transfers are not covered on this network.');
    return m;
  }

  async function direction(m, address, side, pageKey, signal) {
    const req = {
      fromBlock: '0x0',
      toBlock: 'latest',
      category: m.internal ? ['external', 'internal'] : ['external'],
      order: 'desc',
      withMetadata: true,
      excludeZeroValue: true,
      maxCount: `0x${PAGE_SIZE.toString(16)}`,
      [side === 'out' ? 'fromAddress' : 'toAddress']: address,
    };
    if (pageKey) req.pageKey = pageKey;
    const result = await rpc(m, 'alchemy_getAssetTransfers', [req], signal);
    if (!result || !Array.isArray(result.transfers)) throw fail('invalid_response', 'Alchemy returned an unreadable transfer list.');
    return { transfers: result.transfers, pageKey: typeof result.pageKey === 'string' && result.pageKey ? result.pageKey : null };
  }

  // Solana: SOL balance changes of the wallet account, one per transaction,
  // read from meta.preBalances and meta.postBalances (exact lamports).
  // A change includes fees the wallet paid and rent, so it is reported as a
  // balance change, not as a transfer between two parties.
  async function solanaBalanceChanges({ address, cursor, w, windowMs, signal }) {
    const before = cursor ? decodeSolanaCursor(cursor) : null;
    const opts = { limit: SOLANA_PAGE_SIZE, commitment: 'finalized' };
    if (before) opts.before = before;
    const sigs = await rpc(SOLANA, 'getSignaturesForAddress', [address, opts], signal);
    if (!Array.isArray(sigs)) throw fail('invalid_response', 'Alchemy returned an unreadable signature list.');

    let malformedRows = 0;
    let reachedStart = false;
    const wanted = [];
    for (const s of sigs) {
      if (!SIG_RE.test(s?.signature ?? '') || !Number.isInteger(s?.blockTime) || !Number.isInteger(s?.slot)) {
        malformedRows += 1;
        continue;
      }
      const ts = s.blockTime * 1000;
      if (ts > windowMs.to) continue;
      if (ts < windowMs.from) {
        reachedStart = true;
        break;
      }
      wanted.push(s);
    }
    const txs = await rpcBatch(SOLANA, wanted.map((s) => ['getTransaction', [s.signature, { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'finalized' }]]), signal);

    const items = [];
    let unrelatedRows = 0;
    let unchangedRows = 0;
    wanted.forEach((s, i) => {
      const r = normaliseSolanaChange(txs[i], s, address);
      if (r.skip === 'malformed') malformedRows += 1;
      else if (r.skip === 'unrelated') unrelatedRows += 1;
      else if (r.skip === 'unchanged') unchangedRows += 1;
      else items.push(r.item);
    });
    const last = sigs[sigs.length - 1];
    const nextCursor = !reachedStart && sigs.length === SOLANA_PAGE_SIZE && SIG_RE.test(last?.signature ?? '') ? encodeCursor({ before: last.signature }) : null;
    const limitations = ['balance_changes_include_fees'];
    if (nextCursor) limitations.push('more_pages');
    if (malformedRows) limitations.push('malformed_rows_skipped');
    if (unrelatedRows) limitations.push('unrelated_rows_skipped');
    const windowComplete = !nextCursor && malformedRows === 0 && unrelatedRows === 0;
    return {
      kind: 'native_transfers',
      window: { from: w.from, to: w.to },
      symbol: 'SOL',
      items,
      nextCursor,
      windowComplete,
      malformedRows,
      unrelatedRows,
      unchangedRows,
      coverage: { externalTransfers: true, internalTransfers: true, balanceChanges: true },
      limitations,
      complete: windowComplete,
    };
  }

  function evmTarget(network) {
    const m = ALCHEMY_NETWORKS[network?.id];
    if (!m || network.ecosystem !== 'evm' || network.chainId !== m.chainId) throw fail('unsupported_network', 'Alchemy on-chain reads are not covered on this network.');
    return m;
  }

  const pad = (addr) => addr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const hexToDec = (h) => (typeof h === 'string' && HEX_RE.test(h) ? BigInt(h).toString() : null);

  return {
    id: 'alchemy',
    coverage: Object.fromEntries([
      ...Object.keys(ALCHEMY_NETWORKS).map((id) => [id, ['native_transfers', 'allowance', 'tx_receipt', 'evm_contract', 'simulation']]),
      ['solana-mainnet', ['native_transfers', 'token_accounts', 'solana_tx', 'lookup_tables', 'latest_blockhash', 'mint_info', 'simulation']],
    ]),

    // Solana: every SPL Token and Token-2022 account the wallet owns, with its
    // delegate and close authority, plus each mint's authorities and extensions.
    // Both programs are read at finalized commitment. A failure of either is a
    // failure of the whole read: a partial list could hide a delegate.
    async tokenAccounts({ network, address, signal }) {
      if (target(network) !== SOLANA) throw fail('unsupported_network', 'Token accounts are a Solana read.');
      if (!PUBKEY_RE.test(address ?? '')) throw fail('invalid_response', 'Owner is not a Solana address.');
      const opts = { encoding: 'jsonParsed', commitment: 'finalized' };
      const lists = await rpcBatch(SOLANA, TOKEN_PROGRAMS.map((p) => ['getTokenAccountsByOwner', [address, { programId: p }, opts]]), signal);
      const items = [];
      let malformedRows = 0;
      let slot = null;
      lists.forEach((r, i) => {
        if (!Number.isInteger(r?.context?.slot) || !Array.isArray(r?.value)) throw fail('invalid_response', 'Alchemy returned an unreadable token account list.');
        slot = Math.min(slot ?? r.context.slot, r.context.slot);
        for (const entry of r.value) {
          const n = normaliseTokenAccount(entry, address, TOKEN_PROGRAMS[i]);
          if (n.item) items.push(n.item);
          else malformedRows += 1;
        }
      });
      const mints = [...new Set(items.map((t) => t.mint))];
      const mintInfo = {};
      for (let i = 0; i < mints.length; i += 100) {
        const chunk = mints.slice(i, i + 100);
        const r = await rpc(SOLANA, 'getMultipleAccounts', [chunk, opts], signal);
        if (!Array.isArray(r?.value) || r.value.length !== chunk.length) throw fail('invalid_response', 'Alchemy returned an unreadable mint list.');
        chunk.forEach((m, j) => { mintInfo[m] = normaliseMint(r.value[j], m); });
      }
      const limitations = malformedRows ? ['malformed_rows_skipped'] : [];
      return { kind: 'token_accounts', slot, items, mints: mintInfo, malformedRows, limitations, complete: malformedRows === 0 };
    },

    // One finalized Solana transaction (json encoding, versions up to 1), or found: false.
    async solanaTx({ network, signature, signal }) {
      if (target(network) !== SOLANA) throw fail('unsupported_network', 'Not a Solana network.');
      if (!SIG_RE.test(signature ?? '')) throw fail('invalid_response', 'Not a Solana transaction signature.');
      const [tx, blockHeight] = await rpcBatch(SOLANA, [
        ['getTransaction', [signature, { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'finalized' }]],
        ['getBlockHeight', [{ commitment: 'finalized' }]],
      ], signal);
      if (!Number.isInteger(blockHeight)) throw fail('invalid_response', 'Alchemy returned an unreadable block height.');
      return { kind: 'solana_tx', signature, found: tx !== null, tx, blockHeight, complete: true };
    },

    // Address lookup tables for a v0 transaction, read at finalized commitment.
    async lookupTables({ network, addresses, signal }) {
      if (target(network) !== SOLANA) throw fail('unsupported_network', 'Not a Solana network.');
      const list = (addresses ?? []).filter((a) => PUBKEY_RE.test(a)).slice(0, 32);
      if (!list.length) return { kind: 'lookup_tables', tables: {}, complete: true };
      const r = await rpc(SOLANA, 'getMultipleAccounts', [list, { encoding: 'jsonParsed', commitment: 'finalized' }], signal);
      if (!Array.isArray(r?.value) || r.value.length !== list.length) throw fail('invalid_response', 'Alchemy returned an unreadable lookup table list.');
      const tables = {};
      list.forEach((a, i) => {
        const info = r.value[i]?.data?.parsed?.type === 'lookupTable' ? r.value[i].data.parsed.info : null;
        tables[a] = Array.isArray(info?.addresses) && info.addresses.every((x) => PUBKEY_RE.test(x)) ? info.addresses : null;
      });
      return { kind: 'lookup_tables', tables, complete: Object.values(tables).every(Boolean) };
    },

    // Latest finalized blockhash, for a transaction the user's wallet will sign.
    async latestBlockhash({ network, signal }) {
      if (target(network) !== SOLANA) throw fail('unsupported_network', 'Not a Solana network.');
      const r = await rpc(SOLANA, 'getLatestBlockhash', [{ commitment: 'finalized' }], signal);
      if (!PUBKEY_RE.test(r?.value?.blockhash ?? '') || !Number.isInteger(r?.value?.lastValidBlockHeight)) throw fail('invalid_response', 'Alchemy returned an unreadable blockhash.');
      return { kind: 'latest_blockhash', blockhash: r.value.blockhash, lastValidBlockHeight: r.value.lastValidBlockHeight, slot: r.context?.slot ?? null, complete: true };
    },

    // ERC-20 allowance(owner, spender) read on-chain at one block, for each pair.
    // A token that returns no data (not an ERC-20 contract) gives rawAllowance null.
    async allowances({ network, address, pairs, signal }) {
      const m = evmTarget(network);
      if (!ADDR_RE.test(address ?? '')) throw fail('invalid_response', 'Owner address is not an EVM address.');
      const list = (pairs ?? []).filter((p) => ADDR_RE.test(p?.token ?? '') && ADDR_RE.test(p?.spender ?? ''));
      const block = await rpc(m, 'eth_blockNumber', [], signal);
      if (!HEX_RE.test(block ?? '')) throw fail('invalid_response', 'Alchemy returned an unreadable block number.');
      const results = await rpcBatch(
        m,
        list.map((p) => ['eth_call', [{ to: p.token, data: `0xdd62ed3e${pad(address)}${pad(p.spender)}` }, block]]),
        signal,
      );
      return {
        kind: 'allowances',
        blockRef: String(parseInt(block, 16)),
        items: list.map((p, i) => ({
          token: p.token.toLowerCase(),
          spender: p.spender.toLowerCase(),
          // Exactly 32 bytes is an ERC-20 answer. Anything else is not readable as an allowance.
          rawAllowance: typeof results[i] === 'string' && /^0x[0-9a-fA-F]{64}$/.test(results[i]) ? hexToDec(results[i]) : null,
        })),
        complete: true,
      };
    },

    // Simulation. Nothing is signed or sent. EVM uses alchemy_simulateAssetChanges and needs the
    // sending wallet. Solana uses simulateTransaction with signatures not verified and a fresh
    // blockhash. A simulation shows what the provider's node computed now. State can change before
    // the user signs, so the result is never a guarantee.
    async simulation({ network, from, to, value, data, transaction, signal }) {
      const t = target(network);
      if (t === SOLANA) {
        if (typeof transaction !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(transaction)) throw fail('invalid_response', 'The transaction is not base64.');
        const r = await rpc(SOLANA, 'simulateTransaction', [transaction, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'processed' }], signal);
        const v = r?.value;
        if (!v || typeof v !== 'object' || !('err' in v)) throw fail('invalid_response', 'Alchemy returned an unreadable simulation.');
        const logs = Array.isArray(v.logs) ? v.logs.filter((l) => typeof l === 'string').slice(0, 40).map((l) => l.slice(0, 200)) : [];
        return {
          kind: 'simulation',
          ecosystem: 'solana',
          success: v.err === null,
          error: v.err === null ? null : JSON.stringify(v.err).slice(0, 200),
          logs,
          unitsConsumed: Number.isInteger(v.unitsConsumed) ? v.unitsConsumed : null,
          slot: Number.isInteger(r?.context?.slot) ? r.context.slot : null,
          changes: [],
          complete: true,
        };
      }
      if (!ADDR_RE.test(from ?? '') || !ADDR_RE.test(to ?? '')) throw fail('missing_data', 'A simulation needs the sending wallet and the target.');
      const tx = { from, to };
      if (typeof value === 'string' && /^\d+$/.test(value) && value !== '0') tx.value = `0x${BigInt(value).toString(16)}`;
      if (typeof data === 'string' && /^0x([0-9a-fA-F]{2})+$/.test(data)) tx.data = data;
      let r;
      try {
        r = await rpc(t, 'alchemy_simulateAssetChanges', [tx], signal);
        if (!r || typeof r !== 'object' || !Array.isArray(r.changes)) throw fail('invalid_response', 'Alchemy returned an unreadable simulation.');
      } catch (err) {
        if (!(err instanceof ProviderError) || ['timeout', 'rate_limited', 'auth_failed'].includes(err.errorType)) throw err;
        // Asset change simulation is not available for this key or network. A plain call at the latest
        // block still says whether the transaction would revert. It lists no asset changes, and says so.
        return ethCallFallback(t, tx, signal);
      }
      const changes = [];
      for (const c of r.changes.slice(0, 50)) {
        if (!c || typeof c !== 'object' || !['TRANSFER', 'APPROVE'].includes(c.changeType) || !['NATIVE', 'ERC20', 'ERC721', 'ERC1155', 'SPECIAL_NFT'].includes(c.assetType)) continue;
        changes.push({
          assetType: c.assetType,
          changeType: c.changeType,
          from: typeof c.from === 'string' ? c.from.toLowerCase() : null,
          to: typeof c.to === 'string' ? c.to.toLowerCase() : null,
          contractAddress: typeof c.contractAddress === 'string' ? c.contractAddress.toLowerCase() : null,
          symbol: typeof c.symbol === 'string' ? c.symbol.slice(0, 40) : null,
          decimals: Number.isInteger(c.decimals) ? c.decimals : null,
          rawAmount: typeof c.rawAmount === 'string' && /^\d+$/.test(c.rawAmount) ? c.rawAmount : null,
          tokenId: typeof c.tokenId === 'string' ? c.tokenId.slice(0, 80) : null,
        });
      }
      return {
        kind: 'simulation',
        ecosystem: 'evm',
        success: !r.error,
        error: r.error ? String(r.error.message ?? 'Reverted').slice(0, 200) : null,
        logs: [],
        unitsConsumed: typeof r.gas === 'string' && HEX_RE.test(r.gas) ? Number(BigInt(r.gas)) : null,
        slot: null,
        changes,
        droppedChanges: r.changes.length - changes.length,
        complete: true,
      };
    },

    // One EVM address, read on-chain at one block: is code deployed, is it a proxy, and the ERC-20
    // decimals and total supply when the contract answers them. A call that fails or answers in an
    // unexpected shape is null, never a guess.
    async evmContract({ network, address, signal }) {
      const m = evmTarget(network);
      if (!ADDR_RE.test(address ?? '')) throw fail('invalid_response', 'Not an EVM address.');
      const block = await rpc(m, 'eth_blockNumber', [], signal);
      if (!HEX_RE.test(block ?? '')) throw fail('invalid_response', 'Alchemy returned an unreadable block number.');
      const calls = [
        ['eth_getCode', [address, block]],
        ['eth_getStorageAt', [address, EIP1967_IMPLEMENTATION_SLOT, block]],
        ['eth_getStorageAt', [address, LEGACY_IMPLEMENTATION_SLOT, block]],
        ['eth_call', [{ to: address, data: '0x313ce567' }, block]],
        ['eth_call', [{ to: address, data: '0x18160ddd' }, block]],
      ];
      const [code, slot, legacySlot, dec, supply] = await rpcBatchSettled(m, calls, signal);
      if (typeof code !== 'string' || !HEX_RE.test(code) && code !== '0x') throw fail('invalid_response', 'Alchemy returned unreadable contract code.');
      // EIP-7702: an ordinary account can carry 0xef0100 followed by a 20 byte address. It is not a deployed contract.
      const delegation = /^0xef0100([0-9a-f]{40})$/i.exec(code);
      const isContract = code !== '0x' && !delegation;
      const proxy = isContract ? proxyOf(code, slot, legacySlot) : null;
      const word = (v) => (typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v) ? BigInt(v) : null);
      const d = word(dec);
      return {
        kind: 'evm_contract',
        blockRef: String(parseInt(block, 16)),
        isContract,
        delegatedTo: delegation ? `0x${delegation[1].toLowerCase()}` : null,
        codeBytes: code === '0x' ? 0 : (code.length - 2) / 2,
        proxy,
        decimals: d !== null && d <= 255n ? Number(d) : null,
        totalSupply: word(supply) === null ? null : word(supply).toString(),
        complete: true,
      };
    },

    // One Solana mint, read at finalized commitment: authorities and Token-2022 extensions.
    async mintInfo({ network, address, signal }) {
      if (target(network) !== SOLANA) throw fail('unsupported_network', 'Mint reads are a Solana read.');
      if (!PUBKEY_RE.test(address ?? '')) throw fail('invalid_response', 'Not a Solana address.');
      const r = await rpc(SOLANA, 'getMultipleAccounts', [[address], { encoding: 'jsonParsed', commitment: 'finalized' }], signal);
      if (!Array.isArray(r?.value) || r.value.length !== 1 || !Number.isInteger(r?.context?.slot)) throw fail('invalid_response', 'Alchemy returned an unreadable mint.');
      return { kind: 'mint_info', slot: r.context.slot, mint: normaliseMint(r.value[0], address), complete: true };
    },

    // A transaction and its receipt, as the chain reports them. null fields when not yet mined.
    async txReceipt({ network, hash, signal }) {
      const m = evmTarget(network);
      if (!HASH_RE.test(hash ?? '')) throw fail('invalid_response', 'Not a transaction hash.');
      const [tx, receipt] = await rpcBatch(m, [['eth_getTransactionByHash', [hash]], ['eth_getTransactionReceipt', [hash]]], signal);
      const norm = (v) => (typeof v === 'string' ? v.toLowerCase() : null);
      return {
        kind: 'tx_receipt',
        hash: hash.toLowerCase(),
        found: tx !== null,
        tx: tx && {
          chainId: hexToDec(tx.chainId),
          from: norm(tx.from),
          to: norm(tx.to),
          value: hexToDec(tx.value),
          data: norm(tx.input),
          blockNumber: hexToDec(tx.blockNumber),
        },
        receipt: receipt && { status: receipt.status === '0x1' ? 'success' : receipt.status === '0x0' ? 'reverted' : null, blockNumber: hexToDec(receipt.blockNumber) },
        complete: true,
      };
    },

    // Newest first, per direction. One page holds up to 100 transfers sent and
    // 100 received. Ordering is exact within a page; a later page can hold a
    // transfer newer than the oldest item of an earlier page in the other direction.
    async nativeTransfers({ network, address, cursor, window, signal }) {
      const m = target(network);
      const w = resolveWindow(window, now());
      const windowMs = { from: Date.parse(w.from), to: Date.parse(w.to) };
      if (m === SOLANA) return solanaBalanceChanges({ address, cursor, w, windowMs, signal });
      const state = cursor ? decodeCursor(cursor) : { out: null, in: null };
      const sides = ['out', 'in'].filter((s) => state[s] !== 'done');
      const pages = await Promise.all(sides.map((s) => direction(m, address, s, state[s], signal)));

      const items = [];
      const seen = new Set();
      let malformedRows = 0;
      let unrelatedRows = 0;
      const next = { out: 'done', in: 'done' };
      sides.forEach((side, i) => {
        let reachedStart = false;
        for (const row of pages[i].transfers) {
          const r = normaliseNativeTransfer(row, address, windowMs);
          if (r.skip === 'malformed') malformedRows += 1;
          else if (r.skip === 'unrelated') unrelatedRows += 1;
          else if (r.skip === 'before') reachedStart = true;
          else if (r.item) {
            const key = r.item.uniqueId ?? `${r.item.txHash}:${r.item.kind}:${r.item.from}:${r.item.to}:${r.item.rawAmount}`;
            if (seen.has(key)) continue; // self transfers appear in both directions
            seen.add(key);
            items.push(r.item);
          }
        }
        next[side] = reachedStart || !pages[i].pageKey ? 'done' : pages[i].pageKey;
      });
      items.sort((a, b) => b.blockNumber - a.blockNumber);
      const nextCursor = next.out === 'done' && next.in === 'done' ? null : encodeCursor(next);
      const limitations = [];
      if (!m.internal) limitations.push('internal_transfers_not_covered');
      if (nextCursor) limitations.push('more_pages');
      if (malformedRows) limitations.push('malformed_rows_skipped');
      if (unrelatedRows) limitations.push('unrelated_rows_skipped');
      const windowComplete = !nextCursor && malformedRows === 0 && unrelatedRows === 0;
      return {
        kind: 'native_transfers',
        window: { from: w.from, to: w.to },
        symbol: m.symbol,
        items,
        nextCursor,
        windowComplete,
        malformedRows,
        unrelatedRows,
        coverage: { externalTransfers: true, internalTransfers: m.internal },
        limitations,
        complete: windowComplete && m.internal,
      };
    },
  };
}
