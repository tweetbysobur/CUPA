// Risk scoring, version v1-provisional (Phase 6, PRD 8.1 and 8.2).
//
// 11 December 2026, owner decision (GENTLE): v1-provisional runs the grouped engine in scoring-v2.js, with the
// weights and ranges below. No separate v2 version is used for now. This was changed in place because production
// held no assessment yet (0 rows in risk_assessment), so no stored v1 score means something different.
// From now on, a change to any number here is a new scoring version, never an edit of this one.
//
// What v1-provisional does now (scoring-v2.js has the detail):
//   1. Findings are grouped by underlying issue (spender, delegate, token, token account, wallet). Each group
//      counts once, with its worst finding.
//   2. One severity per fact, whatever source reported it.
//   3. Open findings not re-checked in a run are carried forward until resolved, or until CARRY_FORWARD days
//      after they were last seen.
//   4. The score starts at the worst group's base points. Each further group adds extraPerGroup, up to extraMax,
//      never past the worst severity's range. A low-confidence potential risk counts lowConfidencePenalty less.
//   5. Without a confirmed finding the score stops at the top of High.
//   6. A zero score is shown with its coverage, never as plain "no risk". No completed check gives no assessment.
//   7. A model never sets or changes a score.
//
// scoreChecks below is the original v1 rule set (one group per check target, no carry-forward, no cap). No engine
// uses it. It stays for the D-23 audit comparison (scripts/d23-audit-scenarios.js) and its tests.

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

// The parameters the grouped engine runs v1-provisional with. Same weights and ranges as above.
export const SCORING_V1_PARAMETERS = {
  engine: 'v2',
  basePoints: SCORING_V1.basePoints,
  extraPerGroup: SCORING_V1.extraPerGroup,
  extraMax: SCORING_V1.extraMax,
  lowConfidencePenalty: SCORING_V1.lowConfidencePenalty,
  potentialOnlyCap: 'high',
  criticalRequires: 'any_confirmed',
  carryForwardMaxAgeDays: 30,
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
