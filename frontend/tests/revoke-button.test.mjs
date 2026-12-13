import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alertActions } from "../src/lib/notifications.js";
import { findTarget, targetFromSegments } from "../src/lib/guardian.js";

const W = "33333333-3333-4333-8333-333333333333";
const TOKEN = `0x${"c".repeat(40)}`;
const SPENDER = `0x${"d".repeat(40)}`;
const TA = "7F5V5jjGqk1t8m9Ue5x2wqBvW3zYxRkN6pLhDf4sAaB1";
const DEL = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

test("alertActions: an approval alert leads with Revoke in Approval Guardian, then Open wallet", () => {
  const link = `/guardian/${W}/ethereum/${TOKEN}/${SPENDER}`;
  assert.deepEqual(alertActions({ kind: "finding_opened", severity: "high", link }), [
    { label: "Revoke in Approval Guardian", href: link, primary: true },
    { label: "Open wallet", href: `/wallets/${W}` },
  ]);
  const sol = `/guardian/${W}/solana-mainnet/${TA}`;
  assert.equal(alertActions({ kind: "finding_opened", severity: "high", link: sol })[0].href, sol);
});

test("alertActions: risky activity adds Check approvals; routine activity and other alerts only open the wallet", () => {
  assert.deepEqual(alertActions({ kind: "activity", severity: "high", link: `/wallets/${W}` }), [
    { label: "Open wallet", href: `/wallets/${W}` },
    { label: "Check approvals", href: `/guardian/${W}` },
  ]);
  assert.deepEqual(alertActions({ kind: "activity", severity: "informational", link: `/wallets/${W}` }), [{ label: "Open wallet", href: `/wallets/${W}` }]);
  assert.deepEqual(alertActions({ kind: "finding_resolved", severity: "high", link: `/wallets/${W}` }), [{ label: "Open wallet", href: `/wallets/${W}` }]);
  assert.deepEqual(alertActions({ kind: "activity", link: null }), []);
  assert.deepEqual(alertActions({ kind: "activity", link: "//evil.example" }), []);
});

test("targetFromSegments: wallet, network, token and spender; bad segments are dropped", () => {
  assert.deepEqual(targetFromSegments([W, "ethereum", TOKEN, SPENDER]), { walletId: W, networkId: "ethereum", token: TOKEN, spender: SPENDER });
  assert.deepEqual(targetFromSegments([W, "solana-mainnet", TA]), { walletId: W, networkId: "solana-mainnet", token: TA, spender: null });
  assert.deepEqual(targetFromSegments([W]), { walletId: W, networkId: null, token: null, spender: null });
  assert.deepEqual(targetFromSegments([W, "ethereum"]), { walletId: W, networkId: null, token: null, spender: null });
  assert.equal(targetFromSegments(["a.b"]), null);
  assert.equal(targetFromSegments(undefined), null);
});

const evm = (items, list = { status: "available" }) => ({ walletId: W, connected: true, networks: [{ networkId: "ethereum", ecosystem: "evm", name: "Ethereum", list, items }] });
const approval = (over = {}) => ({ id: "a1", kind: "allowance", state: "active", token: { symbol: "USDC", address: TOKEN }, spender: { name: "Router", address: SPENDER }, ...over });

test("findTarget: EVM matches token and spender without caring about letter case", () => {
  const t = targetFromSegments([W, "ethereum", TOKEN.toUpperCase().replace("0X", "0x"), SPENDER]);
  assert.equal(findTarget(evm([approval()]), t).status, "found");
  assert.equal(findTarget(evm([approval({ spender: { address: `0x${"e".repeat(40)}` } })]), t).status, "gone");
});

test("findTarget: revoked, unreadable, unknown, missing network and wallet-only links", () => {
  const t = targetFromSegments([W, "ethereum", TOKEN, SPENDER]);
  assert.equal(findTarget(evm([approval({ state: "revoked" })]), t).status, "not_active");
  assert.equal(findTarget(evm([approval({ state: "unknown" })]), t).status, "unknown");
  assert.equal(findTarget(evm([], { status: "unavailable" }), t).status, "unreadable");
  assert.equal(findTarget(evm([]), t).status, "gone");
  assert.equal(findTarget(evm([approval()]), targetFromSegments([W, "base", TOKEN])).status, "no_network");
  assert.equal(findTarget(evm([approval()]), targetFromSegments([W])).status, "wallet");
});

test("findTarget: Solana matches the token account exactly, delegate optional", () => {
  const data = { walletId: W, connected: false, networks: [{ networkId: "solana-mainnet", ecosystem: "solana", name: "Solana", list: { status: "available" }, items: [{ id: "d1", kind: "delegate", state: "active", token: { address: TA }, spender: { address: DEL } }] }] };
  assert.equal(findTarget(data, targetFromSegments([W, "solana-mainnet", TA])).status, "found");
  assert.equal(findTarget(data, targetFromSegments([W, "solana-mainnet", TA, DEL])).item.id, "d1");
  assert.equal(findTarget(data, targetFromSegments([W, "solana-mainnet", TA.toLowerCase()])).status, "gone");
});

test("the alert route exists and Approval Guardian reads its segments, so sign-in returns there", () => {
  const page = readFileSync(new URL("../src/app/(app)/guardian/[...target]/page.js", import.meta.url), "utf8");
  assert.match(page, /<ApprovalGuardian \/>/);
  const g = readFileSync(new URL("../src/components/guardian/approval-guardian.js", import.meta.url), "utf8");
  assert.match(g, /targetFromSegments\(params\?\.target\)/);
  assert.match(g, /Connect wallet to revoke/);
});
