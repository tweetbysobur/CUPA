// Portfolio balance history (Decision 1), pure calculations. No provider and no database here.
//
// Rules:
//   * A snapshot is stored only when both balance reads were complete. A failed read leaves a gap.
//     A gap is never filled with zero and is never interpolated.
//   * A change needs two snapshots of the same wallet network. Without them the answer is
//     "insufficient history", not zero change.
//   * Balance change and price change are separated:
//       balance effect = (end amount - start amount) x start price
//       price effect   = end amount x (end price - start price)
//     They sum to the value change. They are computed only when both prices exist and the
//     decimals are known. Otherwise the USD effect is unavailable and the raw change is still shown.
//   * An asset that appears or disappears between two snapshots is reported as new or removed.
//     New means new in the snapshots. It does not prove a purchase: the provider may have started
//     to index it.

import { formatAmount } from './portfolio.js';

export const HISTORY_DAYS = [1, 7, 30, 90];
export const RETENTION_DAYS = 90;
export const STALE_AFTER_DAYS = 2;
const DAY = 86400000;
const PCT_SCALE = 1000000n;

export const dayOf = (d) => new Date(d).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${dayOf(b)}T00:00:00Z`) - Date.parse(`${dayOf(a)}T00:00:00Z`)) / DAY);
const usd = (s) => {
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const round = (n, dp) => Number(n.toFixed(dp));

// Items to store from one successful native read and one successful token read.
// A zero balance is not stored. Native decimals are fixed per network, so the retrieval fills them in.
export function snapshotItems(native, tokens) {
  const out = [];
  const add = (item, { isNative }) => {
    if (!item || typeof item.rawAmount !== 'string' || !/^\d+$/.test(item.rawAmount) || item.rawAmount === '0') return;
    const v = item.valuation ?? {};
    const price = v.status === 'available' ? usd(v.priceUsd) : null;
    const value = v.status === 'available' ? usd(v.valueUsd) : null;
    const valued = price !== null && value !== null;
    const contract = isNative ? null : (item.contract ?? item.providerTokenAddress ?? null);
    if (!isNative && !contract) return;
    out.push({
      assetKey: isNative ? 'native' : contract,
      contract,
      symbol: item.symbol ?? null,
      name: item.name ?? null,
      decimals: item.decimalsKnown === false ? null : (Number.isInteger(item.decimals) ? item.decimals : null),
      rawAmount: item.rawAmount,
      priceUsd: valued ? String(price) : null,
      valueUsd: valued ? String(value) : null,
    });
  };
  if (native) add(native, { isNative: true });
  for (const t of tokens?.items ?? []) add(t, { isNative: t.isNative === true });
  return out;
}

// A snapshot is stored only from two complete reads. Returns { ok, reason }.
export function snapshotVerdict(native, tokens) {
  for (const r of [native, tokens]) {
    if (!r || r.status !== 'available') return { ok: false, reason: r?.reason ?? 'unavailable' };
  }
  return { ok: true, reason: null };
}

// Snapshots of one wallet network sorted by date, oldest first.
export function selectPair(snaps, days) {
  if (snaps.length < 2) return null;
  const end = snaps[snaps.length - 1];
  // The widest span inside the period: the earliest snapshot no more than `days` before the latest.
  const candidates = snaps.slice(0, -1).filter((s) => daysBetween(s.snapshotDate, end.snapshotDate) <= days && daysBetween(s.snapshotDate, end.snapshotDate) >= 1);
  if (!candidates.length) return null;
  const start = candidates[0];
  return { start, end, spanDays: daysBetween(start.snapshotDate, end.snapshotDate) };
}

export function coverageFor(snaps, { now = new Date(), retentionDays = RETENTION_DAYS } = {}) {
  if (!snaps.length) return { status: 'none', snapshots: 0, first: null, last: null, spanDays: 0, missingDays: 0, stale: false, retentionDays };
  const first = snaps[0];
  const last = snaps[snaps.length - 1];
  const spanDays = daysBetween(first.snapshotDate, last.snapshotDate);
  return {
    status: snaps.length === 1 ? 'single' : 'ok',
    snapshots: snaps.length,
    first: new Date(first.takenAt).toISOString(),
    last: new Date(last.takenAt).toISOString(),
    spanDays,
    // Days inside the span with no snapshot. Shown, never filled.
    missingDays: Math.max(0, spanDays + 1 - snaps.length),
    stale: daysBetween(last.snapshotDate, now) > STALE_AFTER_DAYS,
    retentionDays,
  };
}

// Percent change of a raw integer amount, to two decimals, without floating point on big numbers.
function rawPct(deltaRaw, startRaw) {
  if (startRaw === 0n) return null;
  return Number((deltaRaw * PCT_SCALE * 100n) / startRaw) / Number(PCT_SCALE);
}

const amountNumber = (raw, decimals) => {
  const s = formatAmount(raw.toString(), decimals);
  return s === null ? null : Number(s);
};

// One asset on one wallet network between two snapshots.
function diffAsset(s, e) {
  const ref = e ?? s;
  const startRaw = s ? BigInt(s.rawAmount) : 0n;
  const endRaw = e ? BigInt(e.rawAmount) : 0n;
  const deltaRaw = endRaw - startRaw;
  const decimals = ref.decimals ?? null;
  const status = !s ? 'new' : !e ? 'removed' : deltaRaw === 0n ? 'unchanged' : 'changed';
  const out = {
    assetKey: ref.assetKey,
    contract: ref.contract ?? null,
    symbol: ref.symbol ?? null,
    name: ref.name ?? null,
    decimals,
    status,
    startRaw: startRaw.toString(),
    endRaw: endRaw.toString(),
    balance: {
      start: decimals === null ? null : formatAmount(startRaw.toString(), decimals),
      end: decimals === null ? null : formatAmount(endRaw.toString(), decimals),
      changeRaw: deltaRaw.toString(),
      change: decimals === null ? null : (deltaRaw < 0n ? `-${formatAmount((-deltaRaw).toString(), decimals)}` : formatAmount(deltaRaw.toString(), decimals)),
      // A new asset has no starting balance, so there is no percentage.
      changePct: status === 'changed' || status === 'removed' ? rawPct(deltaRaw, startRaw) : null,
    },
    value: { startUsd: null, endUsd: null, changeUsd: null, changePct: null, balanceEffectUsd: null, priceEffectUsd: null, priceChangePct: null, status: 'unavailable', reason: null },
  };
  const sp = s?.priceUsd !== null && s?.priceUsd !== undefined ? usd(s.priceUsd) : null;
  const ep = e?.priceUsd !== null && e?.priceUsd !== undefined ? usd(e.priceUsd) : null;
  const sv = s && s.valueUsd !== null && s.valueUsd !== undefined ? usd(s.valueUsd) : null;
  const ev = e && e.valueUsd !== null && e.valueUsd !== undefined ? usd(e.valueUsd) : null;
  out.value.startUsd = sv;
  out.value.endUsd = ev;
  if (decimals === null) { out.value.reason = 'unknown_decimals'; return out; }
  if (status === 'new') {
    if (ev === null) { out.value.reason = 'no_price'; return out; }
    Object.assign(out.value, { status: 'available', changeUsd: round(ev, 2), balanceEffectUsd: round(ev, 2), priceEffectUsd: 0 });
    return out;
  }
  if (status === 'removed') {
    if (sv === null) { out.value.reason = 'no_price'; return out; }
    Object.assign(out.value, { status: 'available', changeUsd: round(-sv, 2), balanceEffectUsd: round(-sv, 2), priceEffectUsd: 0, changePct: -100 });
    return out;
  }
  if (sp === null || ep === null || sv === null || ev === null) { out.value.reason = 'no_price'; return out; }
  const sa = amountNumber(startRaw, decimals);
  const ea = amountNumber(endRaw, decimals);
  const total = ev - sv;
  const balanceEffect = (ea - sa) * sp;
  const priceEffect = ea * (ep - sp);
  Object.assign(out.value, {
    status: 'available',
    changeUsd: round(total, 2),
    changePct: sv > 0 ? round((total / sv) * 100, 2) : null,
    balanceEffectUsd: round(balanceEffect, 2),
    priceEffectUsd: round(priceEffect, 2),
    priceChangePct: sp > 0 ? round(((ep - sp) / sp) * 100, 2) : null,
  });
  return out;
}

// Both snapshots must carry items. Returns the per-asset diff for one wallet network.
export function diffSnapshots(start, end) {
  const s = new Map(start.items.map((i) => [i.assetKey, i]));
  const e = new Map(end.items.map((i) => [i.assetKey, i]));
  const keys = new Set([...s.keys(), ...e.keys()]);
  return [...keys].map((k) => diffAsset(s.get(k) ?? null, e.get(k) ?? null));
}

const sumOrNull = (rows, pick) => (rows.some((r) => pick(r) === null) ? null : round(rows.reduce((t, r) => t + pick(r), 0), 2));

/**
 * networks: [{ walletId, networkId, walletNetworkId, snaps: [header...], pair: {start, end, spanDays} | null }]
 *   where pair.start.items and pair.end.items are loaded.
 * Returns the portfolio change over the period plus what was left out.
 */
export function buildChanges(networks, { days, now = new Date() }) {
  const included = [];
  const excluded = [];
  for (const n of networks) {
    const cov = coverageFor(n.snaps, { now });
    const base = { walletId: n.walletId, networkId: n.networkId, coverage: cov };
    if (n.snaps.length === 0) excluded.push({ ...base, reason: 'no_snapshots' });
    else if (!n.pair) excluded.push({ ...base, reason: n.snaps.length === 1 ? 'one_snapshot' : 'no_snapshot_in_period' });
    else included.push({ ...base, pair: n.pair });
  }
  if (!included.length) {
    return { status: 'unavailable', reason: excluded.length ? 'insufficient_history' : 'no_wallets', days, networks: excluded.map((x) => ({ walletId: x.walletId, networkId: x.networkId, included: false, reason: x.reason, coverage: x.coverage })), assets: [], totals: null };
  }

  const perNetwork = included.map((n) => {
    const assets = diffSnapshots(n.pair.start, n.pair.end);
    const unpriced = (snap) => snap.items.filter((i) => i.valueUsd === null).length;
    return {
      walletId: n.walletId,
      networkId: n.networkId,
      assets,
      start: { snapshotAt: new Date(n.pair.start.takenAt).toISOString(), valueUsd: n.pair.start.valueUsd === null ? null : usd(n.pair.start.valueUsd), unpricedAssets: unpriced(n.pair.start) },
      end: { snapshotAt: new Date(n.pair.end.takenAt).toISOString(), valueUsd: n.pair.end.valueUsd === null ? null : usd(n.pair.end.valueUsd), unpricedAssets: unpriced(n.pair.end) },
      spanDays: n.pair.spanDays,
      coverage: n.coverage,
    };
  });

  // Merge across wallets by network and asset.
  const merged = new Map();
  for (const n of perNetwork) {
    for (const a of n.assets) {
      const key = `${n.networkId}:${a.assetKey}`;
      const m = merged.get(key) ?? { key, networkId: n.networkId, parts: [] };
      m.parts.push(a);
      merged.set(key, m);
    }
  }
  const assets = [...merged.values()].map((m) => {
    const ref = m.parts[0];
    const decimals = m.parts.every((p) => p.decimals === ref.decimals) ? ref.decimals : null;
    const startRaw = m.parts.reduce((t, p) => t + BigInt(p.startRaw), 0n);
    const endRaw = m.parts.reduce((t, p) => t + BigInt(p.endRaw), 0n);
    const delta = endRaw - startRaw;
    const status = m.parts.every((p) => p.status === 'new') ? 'new' : m.parts.every((p) => p.status === 'removed') ? 'removed' : delta === 0n && m.parts.every((p) => p.status === 'unchanged') ? 'unchanged' : 'changed';
    const vals = m.parts.map((p) => p.value);
    const allValued = vals.every((v) => v.status === 'available');
    const startUsd = sumOrNull(vals, (v) => v.startUsd);
    return {
      key: m.key,
      networkId: m.networkId,
      assetKey: ref.assetKey,
      contract: ref.contract,
      symbol: ref.symbol,
      name: ref.name,
      status,
      balance: {
        start: decimals === null ? null : formatAmount(startRaw.toString(), decimals),
        end: decimals === null ? null : formatAmount(endRaw.toString(), decimals),
        change: decimals === null ? null : (delta < 0n ? `-${formatAmount((-delta).toString(), decimals)}` : formatAmount(delta.toString(), decimals)),
        changePct: status === 'new' ? null : rawPct(delta, startRaw),
      },
      value: allValued
        ? {
            status: 'available',
            changeUsd: sumOrNull(vals, (v) => v.changeUsd),
            balanceEffectUsd: sumOrNull(vals, (v) => v.balanceEffectUsd),
            priceEffectUsd: sumOrNull(vals, (v) => v.priceEffectUsd),
            priceChangePct: m.parts.length === 1 ? vals[0].priceChangePct : null,
            changePct: m.parts.length === 1 ? vals[0].changePct : (startUsd && startUsd > 0 ? round((sumOrNull(vals, (v) => v.changeUsd) / startUsd) * 100, 2) : null),
          }
        : { status: 'unavailable', reason: vals.find((v) => v.status !== 'available')?.reason ?? 'no_price' },
    };
  });
  const rank = (a) => (a.value.status === 'available' ? Math.abs(a.value.changeUsd ?? 0) : -1);
  assets.sort((a, b) => rank(b) - rank(a) || String(a.symbol).localeCompare(String(b.symbol)));

  const startValue = perNetwork.reduce((t, n) => t + (n.start.valueUsd ?? 0), 0);
  const endValue = perNetwork.reduce((t, n) => t + (n.end.valueUsd ?? 0), 0);
  const unpriced = perNetwork.reduce((t, n) => t + n.start.unpricedAssets + n.end.unpricedAssets, 0);
  const effectsAvailable = assets.filter((a) => a.value.status === 'available');
  const balanceEffect = round(effectsAvailable.reduce((t, a) => t + (a.value.balanceEffectUsd ?? 0), 0), 2);
  const priceEffect = round(effectsAvailable.reduce((t, a) => t + (a.value.priceEffectUsd ?? 0), 0), 2);
  const change = round(endValue - startValue, 2);
  const basis = unpriced === 0 && excluded.length === 0 ? 'complete' : 'partial';
  return {
    status: 'available',
    days,
    basis,
    totals: {
      startValueUsd: round(startValue, 2),
      endValueUsd: round(endValue, 2),
      changeUsd: change,
      changePct: startValue > 0 ? round((change / startValue) * 100, 2) : null,
      balanceEffectUsd: balanceEffect,
      priceEffectUsd: priceEffect,
      // What the two effects do not explain: assets with no price on one side, or rounding.
      unexplainedUsd: round(change - balanceEffect - priceEffect, 2),
      unpricedAssets: unpriced,
      networksIncluded: perNetwork.length,
      networksExcluded: excluded.length,
      oldestStartAt: perNetwork.map((n) => n.start.snapshotAt).sort()[0],
      latestEndAt: perNetwork.map((n) => n.end.snapshotAt).sort().at(-1),
    },
    counts: {
      new: assets.filter((a) => a.status === 'new').length,
      removed: assets.filter((a) => a.status === 'removed').length,
      changed: assets.filter((a) => a.status === 'changed').length,
      unchanged: assets.filter((a) => a.status === 'unchanged').length,
    },
    assets,
    networks: [
      ...perNetwork.map((n) => ({ walletId: n.walletId, networkId: n.networkId, included: true, startAt: n.start.snapshotAt, endAt: n.end.snapshotAt, spanDays: n.spanDays, coverage: n.coverage })),
      ...excluded.map((x) => ({ walletId: x.walletId, networkId: x.networkId, included: false, reason: x.reason, coverage: x.coverage })),
    ],
  };
}
