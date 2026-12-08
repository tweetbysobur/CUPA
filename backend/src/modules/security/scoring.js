// Deterministic risk scoring, version v1-provisional (Phase 6, PRD 8.1 and 8.2).
//
// The ranges are provisional until D-19 (calibration) is resolved. A change to
// any number here is a new scoring version, never an edit of this one.
//
// Rules:
//   1. Only completed checks with a finding outcome contribute.
//   2. Correlated checks count once: findings are grouped (one group per
//      approval spender, per token, and one for the wallet address), and a
//      group contributes its worst finding only.
//   3. The score starts at the base points of the worst group's severity.
//   4. Each further group adds EXTRA_PER_GROUP, up to EXTRA_MAX, but never
//      lifts the score out of the worst severity's category.
//   5. A low-confidence potential risk counts LOW_CONFIDENCE_PENALTY less.
//   6. No contributing check gives 0 (informational). That means only that
//      completed checks found no risk indicators: the unavailable checks are
//      reported beside it, and an assessment is not made at all when no
//      check completed.
//   7. A model never sets or changes a score.

export const SCORING_V1 = {
  id: 'v1-provisional',
  basePoints: { critical: 85, high: 65, medium: 45, low: 20, informational: 0 },
  extraPerGroup: 3,
  extraMax: 10,
  lowConfidencePenalty: 5,
  ranges: [
    { category: 'informational', min: 0, max: 0 },
    { category: 'low', min: 1, max: 34 },
    { category: 'medium', min: 35, max: 59 },
    { category: 'high', min: 60, max: 79 },
    { category: 'critical', min: 80, max: 100 },
  ],
};

const ORDER = ['informational', 'low', 'medium', 'high', 'critical'];

// The ranges must cover 0 to 100 once, with no gap or overlap (DATABASE_SCHEMA.md 9.3).
export function validateRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => a.min - b.min);
  let next = 0;
  for (const r of sorted) {
    if (r.min !== next || r.max < r.min) return false;
    next = r.max + 1;
  }
  return next === 101;
}

export function categoryFor(score, version = SCORING_V1) {
  const r = version.ranges.find((x) => score >= x.min && score <= x.max);
  if (!r) throw new Error(`score ${score} has no category`);
  return r.category;
}

// Which findings describe the same underlying issue.
export function correlationGroup(check) {
  if (check.targetType === 'approval') return `spender:${check.targetRef.split('|')[1]}`;
  if (check.targetType === 'token') return `token:${check.targetRef}`;
  return `${check.targetType}:${check.targetRef}`;
}

function points(check, version) {
  const base = version.basePoints[check.finding.severity];
  const penalty = check.outcome === 'potential_risk' && check.confidence === 'low' ? version.lowConfidencePenalty : 0;
  return Math.max(base - penalty, check.finding.severity === 'informational' ? 0 : 1);
}

/**
 * @param checks check records from rules.js (completed and unavailable)
 * @returns null when no check completed, otherwise { score, category, explanation }
 */
export function scoreChecks(checks, { version = SCORING_V1, tokensNotChecked = 0 } = {}) {
  const completedChecks = checks.filter((c) => c.status === 'completed');
  if (completedChecks.length === 0) return null;
  const contributing = completedChecks.filter((c) => c.outcome === 'confirmed_finding' || c.outcome === 'potential_risk');

  const groups = new Map();
  for (const c of contributing) {
    const g = correlationGroup(c);
    const p = points(c, version);
    const prev = groups.get(g);
    if (!prev || p > prev.points) groups.set(g, { group: g, points: p, check: c });
  }
  const ranked = [...groups.values()].sort((a, b) => b.points - a.points);

  let score = 0;
  let extra = 0;
  if (ranked.length) {
    const top = ranked[0];
    const cap = version.ranges.find((r) => r.category === categoryFor(top.points, version)).max;
    extra = Math.min(version.extraMax, version.extraPerGroup * (ranked.length - 1));
    score = Math.min(top.points + extra, cap);
    extra = score - top.points;
  }
  const category = categoryFor(score, version);
  return {
    score,
    category,
    explanation: {
      scoringVersion: version.id,
      provisional: true,
      contributions: ranked.map((r, i) => ({
        group: r.group,
        checkId: r.check.checkId,
        targetRef: r.check.targetRef,
        classification: r.check.outcome,
        severity: r.check.finding.severity,
        confidence: r.check.confidence,
        points: r.points,
        counted: i === 0 ? 'base' : 'extra',
      })),
      correlatedDuplicates: contributing.length - ranked.length,
      extraPoints: extra,
      completedNoIssue: completedChecks.length - contributing.length,
      unavailableChecks: checks.length - completedChecks.length,
      tokensNotChecked,
      worstSeverity: ranked.length ? ORDER.reduce((w, s) => (ranked.some((r) => r.check.finding.severity === s) ? s : w), 'informational') : 'informational',
      note: score === 0 ? 'Completed checks found no risk indicators. This is not a guarantee of safety. See the unavailable checks.' : null,
    },
  };
}
