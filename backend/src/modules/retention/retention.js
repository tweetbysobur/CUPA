// Retention and pruning (capability 24, D-10 pending).
// D-10 decided the balance snapshot period (90 days). It sets no other period, so no other class
// has a default. A class is pruned only when it has a period. It runs as the dedicated cupa_retention role, never as the API or worker.
// It prunes operational and expired records, balance snapshots, audit events and monitoring events. Findings, evidence,
// assessments, protective actions and their events are never touched here: they wait for D-10.
// Default is a dry run that only counts. Deleting needs apply: true.

const DAY = 86400000;

// Each class names what is deleted and the cutoff. `where` always keeps anything still in use.
export const CLASSES = {
  rate_limit_bucket: {
    describe: 'Rate limit windows that ended',
    table: 'rate_limit_bucket',
    where: '"window_start" < $1',
  },
  job: {
    describe: 'Finished jobs (succeeded or cancelled)',
    table: 'job',
    where: `"status" IN ('succeeded', 'cancelled') AND "completed_at" < $1`,
  },
  user_session: {
    describe: 'Sessions that expired or were revoked',
    table: 'user_session',
    where: '(LEAST("expires_at", COALESCE("revoked_at", "expires_at"))) < $1',
  },
  auth_token: {
    describe: 'Email and reset tokens that expired or were used',
    table: 'auth_token',
    where: '(LEAST("expires_at", COALESCE("used_at", "expires_at"))) < $1',
  },
  notification: {
    describe: 'Notifications the user has read',
    table: 'notification',
    where: '"read_at" IS NOT NULL AND "read_at" < $1',
    children: [{ table: 'notification_delivery', fk: 'notification_id' }],
  },
  balance_snapshot: {
    describe: 'Portfolio balance snapshots and their items',
    table: 'balance_snapshot',
    where: '"taken_at" < $1',
    children: [{ table: 'balance_snapshot_item', fk: 'snapshot_id' }],
  },
  audit_log: {
    describe: 'Account audit events older than one year',
    table: 'audit_log',
    where: '"occurred_at" < $1',
  },
  monitoring_event: {
    describe: 'Monitoring events older than the period, except for a wallet network with a check queued or running',
    table: 'monitoring_event',
    // Events are observations, not findings. Nothing references them. The window a check reads back is 30 days,
    // far inside the 90 day minimum, so a pruned event is never read again. An active check keeps its events anyway.
    where: `"created_at" < $1 AND NOT EXISTS (SELECT 1 FROM job j WHERE j.job_type = 'monitoring.check' AND j.status IN ('pending', 'running') AND j.payload->>'walletNetworkId' = monitoring_event.wallet_network_id::text)`,
  },
  contract_analysis: {
    describe: 'Contract analysis results older than the period',
    table: 'contract_analysis',
    where: '"completed_at" IS NOT NULL AND "completed_at" < $1',
  },
  telegram_link_code: {
    describe: 'Telegram link codes that expired or were used',
    table: 'telegram_link_code',
    where: '"expires_at" < $1',
  },
  investigation: {
    describe: 'Investigations and their tool calls',
    table: 'investigation',
    // Leaves first: an investigation that still has a follow-up is kept until the follow-up goes.
    where: '"created_at" < $1 AND "status" IN (\'completed\', \'failed\') AND NOT EXISTS (SELECT 1 FROM investigation c WHERE c.parent_investigation_id = investigation.id)',
    children: [{ table: 'investigation_tool_call', fk: 'investigation_id' }],
  },
};

export const POLICY_ENV = {
  rate_limit_bucket: 'RETENTION_RATE_LIMIT_DAYS',
  job: 'RETENTION_JOB_DAYS',
  user_session: 'RETENTION_SESSION_DAYS',
  auth_token: 'RETENTION_AUTH_TOKEN_DAYS',
  notification: 'RETENTION_NOTIFICATION_DAYS',
  telegram_link_code: 'RETENTION_TELEGRAM_CODE_DAYS',
  contract_analysis: 'RETENTION_CONTRACT_ANALYSIS_DAYS',
  balance_snapshot: 'RETENTION_BALANCE_SNAPSHOT_DAYS',
  investigation: 'RETENTION_INVESTIGATION_DAYS',
  audit_log: 'RETENTION_AUDIT_LOG_DAYS',
  monitoring_event: 'RETENTION_MONITORING_EVENT_DAYS',
};

