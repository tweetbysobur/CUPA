import assert from "node:assert/strict";
import test from "node:test";
import { actionStatus, allowanceText, TERMINAL } from "../src/lib/guardian.js";

test("allowance text never shows an unread allowance as a number", () => {
  assert.equal(allowanceText({ state: "unknown", amountRaw: null }), "Unknown");
  assert.equal(allowanceText({ state: "active", amountRaw: "1000000", isUnlimited: false }), "1,000,000 base units");
  assert.equal(allowanceText({ state: "active", amountRaw: (2n ** 256n - 1n).toString(), isUnlimited: true }), "Unlimited");
});

test("only a verified success reads as revoked; failure and unverified are never success", () => {
  assert.equal(actionStatus("verified_successful").tone, "success");
  for (const s of ["verified_failed", "unverified", "submitted_by_owner", "verification_pending"]) assert.notEqual(actionStatus(s).tone, "success", s);
  assert.match(actionStatus("submitted_by_owner").label, /Sent/);
  assert.ok(!TERMINAL.has("verification_pending"));
});
