import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { NETWORK_MARKS } from "../src/components/landing/network-marks.js";
import { DOC_GROUPS, DOC_PAGES } from "../src/lib/docs.js";
import { FEATURES } from "../src/lib/features.js";
import { NAVIGATION } from "../src/lib/navigation.js";
import { SUPPORTED_NETWORKS } from "../src/lib/networks.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

// Every network row any migration inserts, in migration order. The first seeds six, later ones add one each (Monad, 19 December 2026).
const networkInserts = () =>
  readdirSync(new URL("../backend/prisma/migrations/", root), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .flatMap((name) => {
      const sql = read(`../backend/prisma/migrations/${name}/migration.sql`);
      const at = sql.indexOf("INSERT INTO network ");
      if (at < 0) return [];
      const block = sql.slice(at);
      return [block.slice(0, block.indexOf(";"))];
    });

test("the landing page lists exactly the networks the database seeds", () => {
  const seeded = networkInserts().flatMap((b) => [...b.matchAll(/\('([a-z0-9-]+)',\s*'(evm|solana)'/g)].map((m) => `${m[1]}:${m[2]}`));
  assert.equal(seeded.length, 7);
  assert.ok(seeded.includes("monad:evm"));
  assert.deepEqual(SUPPORTED_NETWORKS.map((n) => `${n.id}:${n.ecosystem}`).sort(), seeded.sort());
});

test("each network's currency matches the seed and its explorer is an https site", () => {
  const seeded = Object.fromEntries(networkInserts().flatMap((b) => [...b.matchAll(/\('([a-z0-9-]+)',[^)]*'([A-Z]+)'\)/g)].map((m) => [m[1], m[2]])));
  for (const n of SUPPORTED_NETWORKS) {
    assert.equal(n.currency, seeded[n.id], n.id);
    assert.match(n.explorer.url, /^https:\/\/[a-z.]+$/, n.id);
  }
});

test("every listed network has a mark", () => {
  for (const n of SUPPORTED_NETWORKS) assert.ok(NETWORK_MARKS[n.id]?.length > 0, n.id);
});

test("landing copy has no em dashes and claims no custody", () => {
  const dir = new URL("src/components/landing/", root);
  const pages = ["src/app/(marketing)/docs/page.js", "src/app/(marketing)/docs/[slug]/page.js", "src/components/docs/doc-content.js", "src/app/(marketing)/home/page.js", "src/lib/features.js", "src/lib/docs.js"];
  const copy = [...readdirSync(dir).filter((f) => f !== "network-marks.js").map((f) => readFileSync(new URL(f, dir), "utf8")), ...pages.map(read)].join("\n");
  assert.ok(!copy.includes("—"), "em dash in landing copy");
  assert.match(copy, /never holds your keys or signs for you/);
  assert.ok(!/trusted by|testimonial|pricing|per month|\/mo\b/i.test(copy), "no customer claims, quotes or prices CUPA cannot back");
});

test("every feature card points at a built page of the app", () => {
  const built = new Map(NAVIGATION.filter((n) => n.available).map((n) => [n.href, n]));
  assert.equal(FEATURES.length, 9);
  for (const f of FEATURES) {
    assert.ok(built.has(f.href), `${f.slug} links to ${f.href}`);
    assert.equal(built.get(f.href).icon, f.icon, `${f.slug} uses the app's icon`);
    assert.ok(f.how.length >= 2 && f.limit, `${f.slug} says how it works and where it stops`);
  }
});

test("Docs is public and the old Features page sends visitors to Docs", () => {
  const proxy = read("src/proxy.js");
  assert.ok(!proxy.includes("NextResponse.redirect"), "/docs and every other page open without a redirect");
  assert.ok(!proxy.includes('"/features"'), "no Features page left to serve");
  assert.match(read("next.config.mjs"), /source: "\/features", destination: "\/docs"/);
  const header = read("src/components/landing/site-header.js") + read("src/components/landing/header-nav.js");
  assert.ok(!header.includes('"/features"'), "no link to a Features page at the top");
  assert.match(header, /FEATURES\.map/, "the Features drop-down lists every feature");
  assert.match(header, /href=\{f\.href\}/, "each feature opens its page in the app (signed out, the app asks to sign up first)");
});

test("every Docs page has a body, and every feature has its own Docs page", () => {
  const content = read("src/components/docs/doc-content.js");
  const slugs = DOC_PAGES.map((p) => p.slug);
  assert.equal(new Set(slugs).size, slugs.length, "slugs are unique");
  for (const p of DOC_PAGES) {
    if (p.feature) continue;
    assert.ok(content.includes(`"${p.slug}":`) || content.includes(`  ${p.slug}:`), `${p.slug} has content`);
  }
  const featureGroup = DOC_GROUPS.find((g) => g.title === "Features");
  assert.deepEqual(featureGroup.pages.map((p) => p.slug), FEATURES.map((f) => f.slug));
  assert.match(read("src/components/landing/features-grid.js"), /docHref\(f\.slug\)/);
});

test("the landing page answers common questions", () => {
  const home = read("src/app/(marketing)/home/page.js");
  assert.match(home, /<Faq \/>/);
  assert.match(read("src/components/landing/faq.js"), /id="faq"/);
  assert.match(home, /<ScanSection \/>/);
});

test("the quick scan offers the networks the API scans, Solana first", () => {
  const api = read("../backend/src/modules/public-scan/public-scan.service.js");
  const listed = [...api.slice(api.indexOf("SCAN_NETWORKS = [")).split("]")[0].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(SUPPORTED_NETWORKS.map((n) => n.id), listed);
  assert.equal(listed[0], "solana-mainnet");
});

test("the footer ends on the CUPA wordmark, which is visible at rest and only animates when motion is allowed", () => {
  const footer = read("src/components/landing/site-footer.js");
  const mark = read("src/components/landing/footer-wordmark.js");
  const css = read("src/app/(marketing)/landing.css");
  assert.ok(footer.lastIndexOf("<FooterWordmark />") > footer.indexOf("© 2026 CUPA"), "the wordmark comes last");
  assert.match(mark, /aria-hidden="true"/);
  assert.match(mark, /prefers-reduced-motion: reduce/);
  // Letters only hide once the script arms them, so the resting style is the final state.
  assert.match(css, /\.ft-mark\[data-state="armed"\] \.ft-letter \{\s*transform: translateY/);
  assert.doesNotMatch(css.slice(css.indexOf(".ft-letter {"), css.indexOf(".ft-mark[data-state")), /transform:/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.ft-mark \.ft-letter/);
});

test("the footer's links all go to pages and sections that exist", () => {
  const footer = read("src/components/landing/site-footer.js");
  const slugs = new Set(DOC_PAGES.map((p) => p.slug));
  for (const [, slug] of footer.matchAll(/href: "\/docs\/([a-z-]+)"/g)) assert.ok(slugs.has(slug), slug);
  const home = readdirSync(new URL("src/components/landing/", root)).map((f) => read(`src/components/landing/${f}`)).join("\n");
  for (const [, id] of footer.matchAll(/href: "\/#([a-z-]+)"/g)) assert.match(home, new RegExp(`id="${id}"`), id);
});
