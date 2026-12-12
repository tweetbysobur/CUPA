import assert from "node:assert/strict";
import test from "node:test";
import { classSummary, explanationLabel, isActive } from "../src/lib/investigator.js";

const r = (c, p, u) => ({ confirmed: Array(c).fill({}), potential: Array(p).fill({}), unavailable: Array(u).fill({}) });

test("a summary keeps the three classes apart and never says safe", () => {
  const s = classSummary(r(1, 2, 0));
  assert.equal(s.confirmed, "1 confirmed finding");
  assert.equal(s.potential, "2 potential risks");
  assert.equal(s.unavailable, "0 unavailable checks");
  assert.equal(s.note, null);
  assert.match(classSummary(r(0, 0, 0)).note, /not a guarantee/);
  assert.match(classSummary(r(0, 0, 2)).note, /not a statement that the subject is safe/);
  assert.equal(classSummary(null), null);
});

test("the explanation is labelled as model-written and not a source of facts", () => {
  assert.match(explanationLabel({ explanation: "x", modelName: "m" }), /not a source of facts/);
  assert.match(explanationLabel({ explanation: null }), /deterministic evidence/);
});

test("queued and running investigations are active", () => {
  assert.equal(isActive({ status: "queued" }), true);
  assert.equal(isActive({ status: "running" }), true);
  assert.equal(isActive({ status: "completed" }), false);
  assert.equal(isActive(null), false);
});

import { changeText, simulationHeadline, simulationUnavailableText } from "../src/lib/simulation.js";

test("simulation text states what moves and never calls a failure fine", () => {
  const t = { assetType: "ERC20", changeType: "TRANSFER", from: "0x1111111111111111111111111111111111111111", to: "0x2222222222222222222222222222222222222222", contractAddress: "0x3333333333333333333333333333333333333333", symbol: "USDC", decimals: 6, rawAmount: "1500000", tokenId: null };
  assert.match(changeText(t), /Moves 1.5 USDC from 0x1111…1111 to 0x2222…2222/);
  assert.match(changeText({ ...t, changeType: "APPROVE" }), /Allows 0x2222…2222 to spend 1.5 USDC/);
  assert.match(changeText({ ...t, rawAmount: null }), /an unknown amount/);
  assert.equal(simulationHeadline({ success: false }), "The simulation failed");
  assert.equal(simulationHeadline(null), null);
  assert.match(simulationUnavailableText({ reason: "missing_data" }, false), /Enter your wallet address/);
  assert.match(simulationUnavailableText({ reason: "unsupported_network" }, false), /^Not run\./);
});

import { answerBlocks, conversations, progressText, TOOL_LABEL } from "../src/lib/investigator.js";

test("an answer keeps its paragraphs, lists and bold runs", () => {
  const b = answerBlocks("One open finding on **Main**.\nIt is high.\n\n- Revoke the approval.\n- Check again.\n\n1. First\n2. Second");
  assert.deepEqual(b.map((x) => x.type), ["p", "ul", "ol"]);
  assert.equal(b[0].lines.length, 2);
  assert.deepEqual(b[0].lines[0][1], { bold: true, text: "Main" });
  assert.equal(b[1].items.length, 2);
  assert.deepEqual(answerBlocks(null), []);
});

test("past chats group follow-ups under the first question", () => {
  const rows = [
    { id: "b", question: "And approvals?", parentInvestigationId: "a", status: "running", createdAt: "2026-12-11T08:01:00Z" },
    { id: "a", question: "Is my wallet safe?", parentInvestigationId: null, status: "completed", createdAt: "2026-12-11T08:00:00Z" },
    { id: "c", question: "Check this token", parentInvestigationId: null, status: "failed", createdAt: "2026-12-11T07:00:00Z" },
  ];
  assert.deepEqual(conversations(rows), [
    { id: "b", title: "Is my wallet safe?", count: 2, status: "running", at: "2026-12-11T08:01:00Z" },
    { id: "c", title: "Check this token", count: 1, status: "failed", at: "2026-12-11T07:00:00Z" },
  ]);
});

test("progress names the step and every tool has a label", () => {
  assert.equal(progressText({ status: "queued" }), "Starting");
  assert.equal(progressText({ status: "running", toolCalls: [{ tool: "account_overview" }] }), "Writing the answer");
  assert.equal(progressText({ status: "running", toolCalls: [{ tool: "account_overview" }, { tool: "wallet_approvals" }] }), "Reading token approvals");
  for (const t of ["account_overview", "wallet_approvals", "lookup_transaction"]) assert.ok(TOOL_LABEL[t]);
});

import { exampleQuestions, investigatorSummary } from "../src/lib/investigator.js";

const inv = (report) => ({ status: "completed", report: { confirmed: [], potential: [], unavailable: [], scores: [], steps: [{ tool: "account_overview" }], ...report } });

test("no verdict when only the account was read and nothing was found", () => {
  assert.equal(investigatorSummary(inv({})), null);
  assert.equal(investigatorSummary({ status: "running", report: null }), null);
});

test("a risky approval gives a danger verdict with a link to Approval Guardian", () => {
  const s = investigatorSummary(inv({ potential: [{ severity: "high", title: "Risky spender", checkId: "approval_spender_risk", networkId: "ethereum-mainnet" }] }));
  assert.equal(s.tone, "danger");
  assert.equal(s.title, "1 risk needs your attention");
  assert.equal(s.steps[0].href, "/guardian");
});

test("a flagged token links to Token lookup, already filled in", () => {
  const s = investigatorSummary(inv({ steps: [{ tool: "account_overview" }, { tool: "token_lookup" }], potential: [{ severity: "medium", title: "Mintable", tokenAddress: "So1", networkId: "solana-mainnet" }] }));
  assert.equal(s.tone, "warning");
  assert.match(s.steps[0].href, /^\/tokens\?network=solana-mainnet&address=So1$/);
});

test("checks that could not run are never called clean", () => {
  const s = investigatorSummary(inv({ steps: [{ tool: "account_overview" }, { tool: "token_lookup" }], unavailable: [{ title: "x" }] }));
  assert.equal(s.tone, "unavailable");
  assert.match(s.meaning, /not a full result/);
  const clear = investigatorSummary(inv({ steps: [{ tool: "account_overview" }, { tool: "token_lookup" }] }));
  assert.equal(clear.tone, "success");
  assert.match(clear.meaning, /not a guarantee/);
});

test("the reputation step never links back to the Investigator", () => {
  const s = investigatorSummary(inv({ potential: [{ severity: "high", title: "Reported", checkId: "wallet_address_reputation", networkId: "ethereum-mainnet" }] }));
  assert.equal(s.steps.length, 0);
});

test("example questions put Solana first and fit the account", () => {
  assert.match(exampleQuestions(0)[0].label, /Solana/);
  assert.ok(exampleQuestions(0).every((x) => !/my wallets/.test(x.label)));
  assert.match(exampleQuestions(2)[0].label, /my wallets/);
});
