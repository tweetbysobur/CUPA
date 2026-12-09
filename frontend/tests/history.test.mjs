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

import { holdingsText, notComparableText, STATUS_LABEL } from "../src/lib/history.js";

test("partial coverage says how many holdings were captured and where the cut is", () => {
  const t = holdingsText({ completeness: "partial", holdingsDiscovered: 8536, holdingsCaptured: 501, captureFloorUsd: 2.956 });
  assert.match(t, /Partial: 501 of 8,536 holdings captured/);
  assert.match(t, /less than about \$2\.96 may be missing/);
  assert.equal(holdingsText({ completeness: "complete", holdingsDiscovered: 4, holdingsCaptured: 4 }), null);
  assert.equal(holdingsText(null), null);
  assert.doesNotMatch(holdingsText({ completeness: "partial", holdingsDiscovered: 9, holdingsCaptured: 3, captureFloorUsd: null }), /may be missing/);
});

test("an asset outside a partial snapshot is never described as removed or new", () => {
  assert.match(notComparableText("not_captured_end"), /not reported as removed/);
  assert.match(notComparableText("not_captured_start"), /not reported as new/);
  assert.equal(STATUS_LABEL.not_comparable, "Not compared");
  assert.match(valueReason("not_captured_end"), /partial snapshot/);
  assert.match(excludedText("no_snapshots"), /top 500/);
});
