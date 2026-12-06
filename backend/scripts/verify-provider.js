// Provider verification for DATABASE_SCHEMA.md 20.4 (V-1 to V-9, V-12) and the
// job-queue database tests, run against a DISPOSABLE database branch.
//
// Input: VERIFY_ADMIN_URL, the provider's owner/admin connection string.
// Phase 1 works in its own schema (cv_verify) with its own roles (cv_*) and
// removes them at the end. Phase 2 creates the real cupa_* roles, applies the
// job migration and runs tests/db; it changes the branch and is not undone, so
// delete the branch afterwards.
//
// Passwords for the roles are generated here and never printed. Output lists
// check names and results only.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = join(here, '..');
const adminUrl = process.env.VERIFY_ADMIN_URL;
if (!adminUrl) {
  console.error('VERIFY_ADMIN_URL is required');
  process.exit(2);
}

const results = [];
const record = (id, name, ok, note = '') => {
  results.push({ id, name, ok, note });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(5)} ${name}${note ? ` (${note})` : ''}`);
};

// Error messages from PostgreSQL never contain the password, but strip URLs anyway.
const clean = (err) => String(err?.message ?? err).replace(/postgres(ql)?:\/\/\S+/g, '[url]').slice(0, 160);

function urlFor(role, password, { pooled = false, prisma = false } = {}) {
  const u = new URL(adminUrl);
  u.username = role;
  u.password = password;
  if (pooled && !u.hostname.includes('-pooler')) u.hostname = u.hostname.replace(/^([^.]+)/, '$1-pooler');
  if (pooled && prisma) u.searchParams.set('pgbouncer', 'true');
  return u.toString();
}

async function connect(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

// Run fn and expect it to throw. Returns the error message or null if it did not throw.
async function expectError(fn) {
  try {
    await fn();
    return null;
  } catch (err) {
    return clean(err);
  }
}

async function rollbackQuietly(c) {
  try {
    await c.query('ROLLBACK');
  } catch {
    /* ignore */
  }
}

// Neon endpoints start with ep-; the pooler is the same host with -pooler.
const hasPooler = /^ep-/.test(new URL(adminUrl).hostname);

const pw = () => randomBytes(24).toString('hex');
const ROLES = { migrate: 'cv_migrate', api: 'cv_api', writer: 'cv_writer', other: 'cv_other' };

async function cleanupPhase1(admin) {
  await admin.query('DROP SCHEMA IF EXISTS cv_verify CASCADE');
  for (const r of Object.values(ROLES)) {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [r]);
    if (rowCount) {
      await admin.query(`REASSIGN OWNED BY ${r} TO CURRENT_USER`).catch(() => {});
      await admin.query(`DROP OWNED BY ${r}`).catch(() => {});
      await admin.query(`DROP ROLE ${r}`).catch((e) => console.log(`note: could not drop ${r}: ${clean(e)}`));
    }
  }
}

async function phase1(admin) {
  const pass = { migrate: pw(), api: pw(), other: pw() };
  const info = await admin.query("SELECT version() AS v, current_setting('server_version_num') AS n, current_user AS u");
  console.log(`server: ${info.rows[0].v.split(' on ')[0]}`);
  const attrs = await admin.query('SELECT rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = current_user');
  console.log(`admin role: superuser=${attrs.rows[0].rolsuper} createrole=${attrs.rows[0].rolcreaterole}`);

  await cleanupPhase1(admin);
  await admin.query(`CREATE ROLE ${ROLES.migrate} LOGIN PASSWORD '${pass.migrate}' NOSUPERUSER NOCREATEROLE`);
  await admin.query(`CREATE ROLE ${ROLES.api} LOGIN PASSWORD '${pass.api}' NOSUPERUSER NOCREATEROLE`);
  await admin.query(`CREATE ROLE ${ROLES.other} LOGIN PASSWORD '${pass.other}' NOSUPERUSER NOCREATEROLE`);
  await admin.query(`CREATE ROLE ${ROLES.writer} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE`);
  await admin.query('CREATE SCHEMA cv_verify');
  await admin.query(`ALTER SCHEMA cv_verify OWNER TO ${ROLES.migrate}`).catch(async (e) => {
    // PostgreSQL 16+: the creator may need explicit membership to hand over ownership.
    console.log(`note: schema owner transfer needed membership: ${clean(e)}`);
    await admin.query(`GRANT ${ROLES.migrate} TO CURRENT_USER`);
    await admin.query(`ALTER SCHEMA cv_verify OWNER TO ${ROLES.migrate}`);
  });

  const mig = await connect(urlFor(ROLES.migrate, pass.migrate));
  const api = await connect(urlFor(ROLES.api, pass.api));
  try {
    await mig.query(`
      SET search_path = cv_verify;
      REVOKE CREATE ON SCHEMA cv_verify FROM PUBLIC;
      GRANT USAGE ON SCHEMA cv_verify TO ${ROLES.api}, ${ROLES.writer}, ${ROLES.other};
      CREATE TABLE cv_verify.pa (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text NOT NULL);
      CREATE TABLE cv_verify.pa_event (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        pa_id uuid NOT NULL REFERENCES cv_verify.pa(id) ON DELETE RESTRICT,
        actor text NOT NULL,
        detail jsonb);
      REVOKE ALL ON cv_verify.pa, cv_verify.pa_event FROM PUBLIC;
      GRANT SELECT, INSERT, UPDATE ON cv_verify.pa TO ${ROLES.api};
      GRANT SELECT ON cv_verify.pa_event TO ${ROLES.api};
      GRANT INSERT ON cv_verify.pa_event TO ${ROLES.writer};
      CREATE FUNCTION cv_verify.pa_event_on_insert() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $f$
        DECLARE a text := current_setting('cupa.actor', true);
        BEGIN
          IF a IS NULL OR a NOT IN ('user', 'system') THEN
            RAISE EXCEPTION 'cupa.actor missing or invalid';
          END IF;
          INSERT INTO cv_verify.pa_event (pa_id, actor, detail)
            VALUES (NEW.id, a, NULLIF(current_setting('cupa.event_detail', true), '')::jsonb);
          RETURN NULL;
        END $f$;
      REVOKE EXECUTE ON FUNCTION cv_verify.pa_event_on_insert() FROM PUBLIC;`);

    // V-3: ownership transfer needs membership, then schema CREATE for the new owner.
    const transfer = () => mig.query(`ALTER FUNCTION cv_verify.pa_event_on_insert() OWNER TO ${ROLES.writer}`);
    const e1 = await expectError(transfer);
    await admin.query(`GRANT ${ROLES.writer} TO ${ROLES.migrate}`);
    const e2 = await expectError(transfer);
    await mig.query(`GRANT CREATE ON SCHEMA cv_verify TO ${ROLES.writer}`);
    const e3 = await expectError(transfer);
    await mig.query(`REVOKE CREATE ON SCHEMA cv_verify FROM ${ROLES.writer}`);
    record('V-3', 'Ownership transfer: membership, then schema CREATE, then success',
      Boolean(e1) && /permission denied for schema/i.test(e2 ?? '') && e3 === null,
      `no membership: ${e1 ?? 'allowed'}; no CREATE: ${e2 ?? 'allowed'}; both: ${e3 ?? 'ok'}`);

    // V-2: EXECUTE is checked at CREATE TRIGGER, not at fire time.
    // cv_other owns a table but has no EXECUTE on the writer function.
    await mig.query(`GRANT CREATE ON SCHEMA cv_verify TO ${ROLES.other}`);
    const other = await connect(urlFor(ROLES.other, pass.other));
    await other.query('CREATE TABLE cv_verify.other_t (id int)');
    const e2a = await expectError(() => other.query('CREATE TRIGGER t AFTER INSERT ON cv_verify.other_t FOR EACH ROW EXECUTE FUNCTION cv_verify.pa_event_on_insert()'));
    await other.end();
    await mig.query(`REVOKE CREATE ON SCHEMA cv_verify FROM ${ROLES.other}`);
    await mig.query(`CREATE TRIGGER pa_event_on_insert AFTER INSERT ON cv_verify.pa FOR EACH ROW EXECUTE FUNCTION cv_verify.pa_event_on_insert()`);
    record('V-2', 'CREATE TRIGGER without EXECUTE is denied; owner member can create it', Boolean(e2a), e2a ?? 'was allowed');

    // V-1: insert as the runtime role fires the definer trigger (FK check from a writer with no SELECT).
    await api.query('BEGIN');
    await api.query("SELECT set_config('cupa.actor', 'user', true)");
    const ins = await api.query("INSERT INTO cv_verify.pa (status) VALUES ('draft') RETURNING id");
    await api.query('COMMIT');
    const ev = await api.query('SELECT actor FROM cv_verify.pa_event WHERE pa_id = $1', [ins.rows[0].id]);
    record('V-1', 'Runtime insert fires SECURITY DEFINER trigger; one event row', ev.rowCount === 1 && ev.rows[0].actor === 'user');

    // V-6: runtime role cannot reach the writer.
    const s1 = await expectError(() => api.query(`SET ROLE ${ROLES.writer}`));
    const s2 = await expectError(() => api.query(`INSERT INTO cv_verify.pa_event (pa_id, actor) VALUES ($1, 'user')`, [ins.rows[0].id]));
    const s3 = await expectError(() => api.query(`UPDATE cv_verify.pa_event SET actor = 'system'`));
    const s4 = await expectError(() => api.query(`DELETE FROM cv_verify.pa_event`));
    const hp = await api.query("SELECT has_function_privilege('cv_verify.pa_event_on_insert()', 'EXECUTE') AS p");
    const s5 = await expectError(() => api.query('SELECT cv_verify.pa_event_on_insert()'));
    record('V-6', 'Runtime role: SET ROLE, direct write, EXECUTE all denied',
      Boolean(s1 && s2 && s3 && s4 && s5) && hp.rows[0].p === false);

    // V-7: transaction-local settings revert on commit, rollback and error; missing actor is rejected.
    const read = async () => (await api.query("SELECT coalesce(current_setting('cupa.actor', true), '') AS a")).rows[0].a;
    await api.query('BEGIN'); await api.query("SELECT set_config('cupa.actor', 'system', true)"); await api.query('COMMIT');
    const afterCommit = await read();
    await api.query('BEGIN'); await api.query("SELECT set_config('cupa.actor', 'system', true)"); await api.query('ROLLBACK');
    const afterRollback = await read();
    await api.query('BEGIN'); await api.query("SELECT set_config('cupa.actor', 'system', true)");
    await expectError(() => api.query('SELECT 1/0')); await rollbackQuietly(api);
    const afterError = await read();
    const noActor = await expectError(() => api.query("INSERT INTO cv_verify.pa (status) VALUES ('draft')"));
    record('V-7', 'Transaction-local settings revert; insert without actor rejected',
      afterCommit === '' && afterRollback === '' && afterError === '' && Boolean(noActor));

    // V-8: DISCARD ALL is refused inside a transaction.
    await api.query('BEGIN');
    const d = await expectError(() => api.query('DISCARD ALL'));
    await rollbackQuietly(api);
    record('V-8', 'DISCARD ALL inside a transaction raises an error', Boolean(d));

    // V-9: session-level setting leaks; RESET ALL clears it.
    await api.query("SELECT set_config('cupa.actor', 'user', false)");
    const leaked = await read();
    await api.query('RESET ALL');
    const reset = await read();
    record('V-9', 'Session-level setting leaks and RESET ALL clears it', leaked === 'user' && reset === '');

    // Pooler: the same transaction-local pattern through the provider's transaction-mode pooler.
    if (!hasPooler) console.log('SKIP  POOL  no Neon pooler host');
    else try {
      const pooled = await connect(urlFor(ROLES.api, pass.api, { pooled: true }));
      await pooled.query('BEGIN');
      await pooled.query("SELECT set_config('cupa.actor', 'system', true)");
      await pooled.query("INSERT INTO cv_verify.pa (status) VALUES ('draft')");
      await pooled.query('COMMIT');
      const p2 = await expectError(() => pooled.query("INSERT INTO cv_verify.pa (status) VALUES ('draft')"));
      await pooled.end();
      record('POOL', 'Pooled connection: transaction-local actor works, next transaction without actor rejected', Boolean(p2));
    } catch (err) {
      record('POOL', 'Pooled connection reachable', false, clean(err));
    }

    // V-4: NULLS NOT DISTINCT in a partial unique index.
    await mig.query(`
      CREATE TABLE cv_verify.finding (scope uuid, kind text NOT NULL, status text NOT NULL);
      CREATE UNIQUE INDEX finding_open ON cv_verify.finding (scope, kind) NULLS NOT DISTINCT WHERE status = 'open';`);
    await mig.query("INSERT INTO cv_verify.finding VALUES (NULL, 'k', 'open')");
    const n1 = await expectError(() => mig.query("INSERT INTO cv_verify.finding VALUES (NULL, 'k', 'open')"));
    const n2 = await expectError(() => mig.query("INSERT INTO cv_verify.finding VALUES (NULL, 'k', 'resolved')"));
    record('V-4', 'NULLS NOT DISTINCT partial unique index', Boolean(n1) && n2 === null);

    // V-5: btree_gist available and the exclusion rejects overlap.
    try {
      const had = (await admin.query("SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'")).rowCount > 0;
      if (!had) await admin.query('CREATE EXTENSION btree_gist SCHEMA cv_verify');
      const ext = (await admin.query("SELECT n.nspname AS s FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE extname = 'btree_gist'")).rows[0].s;
      await mig.query(`SET search_path = cv_verify, ${ext}, public`);
      await mig.query(`CREATE TABLE cv_verify.score_range (v int NOT NULL, lo int NOT NULL, hi int NOT NULL,
        EXCLUDE USING gist (v WITH =, int4range(lo, hi, '[]') WITH &&))`);
      await mig.query('INSERT INTO cv_verify.score_range VALUES (1, 0, 50)');
      const o = await expectError(() => mig.query('INSERT INTO cv_verify.score_range VALUES (1, 40, 80)'));
      record('V-5', 'btree_gist exclusion rejects overlapping ranges', Boolean(o), had ? 'extension already installed' : 'extension created');
    } catch (err) {
      record('V-5', 'btree_gist available', false, clean(err));
    }

    // V-12: generated hash columns and mismatch flag (DATABASE_SCHEMA.md 11.1, 11.4).
    try {
      await mig.query(`CREATE TABLE cv_verify.intent (
        prepared_intent text NOT NULL,
        submitted_payload text,
        prepared_intent_hash text GENERATED ALWAYS AS (encode(sha256(convert_to(prepared_intent, 'UTF8')), 'hex')) STORED,
        submitted_payload_hash text GENERATED ALWAYS AS (encode(sha256(convert_to(submitted_payload, 'UTF8')), 'hex')) STORED,
        payload_mismatch boolean GENERATED ALWAYS AS (
          encode(sha256(convert_to(submitted_payload, 'UTF8')), 'hex') <> encode(sha256(convert_to(prepared_intent, 'UTF8')), 'hex')) STORED)`);
      const intent = '{"chainId":"0x1","data":"0x","from":"0xabc","to":"0xdef","value":"0x0"}';
      const r = await mig.query('INSERT INTO cv_verify.intent (prepared_intent, submitted_payload) VALUES ($1, $1), ($1, $2) RETURNING prepared_intent_hash, payload_mismatch',
        [intent, intent.replace('0x0', '0x1')]);
      const expected = createHash('sha256').update(intent, 'utf8').digest('hex');
      const w = await expectError(() => mig.query("INSERT INTO cv_verify.intent (prepared_intent, prepared_intent_hash) VALUES ('x', 'y')"));
      const pending = (await mig.query("INSERT INTO cv_verify.intent (prepared_intent) VALUES ('x') RETURNING payload_mismatch")).rows[0].payload_mismatch;
      record('V-12', 'Generated sha256 hashes match, mismatch flagged, null until compared, writes rejected',
        r.rows[0].prepared_intent_hash === expected && r.rows[0].payload_mismatch === false && r.rows[1].payload_mismatch === true && pending === null && Boolean(w));
    } catch (err) {
      record('V-12', 'Generated columns', false, clean(err));
    }

    // V-12 fallback named in DATABASE_SCHEMA.md 20.4: compute the hashes in a BEFORE trigger.
    try {
      await mig.query(`CREATE TABLE cv_verify.intent_t (
          prepared_intent text NOT NULL, submitted_payload text,
          prepared_intent_hash text, submitted_payload_hash text, payload_mismatch boolean);
        CREATE FUNCTION cv_verify.intent_hash() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $f$
        BEGIN
          NEW.prepared_intent_hash := encode(sha256(convert_to(NEW.prepared_intent, 'UTF8')), 'hex');
          NEW.submitted_payload_hash := encode(sha256(convert_to(NEW.submitted_payload, 'UTF8')), 'hex');
          NEW.payload_mismatch := NEW.submitted_payload_hash <> NEW.prepared_intent_hash;
          RETURN NEW;
        END $f$;
        CREATE TRIGGER intent_hash BEFORE INSERT OR UPDATE ON cv_verify.intent_t FOR EACH ROW EXECUTE FUNCTION cv_verify.intent_hash();`);
      const intent = '{"chainId":"0x1","data":"0x","from":"0xabc","to":"0xdef","value":"0x0"}';
      const r = await mig.query(`INSERT INTO cv_verify.intent_t (prepared_intent, submitted_payload, prepared_intent_hash)
        VALUES ($1, $1, 'forged'), ($1, $2, NULL), ($1, NULL, NULL) RETURNING prepared_intent_hash, payload_mismatch`, [intent, intent.replace('0x0', '0x1')]);
      const expected = createHash('sha256').update(intent, 'utf8').digest('hex');
      record('V-12F', 'Fallback: BEFORE trigger computes hashes, overrides supplied values, null until compared',
        r.rows.every((x) => x.prepared_intent_hash === expected) && r.rows[0].payload_mismatch === false && r.rows[1].payload_mismatch === true && r.rows[2].payload_mismatch === null);
    } catch (err) {
      record('V-12F', 'Trigger fallback', false, clean(err));
    }
  } finally {
    await api.end().catch(() => {});
    await mig.end().catch(() => {});
  }
}

function run(cmd, args, env) {
  const r = spawnSync(cmd, args, { cwd: backendDir, env: { ...process.env, ...env }, encoding: 'utf8' });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/postgres(ql)?:\/\/\S+/g, '[url]');
  return { ok: r.status === 0, out };
}

async function phase2(admin) {
  const pass = { migrate: pw(), api: pw(), worker: pw() };
  const statements = readFileSync(join(backendDir, 'prisma/sql/roles.sql'), 'utf8')
    .split('\n').filter((l) => !l.startsWith('--') && !l.startsWith('\\')).join('\n')
    .split(/;\s*\n/).map((x) => x.trim()).filter(Boolean);
  const failures = [];
  for (const stmt of statements) {
    try {
      await admin.query(stmt);
    } catch (err) {
      // Typical managed-provider gap: the creator must be a member to hand over ownership.
      failures.push(`${stmt.split(' ').slice(0, 3).join(' ')}: ${clean(err)}`);
      await admin.query('GRANT cupa_migrate TO CURRENT_USER');
      await admin.query(stmt);
    }
  }
  record('ROLES', 'prisma/sql/roles.sql runs unchanged with the provider admin role', failures.length === 0,
    failures.length ? `needed GRANT cupa_migrate TO admin for: ${failures.join('; ')}` : '');
  for (const [role, p] of Object.entries(pass)) await admin.query(`ALTER ROLE cupa_${role} PASSWORD '${p}'`);

  const migUrl = urlFor('cupa_migrate', pass.migrate);
  const m = run('npx', ['prisma', 'migrate', 'deploy'], { DATABASE_URL: migUrl });
  record('MIGRATE', 'prisma migrate deploy as cupa_migrate (direct connection)', m.ok, m.ok ? '' : m.out.trim().split('\n').slice(-3).join(' | '));
  if (!m.ok) return;

  const mig = await connect(migUrl);
  try {
    await mig.query(readFileSync(join(backendDir, 'prisma/sql/grants_job.sql'), 'utf8').replace(/^\\set.*$/gm, ''));
    record('GRANTS', 'grants_job.sql as cupa_migrate', true);
  } catch (err) {
    record('GRANTS', 'grants_job.sql as cupa_migrate', false, clean(err));
    return;
  } finally {
    await mig.end();
  }

  for (const pooled of hasPooler ? [false, true] : [false]) {
    const t = run('npm', ['run', 'test:db'], {
      TEST_DATABASE_URL: migUrl,
      TEST_WORKER_DATABASE_URL: urlFor('cupa_worker', pass.worker, { pooled, prisma: true }),
      TEST_API_DATABASE_URL: urlFor('cupa_api', pass.api, { pooled, prisma: true }),
    });
    const summary = t.out.split('\n').filter((l) => /^# (tests|pass|fail|skipped)/.test(l)).join(', ');
    record(pooled ? 'QUEUE-P' : 'QUEUE', `Job-queue database tests (${pooled ? 'pooled' : 'direct'})`, t.ok && !/# skipped [1-9]/.test(t.out), summary);
  }
}

const admin = await connect(adminUrl);
let exitCode = 0;
try {
  await phase1(admin);
} catch (err) {
  record('SETUP', 'Phase 1 setup', false, clean(err));
} finally {
  await cleanupPhase1(admin).catch((e) => console.log(`note: cleanup: ${clean(e)}`));
}
if (process.env.VERIFY_SKIP_QUEUE !== '1') {
  try {
    await phase2(admin);
  } catch (err) {
    record('PHASE2', 'Roles, migration and queue tests', false, clean(err));
  }
}
await admin.end();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) exitCode = 1;
process.exit(exitCode);
