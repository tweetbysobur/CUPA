// PostgreSQL-backed job queue (DATABASE_SCHEMA.md 15, ARCHITECTURE.md 14).
//
// All state lives in the `job` table. Claiming uses FOR UPDATE SKIP LOCKED in
// one statement, so two workers never claim the same job. A queued or running
// job is never treated as a completed operation: only `complete` marks success.
import { Prisma } from '@prisma/client';
import { ValidationError } from '../../utils/errors.js';
import { redactString } from '../../config/logger.js';

const MAX_ERROR_LENGTH = 1000;

// Safe, bounded error text for `last_error`. No stack traces, no secrets.
export function safeErrorMessage(err) {
  const text = err?.safeMessage || err?.message || 'Job failed';
  return redactString(String(text)).slice(0, MAX_ERROR_LENGTH);
}

export function createJobQueue({ prisma, registry }) {
  return {
    /**
     * Enqueue a job of a registered type. Returns the new job id, or null when
     * an equivalent job (same dedup_key) is already pending or running.
     */
    async enqueue(jobType, payload = {}, { dedupKey = null, priority = 0, availableAt = new Date(), maxAttempts } = {}) {
      const definition = registry.get(jobType); // throws for unregistered types
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new ValidationError('Job payload must be an object.');
      }
      definition.validatePayload?.(payload);
      const attemptsLimit = maxAttempts ?? definition.maxAttempts;

      const rows = await prisma.$queryRaw`
        INSERT INTO job (job_type, payload, priority, max_attempts, available_at, dedup_key)
        VALUES (${jobType}, ${JSON.stringify(payload)}::jsonb, ${priority}::smallint,
                ${attemptsLimit}::integer, ${availableAt}::timestamptz, ${dedupKey})
        ON CONFLICT (dedup_key) WHERE status IN ('pending', 'running') DO NOTHING
        RETURNING id`;
      return rows[0]?.id ?? null;
    },

    /**
     * Claim up to `limit` due jobs for this worker, restricted to `jobTypes`.
     * Sets the lock columns and increments attempts in the same statement.
     */
    async claim({ workerId, jobTypes, limit = 1, lockDurationMs }) {
      if (!jobTypes.length) return [];
      return prisma.$queryRaw`
        WITH next AS (
          SELECT id FROM job
          WHERE status = 'pending'
            AND available_at <= now()
            AND job_type IN (${Prisma.join(jobTypes)})
          ORDER BY priority DESC, available_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE job j
        SET status = 'running',
            locked_by = ${workerId},
            locked_at = now(),
            lock_expires_at = now() + make_interval(secs => ${lockDurationMs / 1000}::double precision),
            attempts = j.attempts + 1,
            updated_at = now()
        FROM next
        WHERE j.id = next.id
        RETURNING j.id, j.job_type AS "jobType", j.payload, j.attempts, j.max_attempts AS "maxAttempts"`;
    },

    /** Mark a job this worker holds as succeeded. Returns false if the lock was lost. */
    async complete(jobId, workerId) {
      const count = await prisma.$executeRaw`
        UPDATE job
        SET status = 'succeeded', completed_at = now(), locked_by = NULL, locked_at = NULL,
            lock_expires_at = NULL, last_error = NULL, updated_at = now()
        WHERE id = ${jobId}::uuid AND status = 'running' AND locked_by = ${workerId}`;
      return count === 1;
    },

    /**
     * Record a failed attempt. A retryable error returns the job to `pending`
     * with a later `available_at`, while attempts remain. Otherwise the job
     * becomes `failed` and stays visible. It is never marked succeeded.
     */
    async fail(jobId, workerId, err, { retryable, retryDelayMs }) {
      const message = safeErrorMessage(err);
      const count = await prisma.$executeRaw`
        UPDATE job
        SET status = CASE WHEN ${retryable} AND attempts < max_attempts
                          THEN 'pending'::job_status ELSE 'failed'::job_status END,
            available_at = CASE WHEN ${retryable} AND attempts < max_attempts
                                THEN now() + make_interval(secs => ${retryDelayMs / 1000}::double precision)
                                ELSE available_at END,
            last_error = ${message},
            locked_by = NULL, locked_at = NULL, lock_expires_at = NULL,
            updated_at = now()
        WHERE id = ${jobId}::uuid AND status = 'running' AND locked_by = ${workerId}`;
      return count === 1;
    },

    /** Extend the lock of a long-running job. Returns false if the lock was lost. */
    async extendLock(jobId, workerId, lockDurationMs) {
      const count = await prisma.$executeRaw`
        UPDATE job
        SET lock_expires_at = now() + make_interval(secs => ${lockDurationMs / 1000}::double precision),
            updated_at = now()
        WHERE id = ${jobId}::uuid AND status = 'running' AND locked_by = ${workerId}`;
      return count === 1;
    },

    /**
     * Recovery sweep for abandoned locks (DATABASE_SCHEMA.md 15.3).
     * Expired running jobs return to pending if attempts remain, else fail.
     */
    async recoverExpired({ retryDelayMs }) {
      return prisma.$executeRaw`
        UPDATE job
        SET status = CASE WHEN attempts < max_attempts THEN 'pending'::job_status ELSE 'failed'::job_status END,
            available_at = CASE WHEN attempts < max_attempts
                                THEN now() + make_interval(secs => ${retryDelayMs / 1000}::double precision)
                                ELSE available_at END,
            last_error = COALESCE(last_error, 'Worker lock expired before the job finished'),
            locked_by = NULL, locked_at = NULL, lock_expires_at = NULL,
            updated_at = now()
        WHERE id IN (
          SELECT id FROM job
          WHERE status = 'running' AND lock_expires_at < now()
          FOR UPDATE SKIP LOCKED
        )`;
    },

    /** Operational visibility: job counts by type and status. */
    async stats() {
      const rows = await prisma.$queryRaw`
        SELECT job_type AS "jobType", status::text AS status, count(*)::int AS count
        FROM job GROUP BY job_type, status ORDER BY job_type, status`;
      return rows;
    },
  };
}
