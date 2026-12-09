// Which scoring engine and parameters apply (D-19). The active version is the latest row of scoring_activation.
// v1-provisional keeps its parameters in code (scoring.js, unchanged). A v2 version keeps them in scoring_version.parameters.
// An active version this code cannot run is an error, never a silent fallback to another version.
import { SCORING_V1, scoreChecks } from './scoring.js';
import { parametersError, scoreV2 } from './scoring-v2.js';

export class ScoringConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ScoringConfigurationError';
  }
}

export function v1Engine() {
  return { engine: 'v1', id: SCORING_V1.id, score: (checks, ctx) => scoreChecks(checks, { tokensNotChecked: ctx.tokensSkipped ?? 0 }) };
}

export async function loadVersion(prisma, versionId) {
  if (versionId === SCORING_V1.id) return v1Engine();
  const v = await prisma.scoringVersion.findUnique({ where: { id: versionId } });
  if (!v) throw new ScoringConfigurationError(`scoring version ${versionId} does not exist`);
  const rangeRows = await prisma.scoringCategoryRange.findMany({ where: { scoringVersionId: versionId } });
  const ranges = rangeRows.map((r) => ({ category: r.category, min: r.minScore, max: r.maxScore }));
  const problem = parametersError(v.parameters, ranges);
  if (problem) throw new ScoringConfigurationError(`scoring version ${versionId} is not runnable: ${problem}`);
  return {
    engine: 'v2',
    id: versionId,
    parameters: v.parameters,
    ranges,
    score: (checks, ctx) => scoreV2(checks, ctx.carried ?? [], { parameters: v.parameters, ranges, versionId, asOf: ctx.asOf, tokensSkipped: ctx.tokensSkipped ?? 0 }),
  };
}

export async function activeEngine(prisma) {
  const row = await prisma.scoringActivation.findFirst({ orderBy: { seq: 'desc' }, select: { scoringVersionId: true } });
  if (!row) throw new ScoringConfigurationError('no scoring version has been activated');
  return loadVersion(prisma, row.scoringVersionId);
}
