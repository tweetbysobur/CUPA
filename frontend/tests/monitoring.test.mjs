import assert from "node:assert/strict";
import { test } from "node:test";
import { enabledSummary, eventSummary, formatRaw, MONITORING_LABEL, MONITORING_TONE } from "../src/lib/monitoring.js";

test("every status has a label and a tone; nothing off or failing is green", () => {
  for (const s of ["off", "not_started", "active", "delayed", "degraded", "unavailable", "unsupported", "paused"]) {
    assert.ok(MONITORING_LABEL[s], s);
    assert.ok(MONITORING_TONE[s], s);
    if (s !== "active") assert.notEqual(MONITORING_TONE[s], "success", s);
  }
});

test("amounts are exact from raw units; missing data stays missing", () => {
  assert.equal(formatRaw("1500000000000000000", 18), "1.5");
  assert.equal(formatRaw("7", 0), "7");
  assert.equal(formatRaw(null, 18), null);
  assert.equal(eventSummary({ type: "native_transfer", direction: "in", evidence: { rawAmount: "1000000000000000000", decimals: 18 } }, { nativeCurrency: "ETH" }), "Received 1 ETH");
  assert.equal(eventSummary({ type: "native_transfer", direction: "out", evidence: { kind: "balance_change", rawAmount: "5000", decimals: 9 } }, { nativeCurrency: "SOL" }), "Balance down 0.000005 SOL");
  assert.equal(eventSummary({ type: "token_transfer", direction: "out", evidence: { rawAmount: "12", token: { decimalsKnown: false, symbol: "ABC" } } }), "Sent 12 raw units of ABC");
  assert.equal(eventSummary({ type: "approval_removed", evidence: {} }), "Approval no longer listed by the provider");
});

test("header summary", () => {
  assert.equal(enabledSummary([{ monitoringEnabled: false }]), "Off");
  assert.equal(enabledSummary([{ monitoringEnabled: true }]), "On");
  assert.equal(enabledSummary([{ monitoringEnabled: true }, { monitoringEnabled: false }, { monitoringEnabled: true }]), "On for 2 of 3 networks");
});
