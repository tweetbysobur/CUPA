import assert from "node:assert/strict";
import { test } from "node:test";
import { actionsFor, actorLabel, auditQuery, dayEnd, dayStart, detailLines, OUTCOME_LABEL } from "../src/lib/audit.js";

test("auditQuery leaves out empty filters and always sends a limit", () => {
  assert.equal(auditQuery({}), "limit=25");
  assert.equal(auditQuery({ category: "wallet", outcome: "failure", cursor: "abc", limit: 10 }), "category=wallet&outcome=failure&cursor=abc&limit=10");
});

test("date helpers cover whole days and pass empty through", () => {
  assert.equal(dayStart("2026-12-01"), "2026-12-01T00:00:00.000Z");
  assert.equal(dayEnd("2026-12-01"), "2026-12-01T23:59:59.999Z");
  assert.equal(dayStart(""), "");
});

test("actionsFor narrows to the category", () => {
  const types = { actions: [{ id: "wallet.added", category: "wallet" }, { id: "auth.sign_in", category: "authentication" }] };
  assert.deepEqual(actionsFor(types, "wallet").map((a) => a.id), ["wallet.added"]);
  assert.equal(actionsFor(types, "").length, 2);
  assert.deepEqual(actionsFor(null, "wallet"), []);
});

test("detailLines shows known plain values only", () => {
  assert.deepEqual(detailLines({ reason: "signer_mismatch", networkCount: 2, secret: "x", nested: { a: 1 } }), ["Reason: signer_mismatch", "Networks: 2"]);
  assert.deepEqual(detailLines(null), []);
});

test("labels never read as clean for a failure", () => {
  assert.equal(OUTCOME_LABEL.failure, "Failed");
  assert.equal(actorLabel({ actorType: "worker" }), "CUPA background check");
  assert.equal(actorLabel({ actorType: "unknown" }), "CUPA");
});
