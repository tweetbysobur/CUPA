// The app's places, grouped the way the sidebar shows them.
// Only areas with a built page are links. The rest render disabled and labelled "Soon" so nothing unbuilt looks functional.
// `short` is the label under its group heading, where the group already says what kind of page it is.

const item = (label, href, icon, short) => ({ label, short: short ?? label, href, icon, available: true });

export const NAV_TOP = [item("Overview", "/", "overview")];

export const NAV_GROUPS = [
  {
    id: "intelligence",
    label: "Intelligence",
    icon: "layers",
    items: [
      item("Wallet Intelligence", "/wallets", "wallet", "Wallets"),
      item("Portfolio Intelligence", "/portfolio", "portfolio", "Portfolio"),
      item("Token and Contract Intelligence", "/tokens", "contract", "Tokens and contracts"),
    ],
  },
  {
    id: "protection",
    label: "Protection",
    icon: "guardian",
    items: [
      item("Approval Guardian", "/guardian", "approval"),
      item("Safe Trade Engine", "/safe-trade", "trade"),
      item("Wallet Guardian", "/actions", "guardian"),
    ],
  },
  {
    id: "investigate",
    label: "Investigate",
    icon: "investigator",
    items: [item("AI Security Investigator", "/investigator", "investigator"), item("Threat Centre", "/threats", "threat")],
  },
];

export const NAV_BOTTOM = [item("Notifications", "/notifications", "bell"), item("Settings", "/settings", "settings")];

// Every product area in one flat list, for code that does not care about groups.
export const NAVIGATION = [...NAV_TOP, ...NAV_GROUPS.flatMap((g) => g.items), ...NAV_BOTTOM];

export function isActive(href, pathname) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
