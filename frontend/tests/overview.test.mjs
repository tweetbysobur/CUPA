import assert from "node:assert/strict";
import test from "node:test";
import { allocationSlices, approvalFindings, monitoringSummary, needsAttention, networkCoverage, openCount, recentFindings } from "../src/lib/overview.js";

test("open count sums severities and is null when there are no counts", () => {
  assert.equal(openCount({ critical: 1, high: 2, medium: 0, low: 3 }), 6);
  assert.equal(openCount(null), null);
});

test("approval findings come only from the approval spender check", () => {
  const items = [{ id: 1, checkId: "approval_spender_risk" }, { id: 2, checkId: "other" }];
  assert.deepEqual(approvalFindings(items).map((f) => f.id), [1]);
});

test("recent findings are newest first", () => {
  const items = [{ id: 1, lastSeenAt: "2026-12-01" }, { id: 2, lastSeenAt: "2026-12-09" }];
  assert.deepEqual(recentFindings(items).map((f) => f.id), [2, 1]);
});

test("a wallet whose monitoring could not be read is unknown, never active", () => {
  const s = monitoringSummary([{ networks: null }, { networks: [{ status: "active" }, { status: "delayed" }, { status: "off" }] }]);
  assert.deepEqual(s, { networks: 3, active: 1, attention: 1, off: 1, unknown: 1 });
});

test("a network is complete only when every wallet read of it was complete", () => {
  const rows = networkCoverage(
    [
      { walletId: "a", networkId: "eth", status: "complete" },
      { walletId: "b", networkId: "eth", status: "partial" },
      { walletId: "a", networkId: "base", status: "complete" },
    ],
    [{ networkId: "eth", valueUsd: 10, share: 0.9 }],
  );
  assert.equal(rows[0].networkId, "eth");
  assert.equal(rows[0].status, "partial");
  assert.equal(rows[1].status, "complete");
  assert.equal(rows[1].valueUsd, null);
});

test("allocation adds an Other slice only for the valued rest", () => {
  const assets = [0.5, 0.2, 0.1, 0.1, 0.05, 0.05].map((share, i) => ({ key: `k${i}`, symbol: `T${i}`, valued: true, share }));
  const slices = allocationSlices(assets, 5);
  assert.equal(slices.length, 6);
  assert.equal(slices[5].label, "Other");
  assert.equal(slices[5].share, 0.05);
  assert.equal(allocationSlices([{ key: "x", valued: false, share: null }]).length, 0);
});

test("needs attention lists only what was read, and nothing when all is fine", () => {
  assert.deepEqual(needsAttention({ counts: { critical: 0, high: 0 }, portfolio: { totals: {} }, monitoring: { attention: 0 }, investigations: [] }), []);
  const out = needsAttention({ counts: { critical: 1, high: 1 }, portfolio: { totals: { unpricedAssets: 1 } }, monitoring: { attention: 2 }, investigations: [{ status: "failed" }] });
  assert.deepEqual(out.map((i) => i.id), ["serious", "unpriced", "mon", "inv"]);
  assert.equal(out[0].text, "2 critical or high findings open");
});

test("time ago reads in minutes, hours and days, then a date", async () => {
  const { timeAgo } = await import("../src/lib/overview.js");
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(timeAgo("2026-12-10T11:59:30Z", now), "Just now");
  assert.equal(timeAgo("2026-12-10T11:55:00Z", now), "5m ago");
  assert.equal(timeAgo("2026-12-10T09:00:00Z", now), "3h ago");
  assert.equal(timeAgo("2026-12-08T12:00:00Z", now), "2d ago");
  assert.equal(timeAgo("2026-11-01T12:00:00Z", now), "1 Nov");
  assert.equal(timeAgo(null, now), null);
});
