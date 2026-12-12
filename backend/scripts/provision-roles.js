// Database role setup for production or preview (DATABASE_SCHEMA.md 20, DEPLOYMENT.md 4, 5 and 9).
//
// Inputs (environment):
//   PROVISION_TARGET     production (default) or preview.
//   PROVISION_ADMIN_URL  Neon owner connection string, direct (not pooled). Production: the main
//                        branch. Preview: database cupa_preview in the separate cupa-preview project.
//   VERCEL_TOKEN         Vercel access token with access to the cupa project.
//   VERCEL_PROJECT_ID, VERCEL_TEAM_ID
//
// Steps, stopping at the first failure:
//   1. Run prisma/sql/roles.sql (existing roles are kept).
//   2. Set new random passwords for cupa_migrate, cupa_api and cupa_worker.
//   3. prisma migrate deploy as cupa_migrate (direct connection).
//   4. Every grants file in GRANT_FILES as cupa_migrate, in order (job, wallet, auth, monitoring,
//      security, notifications, protective_actions).
//   5. Smoke test the runtime roles and their limits.
//   6. Production: write API_DATABASE_URL (cupa_api, pooled) and WORKER_DATABASE_URL (cupa_worker,
//      direct) to Vercel Production. Preview: write API_DATABASE_URL and a new SESSION_SECRET to
//      Vercel Preview (daemons run in production only). All as sensitive variables.
// The cupa_migrate password is never stored: every run sets a new one.
// No password or connection string is printed.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const backendDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const { PROVISION_ADMIN_URL: adminUrl, VERCEL_TOKEN: token, VERCEL_PROJECT_ID: projectId, VERCEL_TEAM_ID: teamId } = process.env;
for (const [k, v] of Object.entries({ PROVISION_ADMIN_URL: adminUrl, VERCEL_TOKEN: token, VERCEL_PROJECT_ID: projectId, VERCEL_TEAM_ID: teamId })) {
  if (!v) {
    console.error(`${k} is required`);
    process.exit(2);
  }
}
if (new URL(adminUrl).hostname.includes('-pooler')) {
  console.error('PROVISION_ADMIN_URL must be the direct connection, not the pooled one');
  process.exit(2);
}
// The preview database is named cupa_preview so a production URL can never be used for preview,
// and the preview URL never for production.
const PREVIEW_DATABASE = 'cupa_preview';
const target = process.env.PROVISION_TARGET || 'production';
const database = new URL(adminUrl).pathname.replace(/^\//, '');
if (!['production', 'preview'].includes(target)) {
  console.error('PROVISION_TARGET must be production or preview');
  process.exit(2);
}
if ((target === 'preview') !== (database === PREVIEW_DATABASE)) {
  console.error(target === 'preview' ? `Preview needs the ${PREVIEW_DATABASE} database` : `Production must not use the ${PREVIEW_DATABASE} database`);
  process.exit(2);
}

const clean = (err) => String(err?.message ?? err).replace(/postgres(ql)?:\/\/\S+/g, '[url]').slice(0, 200);
const step = (msg) => console.log(`OK    ${msg}`);
const fail = (msg, err) => {
  console.error(`FAIL  ${msg}${err ? `: ${clean(err)}` : ''}`);
  process.exit(1);
};

function urlFor(role, password, { pooled = false } = {}) {
  const u = new URL(adminUrl);
  u.username = role;
  u.password = password;
  if (pooled && /^ep-/.test(u.hostname)) {
    u.hostname = u.hostname.replace(/^([^.]+)/, '$1-pooler');
    u.searchParams.set('pgbouncer', 'true');
    u.searchParams.set('connection_limit', '1');
  }
  return u.toString();
}

async function connect(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

// Applied in this order as cupa_migrate after the migrations. Each is idempotent.
const GRANT_FILES = [
  'prisma/sql/grants_job.sql',
  'prisma/sql/grants_wallet.sql',
  'prisma/sql/grants_auth.sql',
  'prisma/sql/grants_wallet_sign_in.sql',
  'prisma/sql/grants_monitoring.sql',
  'prisma/sql/grants_security.sql',
  'prisma/sql/grants_notifications.sql',
  'prisma/sql/grants_protective_actions.sql',
  'prisma/sql/grants_investigations.sql',
  'prisma/sql/grants_external_notifications.sql',
  'prisma/sql/grants_contract_analysis.sql',
  'prisma/sql/grants_balance_snapshots.sql', 'prisma/sql/grants_audit_log.sql', 'prisma/sql/grants_monitoring_retention.sql', 'prisma/sql/grants_scoring.sql',
  'prisma/sql/grants_retention.sql',
];

const sqlStatements = (file) =>
  readFileSync(join(backendDir, file), 'utf8')
    .split('\n').filter((l) => !l.startsWith('--') && !l.startsWith('\\')).join('\n')
    .split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);

// 1. Roles
const admin = await connect(adminUrl);
try {
  for (const stmt of sqlStatements('prisma/sql/roles.sql')) {
    try {
      await admin.query(stmt);
    } catch (err) {
      if (err.code === '42710') continue; // role already exists: keep it
      throw err;
    }
  }
  step('roles.sql applied');

  // 2. Passwords
  const pass = { migrate: randomBytes(24).toString('hex'), api: randomBytes(24).toString('hex'), worker: randomBytes(24).toString('hex') };
  if (process.env.GITHUB_ACTIONS) for (const p of Object.values(pass)) console.log(`::add-mask::${p}`);
  for (const [role, p] of Object.entries(pass)) await admin.query(`ALTER ROLE cupa_${role} PASSWORD '${p}'`);
  step('passwords set for cupa_migrate, cupa_api, cupa_worker');

  // 3. Migration
  const migrateUrl = urlFor('cupa_migrate', pass.migrate);
  const m = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: backendDir, env: { ...process.env, DATABASE_URL: migrateUrl }, encoding: 'utf8' });
  if (m.status !== 0) fail('prisma migrate deploy', `${m.stdout}${m.stderr}`.trim().split('\n').slice(-3).join(' | '));
  step('prisma migrate deploy as cupa_migrate');

  // 4. Grants
  const mig = await connect(migrateUrl);
  try {
    for (const file of GRANT_FILES) {
      for (const stmt of sqlStatements(file)) await mig.query(stmt);
    }
  } finally {
    await mig.end();
  }
  step(`${GRANT_FILES.map((f) => f.split('/').pop()).join(', ')} applied`);

  // 5. Smoke test
  const apiUrl = urlFor('cupa_api', pass.api, { pooled: true });
  const workerUrl = urlFor('cupa_worker', pass.worker);
  const api = await connect(urlFor('cupa_api', pass.api, { pooled: true }).replace(/[?&](pgbouncer|connection_limit)=[^&]*/g, ''));
  const worker = await connect(workerUrl);
  try {
    await api.query('SELECT count(*) FROM job');
    await worker.query('SELECT count(*) FROM job');
    const denied = await api.query("UPDATE job SET status = 'cancelled' WHERE false").then(() => false, () => true);
    if (!denied) fail('cupa_api must not have UPDATE on job');
    const noCreate = await api.query('CREATE TABLE cupa_smoke (id int)').then(() => false, () => true);
    if (!noCreate) fail('cupa_api must not have CREATE on the schema');
    const noEvent = await api.query('INSERT INTO protective_action_event (protective_action_id, to_status, actor, occurred_at) VALUES (gen_random_uuid(), \'prepared\', \'user\', now())').then(() => false, (e) => e.code === '42501');
    if (!noEvent) fail('cupa_api must not have INSERT on protective_action_event');
  } finally {
    await api.end();
    await worker.end();
  }
  step('runtime roles connect; cupa_api has no UPDATE on job, no CREATE and no INSERT on protective_action_event');

  // 6. Vercel environment variables
  const vercelTarget = target === 'preview' ? 'Preview' : 'Production';
  const sessionSecret = randomBytes(32).toString('hex');
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${sessionSecret}`);
  const vars = target === 'preview'
    ? [['API_DATABASE_URL', apiUrl], ['SESSION_SECRET', sessionSecret]]
    : [['API_DATABASE_URL', apiUrl], ['WORKER_DATABASE_URL', workerUrl]];
  const vercelApi = (path, init = {}) => fetch(`https://api.vercel.com${path}${path.includes('?') ? '&' : '?'}teamId=${teamId}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const check = async (res, key) => {
    if (res.ok) return;
    const body = await res.json().catch(() => ({}));
    fail(`Vercel ${key} (HTTP ${res.status})`, body?.error?.message ?? 'no message');
  };
  // Preview never uses upsert: it updates only a variable whose target is exactly Preview and
  // stops if a shared variable would also change Production.
  const existing = target === 'preview' ? await vercelApi(`/v10/projects/${projectId}/env`).then(async (res) => {
    await check(res, 'environment list');
    return (await res.json()).envs ?? [];
  }) : [];
  for (const [key, value] of vars) {
    if (target === 'production') {
      await check(await vercelApi(`/v10/projects/${projectId}/env?upsert=true`, { method: 'POST', body: JSON.stringify({ key, value, type: 'sensitive', target: ['production'] }) }), key);
    } else {
      const same = existing.filter((e) => e.key === key && !e.gitBranch && e.target?.includes('preview'));
      if (same.some((e) => e.target.length !== 1)) fail(`Vercel ${key} is shared with another environment. Split it in the dashboard first`);
      const res = same.length
        ? await vercelApi(`/v9/projects/${projectId}/env/${same[0].id}`, { method: 'PATCH', body: JSON.stringify({ value, type: 'sensitive', target: ['preview'] }) })
        : await vercelApi(`/v10/projects/${projectId}/env`, { method: 'POST', body: JSON.stringify({ key, value, type: 'sensitive', target: ['preview'] }) });
      await check(res, key);
    }
    step(`Vercel ${vercelTarget} ${key} set`);
  }
} catch (err) {
  fail('provisioning', err);
} finally {
  await admin.end().catch(() => {});
}
console.log(`\nDone. Redeploy ${target === 'preview' ? 'the preview' : 'production'} to pick up the new variables.`);
