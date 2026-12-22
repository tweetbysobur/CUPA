// Plain-language summaries for CUPA's check results: what the result means and what to do next.
// Pure functions, no imports from React, so they can be tested with node --test.
// Rule: a check that could not run is never described as clean.

const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1, informational: 0 };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function worst(items) {
  return items.reduce((w, i) => ((SEVERITY_RANK[i.severity] ?? 0) > (SEVERITY_RANK[w] ?? -1) ? i.severity : w), null);
}

// What to do about one wallet finding. `networkId` lets token steps open the lookup already filled in.
export function findingStep(f, networkId) {
  const tokenOf = (ref) => String(ref ?? "").split("|")[0];
  const lookup = (addr) => `/tokens?network=${encodeURIComponent(networkId)}&address=${encodeURIComponent(addr)}`;
  switch (f.checkId) {
    case "approval_spender_risk":
      return { key: "approvals", text: "Revoke the risky token approval. Until you do, the spender can move that token from your wallet.", href: "/guardian", action: "Open Approval Guardian" };
    case "solana_token_delegate":
      return { key: "delegates", text: "Remove the token delegate. While it stays, another address can move that token.", href: "/guardian", action: "Open Approval Guardian" };
    case "held_token_security":
      return { key: `token:${tokenOf(f.targetRef)}`, text: "Look up the flagged token before you buy more of it or trade it.", href: lookup(tokenOf(f.targetRef)), action: "Look up the token" };
    case "solana_mint_authority":
      return { key: `mint:${f.targetRef}`, text: "Check what the token's issuer can still do, such as mint more or freeze accounts.", href: lookup(f.targetRef), action: "Look up the token" };
    case "wallet_address_reputation":
      return { key: "reputation", text: "This address itself was reported. Ask the Investigator what the report means before you send funds to it.", href: "/investigator", action: "Ask the Investigator" };
    default:
      return { key: `other:${f.checkId}`, text: "Read the finding below and decide whether it needs action.", href: null, action: null };
  }
}

// The wallet Security result for one network, in plain words.
export function walletSummary(network, { monitoringEnabled = null, headline = null } = {}) {
  const a = network.assessment;
  const findings = network.findings ?? [];
  const unavailable = network.unavailableChecks?.length ?? 0;
  const confirmed = findings.filter((f) => f.classification === "confirmed_finding").length;
  const potential = findings.filter((f) => f.classification === "potential_risk").length;
  const counts = [
    { label: "Confirmed", value: confirmed },
    { label: "Potential", value: potential },
    { label: "Could not run", value: unavailable },
  ];

  if (!a) {
    if (unavailable) return { tone: "unavailable", title: "Not checked: every check failed to run", meaning: "CUPA could not reach its sources this time, so nothing can be said about this wallet yet.", steps: [{ key: "retry", text: "Run the check again in a few minutes.", action: "check" }], counts };
    return { tone: "unavailable", title: "Not checked yet", meaning: "CUPA has not run its security checks on this wallet on this network.", steps: [{ key: "run", text: "Run the checks now. It takes under a minute for most wallets.", action: "check" }], counts };
  }

  const steps = [];
  const seen = new Set();
  for (const f of [...findings].sort((x, y) => (SEVERITY_RANK[y.severity] ?? 0) - (SEVERITY_RANK[x.severity] ?? 0))) {
    const s = findingStep(f, network.networkId);
    if (!seen.has(s.key)) {
      seen.add(s.key);
      steps.push(s);
    }
  }
  if (unavailable) steps.push({ key: "retry", text: `${plural(unavailable, "check")} could not run. Run the check again later for a full result.`, action: "check" });
  if (monitoringEnabled === false) steps.push({ key: "monitor", text: "Turn on monitoring so CUPA tells you when this changes.", href: "#monitoring", action: "Go to monitoring" });

  if (a.score === 0) {
    const full = a.state === "no_indicators_full" && !unavailable;
    return {
      tone: full ? "success" : "unavailable",
      title: full ? "No risks found" : "No risks found in the checks that ran",
      meaning: full
        ? "Every check came back clear. This is not a guarantee, only what CUPA could read today."
        : "Some checks could not run, so this is not a full result. Risks may exist that CUPA could not see.",
      steps,
      counts,
    };
  }

  const top = worst(findings) ?? a.category;
  const tone = top === "critical" || top === "high" ? "danger" : top === "medium" ? "warning" : "info";
  const total = confirmed + potential;
  const title = !total
    ? (headline ?? "Risk found, see the details")
    : tone === "danger"
      ? `${plural(total, "risk")} ${total === 1 ? "needs" : "need"} your attention`
      : tone === "warning"
        ? `${plural(total, "issue")} worth checking`
        : `${plural(total, "minor issue")}`;
  const meaning =
    tone === "danger"
      ? "CUPA found something on this wallet that can cost you funds. Start with the first step below."
      : tone === "warning"
        ? "CUPA found something that may be risky. It can be harmless, so read it before you act."
        : "Only minor issues. Nothing needs to be done right away.";
  return { tone, title, meaning, steps, counts, score: { value: a.score, category: a.category, atLeast: Boolean(a.atLeast) } };
}

