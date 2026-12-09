// Liveness says the process is up. Readiness says whether its dependencies
// can serve requests. Neither reports on monitoring or provider health.

export const WORKER_STALE_MS = 5 * 60 * 1000;

export function createHealthService({ prisma, config, startedAt = Date.now() }) {
  return {
    liveness() {
      return { status: 'ok', uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) };
    },

    // The worker leaves one trace: the monitoring scheduler job it finishes about every minute.
    // A recent finished run means the daemon is alive and claiming jobs. No trace is "unconfirmed",
    // never "ok". Overdue pending jobs mean it is behind or stopped.
    async worker({ now = new Date() } = {}) {
      try {
        const [last, overdue] = await Promise.all([
          prisma.job.findFirst({ where: { jobType: 'monitoring.schedule', status: 'succeeded' }, orderBy: { completedAt: 'desc' }, select: { completedAt: true } }),
          prisma.job.count({ where: { status: 'pending', availableAt: { lt: new Date(now.getTime() - WORKER_STALE_MS) } } }),
        ]);
        const age = last?.completedAt ? Math.max(0, Math.round((now.getTime() - last.completedAt.getTime()) / 1000)) : null;
        const status = age === null ? 'unconfirmed' : age * 1000 > WORKER_STALE_MS ? 'stalled' : overdue > 0 ? 'behind' : 'running';
        return { status, lastRunAgeSeconds: age, overdueJobs: overdue };
      } catch {
        return { status: 'unknown', lastRunAgeSeconds: null, overdueJobs: null };
      }
    },

    async readiness() {
      const database = await checkDatabase(prisma, config.databaseReadyTimeoutMs);
      return { status: database.status === 'up' ? 'ready' : 'not_ready', checks: { database } };
    },
  };
}

async function checkDatabase(prisma, timeoutMs) {
  const started = Date.now();
  let timer;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('database readiness timeout')), timeoutMs);
      }),
    ]);
    return { status: 'up', latencyMs: Date.now() - started };
  } catch {
    // The cause is logged by the controller; it is never returned to clients.
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}
