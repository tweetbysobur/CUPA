// The 11 product areas. Only areas with a built page are links.
// The rest render disabled and labelled "Soon" so nothing unbuilt looks functional.
export const NAVIGATION = [
  { label: "Overview", href: "/", icon: "overview", available: true },
  { label: "Wallet Intelligence", href: "/wallets", icon: "wallet", available: true },
  { label: "Portfolio Intelligence", icon: "portfolio", available: false },
  { label: "Token and Contract Intelligence", icon: "contract", available: false },
  { label: "Approval Guardian", icon: "approval", available: false },
  { label: "Safe Trade Engine", icon: "trade", available: false },
  { label: "Wallet Guardian", icon: "guardian", available: false },
  { label: "AI Security Investigator", icon: "investigator", available: false },
  { label: "Threat Centre", href: "/threats", icon: "threat", available: true },
  { label: "Notifications", href: "/notifications", icon: "bell", available: true },
  { label: "Settings", href: "/settings", icon: "settings", available: true },
];