// What changed between two loads of the same network's result. Null when there is nothing to compare.
export function resultChanges(prev, next) {
  if (!prev || !next?.assessment) return null;
  const before = prev.assessment?.calculatedAt ?? null;
  if (before === next.assessment.calculatedAt) return null;
  const was = new Set((prev.findings ?? []).map((f) => f.id));
  const now = new Set((next.findings ?? []).map((f) => f.id));
  const added = [...now].filter((id) => !was.has(id)).length;
  const resolved = [...was].filter((id) => !now.has(id)).length;
  return { added, resolved, at: next.assessment.calculatedAt };
}

export function changesText(c) {
  if (!c) return null;
  if (!c.added && !c.resolved) return "Check finished. Nothing changed since the last check.";
  const parts = [];
  if (c.added) parts.push(`${plural(c.added, "new finding")}`);
  if (c.resolved) parts.push(`${c.resolved} resolved`);
  return `Check finished: ${parts.join(", ")}.`;
}

// The Safe Trade result in plain words.
export function tradeSummary(r) {
  const confirmed = r.confirmed ?? [];
  const potential = r.potentialRisks ?? [];
  const unavailable = r.unavailableChecks?.length ?? 0;
  const clear = r.noIssueDetected?.length ?? 0;
  const sim = r.simulation;
  const counts = [
    { label: "Confirmed", value: confirmed.length },
    { label: "Potential", value: potential.length },
    { label: "Clear", value: clear },
    { label: "Could not run", value: unavailable },
  ];
  const simFailed = sim && sim.success === false;
  const top = worst(confirmed);

  if (top === "critical" || top === "high") {
    return {
      tone: "danger",
      title: "Don't sign this transaction",
      meaning: "The transaction data itself shows a serious risk. CUPA read this from the transaction, not from a report.",
      steps: [
        { key: "reject", text: "Reject it in your wallet." },
        { key: "leave", text: "If a website asked you to sign it, close the site and don't come back to it." },
      ],
      counts,
    };
  }
  if (confirmed.length || potential.length || simFailed) {
    const steps = [];
    if (confirmed.length) steps.push({ key: "confirmed", text: "Read what CUPA found in the transaction data below." });
    if (potential.length) steps.push({ key: "reports", text: "Read the provider reports below. A report is a warning, not proof." });
    if (simFailed) steps.push({ key: "sim", text: "The simulation says this would likely fail, so you may pay a fee for nothing." });
    steps.push({ key: "trust", text: "Only sign if you trust the site and the addresses are the ones you expect." });
    return { tone: "warning", title: "Check this before you sign", meaning: "Something in this transaction may be risky. Read the details before you decide.", steps, counts };
  }
  if (unavailable) {
    return {
      tone: "unavailable",
      title: "No risks found, but the check is incomplete",
      meaning: `${plural(unavailable, "check")} could not run, so risks may exist that CUPA could not see.`,
      steps: [
        { key: "retry", text: "Check it again in a minute before you sign." },
        { key: "trust", text: "Make sure the site and the amounts are what you expect." },
      ],
      counts,
    };
  }
  return {
    tone: "success",
    title: "No risks found",
    meaning: "Every check came back clear. This is not a guarantee, so make sure the site and the amounts are what you expect.",
    steps: [],
    counts,
  };
}

