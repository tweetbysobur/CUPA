// Live activity alerts (Dec 12). Runs in the worker, after a monitoring run stores new events.
//
// One alert per transaction a monitored address took part in: received, sent, swapped,
// or a new or removed approval or delegate. Only events this run newly stored are used,
// so a repeated or overlapping window never alerts twice, and the (user, dedup_key)
// unique key backs that up.
//
// A few deterministic risk checks run on each new transaction, capped per run:
//   * the token received or bought: GoPlus token security, scored by heldTokenSecurity
//   * EVM only: the other address, GoPlus address security, scored by walletAddressReputation
// A high or critical result makes the alert high priority. A check that could not run is
// said so in the alert and is never read as clean. The rules are the same ones the
// assessment uses; nothing here calls a language model.
//
// Routine alerts follow the user's "Wallet activity" switch. High priority ones always go.
// Approval and delegate risk stays with the assessment, which runs right after this run
// and opens a finding, so this module never scores approvals itself.

import { heldTokenSecurity, walletAddressReputation } from '../security/rules.js';
import { planDeliveries } from './delivery.js';
import { guardianPath } from './guardian-link.js';

export const MAX_ACTIVITY_ALERTS = 10;
export const MAX_RISK_LOOKUPS = 5;
const RISKY = new Set(['high', 'critical']);

const EXPLORERS = {
  'solana-mainnet': ['Solscan', 'https://solscan.io'],
  ethereum: ['Etherscan', 'https://etherscan.io'],
  base: ['Basescan', 'https://basescan.org'],
  arbitrum: ['Arbiscan', 'https://arbiscan.io'],
  'bnb-smart-chain': ['BscScan', 'https://bscscan.com'],
  polygon: ['PolygonScan', 'https://polygonscan.com'],
  monad: ['Monadscan', 'https://monadscan.com'],
};
const TX_RE = { evm: /^0x[0-9a-f]{64}$/, solana: /^[1-9A-HJ-NP-Za-km-z]{64,90}$/ };

export function explorerLine(networkId, ecosystem, txHash) {
  const e = EXPLORERS[networkId];
  if (!e || typeof txHash !== 'string' || !TX_RE[ecosystem]?.test(txHash)) return null;
  return `View on ${e[0]}: ${e[1]}/tx/${txHash}`;
}

// Raw integer amount to a short decimal string: up to 6 decimals, trailing zeros removed.
export function formatUnits(raw, decimals) {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isInteger(decimals) || decimals < 0) return null;
  const v = BigInt(raw);
  if (decimals === 0) return groupInt(v.toString());
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  const frac = (v % base).toString().padStart(decimals, '0').slice(0, 6).replace(/0+$/, '');
  if (whole === 0n && !frac) return '<0.000001';
  return frac ? `${groupInt(whole.toString())}.${frac}` : groupInt(whole.toString());
}

function groupInt(s) {
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Decimal string from a provider (CoinGecko trades) to the same short form.
export function formatDecimal(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n > 0 && n < 0.000001) return '<0.000001';
  return n.toLocaleString('en-US', { maximumFractionDigits: n >= 1 ? 4 : 6 });
}

const isoOf = (d) => (d instanceof Date ? d.toISOString() : typeof d === 'string' ? d : null);
const evidence = (e) => (e && typeof e.evidence === 'object' && e.evidence !== null ? e.evidence : {});

function tokenLabel(token) {
  return token?.symbol || token?.address || 'a token';
}

/**
 * Groups one run's new events into transactions and describes each one.
 * Pure: the same events always give the same items.
 */
