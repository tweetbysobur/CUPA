// Worker process entry point. Separate from the API server.
import { pathToFileURL } from 'node:url';
import { disconnectPrisma, getPrismaClient } from './config/database.js';
import { ConfigError, loadConfig, workerEnv } from './config/env.js';
import { createLogger, redactString } from './config/logger.js';
import { createJobQueue } from './infrastructure/queue/job-queue.js';
import { createJobRegistry } from './infrastructure/queue/job-registry.js';
import { createWorker } from './infrastructure/queue/worker.js';
import { enqueueSchedule, registerMonitoringJobs } from './modules/monitoring/jobs.js';
import { createMonitor } from './modules/monitoring/monitor.js';
import { createProviderAdapters } from './modules/wallets/providers/index.js';
import { createProviderRegistry } from './modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from './modules/wallets/providers/retrieval.js';
import { createAssessor } from './modules/security/assessor.js';
import { enqueueAssessment, registerSecurityJobs } from './modules/security/jobs.js';
import { registerProtectionJobs } from './modules/protection/jobs.js';
import { createVerifier } from './modules/protection/verifier.js';
import { createAudit } from './modules/audit/audit.js';
import { createInvestigatorTools } from './modules/investigator/wiring.js';
import { createOrchestrator } from './modules/investigator/orchestrator.js';
import { createModel } from './modules/investigator/model.js';
import { registerInvestigationJobs } from './modules/investigator/jobs.js';
import { registerContractAnalysisJobs } from './modules/contract-analysis/jobs.js';
import { createSlither, DEFAULT_LIMITS } from './modules/contract-analysis/slither.js';
import { startupDiagnostics, logStartupDiagnostics } from './config/diagnostics.js';
import { createSourcify } from './modules/contract-analysis/sourcify.js';
import { createSnapshotter, enqueueSnapshotSchedule, registerSnapshotJobs } from './modules/portfolio/snapshots.js';
import { createEmailProvider } from './modules/auth/email.js';
import { createDeliverer } from './modules/notifications/delivery.js';
import { enqueueDelivery, registerNotificationJobs } from './modules/notifications/jobs.js';
import { createTelegramSender } from './modules/notifications/telegram.js';
import { sendInvestigationToTelegram } from './modules/notifications/telegram-bot.js';
import { notifyFindingChanges } from './modules/notifications/notifier.js';
import { notifyActivity } from './modules/notifications/activity.js';

async function main() {
  let config;
  try {
    config = loadConfig(workerEnv());
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }
  const logger = createLogger({ level: config.logLevel });
  logStartupDiagnostics(logger, startupDiagnostics(config, process.env, { role: 'worker' }));
  const prisma = getPrismaClient(config);
  const registry = createJobRegistry();
  const queue = createJobQueue({ prisma, registry });
  const providers = createProviderRegistry(createProviderAdapters(config));
  const monitorRetrieval = createWalletDataRetrieval({ registry: providers });
  const activityLog = logger.child({ module: 'activity' });
  const monitor = createMonitor({
    prisma,
    retrieval: monitorRetrieval,
    registry: providers,
    queue,
    options: config.monitoring,
    log: logger.child({ module: 'monitoring' }),
    // Live alerts for what a monitored address just did: received, sent, swapped, approved.
    onActivity: ({ walletNetwork, runId }) => notifyActivity({ prisma, retrieval: monitorRetrieval, walletNetwork, runId, log: activityLog }),
  });
  const { scheduleIntervalMs } = config.monitoring;
  // Background assessments wait in the GoPlus request queue, so they get a longer timeout than live API calls.
  const retrieval = createWalletDataRetrieval({ registry: providers, timeoutMs: 120000 });
  const assessor = createAssessor({ prisma, retrieval, options: config.security, log: logger.child({ module: 'security' }), notify: notifyFindingChanges });
  // After each assessment, send any queued email and Telegram deliveries. One pending job at a time.
  registerSecurityJobs(registry, { assessor, onAssessed: () => enqueueDelivery(queue) });
  registerContractAnalysisJobs(registry, { prisma, sourcify: createSourcify(), slither: createSlither({ limits: DEFAULT_LIMITS }) });
  // Daily portfolio balance snapshots. Same two provider reads as the portfolio page, once per wallet network per day.
  registerSnapshotJobs(registry, { queue, snapshotter: createSnapshotter({ prisma, retrieval: createWalletDataRetrieval({ registry: providers }), queue, log: logger.child({ module: 'snapshots' }) }) });
  registerNotificationJobs(registry, {
    deliverer: createDeliverer({
      prisma,
      email: createEmailProvider(config),
      telegram: createTelegramSender({ botToken: config.telegram.botToken }),
      appUrl: config.appUrl,
      from: config.email.from,
      log: logger.child({ module: 'notifications' }),
    }),
  });
  // Protective action verification. A successful revocation triggers a fresh assessment,
  // so a finding on that approval is resolved only by a new on-chain read.
  const verifier = createVerifier({
    prisma,
    retrieval: createWalletDataRetrieval({ registry: providers }),
    log: logger.child({ module: 'protection' }),
    audit: createAudit({ prisma, logger: logger.child({ module: 'audit' }) }),
    onVerified: (a) => (a.status === 'verified_successful' ? enqueueAssessment(queue, a.walletNetworkId, { force: true }) : null),
  });
  registerProtectionJobs(registry, { verifier });
  // AI Security Investigator (D-4 reversed). Runs with no model when none is configured.
  // The Investigator runs a wallet's missing security checks live with the same assessor, so a new wallet gets an answer.
  const investigatorTools = createInvestigatorTools({ prisma, retrieval: createWalletDataRetrieval({ registry: providers, timeoutMs: 60000 }), queue, assessor });
  const model = createModel({ ...config.investigator });
  // A question asked from Telegram gets its answer sent back to the user's linked chat.
  const investigationTelegram = createTelegramSender({ botToken: config.telegram.botToken });
  registerInvestigationJobs(registry, {
    prisma,
    afterRun: (id, payload) => (payload.notify === 'telegram' ? sendInvestigationToTelegram({ prisma, sender: investigationTelegram, investigationId: id }) : null),
    orchestrator: createOrchestrator({ prisma, tools: investigatorTools, model, modelConfig: config.investigator, maxSteps: config.investigator.maxSteps, log: logger.child({ module: 'investigator' }) }),
  });
  // A monitoring check asks for an assessment; the assessor skips it if one ran within the minimum interval.
  registerMonitoringJobs(registry, { monitor, queue, scheduleIntervalMs, afterCheck: async (id) => { await enqueueAssessment(queue, id); await enqueueDelivery(queue); } });
  const worker = createWorker({ queue, registry, logger, config });
  // Restarts the scheduler chain after a deploy, a crash or a failed schedule job.
  await enqueueSchedule(queue, new Date(), scheduleIntervalMs);
  await enqueueSnapshotSchedule(queue, new Date());
  worker.start();

  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, async () => {
      await worker.stop();
      await disconnectPrisma();
      process.exit(0);
    });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Worker startup failed:', redactString(String(err?.message)));
    process.exit(1);
  });
}
