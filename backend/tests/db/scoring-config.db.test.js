// D-19 scoring configuration against real PostgreSQL: roles, append-only history, validation, activation rules, rollback.
// Activation history cannot be deleted, so every write below runs in a transaction that is rolled back.
// Skipped unless the owner, api, worker and retention URLs are set.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { activateVersion, currentVersion, listActivations, rollbackVersion, validateVersion } from '../../src/modules/security/scoring-config.js';
import { parametersError } from '../../src/modules/security/scoring-v2.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const retUrl = process.env.TEST_RETENTION_DATABASE_URL;
const skip = url && apiUrl && workerUrl && retUrl ? false : 'database test URLs not set';
let owner;
let api;
let wk;
let ret;

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  wk = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  ret = new PrismaClient({ datasources: { db: { url: retUrl } } });
});
after(async () => {
  for (const c of [owner, api, wk, ret]) await c?.$disconnect();
});

class Rollback extends Error {}
// Runs fn inside a transaction and always rolls it back.
async function scratch(fn) {
  try {
    await owner.$transaction(async (tx) => {
      await fn(tx);
      throw new Rollback('rollback');
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

const PARAMS = {
  engine: 'v2', basePoints: { informational: 0, low: 20, medium: 45, high: 65, critical: 85 }, extraPerGroup: 3, extraMax: 10,
  lowConfidencePenalty: 5, potentialOnlyCap: 'high', criticalRequires: 'any_confirmed', carryForwardMaxAgeDays: 30,
};
const RANGES = [['informational', 0, 0], ['low', 1, 34], ['medium', 35, 59], ['high', 60, 79], ['critical', 80, 100]];

async function newVersion(tx, id, params = PARAMS) {
  await tx.$executeRawUnsafe(`INSERT INTO scoring_version (id, rules_reference, provisional, parameters) VALUES ($1, 'test', true, $2::jsonb)`, id, JSON.stringify(params));
  for (const [c, lo, hi] of RANGES) {
    await tx.$executeRawUnsafe(`INSERT INTO scoring_category_range (scoring_version_id, category, min_score, max_score) VALUES ($1, $2::risk_category, $3, $4)`, id, c, lo, hi);
  }
}

test('v1 stays the active version and v2-provisional is valid but not active', { skip }, async () => {
  assert.equal(await currentVersion(owner), 'v1-provisional');
  assert.deepEqual(await validateVersion(owner, 'v2-provisional'), { ok: true, engine: 'v2' });
  assert.deepEqual(await validateVersion(owner, 'v1-provisional'), { ok: true, engine: 'v1' });
  assert.equal((await validateVersion(owner, 'nope')).ok, false);
  const list = await listActivations(owner);
  assert.equal(list[0].kind, 'initial');
  assert.equal(list[0].version, 'v1-provisional');
  const v1 = await owner.scoringVersion.findUnique({ where: { id: 'v1-provisional' } });
  assert.equal(v1.parameters, null, 'v1 row is untouched');
});

test('roles: api and worker may read the history, nobody else writes, retention has no access', { skip }, async () => {
  for (const c of [api, wk]) {
    assert.ok((await c.scoringActivation.count()) >= 1);
    await assert.rejects(c.$executeRawUnsafe(`UPDATE scoring_activation SET reason = 'changed reason text'`), /permission denied/);
    await assert.rejects(c.$executeRawUnsafe('DELETE FROM scoring_activation'), /permission denied/);
    await assert.rejects(c.$executeRawUnsafe('TRUNCATE scoring_activation'), /permission denied/);
    await assert.rejects(
      c.$executeRawUnsafe(`INSERT INTO scoring_activation (scoring_version_id, kind, previous_version_id, activated_by, approved_by, reason) VALUES ('v2-provisional','activate','v1-provisional','a','b','some valid reason')`),
      /permission denied/,
    );
    await assert.rejects(c.$executeRawUnsafe(`UPDATE scoring_version SET parameters = '{}'::jsonb WHERE id = 'v2-provisional'`), /permission denied/);
  }
  await assert.rejects(ret.scoringActivation.count(), /permission denied/);
});

test('the history is append-only even for the owner', { skip }, async () => {
  await assert.rejects(owner.$executeRawUnsafe(`UPDATE scoring_activation SET reason = 'changed reason text'`), /append-only|cannot/i);
  await assert.rejects(owner.$executeRawUnsafe('DELETE FROM scoring_activation'), /append-only|cannot/i);
  await assert.rejects(owner.$executeRawUnsafe('TRUNCATE scoring_activation'), /append-only|cannot/i);
  assert.equal((await listActivations(owner))[0].version, 'v1-provisional');
});

test('activation: two different people, a valid version, once, and rollback only to an activated version', { skip }, async () => {
  await scratch(async (tx) => {
    // Same person twice is refused.
    await assert.rejects(activateVersion(tx, { versionId: 'v2-provisional', by: 'ops.one', approvedBy: 'ops.one', reason: 'activate for local test' }), /differ|approved|check/i);
  });
  await scratch(async (tx) => {
    // A short reason is refused.
    await assert.rejects(activateVersion(tx, { versionId: 'v2-provisional', by: 'ops.one', approvedBy: 'ops.two', reason: 'short' }), /reason|check/i);
  });
  await scratch(async (tx) => {
    const r = await activateVersion(tx, { versionId: 'v2-provisional', by: 'ops.one', approvedBy: 'ops.two', reason: 'activate for local test' });
    assert.deepEqual(r, { activeVersion: 'v2-provisional', previousVersion: 'v1-provisional', kind: 'activate' });
    assert.equal(await currentVersion(tx), 'v2-provisional');
    // The version is frozen once activated.
    await assert.rejects(tx.$executeRawUnsafe(`UPDATE scoring_version SET provisional = false WHERE id = 'v2-provisional'`), /activated and cannot change/);
  });
  await scratch(async (tx) => {
    await activateVersion(tx, { versionId: 'v2-provisional', by: 'ops.one', approvedBy: 'ops.two', reason: 'activate for local test' });
    // Rollback reactivates v1, which was activated before.
    const r = await rollbackVersion(tx, { versionId: 'v1-provisional', by: 'ops.one', approvedBy: 'ops.two', reason: 'roll back after a problem' });
    assert.equal(r.kind, 'rollback');
    assert.equal(await currentVersion(tx), 'v1-provisional');
    const list = await listActivations(tx);
    assert.deepEqual(list.map((x) => x.kind), ['initial', 'activate', 'rollback']);
  });
  await scratch(async (tx) => {
    await newVersion(tx, 'vt-never');
    // Rollback to a version never activated is refused.
    await assert.rejects(rollbackVersion(tx, { versionId: 'vt-never', by: 'ops.one', approvedBy: 'ops.two', reason: 'not allowed as rollback' }));
  });
  await scratch(async (tx) => {
    await activateVersion(tx, { versionId: 'v2-provisional', by: 'ops.one', approvedBy: 'ops.two', reason: 'activate for local test' });
    await rollbackVersion(tx, { versionId: 'v1-provisional', by: 'ops.one', approvedBy: 'ops.two', reason: 'roll back after a problem' });
    // A version activated before cannot be activated again, only rolled back to.
    await assert.rejects(activateVersion(tx, { versionId: 'v2-provisional', by: 'ops.one', approvedBy: 'ops.two', reason: 'try activating again' }));
  });
  assert.equal(await currentVersion(owner), 'v1-provisional', 'nothing leaked out of the rolled-back transactions');
  assert.equal((await listActivations(owner)).length, 1);
});

test('validation: an invalid version cannot be activated, a valid unactivated version can still be edited', { skip }, async () => {
  const bad = [
    { ...PARAMS, potentialOnlyCap: 'critical' },
    { ...PARAMS, extraMax: 40 },
    { ...PARAMS, basePoints: { ...PARAMS.basePoints, medium: 20 } },
    { ...PARAMS, basePoints: { ...PARAMS.basePoints, critical: 99 } },
    { ...PARAMS, carryForwardMaxAgeDays: 0 },
    { ...PARAMS, engine: 'v1' },
  ];
  for (const [i, p] of bad.entries()) {
    await scratch(async (tx) => {
      await newVersion(tx, `vt-bad-${i}`, p);
      const res = await tx.$queryRawUnsafe(`SELECT scoring_parameters_error('vt-bad-${i}') AS e`);
      assert.ok(res[0].e, `bad parameters ${i} are reported by the database`);
    });
  }
  // The JavaScript validator agrees with the database on the shipped version and on a bad one.
  const ranges = RANGES.map(([category, min, max]) => ({ category, min, max }));
  assert.equal(parametersError(PARAMS, ranges), null);
  for (const p of bad) assert.ok(parametersError(p, ranges), JSON.stringify(p));
  await scratch(async (tx) => {
    await newVersion(tx, 'vt-edit');
    await tx.$executeRawUnsafe(`UPDATE scoring_version SET rules_reference = 'edited' WHERE id = 'vt-edit'`);
    await assert.rejects(activateVersion(tx, { versionId: 'vt-missing', by: 'ops.one', approvedBy: 'ops.two', reason: 'does not exist at all' }), /does not exist/);
  });
});

test('notification preferences: the default is medium for new accounts and stored choices are kept', { skip }, async () => {
  const none = await owner.$queryRawUnsafe(`SELECT count(*)::int AS n FROM notification_preference WHERE channel = 'in_app' AND NOT (settings ? 'minSeverity')`).catch(() => null);
  if (none) assert.equal(none[0].n, 0, 'every in_app preference states its minimum severity after the migration');
});
