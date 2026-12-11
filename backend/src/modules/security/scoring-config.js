// Operator functions for the scoring configuration (D-19). Run with the owner role only: no application role can insert.
// The database enforces the rules (two different people, no re-activation of an activated version, valid parameters,
// append-only history). These functions add readable errors and the checks that need code.
import { parametersError } from './scoring-v2.js';

export async function currentVersion(db) {
  const row = await db.scoringActivation.findFirst({ orderBy: { seq: 'desc' } });
  return row ? row.scoringVersionId : null;
}

export async function validateVersion(db, versionId) {
  const v = await db.scoringVersion.findUnique({ where: { id: versionId } });
  if (!v) return { ok: false, error: `version ${versionId} does not exist` };
  if (versionId === 'v1-provisional') return { ok: true, engine: 'v2' }; // parameters in code (scoring.js)
  const rows = await db.scoringCategoryRange.findMany({ where: { scoringVersionId: versionId } });
  const err = parametersError(v.parameters, rows.map((r) => ({ category: r.category, min: r.minScore, max: r.maxScore })));
  return err ? { ok: false, error: err } : { ok: true, engine: 'v2' };
}

async function change(db, kind, { versionId, by, approvedBy, reason }) {
  const check = await validateVersion(db, versionId);
  if (!check.ok) throw new Error(`Not activated: ${check.error}`);
  const prev = await currentVersion(db);
  if (prev === versionId) throw new Error(`Not activated: ${versionId} is already active`);
  try {
    await db.scoringActivation.create({ data: { scoringVersionId: versionId, kind, previousVersionId: prev, activatedBy: by, approvedBy, reason } });
  } catch (e) {
    throw new Error(`Not activated: ${String(e?.message ?? e).split('\n').filter(Boolean).pop()}`);
  }
  return { activeVersion: versionId, previousVersion: prev, kind };
}

export const activateVersion = (db, args) => change(db, 'activate', args);
export const rollbackVersion = (db, args) => change(db, 'rollback', args);

export async function listActivations(db) {
  const rows = await db.scoringActivation.findMany({ orderBy: { seq: 'asc' } });
  return rows.map((r) => ({ seq: Number(r.seq), kind: r.kind, version: r.scoringVersionId, previous: r.previousVersionId, by: r.activatedBy, approvedBy: r.approvedBy, reason: r.reason, at: r.createdAt.toISOString() }));
}
