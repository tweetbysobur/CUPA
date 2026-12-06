// Liveness says the process is up. Readiness says whether its dependencies
// can serve requests. Neither reports on monitoring or provider health.

export function createHealthService({ prisma, config, startedAt = Date.now() }) {
  return {
    liveness() {
      return { status: 'ok', uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) };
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
