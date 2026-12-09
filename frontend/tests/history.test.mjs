import assert from "node:assert/strict";
import { test } from "node:test";
import { coverageText, excludedText, formatSignedAmount, formatSignedPct, formatSignedUsd, valueReason } from "../src/lib/history.js";

test("missing values are null, never zero", () => {
  for (const f of [formatSignedUsd, formatSignedPct]) {
    assert.equal(f(null), null);
    assert.equal(f(undefined), null);
    assert.equal(f("abc"), null);
  }
  assert.equal(formatSignedAmount(null), null);
});

test("changes carry their sign", () => {
  assert.equal(formatSignedUsd(2500), "+$2,500.00");
  assert.equal(formatSignedUsd(-1), "-$1.00");
  assert.equal(formatSignedUsd(0), "$0.00");
  assert.equal(formatSignedPct(12.5), "+12.50%");
  assert.equal(formatSignedPct(-100), "-100.00%");
  assert.equal(formatSignedAmount("0.5"), "+0.5");
  assert.equal(formatSignedAmount("-3"), "-3");
});

test("coverage says how much history there is, what is missing and when it is stale", () => {
  assert.equal(coverageText({ status: "none" }), "No snapshots yet.");
  assert.equal(coverageText({ status: "ok", snapshots: 3, spanDays: 4, missingDays: 2, stale: true }), "3 snapshots, over 4 days, 2 days missing, latest snapshot is more than 2 days old.");
  assert.equal(coverageText({ status: "single", snapshots: 1, spanDays: 0, missingDays: 0, stale: false }), "1 snapshot.");
});

test("reasons are plain text and unknown ones do not read as data", () => {
  assert.match(excludedText("one_snapshot"), /needs two/);
  assert.equal(excludedText("zzz"), "Not enough history.");
  assert.equal(valueReason("no_price"), "No price at one end");
});