export function activityItems(events, { ecosystem, nativeSymbol }) {
  const byTx = new Map();
  const loose = [];
  for (const e of events) {
    if (e.txHash) {
      if (!byTx.has(e.txHash)) byTx.set(e.txHash, []);
      byTx.get(e.txHash).push(e);
    } else loose.push(e);
  }
  const items = [];

  for (const [txHash, list] of byTx) {
    const at = list.map((e) => isoOf(e.occurredAt)).filter(Boolean).sort().at(-1) ?? null;
    const ids = list.map((e) => e.id);
    const tokens = list.filter((e) => e.eventType === 'token_transfer').map(evidence);
    const symbolOf = (address) => {
      const t = tokens.find((x) => typeof x.token?.address === 'string' && typeof address === 'string' && x.token.address.toLowerCase() === address.toLowerCase());
      return t?.token?.symbol || null;
    };

    const trade = list.find((e) => e.eventType === 'dex_trade');
    if (trade) {
      const t = evidence(trade);
      const sold = { amount: formatDecimal(t.from?.amount), token: { address: t.from?.token ?? null, symbol: symbolOf(t.from?.token) } };
      const bought = { amount: formatDecimal(t.to?.amount), token: { address: t.to?.token ?? null, symbol: symbolOf(t.to?.token) } };
      items.push({ kind: 'trade', txHash, at, ids, sold, bought, dex: t.pool?.dex ?? null, anomalous: t.providerFlags?.anomalous === true, checkToken: bought.token.address, counterparty: null });
      continue;
    }

    const moves = tokens.filter((t) => (t.direction === 'in' || t.direction === 'out') && typeof t.rawAmount === 'string' && t.rawAmount !== '0');
    if (moves.length) {
      const incoming = moves.filter((t) => t.direction === 'in');
      const side = incoming.length ? incoming : moves;
      const dir = side[0].direction;
      const parts = side.map((t) => ({ amount: t.token?.decimalsKnown === false ? null : formatUnits(t.rawAmount, t.token?.decimals), token: { address: t.token?.address ?? null, symbol: t.token?.symbol ?? null } }));
      const first = side[0];
      items.push({
        kind: dir === 'in' ? 'receive' : 'send', txHash, at, ids, parts,
        checkToken: dir === 'in' ? first.token?.address ?? null : null,
        counterparty: dir === 'in' ? first.from ?? null : first.to ?? null,
      });
      continue;
    }

    const native = list.find((e) => e.eventType === 'native_transfer');
    if (native) {
      const n = evidence(native);
      if (n.failed === true || (n.direction !== 'in' && n.direction !== 'out')) continue;
      let raw = n.rawAmount;
      // Solana: a balance change out includes the fee. A change that is only the fee is no transfer.
      if (n.kind === 'balance_change' && n.direction === 'out' && typeof n.feePaid === 'string' && /^\d+$/.test(n.feePaid) && /^\d+$/.test(raw ?? '')) {
        const net = BigInt(raw) - BigInt(n.feePaid);
        if (net <= 0n) continue;
        raw = net.toString();
      }
      const amount = formatUnits(raw, n.decimals);
      if (!amount || raw === '0') continue;
      items.push({
        kind: n.direction === 'in' ? 'receive' : 'send', txHash, at, ids,
        parts: [{ amount, token: { address: null, symbol: nativeSymbol } }],
        balanceChange: n.kind === 'balance_change',
        checkToken: null,
        counterparty: ecosystem === 'evm' ? (n.direction === 'in' ? n.from : n.to) ?? null : null,
      });
    }
  }

  for (const e of loose) {
    const v = evidence(e);
    if (v.baseline === true) continue;
    if (e.eventType === 'approval_observed') {
      items.push({ kind: 'approval', at: isoOf(e.occurredAt), ids: [e.id], token: v.token ?? {}, spender: v.spender ?? {}, unlimited: v.amountAsReported === 'Unlimited', txHash: e.txHash ?? null });
    } else if (e.eventType === 'approval_removed') {
      items.push({ kind: 'approval_removed', at: null, ids: [e.id], token: v.token ?? {}, spender: v.spender ?? {}, txHash: null });
    } else if (e.eventType === 'delegate_observed') {
      items.push({ kind: 'delegate', at: null, ids: [e.id], tokenAccount: v.tokenAccount ?? null, mint: v.mint ?? null, delegate: v.delegate ?? null, amount: formatUnits(v.delegatedAmount, v.decimals), txHash: null });
    } else if (e.eventType === 'delegate_removed') {
      items.push({ kind: 'delegate_removed', at: null, ids: [e.id], delegate: v.delegate ?? null, txHash: null });
    }
  }
  // Newest first. Items with no time keep their order after the dated ones.
  return items.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
}

/**
 * Runs the capped risk lookups for a list of items. Returns a Map item -> { checks, risky }.
 * checks: [{ about, outcome: 'risk'|'clear'|'unavailable', severity, title, note }]
 */
