import assert from "node:assert/strict";
import test from "node:test";
import { allowanceText, unitsText } from "../src/lib/guardian.js";
import { capabilityLabel, eventSummary } from "../src/lib/monitoring.js";
import { checkLabel, unavailableMeaning } from "../src/lib/security.js";
import { base58Encode, base64ToBytes, bytesToBase64, discoverWallets, signAndSendTransaction, signMessage, SOLANA_CHAIN } from "../src/lib/solana-wallet.js";

test("base58 encodes 32-byte keys, including leading zeros", () => {
  assert.equal(base58Encode(new Uint8Array(32)), "11111111111111111111111111111111");
  const tokenProgram = Uint8Array.from(Buffer.from("06ddf6e1d765a193d9cbe146ceeb79ac1cb485ed5f5b37913a8cf5857eff00a9", "hex"));
  assert.equal(base58Encode(tokenProgram), "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  assert.deepEqual([...base64ToBytes(bytesToBase64(Uint8Array.from([0, 1, 255])))], [0, 1, 255]);
});

test("delegate amounts: decimals applied when known, raw units otherwise, unknown never a number", () => {
  assert.equal(unitsText("7719000000", 6), "7,719");
  assert.equal(unitsText("1500000", 6), "1.5");
  assert.equal(unitsText("42", null), "42 base units");
  assert.equal(unitsText(null, 6), "Unknown");
  assert.equal(allowanceText({ kind: "delegate", state: "active", amountRaw: "100" }), "Delegated 100 base units");
  assert.equal(allowanceText({ kind: "delegate", state: "unknown", amountRaw: null }), "Unknown");
});

test("Solana checks and monitoring events have labels; unavailable token accounts are explained", () => {
  assert.equal(checkLabel("solana_token_delegate"), "Token account delegates");
  assert.equal(checkLabel("solana_mint_authority"), "Mint authorities and extensions");
  assert.equal(capabilityLabel("token_accounts"), "Token account delegates");
  assert.match(unavailableMeaning({ checkId: "solana_token_delegate", detail: { scope: "token_accounts" } }), /not read on-chain/);
  assert.match(eventSummary({ type: "delegate_observed", evidence: { delegatedAmount: "7719000000", decimals: 6, baseline: false } }), /New delegate.*7719 delegated/);
  assert.match(eventSummary({ type: "delegate_observed", evidence: { baseline: true } }), /Existing delegate.*\? raw units/);
  assert.match(eventSummary({ type: "delegate_removed", evidence: {} }), /no longer set/);
});

// A Wallet Standard wallet as the page sees it. It records what CUPA asks of it.
function fakeWallet({ chains = [SOLANA_CHAIN], sig = new Uint8Array(64).fill(7) } = {}) {
  const calls = [];
  return {
    calls,
    name: "Test Wallet",
    chains,
    accounts: [],
    features: {
      "standard:connect": { connect: async () => ({ accounts: [{ address: "A", chains }] }) },
      "solana:signMessage": { signMessage: async (input) => (calls.push(["signMessage", input]), [{ signedMessage: input.message, signature: sig }]) },
      "solana:signAndSendTransaction": { signAndSendTransaction: async (input) => (calls.push(["send", input]), [{ signature: sig }]) },
    },
  };
}

test("discovery: only wallets that can connect, sign a message and send on mainnet are offered", () => {
  const listeners = {};
  globalThis.window = {
    addEventListener: (n, f) => (listeners[n] = f),
    removeEventListener: (n) => delete listeners[n],
    dispatchEvent: (e) => {
      // Two wallets answer the app-ready event; one is devnet only.
      e.detail.register(fakeWallet(), fakeWallet({ chains: ["solana:devnet"] }));
      return true;
    },
  };
  globalThis.CustomEvent ??= class {
    constructor(type, init) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  try {
    assert.equal(discoverWallets().length, 1);
  } finally {
    delete globalThis.window;
  }
});

test("signing: the exact challenge text is signed; the transaction goes to mainnet; signatures come back encoded", async () => {
  const w = fakeWallet();
  const account = { address: "A" };
  const sig = await signMessage(w, account, "prove it");
  assert.equal(new TextDecoder().decode(w.calls[0][1].message), "prove it");
  assert.equal(Buffer.from(sig, "base64").length, 64);
  const tx = await signAndSendTransaction(w, account, bytesToBase64(Uint8Array.from([1, 2, 3])));
  assert.equal(w.calls[1][1].chain, "solana:mainnet");
  assert.deepEqual([...w.calls[1][1].transaction], [1, 2, 3]);
  assert.match(tx, /^[1-9A-HJ-NP-Za-km-z]{64,88}$/);
  await assert.rejects(signMessage(fakeWallet({ sig: new Uint8Array(10) }), account, "x"), /no signature/);
});
