// Display rules for the AI Security Investigator. Plain functions, so they can be tested with node --test.

export const STATUS_LABEL = { queued: "Queued", running: "Running", completed: "Completed", failed: "Failed" };
export const STATUS_TONE = { queued: "info", running: "info", completed: "unavailable", failed: "danger" };
export const TOOL_LABEL = {
  account_overview: "Account record",
  list_my_wallets: "List my wallets",
  wallet_security: "Wallet security assessment",
  wallet_portfolio: "Wallet portfolio",
  wallet_approvals: "Token approvals",
  token_lookup: "Token and contract lookup",
  finding_detail: "Finding detail",
  lookup_transaction: "Transaction lookup",
  check_transaction: "Transaction check",
};

// What CUPA is doing right now, from the last tool call. Shown while an answer is being written.
const DOING = {
  account_overview: "Reading your account",
  list_my_wallets: "Reading your wallets",
  wallet_security: "Checking wallet security",
  wallet_portfolio: "Reading balances",
  wallet_approvals: "Reading token approvals",
  token_lookup: "Checking the token or contract",
  finding_detail: "Reading a finding",
  lookup_transaction: "Looking up the transaction",
  check_transaction: "Checking the transaction",
};
export function progressText(inv) {
  if (!inv || inv.status === "queued") return "Starting";
  const last = inv.toolCalls?.[inv.toolCalls.length - 1];
  if (!last) return "Starting";
  if (inv.toolCalls.length > 1 || last.tool !== "account_overview") return DOING[last.tool] ?? "Checking";
  return "Writing the answer";
}

// The written answer as blocks: paragraphs and "- " or "1. " lists. **bold** is kept as marked runs.
export function answerBlocks(text) {
  if (!text) return [];
  const blocks = [];
  for (const raw of String(text).split("\n")) {
    const line = raw.trim();
    if (!line) {
      blocks.push({ type: "gap" });
      continue;
    }
    const bullet = line.match(/^(?:[-*•])\s+(.*)$/);
    const number = line.match(/^(\d+)[.)]\s+(.*)$/);
    const kind = bullet ? "ul" : number ? "ol" : null;
    if (kind) {
      const item = runs(bullet ? bullet[1] : number[2]);
      const prev = blocks[blocks.length - 1];
      if (prev?.type === kind) prev.items.push(item);
      else blocks.push({ type: kind, items: [item] });
    } else {
      const prev = blocks[blocks.length - 1];
      if (prev?.type === "p") prev.lines.push(runs(line));
      else blocks.push({ type: "p", lines: [runs(line)] });
    }
  }
  return blocks.filter((b) => b.type !== "gap");
}
function runs(line) {
  return line.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((t) => (t.startsWith("**") && t.endsWith("**") && t.length > 4 ? { bold: true, text: t.slice(2, -2) } : { text: t }));
}

// History rows grouped into conversations: one row per latest question, titled by the first.
export function conversations(items) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const parents = new Set(items.map((i) => i.parentInvestigationId).filter(Boolean));
  const out = [];
  for (const leaf of items) {
    if (parents.has(leaf.id)) continue;
    let root = leaf;
    let count = 1;
    while (root.parentInvestigationId && byId.has(root.parentInvestigationId)) {
      root = byId.get(root.parentInvestigationId);
      count += 1;
    }
    out.push({ id: leaf.id, title: root.question, count, status: leaf.status, at: leaf.createdAt });
  }
  return out;
}
export const TOOL_STATUS_LABEL = { completed: "Completed", unavailable: "Unavailable", rejected: "Rejected", failed: "Failed" };
export const TOOL_STATUS_TONE = { completed: "success", unavailable: "unavailable", rejected: "warning", failed: "danger" };

export const isActive = (inv) => inv?.status === "queued" || inv?.status === "running";

// The three classes stay apart. "None found" never reads as "safe".
export function classSummary(report) {
  if (!report) return null;
  const c = report.confirmed.length;
  const p = report.potential.length;
  const u = report.unavailable.length;
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return {
    confirmed: plural(c, "confirmed finding"),
    potential: plural(p, "potential risk"),
    unavailable: plural(u, "unavailable check"),
    note: u > 0 ? "Some checks were unavailable, so this is not a statement that the subject is safe." : c + p === 0 ? "Nothing was found in the data that was read. That is not a guarantee." : null,
  };
}

// Who wrote what. Evidence comes from tools. The explanation comes from a model.
export function explanationLabel(inv) {
  if (inv.explanation) return `Written by ${inv.modelName ?? "the configured model"}. It explains the evidence below and is not a source of facts.`;
  return "No written explanation. This is the deterministic evidence CUPA collected.";
}

export function failureText(inv) {
  return inv.failureReason ?? "The investigation did not finish.";
}

