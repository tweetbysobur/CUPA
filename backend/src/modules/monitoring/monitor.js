// Continuous Monitoring worker logic (Phase 4; DATABASE_SCHEMA.md 6.2, 8.1).
//
// Runs only in the worker process. Two operations:
//   schedule(): reconcile user choices into monitoring state, mark late rows
//               as delayed, and enqueue one check job per due wallet network.
//   check():    poll every monitored capability for one wallet network, store
//               new events, write a monitoring_run, and set status from facts.
//
// Polling only. Status follows the assignment rules in DATABASE_SCHEMA.md 6.2:
// never active before a success, never "no activity" when a provider failed.
// Structural provider limits (for example token transfers that exclude native
// coin) set coverage to partial; they do not make every run degraded.
import { randomUUID } from 'node:crypto';
import { approvalEvents, delegateEvents, HISTORY_CAPABILITIES, historyEvent, monitoredFor } from './events.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_WINDOW_MS = 30 * DAY_MS; // provider window limit (resolveWindow)
const MAX_APPROVAL_KEYS = 2000;
const SAFE_MESSAGE = {
  rate_limited: 'The data provider rate limit was reached.',
  provider_timeout: 'The data provider did not answer in time.',
  provider_outage: 'The data provider is unavailable.',
  provider_error: 'The data provider returned an error.',
  incomplete_indexing: 'The data provider has not finished indexing this period.',
  unsupported_capability: 'No data provider covers this check on this network.',
};
const safeMessage = (reason) => SAFE_MESSAGE[reason] ?? 'The data could not be retrieved.';

export const MONITORING_DEFAULTS = Object.freeze({
  intervalMs: 5 * 60 * 1000,
  overlapMs: 30 * 60 * 1000,
  maxPagesPerRun: 5,
  maxBackoffMs: 60 * 60 * 1000,
  scheduleBatch: 200,
  unsupportedRecheckMs: DAY_MS,
});

const iso = (d) => (d ? new Date(d).toISOString() : null);

export function backoffMs(failures, { intervalMs, maxBackoffMs }) {
  return Math.min(maxBackoffMs, intervalMs * 2 ** Math.max(0, failures));
}

/**
 * Status from recorded facts (DATABASE_SCHEMA.md 6.2, rules 3 to 7).
 * outcome: 'ok' | 'degraded' | 'failed' for this run.
 */
export function statusFor({ lastSuccessAt, outcome, nowMs, expectedDelayMs }) {
  if (!lastSuccessAt) return 'not_started';
  if (outcome === 'failed') return 'unavailable';
  if (outcome === 'degraded') return 'degraded';
  if (nowMs - new Date(lastSuccessAt).getTime() > expectedDelayMs) return 'delayed';
  return 'active';
}

