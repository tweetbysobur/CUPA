import { test } from "node:test";
import assert from "node:assert/strict";
import config from "../next.config.mjs";

test("every page refuses to be framed by another site", async () => {
  const rules = await config.headers();
  const all = rules.find((r) => r.source === "/:path*");
  assert.ok(all, "a rule covers every path");
  const h = Object.fromEntries(all.headers.map((x) => [x.key.toLowerCase(), x.value]));
  assert.match(h["content-security-policy"], /frame-ancestors 'none'/);
  assert.equal(h["x-frame-options"], "DENY");
  assert.equal(h["x-content-type-options"], "nosniff");
});
