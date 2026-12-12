import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { groupByDay, SEVERITY_TONE } from "../src/lib/notifications.js";

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("alerts are grouped under Today, Yesterday and the date, in order", () => {
  const now = new Date(2026, 11, 12, 9, 0);
  const at = (d, h) => new Date(2026, 11, d, h).toISOString();
  const groups = groupByDay([{ id: 1, createdAt: at(12, 8) }, { id: 2, createdAt: at(12, 1) }, { id: 3, createdAt: at(11, 20) }, { id: 4, createdAt: at(3, 10) }], now);
  assert.deepEqual(groups.map((g) => g.label), ["Today", "Yesterday", "3 Dec 2026"]);
  assert.deepEqual(groups[0].items.map((n) => n.id), [1, 2]);
});

test("high and critical alerts read as danger, never as clean", () => {
  assert.equal(SEVERITY_TONE.critical, "danger");
  assert.equal(SEVERITY_TONE.high, "danger");
  assert.notEqual(SEVERITY_TONE.low, "success");
});

test("Notifications keeps every channel control and the Telegram link flow", () => {
  const c = read("components/notifications/notification-centre.js");
  for (const s of ["channel-in_app", "channel-${c.channel}", "Link Telegram", "I pressed Start", "Unlink", "Mark all read", "unread=true", "/v1/notifications/unread-count"]) assert.ok(c.includes(s), s);
  assert.ok(c.includes('role="switch"') || read("components/ui/switch.js").includes('role="switch"'), "switches are real switches");
});

test("Settings keeps profile, sign-in methods and activity", () => {
  const s = read("components/settings/account-settings.js");
  for (const x of ["Sign-in methods", "Link Google", "Unlink", "/forgot-password", "/settings/activity", "Set a password before unlinking Google"]) assert.ok(s.includes(x), x);
});

test("no em dashes in the new pages", () => {
  for (const p of ["components/notifications/notification-centre.js", "components/settings/account-settings.js", "components/ui/switch.js", "components/ui/segmented.js", "components/ui/settings-section.js", "lib/notifications.js"]) {
    assert.ok(!read(p).includes("—"), p);
  }
});
