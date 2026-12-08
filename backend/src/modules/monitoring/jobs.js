// Monitoring job types (Phase 4). Registered only in the worker process.
//
// monitoring.schedule: a self-renewing job. Each run enqueues the next one
// for the following slot, keyed by slot, so several workers or a restart
// never create two schedulers for the same slot. The worker also enqueues
// the current slot at start-up, which restarts the chain after any failure.
//
// monitoring.check: one check of one wallet network. The dedup key
// `monitoring.check:<id>` allows one pending or running check per row.
import { exponentialBackoff, PermanentJobError } from '../../infrastructure/queue/job-registry.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function scheduleSlot(at, scheduleIntervalMs) {
  const slot = Math.floor(at.getTime() / scheduleIntervalMs);
  return { dedupKey: `monitoring.schedule:${slot}`, availableAt: new Date(slot * scheduleIntervalMs) };
}

export async function enqueueSchedule(queue, at, scheduleIntervalMs) {
  const { dedupKey, availableAt } = scheduleSlot(at, scheduleIntervalMs);
  return queue.enqueue('monitoring.schedule', {}, { dedupKey, availableAt });
}

// afterCheck: optional, called with the wallet network id after a check that reached a provider.
export function registerMonitoringJobs(registry, { monitor, queue, scheduleIntervalMs, now = () => new Date(), afterCheck = null }) {
  registry.register('monitoring.schedule', {
    maxAttempts: 3,
    backoff: exponentialBackoff({ baseMs: 5000, maxMs: 60000 }),
    async handler(_payload, { jobId }) {
      try {
        await monitor.schedule({ slotJobId: jobId });
      } finally {
        // Always chain the next slot, even when this run failed.
        await enqueueSchedule(queue, new Date(now().getTime() + scheduleIntervalMs), scheduleIntervalMs);
      }
    },
  });

  registry.register('monitoring.check', {
    maxAttempts: 3,
    backoff: exponentialBackoff({ baseMs: 10000, maxMs: 300000 }),
    validatePayload(payload) {
      if (!UUID_RE.test(payload.walletNetworkId ?? '')) throw new PermanentJobError('walletNetworkId is required');
    },
    async handler(payload, { jobId }) {
      if (!UUID_RE.test(payload?.walletNetworkId ?? '')) throw new PermanentJobError('walletNetworkId is required');
      // Provider failures are recorded inside the run and do not throw. Only
      // unexpected errors (for example the database) reach the queue's retry.
      const result = await monitor.check({ walletNetworkId: payload.walletNetworkId, scheduledFor: payload.scheduledFor, jobId });
      if (afterCheck && (result?.status === 'completed' || result?.status === 'partial')) await afterCheck(payload.walletNetworkId);
    },
  });
}
