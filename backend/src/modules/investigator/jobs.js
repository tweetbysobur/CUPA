// investigation.run: executes one investigation in the worker. One attempt only. A rerun would
// repeat provider calls and model spend, so a failure is recorded on the investigation instead.
import { PermanentJobError, exponentialBackoff } from '../../infrastructure/queue/job-registry.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validatePayload(p) {
  if (!UUID_RE.test(p?.investigationId ?? '')) throw new PermanentJobError('investigationId is required');
  if (p.notify !== undefined && p.notify !== 'telegram') throw new PermanentJobError('notify must be telegram');
}
const BACKOFF = exponentialBackoff({ baseMs: 30000, maxMs: 300000 });

export const investigationKey = (id) => `investigation.run:${id}`;
export const enqueueInvestigation = (queue, investigationId, { notify = null } = {}) =>
  queue.enqueue('investigation.run', { investigationId, ...(notify ? { notify } : {}) }, { dedupKey: investigationKey(investigationId) });

// afterRun may return a promise, a plain value or null (a web question has nothing to send).
// It never fails the job, whether it throws or rejects.
async function runAfter(afterRun, payload) {
  try {
    await afterRun?.(payload.investigationId, payload);
  } catch {
    // ignored on purpose
  }
}

// afterRun(investigationId, payload) runs once the investigation has finished or failed, for
// example to send the answer to Telegram. Its failure never fails the job.
export function registerInvestigationJobs(registry, { orchestrator, prisma, afterRun = null }) {
  registry.register('investigation.run', {
    maxAttempts: 1,
    backoff: BACKOFF,
    validatePayload,
    async handler(payload) {
      validatePayload(payload);
      try {
        await orchestrator.run(payload.investigationId);
      } catch (err) {
        await prisma.investigation.updateMany({
          where: { id: payload.investigationId, status: { in: ['queued', 'running'] } },
          data: { status: 'failed', failureReason: 'The investigation stopped unexpectedly.', completedAt: new Date() },
        });
        await runAfter(afterRun, payload);
        throw new PermanentJobError('investigation failed');
      }
      await runAfter(afterRun, payload);
    },
  });
}

export function registerInvestigationJobTypesForApi(registry) {
  registry.register('investigation.run', {
    maxAttempts: 1,
    backoff: BACKOFF,
    validatePayload,
    handler() { throw new PermanentJobError('investigation.run runs in the worker only'); },
  });
}
