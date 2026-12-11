import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../src/app/", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const FILES = ["not-found.js", "error.js", "(app)/error.js", "global-error.js"];

test("CUPA has its own 404, error and global error pages", () => {
  for (const f of FILES) assert.ok(existsSync(new URL(f, root)), f);
});

test("error boundaries are client components that can retry", () => {
  for (const f of ["error.js", "(app)/error.js", "global-error.js"]) {
    const src = read(f);
    assert.match(src, /^"use client";/, f);
    assert.match(src, /Try again/, f);
    assert.match(src, /retry \?\? reset/, f);
  }
});

test("global error brings its own document and styles", () => {
  const src = read("global-error.js");
  assert.match(src, /<html/);
  assert.match(src, /<body/);
  assert.match(src, /globals\.css/);
});

test("error copy has no em dashes and shows no raw error message", () => {
  for (const f of FILES) {
    const src = read(f);
    assert.ok(!src.includes("—"), f);
    assert.ok(!/error\.message/.test(src), f);
  }
});

test("signed-out visitors on an unknown address get Page not found, not sign-in", () => {
  const proxy = readFileSync(new URL("../src/proxy.js", import.meta.url), "utf8");
  assert.ok(proxy.includes("APP_PATHS"), "only app pages redirect to sign-in");
  const appDirs = readdirSync(new URL("(app)/", root), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  for (const dir of appDirs) {
    assert.ok(proxy.includes(`"/${dir}"`), `/${dir} still needs a session`);
  }
});
