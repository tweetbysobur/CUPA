import assert from "node:assert/strict";
import { test } from "node:test";
import { analysisHeadline, analysisReason, isActive } from "../src/lib/contract-analysis.js";

test("a completed run with no findings never reads as safe", () => {
  const h = analysisHeadline({ status: "completed", findings: [] });
  assert.match(h, /does not mean the contract is safe/);
  assert.doesNotMatch(h, /^(Safe|Clean|No risk)/);
});

test("findings are counted as potential risks", () => {
  assert.equal(analysisHeadline({ status: "completed", findings: [{}] }), "1 potential risk found by static analysis.");
  assert.equal(analysisHeadline({ status: "completed", findings: [{}, {}] }), "2 potential risks found by static analysis.");
});

test("unavailable and failed runs say why, and active runs are polled", () => {
  assert.match(analysisReason({ status: "unavailable", reason: "source_not_verified" }), /not verified/);
  assert.match(analysisHeadline({ status: "unavailable", reason: "slither_not_installed" }), /not installed/);
  assert.match(analysisReason({ reason: "something_new" }), /not analysed/);
  assert.equal(isActive({ status: "queued" }), true);
  assert.equal(isActive({ status: "completed" }), false);
});
