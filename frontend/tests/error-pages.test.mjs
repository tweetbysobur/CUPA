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

test("signed-out visitors get a sign-in prompt on app pages, not a redirect", () => {
  const proxy = readFileSync(new URL("../src/proxy.js", import.meta.url), "utf8");
  assert.ok(!proxy.includes("NextResponse.redirect"), "the proxy sends nobody to sign-in");
  assert.ok(proxy.includes("NextResponse.rewrite"), "signed-out visitors to / still see the landing page");
  const gate = readFileSync(new URL("../src/components/require-session.js", import.meta.url), "utf8");
  assert.ok(gate.includes("<SignInPrompt"), "app pages show the prompt when nobody is signed in");
  assert.ok(!gate.includes("router.replace"), "no redirect from app pages");
  assert.ok(gate.includes("hidden={!authed}"), "page content stays hidden until the session is confirmed");
  const prompt = readFileSync(new URL("../src/components/errors/sign-in-prompt.js", import.meta.url), "utf8");
  assert.ok(prompt.includes("/sign-in${next}") && prompt.includes("encodeURIComponent(pathname)"), "Sign in brings the visitor back to the page");
  assert.ok(prompt.includes("/sign-up${next}"), "Create account is offered and also brings the visitor back to the page");
  assert.ok(!prompt.includes("—"), "no em dashes");
});
