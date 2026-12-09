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
        const [last, overdue, failed] = await Promise.all([
          prisma.job.findFirst({ where: { jobType: 'monitoring.schedule', status: 'succeeded' }, orderBy: { completedAt: 'desc' }, select: { completedAt: true } }),
          prisma.job.count({ where: { status: 'pending', availableAt: { lt: new Date(now.getTime() - WORKER_STALE_MS) } } }),
          // Jobs that used all their attempts in the last hour. A job type that keeps failing is visible here.
          prisma.job.count({ where: { status: 'failed', updatedAt: { gt: new Date(now.getTime() - 60 * 60 * 1000) } } }),
        ]);
        const age = last?.completedAt ? Math.max(0, Math.round((now.getTime() - last.completedAt.getTime()) / 1000)) : null;
        const status = age === null ? 'unconfirmed' : age * 1000 > WORKER_STALE_MS ? 'stalled' : overdue > 0 ? 'behind' : 'running';
        return { status, lastRunAgeSeconds: age, overdueJobs: overdue, failedJobsLastHour: failed };
      } catch (err) {
        // The job table could not be read, so nothing is claimed about the worker. The category names the failing dependency.
        return { status: 'unknown', lastRunAgeSeconds: null, overdueJobs: null, failedJobsLastHour: null, reason: `database_${classifyDatabaseError(err)}` };
      }
    },

    // causes is for the server log only. It holds a coarse category, never a message, host or credential.
    async readiness() {
      const { reason, ...database } = await checkDatabase(prisma, config.databaseReadyTimeoutMs);
      return { status: database.status === 'up' ? 'ready' : 'not_ready', checks: { database }, causes: reason ? { database: reason } : undefined };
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
  } catch (err) {
    // The category is logged by the controller; it is never returned to clients.
    return { status: 'unavailable', reason: classifyDatabaseError(err) };
  } finally {
    clearTimeout(timer);
  }
}

// Maps a failure to a coarse, secret-free category an operator can act on. Prisma codes: P1000 credentials,
// P1001 unreachable, P1002 and P1008 timeout, P1003 missing database, P1011 TLS, P1017 connection closed.
// PostgreSQL: 28P01 bad password, 28000 role refused, 3D000 missing database, 42501 missing privilege.
export function classifyDatabaseError(err) {
  const code = String(err?.code ?? err?.meta?.code ?? '');
  if (err?.message === 'database readiness timeout') return 'timeout';
  if (code === 'P1000' || code === '28P01' || code === '28000') return 'authentication_failed';
  if (code === 'P1001' || code === 'ECONNREFUSED' || code === 'ENOTFOUND') return 'unreachable';
  if (code === 'P1002' || code === 'P1008') return 'timeout';
  if (code === 'P1003' || code === '3D000') return 'database_missing';
  if (code === 'P1011') return 'tls_failed';
  if (code === 'P1017') return 'connection_closed';
  if (code === '42501') return 'permission_denied';
  if (err?.name === 'PrismaClientInitializationError') return 'client_initialisation_failed';
  return 'unknown';
}
