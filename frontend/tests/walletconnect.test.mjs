import assert from "node:assert/strict";
import test from "node:test";
import { chainOf, connectionProblem, connectorFor, isProjectId, sameAddress, SUPPORTED_CHAINS } from "../src/lib/walletconnect.js";

const wallet = { address: "0xd8da6bf26964af9d7eed9e03e53415d37aa96045" };

test("project id: 32 hex characters only, so a malformed or empty value hides WalletConnect", () => {
  assert.equal(isProjectId("7474e5a6383801d75ab4e381592a1251"), true);
  for (const bad of [undefined, null, "", "abc", "7474e5a6383801d75ab4e381592a125", "7474e5a6383801d75ab4e381592a12511", "zzzze5a6383801d75ab4e381592a1251", 123]) assert.equal(isProjectId(bad), false, String(bad));
});

test("networks: exactly the six CUPA EVM networks are supported, by number or hex", () => {
  assert.deepEqual(Object.values(SUPPORTED_CHAINS).map((c) => c.id).sort(), ["arbitrum", "base", "bnb-smart-chain", "ethereum", "monad", "polygon"]);
  assert.equal(chainOf(143).id, "monad");
  assert.equal(chainOf("0x8f").id, "monad");
  assert.equal(chainOf(10143).supported, false, "Monad testnet is not supported");
  assert.equal(chainOf(1).id, "ethereum");
  assert.equal(chainOf("0x2105").id, "base");
  assert.equal(chainOf("42161").id, "arbitrum");
  for (const bad of [10, 43114, "0xa86a", 0, "x", null, undefined]) assert.equal(chainOf(bad).supported, false, String(bad));
});

test("connection problems: wrong address and unsupported network are refused before anything is signed", () => {
  assert.equal(connectionProblem({ address: wallet.address.toUpperCase().replace("0X", "0x"), chainId: 1, wallet }), null, "address case does not matter");
  assert.match(connectionProblem({ address: "0x0000000000000000000000000000000000000001", chainId: 1, wallet }), /different address/);
  assert.match(connectionProblem({ address: wallet.address, chainId: 43114, wallet }), /does not support/);
  assert.match(connectionProblem({ address: wallet.address, chainId: undefined, wallet }), /does not support/);
  assert.match(connectionProblem({ address: null, chainId: 1, wallet }), /did not share/);
});

test("connector name: only a real WalletConnect session is recorded as walletconnect", () => {
  assert.equal(connectorFor("WALLET_CONNECT"), "walletconnect");
  for (const t of ["INJECTED", "ANNOUNCED", "EXTERNAL", "AUTH", undefined]) assert.equal(connectorFor(t), "injected", String(t));
  assert.equal(sameAddress("0xAbC", "0xabc"), true);
  assert.equal(sameAddress("0xabc", undefined), false);
});