export async function riskFor(items, { retrieval, network, maxLookups = MAX_RISK_LOOKUPS }) {
  const cache = new Map();
  let used = 0;
  async function lookup(capability, address) {
    const key = `${capability}:${network.ecosystem === 'evm' ? String(address).toLowerCase() : address}`;
    if (cache.has(key)) return cache.get(key);
    if (used >= maxLookups) return null;
    used += 1;
    const r = await retrieval.retrieve([{ network, address }], capability).then((x) => x.networks[0]).catch(() => ({ status: 'unavailable', reason: 'provider_error' }));
    const check = capability === 'token_security' ? heldTokenSecurity(address, r, { ecosystem: network.ecosystem }) : walletAddressReputation(address, r);
    cache.set(key, check);
    return check;
  }
  const read = (about, c) => {
    if (!c) return null;
    if (c.status !== 'completed') return { about, outcome: 'unavailable' };
    if (c.outcome === 'no_issue_detected') return { about, outcome: 'clear' };
    return { about, outcome: 'risk', severity: c.finding.severity, title: c.finding.title, note: c.finding.uncertaintyNote };
  };
  const out = new Map();
  for (const item of items) {
    const checks = [];
    if (item.checkToken) {
      const r = read('token', await lookup('token_security', item.checkToken));
      if (r) checks.push(r);
    }
    if (network.ecosystem === 'evm' && item.counterparty) {
      const r = read('address', await lookup('address_security', item.counterparty));
      if (r) checks.push(r);
    }
    const worst = checks.filter((c) => c.outcome === 'risk' && RISKY.has(c.severity)).map((c) => c.severity);
    out.set(item, { checks, risky: worst.length > 0, severity: worst.includes('critical') ? 'critical' : worst.length ? 'high' : null });
  }
  return out;
}

const amountOf = (p) => `${p.amount ?? 'an amount of'} ${tokenLabel(p.token)}`;

function partsText(parts) {
  if (parts.length === 1) return amountOf(parts[0]);
  return `${amountOf(parts[0])} and ${parts.length - 1} more token${parts.length > 2 ? 's' : ''}`;
}

// A new approval or delegate opens Approval Guardian on it, so the user can revoke it there.
function linkFor(item, { walletId, networkId }) {
  if (item.kind === 'approval') return guardianPath({ walletId, networkId, token: item.token?.address, spender: item.spender?.address }) ?? `/wallets/${walletId}`;
  if (item.kind === 'delegate') return guardianPath({ walletId, networkId, token: item.tokenAccount, spender: item.delegate }) ?? `/wallets/${walletId}`;
  return `/wallets/${walletId}`;
}

/** The notification row for one item. Text comes from provider fields and fixed wording only. */
export function activityNotification(item, risk, { userId, walletId, walletName, networkId, networkName, ecosystem }) {
  const where = ` on ${networkName}`;
  let title;
  const lines = [];
  if (item.kind === 'trade') {
    title = `Swapped ${amountOf(item.sold)} for ${amountOf(item.bought)}${where}`;
    if (item.dex) lines.push(`Where: ${item.dex}`);
  } else if (item.kind === 'receive') {
    title = `Received ${partsText(item.parts)}${where}`;
    if (item.counterparty) lines.push(`From: ${item.counterparty}`);
  } else if (item.kind === 'send') {
    title = `Sent ${partsText(item.parts)}${where}`;
    if (item.counterparty) lines.push(`To: ${item.counterparty}`);
  } else if (item.kind === 'approval') {
    title = `New approval${where}: ${item.unlimited ? 'unlimited ' : ''}${tokenLabel(item.token)} to ${item.spender?.name ?? item.spender?.address ?? 'a contract'}`;
    if (item.spender?.address) lines.push(`Spender: ${item.spender.address}`);
    lines.push('CUPA checks this spender now. You can revoke it in Approval Guardian.');
  } else if (item.kind === 'approval_removed') {
    title = `Approval removed${where}: ${tokenLabel(item.token)}`;
    if (item.spender?.address) lines.push(`Spender: ${item.spender.address}`);
  } else if (item.kind === 'delegate') {
    title = `New token delegate${where}`;
    if (item.delegate) lines.push(`Delegate: ${item.delegate}`);
    if (item.mint) lines.push(`Token: ${item.mint}`);
    if (item.amount) lines.push(`It can move up to ${item.amount} tokens. You can revoke it in Approval Guardian.`);
  } else {
    title = `Token delegate removed${where}`;
    if (item.delegate) lines.push(`Delegate: ${item.delegate}`);
  }

  if (risk?.risky) {
    title = `Risky transaction${where}: ${title.replace(where, '')}`;
    for (const c of risk.checks.filter((x) => x.outcome === 'risk')) lines.unshift(`${c.title}. ${c.note}`);
  } else if (risk) {
    for (const c of risk.checks) {
      if (c.outcome === 'risk') lines.push(`${c.title}. ${c.note}`);
      if (c.outcome === 'unavailable') lines.push(c.about === 'token' ? 'CUPA could not check this token for scam flags this time.' : 'CUPA could not check the other address this time.');
    }
  }
  if (item.balanceChange) lines.push('Read from the balance change, so it can include account rent.');
  lines.push(`Wallet: ${walletName}`);
  const ex = explorerLine(networkId, ecosystem, item.txHash);
  if (ex) lines.push(ex);

  const severity = risk?.risky ? risk.severity : 'informational';
  return {
    userId, findingId: null, kind: 'activity', severity, link: linkFor(item, { walletId, networkId }),
    dedupKey: `activity:${item.ids.slice().sort()[0]}`,
    title: title.slice(0, 300), body: lines.join('\n').slice(0, 2000),
  };
}

