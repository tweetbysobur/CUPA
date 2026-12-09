import assert from "node:assert/strict";
import test from "node:test";
import { basisText, formatShare, investigateHref, issueText } from "../src/lib/portfolio.js";
import { capabilityText, capabilityTone, formatSupply, lookupHeadline, outcomeNote } from "../src/lib/token-intel.js";

test("a partial total says what it leaves out and never claims to be the whole portfolio", () => {
  const p = { truncated: false, totals: { unpricedAssets: 2, networksUnavailable: 1, networksPartial: 0 } };
  assert.equal(basisText(p), "This total covers only valued assets. 2 assets have no price, 1 network was unavailable.");
  assert.match(basisText({ truncated: true, totals: { unpricedAssets: 0, networksUnavailable: 0, networksPartial: 0 } }), /only the newest wallets/);
  assert.match(basisText({ truncated: false, totals: { unpricedAssets: 0, networksUnavailable: 0, networksPartial: 0 } }), /Every selected network answered/);
});

test("shares: small values keep precision and missing shares read n/a, not 0%", () => {
  assert.equal(formatShare(0.6), "60.0%");
  assert.equal(formatShare(0.0004), "0.04%");
  assert.equal(formatShare(null), "n/a");
});

test("the investigate link exists only for tokens with a contract", () => {
  assert.equal(investigateHref({ native: true, contract: null, networkId: "ethereum" }), null);
  assert.equal(investigateHref({ native: false, contract: "0xabc", networkId: "base" }), "/tokens?network=base&address=0xabc");
  assert.match(issueText("no_price"), /not in the total/);
});

test("token lookup: no issue is never worded as safe, and unknown capabilities stay unknown", () => {
  const clean = lookupHeadline({ status: "complete", outcomes: { confirmed_finding: 0, potential_risk: 0, no_issue_detected: 3, unavailable: 0 } });
  assert.doesNotMatch(clean.text, /safe/i);
  assert.notEqual(clean.tone, "success");
  assert.equal(lookupHeadline({ status: "unavailable", outcomes: {} }).tone, "unavailable");
  assert.equal(lookupHeadline({ status: "complete", outcomes: { confirmed_finding: 1, potential_risk: 2 } }).text, "1 confirmed finding, 2 potential risks");
  assert.match(outcomeNote({ outcome: "no_issue_detected" }), /not a guarantee/);
  assert.match(outcomeNote({ outcome: "unavailable" }), /nothing can be said/);
  assert.equal(capabilityText({ value: null }), "Unknown");
  assert.equal(capabilityTone({ value: null, concern: null }), "unavailable");
  assert.equal(capabilityTone({ value: true, concern: true }), "warning");
});

test("supply is formatted exactly from the raw integer", () => {
  assert.equal(formatSupply("1000000000000", 6), "1,000,000");
  assert.equal(formatSupply("1500", 3), "1.5");
  assert.equal(formatSupply("abc", 6), null);
  assert.equal(formatSupply("5", null), "5");
});
