import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCap, formatPrice, marketReason, marketTimes, marketSourceNote } from "../src/lib/market.js";

test("missing, zero and invalid values are never shown as money", () => {
  for (const v of [null, undefined, 0, "0", "abc", -1]) {
    assert.equal(formatPrice(v), null);
    assert.equal(formatCap(v), null);
  }
});

test("prices keep their precision, caps are compact", () => {
  assert.equal(formatPrice("0.999915"), "$0.999915");
  assert.equal(formatPrice("61.17"), "$61.17");
  assert.equal(formatPrice("0.00001234"), "$0.00001234");
  assert.equal(formatCap("69532882792"), "$69.53B");
  assert.equal(formatCap("847903735"), "$847.90M");
});

test("the provider time wins, otherwise only the read time is shown and labelled so", () => {
  assert.deepEqual(marketTimes({ providerUpdatedAt: "a", retrievedAt: "b" }), { label: "Updated by CoinGecko", at: "a" });
  assert.deepEqual(marketTimes({ providerUpdatedAt: null, retrievedAt: "b" }), { label: "Read by CUPA", at: "b" });
  assert.match(marketSourceNote({ priceSource: "coingecko_onchain" }), /no update time/);
});

test("unavailable reasons have plain text and an unknown reason is not read as no data", () => {
  assert.match(marketReason("missing_data"), /no market data/);
  assert.match(marketReason("rate_limited"), /rate limiting/);
  assert.equal(marketReason("zzz"), "Market data could not be retrieved.");
});
