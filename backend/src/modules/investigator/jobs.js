// investigation.run: executes one investigation in the worker. One attempt only. A rerun would
// repeat provider calls and model spend, so a failure is recorded on the investigation instead.
import { PermanentJobError, exponentialBackoff } from '../../infrastructure/queue/job-registry.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validatePayload(p) {
  if (!UUID_RE.test(p?.investigationId ?? '')) throw new PermanentJobError('investigationId is required');
}
const BACKOFF = exponentialBackoff({ baseMs: 30000, maxMs: 300000 });

export const investigationKey = (id) => `investigation.run:${id}`;
export const enqueueInvestigation = (queue, investigationId) => queue.enqueue('investigation.run', { investigationId }, { dedupKey: investigationKey(investigationId) });

export function registerInvestigationJobs(registry, { orchestrator, prisma }) {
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
        throw new PermanentJobError('investigation failed');
      }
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
