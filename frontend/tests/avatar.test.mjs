import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hashToColors } from "hashvatar";
import { AVATAR_TONES, avatarSeed } from "../src/lib/avatar.js";

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("the avatar is seeded by the account id, so it never changes with name or email", () => {
  assert.equal(avatarSeed({ id: "u1", name: "Ada", email: "a@x.io" }), "u1");
  assert.equal(avatarSeed({ id: "u1", name: "Ada Lovelace" }), avatarSeed({ id: "u1", email: null }));
  assert.equal(avatarSeed({ email: "a@x.io" }), "a@x.io");
  assert.equal(avatarSeed(null), "cupa");
});

test("the same account always gets the same colours, and they stay in the periwinkle family", () => {
  const a = hashToColors(avatarSeed({ id: "u1" }), AVATAR_TONES, 4);
  assert.deepEqual(a, hashToColors(avatarSeed({ id: "u1" }), AVATAR_TONES, 4));
  for (const c of [...a, ...hashToColors("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", AVATAR_TONES, 4)]) {
    const d = Math.abs(((c.h - 274.5 + 540) % 360) - 180);
    assert.ok(d <= 31, `hue ${c.h} drifts off brand`);
  }
});

test("no screen shows a letter in place of the avatar", () => {
  for (const f of ["components/account-menu.js", "components/settings/account-settings.js"]) {
    const s = read(f);
    assert.ok(s.includes("<Avatar user={user}"), f);
    assert.ok(!/initialOf|function initials|charAt\(0\)\.toUpperCase/.test(s), f);
  }
  assert.ok(!read("components/ui/avatar.js").includes("animated"), "avatar stays still");
});
