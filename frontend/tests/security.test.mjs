import assert from "node:assert/strict";
import test from "node:test";
import { scoreHeadline, unavailableMeaning, CATEGORY_TONE } from "../src/lib/security.js";

test("a score of 0 never reads as safe, and no assessment is never shown as a score", () => {
  assert.equal(scoreHeadline({ assessment: { score: 0, category: "informational" }, unavailableChecks: [] }).text, "No risk indicators in completed checks");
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
