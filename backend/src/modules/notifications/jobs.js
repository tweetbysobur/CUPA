// notification.deliver: sends queued email and Telegram deliveries. One pending job at a time.
// Retries happen on the next run, which the monitoring schedule and each assessment trigger.
import { PermanentJobError, exponentialBackoff } from '../../infrastructure/queue/job-registry.js';

const BACKOFF = exponentialBackoff({ baseMs: 30000, maxMs: 600000 });
export const DELIVER_KEY = 'notification.deliver';
export const enqueueDelivery = (queue) => queue.enqueue('notification.deliver', {}, { dedupKey: DELIVER_KEY });

export function registerNotificationJobs(registry, { deliverer }) {
  registry.register('notification.deliver', { maxAttempts: 2, backoff: BACKOFF, validatePayload() {}, async handler() { await deliverer.run(); } });
}

export function registerNotificationJobTypesForApi(registry) {
  registry.register('notification.deliver', { maxAttempts: 2, backoff: BACKOFF, validatePayload() {}, handler() { throw new PermanentJobError('notification.deliver runs in the worker only'); } });
}
