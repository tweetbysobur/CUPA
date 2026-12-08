// protective.verify: compare the submitted transaction with the prepared intent
// and read its on-chain result (SECURITY_MODEL.md 9.6, DATABASE_SCHEMA.md 11.4).
// Retries while the transaction is not found or not yet mined. After the last
// attempt the action ends unverified, never successful.
import { exponentialBackoff, PermanentJobError } from '../../infrastructure/queue/job-registry.js';

export const VERIFY_MAX_ATTEMPTS = 20;
const BACKOFF = exponentialBackoff({ baseMs: 15000, maxMs: 300000 });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validatePayload(payload) {
  if (!UUID_RE.test(payload?.actionId ?? '')) throw new PermanentJobError('actionId is required');
}

export const verifyKey = (actionId) => `protective.verify:${actionId}`;

export function enqueueVerification(queue, actionId) {
  return queue.enqueue('protective.verify', { actionId }, { dedupKey: verifyKey(actionId) });
}

export function registerProtectionJobs(registry, { verifier }) {
  registry.register('protective.verify', {
    maxAttempts: VERIFY_MAX_ATTEMPTS,
    backoff: BACKOFF,
    validatePayload,
    async handler(payload, { attempt }) {
      validatePayload(payload);
      await verifier.verify({ actionId: payload.actionId, finalAttempt: attempt >= VERIFY_MAX_ATTEMPTS });
    },
  });
}

export function registerProtectionJobTypesForApi(registry) {
  registry.register('protective.verify', {
    maxAttempts: VERIFY_MAX_ATTEMPTS,
    backoff: BACKOFF,
    validatePayload,
    handler() {
      throw new PermanentJobError('protective.verify runs in the worker only');
    },
  });
}
