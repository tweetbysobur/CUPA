// Worker loop. Runs only in the worker process, never in API request handling.
// Handlers must be idempotent and re-read every row their payload references
// (DATABASE_SCHEMA.md 15.1, 15.4).
import { PermanentJobError } from './job-registry.js';

export function createWorker({ queue, registry, logger, config }) {
  const { id: workerId, pollIntervalMs, lockDurationMs, concurrency = 1 } = config.worker;
  const log = logger.child({ module: 'worker', workerId });
  let running = false;
  let loop;
  let wake;

  async function runJob(job) {
    const definition = registry.get(job.jobType);
    const jobLog = log.child({ jobId: job.id, jobType: job.jobType, attempt: job.attempts });
    try {
      await definition.handler(job.payload, { jobId: job.id, attempt: job.attempts, log: jobLog });
      const ok = await queue.complete(job.id, workerId);
      if (!ok) jobLog.warn({ errorCategory: 'queue' }, 'lock lost before completion; job not marked succeeded');
      else jobLog.info('job succeeded');
    } catch (err) {
      const retryable = !(err instanceof PermanentJobError) && err?.retryable !== false;
      const retryDelayMs = definition.backoff(job.attempts);
      await queue.fail(job.id, workerId, err, { retryable, retryDelayMs });
      jobLog.warn({ errorCategory: 'job', retryable, err }, 'job attempt failed');
    }
  }

  async function tick() {
    const jobTypes = registry.types();
    if (!jobTypes.length) return 0;
    await queue.recoverExpired({ retryDelayMs: pollIntervalMs });
    // Up to `concurrency` jobs at once. SKIP LOCKED keeps workers from sharing a job.
    const jobs = await queue.claim({ workerId, jobTypes, limit: concurrency, lockDurationMs });
    await Promise.all(jobs.map((job) => runJob(job)));
    return jobs.length;
  }

  return {
    tick,
    start() {
      if (running) return;
      running = true;
      log.info({ jobTypes: registry.types() }, 'worker started');
      loop = (async () => {
        while (running) {
          let claimed = 0;
          try {
            claimed = await tick();
          } catch (err) {
            log.error({ errorCategory: 'queue', err }, 'worker tick failed');
          }
          if (running && claimed === 0) {
            // A referenced timer keeps the worker process alive between polls.
            await new Promise((resolve) => {
              const timer = setTimeout(resolve, pollIntervalMs);
              wake = () => {
                clearTimeout(timer);
                resolve();
              };
            });
          }
        }
      })();
    },
    // Stops claiming new jobs and waits for the current job to finish.
    async stop() {
      running = false;
      wake?.();
      await loop;
      log.info('worker stopped');
    },
  };
}