// D-10 decided one period: detailed balance snapshots are kept for 90 days. That is the default for that
// class. The environment can change it. Every other class has no default.
export const DEFAULT_DAYS = Object.freeze({ balance_snapshot: 90, audit_log: 365, monitoring_event: 90 });

// A class cannot be shortened below its minimum. The audit log and monitoring event minimums are also enforced by database
// triggers (audit_log_guard, monitoring_event_retention_guard), so a wrong value here cannot delete a record early.
export const MIN_DAYS = Object.freeze({ audit_log: 365, monitoring_event: 90 });

// Reads days from the environment. Unset means keep forever, except where D-10 set a default. Anything else must be a whole number of 1 to 3650.
export function policyFromEnv(env = process.env) {
  const policy = {};
  const problems = [];
  Object.assign(policy, DEFAULT_DAYS);
  for (const [cls, name] of Object.entries(POLICY_ENV)) {
    const raw = env[name];
    if (raw === undefined || raw === '') continue;
    const min = MIN_DAYS[cls] ?? 1;
    if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > 3650) problems.push(`${name} must be a whole number of days from ${min} to 3650`);
    else policy[cls] = Number(raw);
  }
  if (problems.length) throw new Error(problems.join('; '));
  return policy;
}

export function createRetention({ prisma, now = () => new Date(), batchSize = 1000 }) {
  async function countOf(cls, cutoff) {
    const c = CLASSES[cls];
    const rows = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${c.table}" WHERE ${c.where}`, cutoff);
    return rows[0].n;
  }

  async function deleteBatch(cls, cutoff) {
    const c = CLASSES[cls];
    let total = 0;
    for (;;) {
      const ids = c.table === 'rate_limit_bucket'
        ? null
        : (await prisma.$queryRawUnsafe(`SELECT "id" FROM "${c.table}" WHERE ${c.where} LIMIT ${batchSize}`, cutoff)).map((r) => r.id);
      let n;
      if (ids === null) {
        n = await prisma.$executeRawUnsafe(`DELETE FROM "rate_limit_bucket" WHERE ctid IN (SELECT ctid FROM "rate_limit_bucket" WHERE ${c.where} LIMIT ${batchSize})`, cutoff);
      } else {
        if (ids.length === 0) break;
        // Children first, then the parent, in one transaction so a failure leaves nothing half deleted.
        n = await prisma.$transaction(async (tx) => {
          for (const ch of c.children ?? []) await tx.$executeRawUnsafe(`DELETE FROM "${ch.table}" WHERE "${ch.fk}" = ANY($1::uuid[])`, ids);
          return tx.$executeRawUnsafe(`DELETE FROM "${c.table}" WHERE "id" = ANY($1::uuid[]) AND ${c.where.replaceAll('$1', '$2')}`, ids, cutoff);
        });
      }
      total += n;
      if (n === 0) break;
    }
    return total;
  }

  return {
    // policy: { class: days }. Classes without a period are skipped and reported as kept.
    async run({ policy, apply = false }) {
      const report = [];
      for (const cls of Object.keys(CLASSES)) {
        // A period below the class minimum is raised to it. The audit log is never pruned before one year.
        const days = policy[cls] ? Math.max(policy[cls], MIN_DAYS[cls] ?? 0) : policy[cls];
        if (!days) { report.push({ class: cls, describe: CLASSES[cls].describe, days: null, action: 'kept', matched: null, deleted: 0 }); continue; }
        const cutoff = new Date(now().getTime() - days * DAY);
        const matched = await countOf(cls, cutoff);
        const deleted = apply && matched > 0 ? await deleteBatch(cls, cutoff) : 0;
        report.push({ class: cls, describe: CLASSES[cls].describe, days, cutoff: cutoff.toISOString(), action: apply ? 'deleted' : 'dry_run', matched, deleted });
      }
      return report;
    },
  };
}
