import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { channelBlocker } from "../src/lib/channels.js";

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("sign-in and sign-up offer Google, then Solana before EVM", () => {
  const buttons = read("components/auth/wallet-buttons.js");
  assert.ok(buttons.indexOf('go("solana")') < buttons.indexOf('go("evm")'), "Solana first");
  for (const p of ["components/auth/sign-in-form.js", "components/auth/sign-up-form.js"]) {
    const s = read(p);
    assert.ok(s.indexOf("<GoogleButton") < s.indexOf("<WalletButtons"), p);
  }
  // The owner asked for no note under the sign-in buttons.
  assert.ok(!read("components/auth/sign-in-form.js").includes("A wallet opens its own account"));
});

test("the flow signs a server message and never sends a transaction", () => {
  const s = read("lib/wallet-sign-in.js");
  for (const x of ["/v1/auth/wallet", "/challenge", "/sign-in", "signMessage"]) assert.ok(s.includes(x), x);
  assert.ok(!/sendTransaction|signAndSendTransaction/.test(s));
});

test("Settings lists Solana and EVM sign-in wallets with link and unlink", () => {
  const s = read("components/settings/account-settings.js");
  for (const x of ['["solana", "evm"]', "Link wallet", "/v1/auth/wallet/link/", "separate from the wallets you monitor"]) assert.ok(s.includes(x), x);
});

test("Overview shortcut links a wallet and hides once one is linked", () => {
  const s = read("components/overview/link-wallet-shortcut.js");
  assert.ok(s.includes('intent: "link"'));
  assert.ok(s.includes("user?.wallets?.length"));
  assert.ok(read("app/(app)/page.js").includes("<LinkWalletShortcut />"));
});

test("a wallet account with no email cannot turn on email alerts", () => {
  assert.match(channelBlocker({ channel: "email", available: true, linked: false }), /no verified email/);
  assert.equal(channelBlocker({ channel: "email", available: true, linked: true }), null);
});

test("no em dashes in the wallet sign-in files", () => {
  for (const p of ["lib/wallet-sign-in.js", "components/auth/wallet-buttons.js", "components/overview/link-wallet-shortcut.js", "components/ui/chain-marks.js", "components/settings/account-settings.js"]) {
    assert.ok(!read(p).includes("—"), p);
  }
});

test("closing the wallet window or declining clears the step, so the buttons work again", () => {
  const s = read("lib/wallet-sign-in.js");
  const body = s.slice(s.indexOf("export async function walletAuth"));
  // openWallet sits inside the try whose finally clears the step.
  const outerTry = body.indexOf("try {");
  const open = body.indexOf("await openWallet(");
  const fin = body.lastIndexOf("finally {");
  assert.ok(outerTry > -1 && outerTry < open && open < fin, "openWallet runs inside the try that clears the step");
  assert.ok(body.slice(fin).includes("onStep(null)"));
  assert.ok(body.slice(fin).includes("wallet?.close()"));
});
