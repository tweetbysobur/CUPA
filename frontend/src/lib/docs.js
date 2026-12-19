// The Docs pages, in reading order and grouped for the side menu. Plain data so tests can hold the
// routes against the content. Feature pages come from FEATURES, so Docs and the landing cards agree.
import { FEATURES } from "./features.js";

export const DOC_GROUPS = [
  {
    title: "Start here",
    pages: [
      { slug: "getting-started", title: "Getting started", summary: "Create an account and add your first wallet." },
      { slug: "adding-wallets", title: "Adding wallets", summary: "Connect a wallet you control, or watch any public address." },
      { slug: "networks", title: "Networks", summary: "The seven networks you can add wallets on." },
    ],
  },
  {
    title: "Reading results",
    pages: [
      { slug: "risk-score", title: "Risk score", summary: "What the score from 0 to 100 means and how the bands are set." },
      { slug: "findings-and-checks", title: "Findings and checks", summary: "Confirmed findings, potential risks and checks that could not run." },
      { slug: "data-providers", title: "Data providers", summary: "What CoinGecko, Alchemy, GoPlus, Neon and the others are used for." },
    ],
  },
  {
    title: "Features",
    pages: FEATURES.map((f) => ({ slug: f.slug, title: f.name, summary: f.summary, feature: true })),
  },
  {
    title: "Account and safety",
    pages: [
      { slug: "account-and-sign-in", title: "Account and sign-in", summary: "Signing up, email links and how long a session lasts." },
      { slug: "keys-and-data", title: "Your keys and data", summary: "What CUPA never asks for, never does, and what it keeps." },
    ],
  },
];

export const DOC_PAGES = DOC_GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, group: g.title })));

export function docHref(slug) {
  return `/docs/${slug}`;
}
