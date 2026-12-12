import { test } from "node:test";
import assert from "node:assert/strict";
import { alertLabel, bodyLines } from "../src/lib/notifications.js";

const LABEL = { high: "High", informational: "Informational" };

test("routine activity reads Activity; risky activity keeps its severity", () => {
  assert.deepEqual(alertLabel({ kind: "activity", severity: "informational" }, LABEL), { text: "Activity", tone: "info" });
  assert.deepEqual(alertLabel({ kind: "activity", severity: "high" }, LABEL), { text: "High", tone: "danger" });
  assert.deepEqual(alertLabel({ kind: "finding_opened", severity: "high" }, LABEL), { text: "High", tone: "danger" });
});

test("bodyLines links only CUPA's explorer lines", () => {
  const tx = `0x${"a".repeat(64)}`;
  const lines = bodyLines(`From: 0xabc\nView on Etherscan: https://etherscan.io/tx/${tx}\nView on Evil: https://evil.example/tx/${tx}`);
  assert.deepEqual(lines[0], { text: "From: 0xabc" });
  assert.deepEqual(lines[1], { text: "View on Etherscan", href: `https://etherscan.io/tx/${tx}` });
  assert.equal(lines[2].href, undefined);
});
