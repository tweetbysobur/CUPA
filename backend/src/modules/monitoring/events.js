// Turns normalised provider items into monitoring events (Phase 4).
//
// An event is an observation, never a finding. Every field comes from the
// provider item; nothing missing is filled in. The dedup key is built from
// provider fields only, so the same item seen in two overlapping windows maps
// to the same key and is stored once.
import { createHash } from 'node:crypto';

const MAX_KEY = 512;

function key(parts) {
  const k = parts.map((p) => (p === null || p === undefined ? '' : String(p))).join(':');
  return k.length <= MAX_KEY ? k : `sha256:${createHash('sha256').update(k).digest('hex')}`;
}

const lower = (ecosystem, v) => (typeof v === 'string' && ecosystem === 'evm' ? v.toLowerCase() : v);
const direction = (d) => (d === 'in' || d === 'out' || d === 'self' ? d : null);
const blockRef = (n) => (Number.isSafeInteger(n) ? String(n) : null);

// History capabilities polled with a time window and cursor.
export const HISTORY_CAPABILITIES = [
  { capability: 'native_transfers', eventType: 'native_transfer' },
  { capability: 'activity', eventType: 'token_transfer' },
  { capability: 'dex_trades', eventType: 'dex_trade' },
];
// Snapshot capabilities compared with the previous run.
// EVM: ERC-20 approvals from the provider index. Solana: token account delegates read on-chain.
export const SNAPSHOT_CAPABILITIES = [{ capability: 'approvals', ecosystem: 'evm' }, { capability: 'token_accounts', ecosystem: 'solana' }];
export const MONITORED_CAPABILITIES = [...HISTORY_CAPABILITIES.map((c) => c.capability), ...SNAPSHOT_CAPABILITIES.map((c) => c.capability)];
// What a wallet network of one ecosystem is expected to be monitored for. A
// Solana network is never marked partial for lacking EVM approvals, or the reverse.
export const monitoredFor = (ecosystem) => [...HISTORY_CAPABILITIES.map((c) => c.capability), ...SNAPSHOT_CAPABILITIES.filter((c) => c.ecosystem === ecosystem).map((c) => c.capability)];

export function historyEvent(capability, item, { ecosystem }) {
  const tx = lower(ecosystem, item.txHash);
  if (capability === 'native_transfers') {
    return {
      eventType: 'native_transfer',
      dedupKey: key(['native', item.uniqueId ?? key([tx, item.kind, lower(ecosystem, item.from), lower(ecosystem, item.to), item.rawAmount])]),
      txHash: tx,
      blockRef: blockRef(item.blockNumber),
      occurredAt: item.timestamp,
      direction: direction(item.direction),
    };
  }
  if (capability === 'activity') {
    // CoinGecko gives no log index, so two identical transfers in one
    // transaction share a key. Documented limitation.
    return {
      eventType: 'token_transfer',
      dedupKey: key(['token', tx, lower(ecosystem, item.token?.address), lower(ecosystem, item.from), lower(ecosystem, item.to), item.rawAmount, item.direction]),
      txHash: tx,
      blockRef: blockRef(item.blockNumber),
      occurredAt: item.timestamp,
      direction: direction(item.direction),
    };
  }
  if (capability === 'dex_trades') {
    return {
      eventType: 'dex_trade',
      dedupKey: key(['trade', tx, lower(ecosystem, item.pool?.address), lower(ecosystem, item.from?.token), lower(ecosystem, item.to?.token), item.from?.amount, item.to?.amount]),
      txHash: tx,
      blockRef: blockRef(item.blockNumber),
      occurredAt: item.timestamp,
      direction: null,
    };
  }
  throw new Error(`not a history capability: ${capability}`);
}

export const approvalKey = (item) => `${item.token.address}|${item.spender.address}`;

/**
 * Compare the current approval list with the keys stored at the last run.
 * The first run records every approval as observed, marked as a baseline.
 */
export function approvalEvents(items, previousKeys, { runId }) {
  const baseline = previousKeys === null;
  const prev = new Set(previousKeys ?? []);
  const current = new Map(items.map((i) => [approvalKey(i), i]));
  const events = [];
  for (const [k, item] of current) {
    if (prev.has(k)) continue;
    events.push({
      eventType: 'approval_observed',
      // A re-approval after removal is a new observation: key by its own tx or time.
      dedupKey: key(['approval', k, item.txHash ?? item.approvedAt ?? runId]),
      txHash: item.txHash ?? null,
      blockRef: null,
      occurredAt: item.approvedAt,
      direction: null,
      evidence: { ...item, baseline },
    });
  }
  for (const k of prev) {
    if (current.has(k)) continue;
    const [token, spender] = k.split('|');
    events.push({
      eventType: 'approval_removed',
      dedupKey: key(['approval_removed', k, runId]),
      txHash: null,
      blockRef: null,
      // The provider no longer lists it. When it was revoked is not known.
      occurredAt: null,
      direction: null,
      evidence: { token: { address: token }, spender: { address: spender }, note: 'No longer listed by the provider. Revocation time not reported.' },
    });
  }
  return { events, keys: [...current.keys()] };
}

export const delegateKey = (a) => `${a.tokenAccount}|${a.delegate}`;

/**
 * Solana: compare the token account delegates read on-chain now with the keys
 * stored at the last run. Unlike the EVM approval index, the read is a complete
 * on-chain read at one slot, so a delegate missing from it was removed (revoked,
 * replaced or the account closed) by that slot. The first run is a baseline.
 */
export function delegateEvents(read, previousKeys, { runId }) {
  const baseline = previousKeys === null;
  const prev = new Set(previousKeys ?? []);
  const current = new Map(read.items.filter((a) => a.delegate && BigInt(a.delegatedAmount ?? '0') > 0n).map((a) => [delegateKey(a), a]));
  const events = [];
  for (const [k, a] of current) {
    if (prev.has(k)) continue;
    events.push({
      eventType: 'delegate_observed',
      dedupKey: key(['delegate', k, String(read.slot ?? runId)]),
      txHash: null,
      blockRef: read.slot === null || read.slot === undefined ? null : String(read.slot),
      // The read shows the delegate at this slot, not when the Approve ran.
      occurredAt: null,
      direction: null,
      evidence: { tokenAccount: a.tokenAccount, mint: a.mint, program: a.program, delegate: a.delegate, delegatedAmount: a.delegatedAmount, rawAmount: a.rawAmount, decimals: a.decimals, slot: read.slot, baseline },
    });
  }
  for (const k of prev) {
    if (current.has(k)) continue;
    const [tokenAccount, delegate] = k.split('|');
    events.push({
      eventType: 'delegate_removed',
      dedupKey: key(['delegate_removed', k, String(read.slot ?? runId)]),
      txHash: null,
      blockRef: read.slot === null || read.slot === undefined ? null : String(read.slot),
      occurredAt: null,
      direction: null,
      evidence: { tokenAccount, delegate, slot: read.slot, note: 'Not present in the on-chain read at this slot. The revoking transaction is not identified.' },
    });
  }
  return { events, keys: [...current.keys()] };
}
