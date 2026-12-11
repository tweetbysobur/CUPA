// Which scoring engine and parameters apply (D-19). The active version is the latest row of scoring_activation.
// v1-provisional keeps its parameters in code (scoring.js) and, since 11 December 2026, runs the grouped engine
// (scoring-v2.js). Any other version keeps its parameters in scoring_version.parameters.
// An active version this code cannot run is an error, never a silent fallback to another version.
import { SCORING_V1, SCORING_V1_PARAMETERS } from './scoring.js';
import { parametersError, scoreV2 } from './scoring-v2.js';

export class ScoringConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ScoringConfigurationError';
  }
}

// `engine` names the scoring code, not the version: 'v2' is the grouped engine in scoring-v2.js.
export function v1Engine() {
  const parameters = SCORING_V1_PARAMETERS;
  const ranges = SCORING_V1.ranges;
  const problem = parametersError(parameters, ranges);
  if (problem) throw new ScoringConfigurationError(`scoring version ${SCORING_V1.id} is not runnable: ${problem}`);
  return {
    engine: 'v2',
    id: SCORING_V1.id,
    parameters,
    ranges,
    score: (checks, ctx) => scoreV2(checks, ctx.carried ?? [], { parameters, ranges, versionId: SCORING_V1.id, asOf: ctx.asOf, tokensSkipped: ctx.tokensSkipped ?? 0 }),
  };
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