// onActivity: optional, called with { walletNetwork, runId } after a run stored new events.
// It sends live activity alerts. Its failure is logged and never fails the monitoring run.
export function createMonitor({ prisma, retrieval, registry, queue, options = {}, now = () => new Date(), log, onActivity = null }) {
  const o = { ...MONITORING_DEFAULTS, ...options };
  const expectedDelayMs = o.intervalMs * 3;

  const methodFor = (networkId, ecosystem) => monitoredFor(ecosystem).filter((c) => registry.adapterFor(networkId, c));

  async function schedule({ slotJobId } = {}) {
    const at = now();
    // 1. Off, removed or deselected: paused, not scheduled.
    const paused = await prisma.$executeRaw`
      UPDATE wallet_network wn
      SET monitoring_status = 'paused', next_scheduled_check_at = NULL,
          status_reason = CASE WHEN wn.monitoring_enabled THEN 'The network or wallet was removed.' ELSE 'Monitoring is turned off.' END,
          updated_at = ${at}
      FROM wallet w
      WHERE w.id = wn.wallet_id
        AND (NOT wn.monitoring_enabled OR NOT wn.monitoring_selected OR w.removed_at IS NOT NULL)
        AND wn.monitoring_status <> 'paused'
        AND (wn.monitoring_enabled OR wn.monitoring_status IN ('not_started', 'active', 'delayed', 'degraded', 'unavailable'))`;
    // 2. Turned on (new, resumed or previously unsupported): start fresh. The
    //    checkpoint is cleared, so the paused period is not back-filled.
    const started = await prisma.$executeRaw`
      UPDATE wallet_network wn
      SET monitoring_status = CASE WHEN wn.last_successful_check_at IS NULL THEN 'not_started'::monitoring_status ELSE 'delayed'::monitoring_status END,
          checkpoint = NULL, next_scheduled_check_at = ${at}, consecutive_failures = 0,
          coverage = 'unavailable', coverage_reason = 'Not known until the first check.',
          expected_delay_seconds = ${Math.round(expectedDelayMs / 1000)},
          status_reason = 'Waiting for the first check.', updated_at = ${at}
      FROM wallet w
      WHERE w.id = wn.wallet_id AND w.removed_at IS NULL
        AND wn.monitoring_enabled AND wn.monitoring_selected
        AND wn.monitoring_status IN ('paused', 'unsupported')
        AND (wn.monitoring_status = 'paused' OR wn.next_scheduled_check_at IS NULL OR wn.next_scheduled_check_at <= ${at})`;
    // 3. Late but no recorded failure: delayed (for example a queue backlog).
    const delayed = await prisma.$executeRaw`
      UPDATE wallet_network
      SET monitoring_status = 'delayed', status_reason = 'The last successful check is older than expected.', updated_at = ${at}
      WHERE monitoring_enabled AND monitoring_selected AND monitoring_status = 'active'
        AND last_successful_check_at < ${new Date(at.getTime() - expectedDelayMs)}`;
    // 4. Enqueue due checks. The job dedup key allows one pending or running check per row.
    const due = await prisma.$queryRaw`
      SELECT wn.id, wn.next_scheduled_check_at AS "scheduledFor"
      FROM wallet_network wn JOIN wallet w ON w.id = wn.wallet_id
      WHERE w.removed_at IS NULL AND wn.monitoring_enabled AND wn.monitoring_selected
        AND wn.monitoring_status NOT IN ('paused', 'unsupported')
        AND (wn.next_scheduled_check_at IS NULL OR wn.next_scheduled_check_at <= ${at})
      ORDER BY wn.next_scheduled_check_at NULLS FIRST
      LIMIT ${o.scheduleBatch}`;
    let enqueued = 0;
    for (const row of due) {
      const id = await queue.enqueue('monitoring.check', { walletNetworkId: row.id, scheduledFor: iso(row.scheduledFor ?? at) }, { dedupKey: `monitoring.check:${row.id}` });
      if (id) enqueued += 1;
    }
    log?.info({ paused, started, delayed, due: due.length, enqueued, slotJobId }, 'monitoring schedule');
    return { paused, started, delayed, due: due.length, enqueued };
  }

  async function runHistory(cap, target, cp, at, ecosystem) {
    const state = cp ?? {};
    let window;
    let cursor = null;
    if (state.pending) {
      window = { from: state.pending.from, to: state.pending.to };
      cursor = state.pending.cursor;
    } else {
      const start = state.through ? new Date(state.through).getTime() - o.overlapMs : at.getTime() - o.overlapMs;
      const from = Math.max(start, at.getTime() - MAX_WINDOW_MS + 60_000);
      window = { from: iso(from), to: iso(at) };
    }
    const gap = !state.pending && state.through && new Date(state.through).getTime() - o.overlapMs < at.getTime() - MAX_WINDOW_MS + 60_000;
    const events = [];
    let pages = 0;
    let last = null;
    let retriedWithoutCursor = false;
    while (pages < o.maxPagesPerRun) {
      const r = await retrieval.retrieve([target], cap.capability, { window, ...(cursor ? { cursor } : {}) });
      const n = r.networks[0];
      if (n.status === 'unavailable') {
        // A stale saved cursor: restart that window once from its first page.
        if (cursor && pages === 0 && !retriedWithoutCursor && n.reason === 'provider_error') {
          retriedWithoutCursor = true;
          cursor = null;
          continue;
        }
        return { ok: false, reason: n.reason, providerId: n.providerId, events, checkpoint: state, info: { window, pages } };
      }
      pages += 1;
      last = n;
      for (const item of n.data.items ?? []) {
        events.push({ ...historyEvent(cap.capability, item, { ecosystem }), providerId: n.providerId, retrievedAt: n.retrievedAt, evidence: item });
      }
      cursor = n.data.nextCursor ?? null;
      if (!cursor) break;
    }
    const finished = !cursor;
    const skipped = (last?.data?.malformedRows ?? 0) + (last?.data?.unrelatedRows ?? 0);
    const checkpoint = finished ? { through: window.to } : { through: state.through ?? null, pending: { ...window, cursor } };
    return {
      ok: true,
      providerId: last.providerId,
      events,
      checkpoint,
      // Run-level problems: pages left for a later run, rows the adapter could not verify, or a gap longer than the provider window.
      degraded: !finished || skipped > 0 || Boolean(gap),
      structuralPartial: last.data?.complete === false,
      info: { window, pages, finished, gap: Boolean(gap), limitations: last.data?.limitations ?? [] },
    };
  }

  async function runApprovals(target, cp, runId) {
    const r = await retrieval.retrieve([target], 'approvals');
    const n = r.networks[0];
    if (n.status === 'unavailable') return { ok: false, reason: n.reason, providerId: n.providerId, events: [], checkpoint: cp ?? null, info: {} };
    const { events, keys } = approvalEvents(n.data.items ?? [], cp?.keys ?? null, { runId });
    if (keys.length > MAX_APPROVAL_KEYS) {
      return { ok: false, reason: 'provider_error', providerId: n.providerId, events: [], checkpoint: cp ?? null, info: { tooMany: keys.length } };
    }
    return {
      ok: true,
      providerId: n.providerId,
      events: events.map((e) => ({ ...e, providerId: n.providerId, retrievedAt: n.retrievedAt })),
      checkpoint: { keys, at: n.retrievedAt },
      degraded: (n.data.malformedRows ?? 0) > 0,
      structuralPartial: n.data.complete === false,
      info: { approvals: keys.length, limitations: n.data.limitations ?? [] },
    };
  }

  // Solana: delegates on the wallet's token accounts, read on-chain. A read
  // with skipped rows is not used for removals, so a parse failure never reads as a revoke.
  async function runDelegates(target, cp, runId) {
    const r = await retrieval.retrieve([target], 'token_accounts');
    const n = r.networks[0];
    if (n.status === 'unavailable') return { ok: false, reason: n.reason, providerId: n.providerId, events: [], checkpoint: cp ?? null, info: {} };
    if (n.data.complete !== true) return { ok: false, reason: 'missing_data', providerId: n.providerId, events: [], checkpoint: cp ?? null, info: { malformedRows: n.data.malformedRows } };
    const { events, keys } = delegateEvents(n.data, cp?.keys ?? null, { runId });
    if (keys.length > MAX_APPROVAL_KEYS) {
      return { ok: false, reason: 'provider_error', providerId: n.providerId, events: [], checkpoint: cp ?? null, info: { tooMany: keys.length } };
    }
    return {
      ok: true,
      providerId: n.providerId,
      events: events.map((e) => ({ ...e, providerId: n.providerId, retrievedAt: n.retrievedAt })),
      checkpoint: { keys, at: n.retrievedAt, slot: n.data.slot },
      degraded: false,
      structuralPartial: false,
      info: { tokenAccounts: n.data.items.length, delegates: keys.length, slot: n.data.slot },
    };
  }

  async function check({ walletNetworkId, scheduledFor, jobId = null }) {
    const wn = await prisma.walletNetwork.findUnique({ where: { id: walletNetworkId }, include: { wallet: true, network: true } });
    if (!wn) return { skipped: 'missing' };
    if (!wn.monitoringEnabled || !wn.monitoringSelected || wn.wallet.removedAt || wn.monitoringStatus === 'paused') return { skipped: 'off' };

    const startedAt = now();
    const network = { id: wn.network.id, ecosystem: wn.network.ecosystem, chainId: wn.network.chainId === null ? null : Number(wn.network.chainId) };
    const target = { network, address: wn.wallet.address };
    const capabilities = methodFor(network.id, network.ecosystem);
    const runId = randomUUID();
    const cpFrom = wn.checkpoint ?? {};

    if (capabilities.length === 0) {
      const finishedAt = now();
      await prisma.$transaction([
        prisma.monitoringRun.create({ data: { id: runId, walletNetworkId: wn.id, networkId: wn.networkId, jobId, scheduledFor: new Date(scheduledFor ?? startedAt), startedAt, finishedAt, status: 'skipped_unsupported', checkpointFrom: wn.checkpoint ?? undefined, checkpointTo: wn.checkpoint ?? undefined } }),
        prisma.walletNetwork.update({
          where: { id: wn.id },
          data: { monitoringStatus: 'unsupported', coverage: 'unavailable', coverageReason: 'No configured data provider can monitor this network.', statusReason: 'No monitoring method for this network.', lastAttemptedCheckAt: finishedAt, nextScheduledCheckAt: new Date(finishedAt.getTime() + o.unsupportedRecheckMs), updatedAt: finishedAt },
        }),
      ]);
      return { status: 'skipped_unsupported' };
    }

    const results = {};
    for (const cap of HISTORY_CAPABILITIES) {
      if (!capabilities.includes(cap.capability)) continue;
      results[cap.capability] = await runHistory(cap, target, cpFrom[cap.capability], startedAt, network.ecosystem);
    }
    if (capabilities.includes('approvals')) results.approvals = await runApprovals(target, cpFrom.approvals, runId);
    if (capabilities.includes('token_accounts')) results.token_accounts = await runDelegates(target, cpFrom.token_accounts, runId);

    const entries = Object.entries(results);
    const okCount = entries.filter(([, r]) => r.ok).length;
    const outcome = okCount === 0 ? 'failed' : entries.some(([, r]) => !r.ok || r.degraded) ? 'degraded' : 'ok';
    const runStatus = outcome === 'failed' ? 'failed' : outcome === 'degraded' ? 'partial' : 'completed';
    const unsupported = monitoredFor(network.ecosystem).filter((c) => !capabilities.includes(c));
    const structural = entries.some(([, r]) => r.ok && r.structuralPartial) || unsupported.length > 0;

    const cpTo = { ...cpFrom };
    for (const [c, r] of entries) if (r.ok) cpTo[c] = r.checkpoint;
    const events = entries.flatMap(([, r]) => (r.ok ? r.events : []));
    const failures = entries.filter(([, r]) => !r.ok);
    const firstFailure = failures[0]?.[1] ?? null;
    const capSummary = Object.fromEntries(entries.map(([c, r]) => [c, { status: r.ok ? (r.degraded ? 'partial' : 'available') : 'unavailable', providerId: r.providerId ?? null, reason: r.ok ? null : r.reason, events: r.ok ? r.events.length : 0, ...r.info }]));
    for (const c of unsupported) capSummary[c] = { status: 'unavailable', providerId: null, reason: 'unsupported_capability', events: 0 };

    const finishedAt = now();
    const consecutiveFailures = outcome === 'failed' ? wn.consecutiveFailures + 1 : 0;
    const lastSuccessAt = outcome === 'failed' ? wn.lastSuccessfulCheckAt : finishedAt;
    const delay = outcome === 'failed' ? backoffMs(consecutiveFailures, o) : o.intervalMs;
    const status = statusFor({ lastSuccessAt, outcome, nowMs: finishedAt.getTime(), expectedDelayMs });
    const reasons = failures.map(([c, r]) => `${c}: ${safeMessage(r.reason)}`);

    const stored = await prisma.$transaction(async (tx) => {
      // Events first (the run foreign key is checked at commit), then the run with the stored count.
      const inserted = events.length
        ? await tx.monitoringEvent.createMany({
            data: events.map((e) => ({
              walletNetworkId: wn.id, networkId: wn.networkId, runId, eventType: e.eventType, dedupKey: e.dedupKey,
              txHash: e.txHash ?? null, blockRef: e.blockRef ?? null, occurredAt: e.occurredAt ? new Date(e.occurredAt) : null,
              direction: e.direction ?? null, providerId: e.providerId, retrievedAt: new Date(e.retrievedAt ?? finishedAt), evidence: e.evidence,
            })),
            skipDuplicates: true,
          })
        : { count: 0 };
      await tx.monitoringRun.create({
        data: {
          id: runId, walletNetworkId: wn.id, networkId: wn.networkId, jobId,
          scheduledFor: new Date(scheduledFor ?? startedAt), startedAt, finishedAt, status: runStatus,
          capabilities: capSummary, checkpointFrom: cpFrom, checkpointTo: cpTo,
          eventsRecorded: inserted.count,
          errorType: firstFailure?.reason ?? null, errorMessage: reasons.length ? reasons.join(' ').slice(0, 1000) : null,
        },
      });
      // The user may have turned monitoring off during the run: leave their choice to the scheduler.
      const current = await tx.walletNetwork.findUnique({ where: { id: wn.id }, select: { monitoringEnabled: true, monitoringStatus: true } });
      const stillOn = current?.monitoringEnabled && current.monitoringStatus !== 'paused';
      await tx.walletNetwork.update({
        where: { id: wn.id },
        data: {
          checkpoint: cpTo,
          lastAttemptedCheckAt: finishedAt,
          ...(outcome !== 'failed' ? { lastSuccessfulCheckAt: finishedAt } : {}),
          consecutiveFailures,
          expectedDelaySeconds: Math.round(expectedDelayMs / 1000),
          coverage: okCount === 0 ? 'unavailable' : structural || outcome !== 'ok' ? 'partial' : 'complete',
          coverageReason: structural ? coverageReason(unsupported, entries) : null,
          ...(failures.length
            ? { lastErrorType: firstFailure.reason, lastErrorAt: finishedAt, lastErrorMessage: reasons.join(' ').slice(0, 1000) }
            : {}),
          ...(stillOn
            ? {
                monitoringStatus: status,
                statusReason: statusReason(status, outcome, failures.length, entries),
                nextScheduledCheckAt: new Date(finishedAt.getTime() + delay),
              }
            : {}),
          updatedAt: finishedAt,
        },
      });
      return inserted.count;
    });
    log?.info({ walletNetworkId: wn.id, networkId: wn.networkId, runStatus, status, events: events.length, stored }, 'monitoring check');
    if (onActivity && stored > 0) {
      try {
        await onActivity({ walletNetwork: wn, runId });
      } catch (err) {
        log?.warn?.({ walletNetworkId: wn.id, err: err?.message }, 'activity alerts failed');
      }
    }
    return { status: runStatus, monitoringStatus: status, eventsSeen: events.length, eventsStored: stored };
  }

  return { schedule, check, options: o };
}

function coverageReason(unsupported, entries) {
  const parts = [];
  if (unsupported.length) parts.push(`Not covered on this network: ${unsupported.map(label).join(', ')}.`);
  const limited = entries.filter(([, r]) => r.ok && r.structuralPartial).map(([c]) => label(c));
  if (limited.length) parts.push(`Provider data is partial for: ${limited.join(', ')}.`);
  return parts.join(' ') || null;
}

function statusReason(status, outcome, failed, entries) {
  if (status === 'not_started') return 'No successful check yet.';
  if (status === 'unavailable') return 'Every data provider failed on the latest check.';
  if (outcome === 'degraded') {
    if (failed) return `${failed} of ${entries.length} checks failed on the latest run.`;
    return 'The latest run did not cover the whole period. The next run continues it.';
  }
  if (status === 'delayed') return 'The last successful check is older than expected.';
  return null;
}

function label(capability) {
  return { native_transfers: 'native coin transfers', activity: 'token transfers', dex_trades: 'DEX trades', approvals: 'token approvals', token_accounts: 'token account delegates' }[capability] ?? capability;
}