/**
 * Writes activity alerts for the events one monitoring run newly stored.
 * Never throws for a provider problem; a database error reaches the caller, which logs it.
 */
export async function notifyActivity({ prisma, retrieval, walletNetwork, runId, log = null }) {
  const wn = walletNetwork;
  const events = await prisma.monitoringEvent.findMany({ where: { runId, networkId: wn.networkId }, orderBy: { occurredAt: 'desc' } });
  if (!events.length) return 0;
  const userId = wn.wallet.userId;
  const pref = await prisma.notificationPreference.findUnique({ where: { userId_channel: { userId, channel: 'in_app' } } });
  if (pref && !pref.enabled) return 0;
  const routineOn = pref?.settings?.activity !== false;

  const network = { id: wn.network.id, ecosystem: wn.network.ecosystem, chainId: wn.network.chainId === null ? null : Number(wn.network.chainId) };
  const items = activityItems(events, { ecosystem: network.ecosystem, nativeSymbol: wn.network.nativeCurrency });
  if (!items.length) return 0;
  // Transfers and swaps are checked; approvals and delegates go to the assessment.
  const checkable = items.filter((i) => i.kind === 'trade' || i.kind === 'receive' || i.kind === 'send').slice(0, MAX_ACTIVITY_ALERTS);
  const risks = await riskFor(checkable, { retrieval, network });

  const ctx = { userId, walletId: wn.walletId, walletName: wn.wallet.label || wn.wallet.address, networkId: network.id, networkName: wn.network.name, ecosystem: network.ecosystem };
  const all = items.map((i) => ({ item: i, risk: risks.get(i) ?? null }));
  const risky = all.filter((x) => x.risk?.risky);
  const routine = routineOn ? all.filter((x) => !x.risk?.risky) : [];
  const kept = [...risky, ...routine].slice(0, MAX_ACTIVITY_ALERTS);
  const rows = kept.map((x) => activityNotification(x.item, x.risk, ctx));
  const more = risky.length + routine.length - kept.length;
  if (more > 0) {
    rows.push({ userId, findingId: null, kind: 'activity', severity: 'informational', link: `/wallets/${wn.walletId}`, dedupKey: `activity:run:${runId}`,
      title: `${more} more transaction${more === 1 ? '' : 's'} on ${wn.network.name}`, body: `Wallet: ${ctx.walletName}\nOpen the wallet in CUPA to see all recent activity.` });
  }
  if (!rows.length) return 0;
  const created = await prisma.$transaction(async (tx) => {
    const n = (await tx.notification.createMany({ data: rows, skipDuplicates: true })).count;
    await planDeliveries(tx, { userId, dedupKeys: rows.map((r) => r.dedupKey) });
    return n;
  });
  log?.info?.({ walletNetworkId: wn.id, items: items.length, risky: risky.length, created }, 'activity alerts');
  return created;
}
