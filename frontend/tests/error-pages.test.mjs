import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
