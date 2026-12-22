import assert from "node:assert/strict";
import test from "node:test";
import { changesText, findingStep, resultChanges, tokenSummary, tradeSummary, walletSummary } from "../src/lib/result-summary.js";

const net = (over = {}) => ({ networkId: "solana-mainnet", findings: [], unavailableChecks: [], assessment: { score: 0, state: "no_indicators_full", calculatedAt: "2026-12-12T08:00:00Z", category: "informational" }, ...over });
const finding = (over) => ({ id: "f1", severity: "high", classification: "confirmed_finding", checkId: "approval_spender_risk", targetRef: "0xtoken|0xspender", ...over });

test("not assessed asks to run the check", () => {
  const s = walletSummary(net({ assessment: null }));
  assert.equal(s.title, "Not checked yet");
  assert.equal(s.steps[0].action, "check");
});

test("a full clean result says no risks but not a guarantee", () => {
  const s = walletSummary(net());
  assert.equal(s.tone, "success");
  assert.match(s.meaning, /not a guarantee/);
});

test("unavailable checks are never shown as clean", () => {
  const s = walletSummary(net({ unavailableChecks: [{ id: "u1" }] }));
  assert.equal(s.tone, "unavailable");
  assert.match(s.title, /checks that ran/);
  assert.ok(s.steps.some((x) => x.key === "retry"));
  const t = tokenSummary({ status: "partial", outcomes: { confirmed_finding: 0, potential_risk: 0, no_issue_detected: 3, unavailable: 1 } }, { text: "x" });
  assert.notEqual(t.tone, "success");
  const tr = tradeSummary({ confirmed: [], potentialRisks: [], noIssueDetected: [{}], unavailableChecks: [{}] });
  assert.notEqual(tr.tone, "success");
});

test("a high finding leads with the fix and links to Approval Guardian", () => {
  const s = walletSummary(net({ assessment: { score: 72, category: "high", calculatedAt: "x" }, findings: [finding()] }), { monitoringEnabled: false });
  assert.equal(s.tone, "danger");
  assert.equal(s.title, "1 risk needs your attention");
  assert.equal(s.steps[0].href, "/guardian");
  assert.equal(s.steps.at(-1).href, "#monitoring");
});

test("steps are not repeated for the same kind of finding", () => {
  const s = walletSummary(net({ assessment: { score: 60, category: "high", calculatedAt: "x" }, findings: [finding(), finding({ id: "f2" })] }));
  assert.equal(s.steps.filter((x) => x.key === "approvals").length, 1);
});

test("token steps open the lookup for that token", () => {
  const step = findingStep(finding({ checkId: "held_token_security", targetRef: "Mint111" }), "solana-mainnet");
  assert.equal(step.href, "/tokens?network=solana-mainnet&address=Mint111");
});

test("changes between two checks", () => {
  const before = net({ findings: [finding()] });
  const after = net({ assessment: { ...before.assessment, calculatedAt: "later" }, findings: [finding({ id: "f9" })] });
  assert.deepEqual({ ...resultChanges(before, after), at: undefined }, { added: 1, resolved: 1, at: undefined });
  assert.equal(changesText({ added: 1, resolved: 1 }), "Check finished: 1 new finding, 1 resolved.");
  assert.equal(changesText({ added: 0, resolved: 0 }), "Check finished. Nothing changed since the last check.");
  assert.equal(resultChanges(before, before), null);
});

test("Safe Trade says don't sign on a serious confirmed risk", () => {
  const s = tradeSummary({ confirmed: [{ severity: "critical" }], potentialRisks: [], noIssueDetected: [], unavailableChecks: [] });
  assert.equal(s.tone, "danger");
  assert.equal(s.title, "Don't sign this transaction");
});

test("a failed simulation asks to check before signing", () => {
  const s = tradeSummary({ confirmed: [], potentialRisks: [], noIssueDetected: [], unavailableChecks: [], simulation: { success: false } });
  assert.equal(s.tone, "warning");
});

test("no em dashes in summary copy", () => {
  const all = JSON.stringify([walletSummary(net({ assessment: null })), walletSummary(net()), tradeSummary({ confirmed: [], potentialRisks: [{}], noIssueDetected: [], unavailableChecks: [] })]);
  assert.ok(!all.includes("—"));
});

import { guardianSummary } from "../src/lib/result-summary.js";

test("guardian: an unreadable list is never shown as clean", () => {
  const s = guardianSummary({ ecosystem: "evm", list: { status: "unavailable" }, items: [] });
  assert.equal(s.tone, "unavailable");
  assert.equal(s.steps[0].action, "check");
});

test("guardian: no delegates on Solana is a clean on-chain read", () => {
  const s = guardianSummary({ ecosystem: "solana", list: { status: "available" }, items: [] });
  assert.equal(s.tone, "success");
});

test("guardian: no EVM approvals listed is not proof there are none", () => {
  const s = guardianSummary({ ecosystem: "evm", list: { status: "available" }, items: [] });
  assert.equal(s.tone, "unavailable");
  assert.match(s.meaning, /not proof/);
});

test("guardian: unlimited approvals warn, watch-only wallets are sent to connect", () => {
  const items = [{ state: "active", isUnlimited: true }, { state: "active", isUnlimited: false }, { state: "revoked" }];
  const s = guardianSummary({ ecosystem: "evm", list: { status: "available" }, items }, { connected: false, walletId: "w1" });
  assert.equal(s.tone, "warning");
  assert.equal(s.title, "2 apps can move tokens from this wallet");
  assert.equal(s.steps[0].href, "/wallets/w1");
  assert.deepEqual(s.counts.map((c) => c.value), [2, 1, 0]);
  const c = guardianSummary({ ecosystem: "evm", list: { status: "available" }, items }, { connected: true });
  assert.equal(c.steps[0].key, "revoke");
});

test("guardian: a network no provider covers says so, with no retry step", () => {
  const s = guardianSummary({ ecosystem: "evm", list: { status: "unavailable", reason: "unsupported_capability" }, items: [] });
  assert.equal(s.title, "Approvals not supported here yet");
  assert.equal(s.tone, "unavailable");
  assert.deepEqual(s.steps, []);
});

test("guardian: a partial provider list is not shown and not called clean", () => {
  const s = guardianSummary({ ecosystem: "evm", list: { status: "unavailable", reason: "missing_data" }, items: [] });
  assert.equal(s.title, "Approvals could not be checked");
  assert.match(s.meaning, /only has part of this wallet's approvals/);
  assert.equal(s.steps[0].key, "retry");
});
