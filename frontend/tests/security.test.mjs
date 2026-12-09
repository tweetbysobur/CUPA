import assert from "node:assert/strict";
import test from "node:test";
import { scoreHeadline, unavailableMeaning, CATEGORY_TONE, coverageLine, contributionTime, domainLabel } from "../src/lib/security.js";

test("a score of 0 never reads as safe, and no assessment is never shown as a score", () => {
  assert.equal(scoreHeadline({ assessment: { score: 0, category: "informational", state: "no_indicators_full" }, unavailableChecks: [] }).text, "No risk indicators in completed checks");
  assert.doesNotMatch(scoreHeadline({ assessment: { score: 0, category: "informational" } }).text, /safe/i);
  assert.equal(scoreHeadline({ assessment: null, unavailableChecks: [{}] }).text, "Not assessed: every check was unavailable");
  assert.equal(scoreHeadline({ assessment: null, unavailableChecks: [] }).tone, "unavailable");
  assert.equal(scoreHeadline({ assessment: { score: 68, category: "high" } }).text, "High risk, 68 of 100");
});

test("unavailable checks explain what is missing from the score", () => {
  assert.match(unavailableMeaning({ checkId: "approval_spender_risk", detail: { scope: "approval_list" } }), /Approvals were not checked/);
  assert.match(unavailableMeaning({ checkId: "wallet_address_reputation", detail: {} }), /not part of this score/);
});

test("high and critical use the danger tone", () => {
  assert.equal(CATEGORY_TONE.high, "danger");
  assert.equal(CATEGORY_TONE.critical, "danger");
});

test("D-19: a zero with incomplete or unknown coverage is neutral, never green, and a bound reads as at least", () => {
  const full = scoreHeadline({ assessment: { score: 0, category: "informational", state: "no_indicators_full" } });
  assert.equal(full.tone, "success");
  for (const state of ["no_indicators_partial", "no_indicators_unknown_coverage"]) {
    const h = scoreHeadline({ assessment: { score: 0, category: "informational", state } });
    assert.equal(h.tone, "unavailable", state);
    assert.doesNotMatch(h.text, /safe/i);
  }
  assert.match(scoreHeadline({ assessment: { score: 0, state: "no_indicators_partial" } }).text, /coverage is incomplete/);
  assert.equal(scoreHeadline({ assessment: { score: 45, category: "medium", atLeast: true, state: "findings" } }).text, "Medium risk, at least 45 of 100");
  assert.equal(scoreHeadline({ assessment: { score: 45, category: "medium", atLeast: false, state: "findings" } }).text, "Medium risk, 45 of 100");
});

test("D-19: coverage line reports unavailable, not applicable and skipped tokens with the limit", () => {
  const line = coverageLine({ completed: 3, unavailable: 2, notApplicable: 1, tokens: { held: 40, checked: 15, skipped: 25, limit: 15, pricedFirst: true } });
  assert.equal(line, "3 completed, 2 could not run, 1 not applicable, 25 of 40 held tokens not checked (limit 15 per run, highest value first)");
  assert.equal(coverageLine(null), null);
  assert.equal(domainLabel("approvals"), "Token approvals");
});

test("D-19: a carried-forward contribution keeps its original timestamps", () => {
  const t = contributionTime({ carriedForward: { firstSeenAt: "2026-12-01T00:00:00.000Z", lastSeenAt: "2026-12-03T00:00:00.000Z" }, retrievedAt: "2026-12-09T00:00:00.000Z" });
  assert.deepEqual(t, { carried: true, firstSeenAt: "2026-12-01T00:00:00.000Z", lastSeenAt: "2026-12-03T00:00:00.000Z" });
  assert.deepEqual(contributionTime({ carriedForward: false, retrievedAt: "2026-12-09T00:00:00.000Z" }), { carried: false, retrievedAt: "2026-12-09T00:00:00.000Z" });
});
