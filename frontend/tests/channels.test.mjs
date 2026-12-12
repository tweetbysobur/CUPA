import assert from "node:assert/strict";
import { test } from "node:test";
import { channelBlocker, channelSummary } from "../src/lib/channels.js";

test("unavailable channel says so and is never described as on", () => {
  const c = { channel: "email", available: false, linked: true, enabled: false, minSeverity: "medium" };
  assert.match(channelBlocker(c), /Coming soon/);
  assert.doesNotMatch(channelSummary(c), /^On/);
  const tg = { channel: "telegram", available: false, linked: true, enabled: false, minSeverity: "medium" };
  assert.match(channelSummary(tg), /not set up/);
});

test("telegram needs a link before it can be turned on", () => {
  const c = { channel: "telegram", available: true, linked: false, enabled: false, minSeverity: "medium" };
  assert.match(channelBlocker(c), /Link your Telegram/);
});

test("an available, linked channel reports its state", () => {
  const c = { channel: "telegram", available: true, linked: true, enabled: true, minSeverity: "high" };
  assert.equal(channelBlocker(c), null);
  assert.equal(channelSummary(c), "On. Alerts from high and above.");
  assert.equal(channelSummary({ ...c, enabled: false }), "Off.");
});
