import assert from "node:assert/strict";
import test from "node:test";
import { TOUR_KEY, TOUR_STEPS, clampStep, hasSeenTour, markTourSeen } from "../src/lib/tour.js";
import { NAV_GROUPS } from "../src/lib/navigation.js";

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

test("steps have unique ids, titles and bodies without em dashes", () => {
  const ids = TOUR_STEPS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of TOUR_STEPS) {
    assert.ok(s.title && s.body);
    assert.ok(!`${s.title}${s.body}`.includes("—"));
  }
});

test("the tour opens and closes on centred cards", () => {
  assert.equal(TOUR_STEPS[0].target, undefined);
  assert.equal(TOUR_STEPS.at(-1).target, undefined);
});

test("every group target matches a real sidebar group", () => {
  const groups = new Set(NAV_GROUPS.map((g) => g.id));
  for (const s of TOUR_STEPS) {
    if (s.target && s.target !== "overview" && s.target !== "notifications") assert.ok(groups.has(s.target), s.target);
  }
});

test("seen state persists and survives blocked storage", () => {
  const store = memory();
  assert.equal(hasSeenTour(store), false);
  markTourSeen(store);
  assert.equal(hasSeenTour(store), true);
  assert.equal(store.getItem(TOUR_KEY), "1");
  const blocked = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } };
  assert.equal(hasSeenTour(blocked), false);
  assert.doesNotThrow(() => markTourSeen(blocked));
});

test("clampStep keeps the index in range", () => {
  assert.equal(clampStep(-3), 0);
  assert.equal(clampStep(99), TOUR_STEPS.length - 1);
  assert.equal(clampStep(NaN), 0);
});
