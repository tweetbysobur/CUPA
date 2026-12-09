// The report is built by code from tool results only. The model never writes into it.
// Three classes stay apart (PRD 8.3): confirmed findings, potential risks, unavailable checks.

const SEV = { critical: 0, high: 1, medium: 2, low: 3, informational: 4 };

export function buildReport({ entities, calls }) {
  const confirmed = [];
  const potential = [];
  const unavailable = [];
  const scores = [];
  const steps = calls.map((c) => ({ seq: c.seq, tool: c.tool, input: c.input, status: c.status, error: c.error }));
  for (const c of calls) {
    if (c.status !== 'completed') {
      unavailable.push({ source: `${c.tool}#${c.seq}`, title: `${c.tool} did not complete.`, reason: c.error ?? c.status });
      continue;
    }
    const r = c.result;
    const ref = `${c.tool}#${c.seq}`;
    if (c.tool === 'wallet_security') {
      for (const n of r?.networks ?? []) {
        if (n.assessment) scores.push({ source: ref, networkId: n.networkId, score: n.assessment.score, category: n.assessment.category, provisional: n.assessment.provisional, scoringVersion: n.assessment.scoringVersion, state: n.assessment.state ?? null, atLeast: n.assessment.atLeast ?? null });
        for (const f of n.findings ?? []) {
          const item = { source: ref, networkId: n.networkId, severity: f.severity, title: f.title, findingId: f.id, uncertaintyNote: f.uncertaintyNote ?? null };
          (f.classification === 'confirmed_finding' ? confirmed : potential).push(item);
        }
        for (const u of n.unavailableChecks ?? []) unavailable.push({ source: ref, networkId: n.networkId, title: u.checkId, reason: u.unavailableReason ?? 'unavailable' });
        if (!n.assessment) unavailable.push({ source: ref, networkId: n.networkId, title: 'No risk assessment exists for this network.', reason: 'no_completed_check' });
      }
    } else if (c.tool === 'token_lookup') {
      for (const k of r?.checks ?? []) {
        const item = { source: ref, networkId: r.networkId, severity: k.severity ?? null, title: k.title ?? k.id, uncertaintyNote: k.uncertaintyNote ?? null };
        if (k.outcome === 'confirmed_finding') confirmed.push(item);
        else if (k.outcome === 'potential_risk') potential.push(item);
        else if (k.outcome === 'unavailable') unavailable.push({ ...item, reason: k.unavailableReason ?? 'unavailable' });
      }
      for (const nc of r?.notCovered ?? []) unavailable.push({ source: ref, networkId: r.networkId, title: nc.id, reason: nc.reason });
    } else if (c.tool === 'lookup_transaction') {
      for (const k of r?.confirmed ?? []) confirmed.push({ source: ref, networkId: r.networkId, severity: k.severity ?? null, title: k.title, uncertaintyNote: k.note ?? null });
      if (r?.status !== 'available') unavailable.push({ source: ref, networkId: r?.networkId, title: 'Transaction lookup', reason: r?.reason ?? 'unavailable' });
    } else if (c.tool === 'check_transaction') {
      // Safe Trade already keeps the classes apart. Copy each into the matching bucket.
      for (const k of r?.confirmed ?? []) confirmed.push({ source: ref, severity: k.severity ?? null, title: k.title, uncertaintyNote: k.note ?? null });
      for (const k of r?.potentialRisks ?? []) potential.push({ source: ref, severity: k.severity ?? null, title: k.title, uncertaintyNote: k.note ?? null });
      for (const k of r?.unavailableChecks ?? []) unavailable.push({ source: ref, title: k.roleLabel ?? k.check, reason: k.reason ?? 'unavailable' });
    }
  }
  const bySev = (a, b) => (SEV[a.severity] ?? 9) - (SEV[b.severity] ?? 9);
  confirmed.sort(bySev);
  potential.sort(bySev);
  return { entities, steps, confirmed, potential, unavailable, scores };
}
