// security.assess: one assessment of one wallet network (Phases 5 and 6).
// The dedup key allows one pending or running assessment per wallet network.
// `force` comes only from an explicit owner request through the API.
import { exponentialBackoff, PermanentJobError } from '../../infrastructure/queue/job-registry.js';

const BACKOFF = exponentialBackoff({ baseMs: 30000, maxMs: 600000 });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validatePayload(payload) {
  if (!UUID_RE.test(payload?.walletNetworkId ?? '')) throw new PermanentJobError('walletNetworkId is required');
  if (payload.force !== undefined && typeof payload.force !== 'boolean') throw new PermanentJobError('force must be a boolean');
}

// A forced request has its own key, so a queued background run (which may skip as recent)
// never absorbs an explicit owner request.
export const securityAssessKey = (walletNetworkId, force = false) => `security.assess:${walletNetworkId}${force ? ':force' : ''}`;

export function enqueueAssessment(queue, walletNetworkId, { force = false } = {}) {
  return queue.enqueue('security.assess', { walletNetworkId, force }, { dedupKey: securityAssessKey(walletNetworkId, force) });
}

/**
 * @param onAssessed optional callback with the assessment result (used for notifications)
 */
export function registerSecurityJobs(registry, { assessor, onAssessed = null }) {
  registry.register('security.assess', {
    maxAttempts: 3,
    backoff: BACKOFF,
    validatePayload,
    async handler(payload) {
      validatePayload(payload);
      const result = await assessor.assess({ walletNetworkId: payload.walletNetworkId, force: payload.force === true });
      if (onAssessed && !result.skipped) await onAssessed(result);
    },
  });
}

// The API only enqueues. Its registry knows the type and payload rules, and never runs the job.
export function registerSecurityJobTypesForApi(registry) {
  registry.register('security.assess', {
    maxAttempts: 3,
    backoff: BACKOFF,
    validatePayload,
    handler() {
      throw new PermanentJobError('security.assess runs in the worker only');
    },
  });
}
