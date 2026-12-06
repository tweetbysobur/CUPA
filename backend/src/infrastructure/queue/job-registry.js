// Registry of allowed job types (SECURITY_MODEL.md 16: only registered types run).
// No product job types are registered yet. Each future module registers its own.
import { AppError } from '../../utils/errors.js';

export class PermanentJobError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PermanentJobError';
    this.retryable = false;
  }
}

/**
 * Backoff for retries. API_INTEGRATION.md V-7 leaves the exact values to
 * implementation planning, so every job type must state its own policy.
 */
export function exponentialBackoff({ baseMs, maxMs }) {
  return (attempt) => {
    const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
    return Math.floor(ceiling / 2 + Math.random() * (ceiling / 2)); // jitter
  };
}

export function createJobRegistry() {
  const types = new Map();
  return {
    register(jobType, { handler, maxAttempts, backoff, validatePayload, concurrency = 1 }) {
      if (!/^[a-z][a-z0-9_.]{2,63}$/.test(jobType)) throw new Error(`Invalid job type name: ${jobType}`);
      if (types.has(jobType)) throw new Error(`Job type already registered: ${jobType}`);
      if (typeof handler !== 'function') throw new Error('handler is required');
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new Error('maxAttempts must be a positive integer');
      if (typeof backoff !== 'function') throw new Error('backoff policy is required');
      types.set(jobType, Object.freeze({ handler, maxAttempts, backoff, validatePayload, concurrency }));
    },
    get(jobType) {
      const definition = types.get(jobType);
      if (!definition) {
        throw new AppError(`Unregistered job type: ${jobType}`, { status: 500, code: 'UNREGISTERED_JOB_TYPE', category: 'queue' });
      }
      return definition;
    },
    types() {
      return [...types.keys()];
    },
  };
}
