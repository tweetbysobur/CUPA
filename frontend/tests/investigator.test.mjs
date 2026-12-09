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
