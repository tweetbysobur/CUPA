// Scoring configuration, run by an operator with the owner role (D-19).
//   SCORING_ADMIN_DATABASE_URL=... node scripts/scoring-config.js list
//   SCORING_ADMIN_DATABASE_URL=... node scripts/scoring-config.js validate <version>
//   SCORING_ADMIN_DATABASE_URL=... node scripts/scoring-config.js activate <version> --by <operator> --approved-by <approver> --reason "<text>"
//   SCORING_ADMIN_DATABASE_URL=... node scripts/scoring-config.js rollback <earlier-version> --by <operator> --approved-by <approver> --reason "<text>"
// Activation is a change to production behaviour. It needs a recorded approval and is never run by a deploy.
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { activateVersion, currentVersion, listActivations, rollbackVersion, validateVersion } from '../src/modules/security/scoring-config.js';

const flag = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const url = process.env.SCORING_ADMIN_DATABASE_URL;
  if (!url) {
    console.error('SCORING_ADMIN_DATABASE_URL is required (the owner role).');
    process.exit(1);
  }
  const [, , cmd, version] = process.argv;
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    if (cmd === 'list') {
      console.log(`Active: ${await currentVersion(db)}`);
      for (const r of await listActivations(db)) console.log(`${r.seq}\t${r.at}\t${r.kind}\t${r.version}\t(was ${r.previous ?? '-'})\tby ${r.by}, approved by ${r.approvedBy}\t${r.reason}`);
    } else if (cmd === 'validate' && version) {
      const r = await validateVersion(db, version);
      console.log(r.ok ? `${version}: valid (${r.engine})` : `${version}: invalid, ${r.error}`);
      process.exitCode = r.ok ? 0 : 1;
    } else if ((cmd === 'activate' || cmd === 'rollback') && version) {
      const args = { versionId: version, by: flag('by'), approvedBy: flag('approved-by'), reason: flag('reason') };
      if (!args.by || !args.approvedBy || !args.reason) throw new Error('--by, --approved-by and --reason are required');
      const r = await (cmd === 'activate' ? activateVersion : rollbackVersion)(db, args);
      console.log(`${r.kind}: ${r.previousVersion} -> ${r.activeVersion}`);
    } else {
      console.error('Usage: list | validate <version> | activate <version> | rollback <version>');
      process.exitCode = 1;
    }
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(String(err?.message).split('\n')[0]);
    process.exit(1);
  });
}
