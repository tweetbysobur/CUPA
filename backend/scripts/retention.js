// Prunes expired and operational records. Run by an operator or a scheduler, as cupa_retention.
//   RETENTION_DATABASE_URL=... RETENTION_JOB_DAYS=30 node scripts/retention.js          dry run, counts only
//   RETENTION_DATABASE_URL=... RETENTION_JOB_DAYS=30 node scripts/retention.js --apply  deletes
// D-10 set one period: balance snapshots are kept 90 days. Every other class with no RETENTION_*_DAYS value is kept.
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { createRetention, policyFromEnv, POLICY_ENV } from '../src/modules/retention/retention.js';

async function main() {
  const url = process.env.RETENTION_DATABASE_URL;
  if (!url) {
    console.error('RETENTION_DATABASE_URL is required (the cupa_retention role).');
    process.exit(1);
  }
  const policy = policyFromEnv();
  if (!Object.keys(policy).length) console.log(`No retention period is set. Set one or more of: ${Object.values(POLICY_ENV).join(', ')}.`);
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const apply = process.argv.includes('--apply');
    const report = await createRetention({ prisma }).run({ policy, apply });
    for (const r of report) console.log(`${r.class}: ${r.action}${r.days ? ` (${r.days} days, matched ${r.matched}, deleted ${r.deleted})` : ' (no period set)'}`);
    if (!apply) console.log('Dry run. Nothing was deleted. Add --apply to delete.');
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Retention failed:', String(err?.message).split('\n')[0]);
    process.exit(1);
  });
}