// The Token lookup result in plain words. `headline` is lookupHeadline(r).
export function tokenSummary(r, headline) {
  const o = r.outcomes ?? {};
  const counts = [
    { label: "Confirmed", value: o.confirmed_finding ?? 0 },
    { label: "Potential", value: o.potential_risk ?? 0 },
    { label: "Clear", value: o.no_issue_detected ?? 0 },
    { label: "Could not run", value: o.unavailable ?? 0 },
  ];
  if (r.status === "unavailable") return { tone: "unavailable", title: headline.text, meaning: "None of CUPA's sources answered, so nothing can be said about this token yet.", steps: [{ key: "retry", text: "Look it up again in a few minutes." }], counts };
  if (o.confirmed_finding) return { tone: "danger", title: headline.text, meaning: "CUPA read a risk from the chain itself. This is a fact, not a report.", steps: [{ key: "avoid", text: "Don't buy, approve or trade this token until you know why it was flagged." }, { key: "read", text: "Read the checks below to see what was found." }], counts };
  if (o.potential_risk) return { tone: "warning", title: headline.text, meaning: "A provider reported a possible risk. CUPA could not confirm it on-chain.", steps: [{ key: "read", text: "Read the reports below before you buy or approve this token." }], counts };
  if (r.status === "partial" || o.unavailable) return { tone: "unavailable", title: "No risks found in the checks that ran", meaning: "Nothing was flagged, but some checks could not run, so this is not a full result.", steps: [{ key: "retry", text: "Look it up again later for a full result." }], counts };
  return { tone: "success", title: "No risks found", meaning: "Every check came back clear. This is not a guarantee, only what CUPA could read today.", steps: [], counts };
}

// Approval Guardian, one network: who can move tokens from this wallet, in plain words.
// `connected` is whether the wallet proved ownership, so it can revoke here.
export function guardianSummary(n, { connected = false, walletId = null } = {}) {
  const solana = n.ecosystem === "solana";
  const items = n.items ?? [];
  const active = items.filter((a) => a.state === "active");
  const unknown = items.filter((a) => a.state === "unknown").length;
  const full = active.filter((a) => a.isUnlimited).length;
  const counts = [
    { label: solana ? "Delegates" : "Open approvals", value: active.length },
    { label: solana ? "Full balance" : "Unlimited", value: full },
    { label: "Could not read", value: unknown },
  ];
  const retry = { key: "retry", text: "Read the approvals again in a minute.", action: "check" };

  const reason = n.list?.reason;
  if (!solana && n.list?.status === "unavailable" && !items.length && (reason === "unsupported_capability" || reason === "unsupported_network")) {
    return {
      tone: "unavailable",
      title: "Approvals not supported here yet",
      meaning: "No data provider CUPA uses lists approvals on this network, so CUPA cannot show them. Nothing is shown as safe.",
      steps: [],
      counts,
    };
  }
  if (!solana && n.list?.status === "unavailable" && !items.length && reason === "missing_data") {
    return {
      tone: "unavailable",
      title: "Approvals could not be checked",
      meaning: "GoPlus only has part of this wallet's approvals right now, so the list is not shown. Nothing is shown as safe.",
      steps: [{ ...retry, text: "Read the approvals again later. GoPlus may need time to finish." }],
      counts,
    };
  }
  if (n.list?.status === "unavailable" && !items.length) {
    return {
      tone: "unavailable",
      title: "Approvals could not be checked",
      meaning: solana ? "CUPA could not read this wallet's token accounts, so nothing is shown as safe." : "The approval list did not load, so nothing is shown as safe.",
      steps: [retry],
      counts,
    };
  }

  if (!active.length) {
    const steps = unknown ? [retry] : [];
    if (unknown) {
      return { tone: "unavailable", title: "No open approvals in what CUPA could read", meaning: `${plural(unknown, "approval")} could not be read on-chain, so this is not a full result.`, steps, counts };
    }
    if (solana) {
      return { tone: "success", title: "No delegates", meaning: "No other address can move tokens from this wallet's token accounts. CUPA read this on-chain.", steps, counts };
    }
    return {
      tone: "unavailable",
      title: "No open approvals listed",
      meaning: "GoPlus lists no token approval that is still active. Its list may miss some, so this is not proof there are none.",
      steps,
      counts,
    };
  }

  const who = solana ? plural(active.length, "delegate") : plural(active.length, "app");
  const steps = [];
  if (connected) {
    steps.push({ key: "revoke", text: solana ? "Remove any delegate you don't recognise. Press Revoke next to it." : "Revoke any approval you no longer use or don't recognise. Press Revoke next to it." });
  } else {
    steps.push({
      key: "connect",
      text: "This wallet is watch-only. Connect it to revoke from here.",
      href: walletId ? `/wallets/${walletId}` : "/wallets",
      action: "Connect the wallet",
    });
  }
  if (unknown) steps.push(retry);
  return {
    tone: full ? "warning" : "info",
    title: `${who} can move tokens from this wallet`,
    meaning: full
      ? `${solana ? "A delegate" : "An app"} with ${solana ? "the full balance" : "an unlimited approval"} can take all of that token without asking you again. Keep only the ones you trust and still use.`
      : "Each one can move tokens up to its limit without asking you again. Keep only the ones you trust and still use.",
    steps,
    counts,
  };
}
