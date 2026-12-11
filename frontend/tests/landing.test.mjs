import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { NETWORK_MARKS } from "../src/components/landing/network-marks.js";
import { SUPPORTED_NETWORKS } from "../src/lib/networks.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("the landing page lists exactly the networks the database seeds", () => {
  const sql = read("../backend/prisma/migrations/20261207000000_wallet_intelligence/migration.sql");
  const block = sql.slice(sql.indexOf("INSERT INTO network"));
  const seeded = [...block.slice(0, block.indexOf(";")).matchAll(/\('([a-z0-9-]+)',\s*'(evm|solana)'/g)].map((m) => `${m[1]}:${m[2]}`);
  assert.equal(seeded.length, 6);
  assert.deepEqual(SUPPORTED_NETWORKS.map((n) => `${n.id}:${n.ecosystem}`).sort(), seeded.sort());
});

test("every listed network has a mark", () => {
  for (const n of SUPPORTED_NETWORKS) assert.ok(NETWORK_MARKS[n.id]?.length > 0, n.id);
});

test("landing copy has no em dashes and claims no custody", () => {
  const dir = new URL("src/components/landing/", root);
  const copy = readdirSync(dir).filter((f) => f !== "network-marks.js").map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
  assert.ok(!copy.includes("—"), "em dash in landing copy");
  assert.match(copy, /never holds your keys or signs for you/);
  assert.ok(!/trusted by/i.test(copy), "no customer or partner claims");
});
