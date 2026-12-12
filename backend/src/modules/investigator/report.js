// The report is built by code from tool results only. The model never writes into it.
// Three classes stay apart (PRD 8.3): confirmed findings, potential risks, unavailable checks.

const SEV = { critical: 0, high: 1, medium: 2, low: 3, informational: 4 };

export function buildReport({ entities, calls }) {
  const confirmed = [];
  const potential = [];
  const unavailable = [];
  const scores = [];
  const steps = calls.map((c) => ({ seq: c.seq, tool: c.tool, input: c.input, status: c.status, error: c.error }));
  // The account record can be read twice (before and after missing checks run). Only the latest read counts.
  const lastOverview = calls.filter((c) => c.tool === 'account_overview' && c.status === 'completed').at(-1)?.seq ?? null;
  for (const c of calls) {
    if (c.tool === 'account_overview' && c.status === 'completed' && c.seq !== lastOverview) continue;
    if (c.status !== 'completed') {
      unavailable.push({ source: `${c.tool}#${c.seq}`, title: `${c.tool} did not complete.`, reason: c.error ?? c.status });
      continue;
    }
    const r = c.result;
    const ref = `${c.tool}#${c.seq}`;
    if (c.tool === 'account_overview') {
      for (const w of r?.wallets ?? []) {
        for (const n of w.networks ?? []) {
          if (n.assessment) scores.push({ source: ref, walletAddress: w.address, networkId: n.networkId, score: n.assessment.score, category: n.assessment.category, provisional: n.assessment.provisional, scoringVersion: n.assessment.scoringVersion, calculatedAt: n.assessment.calculatedAt ?? null, activeScoringVersion: n.assessment.activeScoringVersion ?? null, isCurrentVersion: n.assessment.isCurrentVersion ?? null, supersededByActiveVersion: n.assessment.supersededByActiveVersion ?? null, state: n.assessment.state ?? null, atLeast: n.assessment.atLeast ?? null });
          else if (n.monitoring !== 'not_selected') unavailable.push({ source: ref, walletId: w.walletId ?? null, networkId: n.networkId, title: `No risk assessment yet for ${w.label ?? w.address} on ${n.name ?? n.networkId}.`, reason: 'no_completed_check' });
        }
      }
      for (const f of r?.openFindings ?? []) {
        const item = { source: ref, networkId: f.networkId, severity: f.severity, title: f.title, findingId: f.findingId, checkId: f.checkId ?? null, targetRef: f.targetRef ?? null, uncertaintyNote: f.uncertaintyNote ?? null };
        (f.classification === 'confirmed_finding' ? confirmed : potential).push(item);
      }
    } else if (c.tool === 'wallet_security') {
      const walletId = r?.walletId ?? c.input?.walletId ?? null;
      for (const n of r?.networks ?? []) {
        if (n.assessment) scores.push({ source: ref, networkId: n.networkId, score: n.assessment.score, category: n.assessment.category, provisional: n.assessment.provisional, scoringVersion: n.assessment.scoringVersion, calculatedAt: n.assessment.calculatedAt ?? null, activeScoringVersion: n.assessment.activeScoringVersion ?? null, isCurrentVersion: n.assessment.isCurrentVersion ?? null, supersededByActiveVersion: n.assessment.supersededByActiveVersion ?? null, state: n.assessment.state ?? null, atLeast: n.assessment.atLeast ?? null });
        for (const f of n.findings ?? []) {
          const item = { source: ref, networkId: n.networkId, severity: f.severity, title: f.title, findingId: f.id, checkId: f.checkId ?? null, targetRef: f.targetRef ?? null, uncertaintyNote: f.uncertaintyNote ?? null };
          (f.classification === 'confirmed_finding' ? confirmed : potential).push(item);
        }
        for (const u of n.unavailableChecks ?? []) unavailable.push({ source: ref, walletId, networkId: n.networkId, title: u.checkId, reason: u.unavailableReason ?? 'unavailable' });
        if (!n.assessment) unavailable.push({ source: ref, walletId, networkId: n.networkId, title: `No risk assessment yet on ${n.name ?? n.networkId}.`, reason: 'no_completed_check' });
      }
    } else if (c.tool === 'token_lookup') {
      for (const k of r?.checks ?? []) {
        const item = { source: ref, networkId: r.networkId, tokenAddress: r.address ?? c.input?.address ?? null, severity: k.severity ?? null, title: k.title ?? k.id, uncertaintyNote: k.uncertaintyNote ?? null };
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
  // The account read and a wallet read can return the same stored finding or score. Show each once.
  const once = (list, key) => { const seen = new Set(); return list.filter((x) => { const k = key(x); if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; }); };
  const byFinding = (x) => x.findingId ?? null;
  return {
    entities,
    steps,
    confirmed: once(confirmed.sort(bySev), byFinding),
    potential: once(potential.sort(bySev), byFinding),
    // One row per wallet, network and gap. A wallet read and the account read name the same gap.
    unavailable: once(unavailable, (x) => (x.networkId && (x.walletId || x.reason === 'no_completed_check') ? `${x.walletId ?? ''}|${x.networkId}|${x.reason === 'no_completed_check' ? 'none' : x.title}` : null)),
    scores: once(scores, (x) => `${x.networkId}|${x.score}|${x.calculatedAt}|${x.scoringVersion}`),
  };
}

// A guard note for stored scores that an older scoring version produced. Null when every score is current or unknown.
export function staleScoreNote(report) {
  const stale = (report?.scores ?? []).filter((x) => x.supersededByActiveVersion === true);
  if (!stale.length) return null;
  const versions = [...new Set(stale.map((x) => x.scoringVersion))].join(', ');
  return {
    code: 'score_version_superseded',
    text: `Scores for ${stale.map((x) => x.networkId).join(', ')} were calculated under an older scoring version (${versions}) than the one active now (${stale[0].activeScoringVersion}). Run a new security check to refresh them.`,
  };
}
