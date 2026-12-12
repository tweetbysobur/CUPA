// Email and Telegram channel state for the notification preferences. Plain functions, no React.
export const CHANNEL_LABEL = { email: "Email", telegram: "Telegram" };

// What the row says when the channel cannot be switched on. Null when it can.
export function channelBlocker(c) {
  if (!c.available && c.channel === "email") return "Coming soon. Use Telegram or in-app alerts for now.";
  if (!c.available) return `${CHANNEL_LABEL[c.channel]} is not set up on this CUPA instance.`;
  if (c.channel === "telegram" && !c.linked) return "Link your Telegram chat first.";
  if (c.channel === "email" && !c.linked) return "This account has no verified email. Alerts can go to Telegram instead.";
  return null;
}

export function channelSummary(c) {
  const blocker = channelBlocker(c);
  if (blocker) return blocker;
  return c.enabled ? `On. Alerts from ${c.minSeverity} and above.` : "Off.";
}
