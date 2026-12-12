// One read of everything CUPA holds about the signed-in user: wallets and how they are watched,
// the latest stored score per network, open findings, the latest stored balances, recent observed
// activity, alerts and contract checks they asked for. Read-only. Every query is scoped to the
// user id from the session, never to model input. Nothing here calls a provider, so it is fast.
import { assessmentDto, versionCurrency } from '../security/security.service.js';

const iso = (d) => d?.toISOString() ?? null;
const SEV = { critical: 0, high: 1, medium: 2, low: 3, informational: 4 };
const num = (d) => (d === null || d === undefined ? null : String(d));

// Observed activity carries provider evidence. Only a few plain fields go to the model.
function eventSummary(e) {
  const ev = e.evidence && typeof e.evidence === 'object' ? e.evidence : {};
  const pick = (o) => (o && typeof o === 'object' ? (o.symbol ?? o.address ?? null) : o ?? null);
  return {
    type: e.eventType,
    networkId: e.networkId,
    direction: e.direction,
    txHash: e.txHash,
    occurredAt: iso(e.occurredAt) ?? iso(e.createdAt),
    asset: pick(ev.token) ?? pick(ev.asset) ?? ev.symbol ?? null,
    amount: ev.amount !== undefined ? String(ev.amount) : ev.value !== undefined ? String(ev.value) : null,
    spender: pick(ev.spender),
  };
}

export async function accountOverview(prisma, userId, { now = new Date() } = {}) {
  const wallets = await prisma.wallet.findMany({
    where: { userId, removedAt: null },
    include: {
      connections: { where: { status: 'connected' }, select: { connector: true } },
      walletNetworks: { include: { network: true }, orderBy: [{ createdAt: 'asc' }, { networkId: 'asc' }] },
    },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });
  const wns = wallets.flatMap((w) => w.walletNetworks.map((wn) => ({ wn, w })));
  const wnIds = wns.map((x) => x.wn.id);
  const byWn = new Map(wns.map((x) => [x.wn.id, x]));

  let activeVersion = null;
  try {
    activeVersion = (await prisma.scoringActivation.findFirst({ orderBy: { seq: 'desc' }, select: { scoringVersionId: true } }))?.scoringVersionId ?? null;
  } catch {
    activeVersion = null;
  }

  const [assessments, findings, snapshots, events, alerts, contracts] = wnIds.length
    ? await Promise.all([
        prisma.riskAssessment.findMany({ where: { walletNetworkId: { in: wnIds } }, orderBy: { calculatedAt: 'desc' }, distinct: ['walletNetworkId'] }),
        prisma.securityFinding.findMany({ where: { walletNetworkId: { in: wnIds }, status: 'open' }, orderBy: { lastSeenAt: 'desc' }, take: 200 }),
        prisma.balanceSnapshot.findMany({
          where: { walletNetworkId: { in: wnIds } },
          orderBy: { snapshotDate: 'desc' },
          distinct: ['walletNetworkId'],
          include: { items: { orderBy: { valueUsd: { sort: 'desc', nulls: 'last' } }, take: 8 } },
        }),
        prisma.monitoringEvent.findMany({ where: { walletNetworkId: { in: wnIds } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20 }),
        prisma.notification.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 10 }),
        prisma.contractAnalysis.findMany({ where: { requestedBy: userId }, orderBy: { createdAt: 'desc' }, take: 10 }),
      ])
    : await Promise.all([
        [], [], [], [],
        prisma.notification.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 10 }),
        prisma.contractAnalysis.findMany({ where: { requestedBy: userId }, orderBy: { createdAt: 'desc' }, take: 10 }),
      ]);

  const assessmentByWn = new Map(assessments.map((a) => [a.walletNetworkId, a]));
  const snapshotByWn = new Map(snapshots.map((s) => [s.walletNetworkId, s]));
  const counts = { critical: 0, high: 0, medium: 0, low: 0, informational: 0 };
  const findingsByWn = new Map();
  for (const f of findings) {
    counts[f.severity] = (counts[f.severity] ?? 0) + 1;
    findingsByWn.set(f.walletNetworkId, (findingsByWn.get(f.walletNetworkId) ?? 0) + 1);
  }

  const walletRows = wallets.map((w) => ({
    walletId: w.id,
    label: w.label,
    address: w.address,
    ecosystem: w.ecosystem,
    access: w.accessType,
    connectedWith: w.connections.map((c) => c.connector),
    addedAt: iso(w.createdAt),
    networks: w.walletNetworks.map((wn) => {
      const a = assessmentByWn.get(wn.id);
      const s = snapshotByWn.get(wn.id);
      const ad = a ? assessmentDto(a, activeVersion) : null;
      return {
        networkId: wn.networkId,
        name: wn.network?.name ?? wn.networkId,
        monitoring: wn.monitoringSelected ? wn.monitoringStatus : 'not_selected',
        lastSuccessfulCheckAt: iso(wn.lastSuccessfulCheckAt),
        assessment: ad
          ? { score: ad.score, category: ad.category, state: ad.state, atLeast: ad.atLeast, provisional: ad.provisional, scoringVersion: ad.scoringVersion, calculatedAt: ad.calculatedAt, ...versionCurrency(ad.scoringVersion, activeVersion) }
          : null,
        openFindings: findingsByWn.get(wn.id) ?? 0,
        latestBalance: s
          ? {
              snapshotDate: iso(s.snapshotDate)?.slice(0, 10) ?? null,
              takenAt: iso(s.takenAt),
              valueUsd: num(s.valueUsd),
              completeness: s.completeness,
              assetCount: s.assetCount,
              pricedCount: s.pricedCount,
              topHoldings: s.items.map((i) => ({ symbol: i.symbol, name: i.name, valueUsd: num(i.valueUsd) })),
            }
          : null,
      };
    }),
  }));

  const openFindings = findings
    .sort((a, b) => (SEV[a.severity] ?? 9) - (SEV[b.severity] ?? 9))
    .slice(0, 25)
    .map((f) => {
      const x = byWn.get(f.walletNetworkId);
      const key = String(f.findingKey ?? '').split(':');
      return { findingId: f.id, checkId: key[0] || null, targetRef: key.slice(2).join(':') || null, walletId: x?.w.id ?? null, walletLabel: x?.w.label ?? null, walletAddress: x?.w.address ?? null, networkId: f.networkId, classification: f.classification, severity: f.severity, title: f.title, uncertaintyNote: f.uncertaintyNote, firstSeenAt: iso(f.firstSeenAt), lastSeenAt: iso(f.lastSeenAt) };
    });

  return {
    readAt: now.toISOString(),
    source: 'CUPA records. Balances are the latest stored daily snapshot, not a live read.',
    summary: {
      wallets: wallets.length,
      watchOnly: wallets.filter((w) => w.accessType === 'watch_only').length,
      connected: wallets.filter((w) => w.accessType === 'connected').length,
      openFindings: findings.length,
      openFindingsBySeverity: counts,
      activeScoringVersion: activeVersion,
    },
    wallets: walletRows,
    openFindings,
    recentActivity: events.map((e) => ({ walletAddress: byWn.get(e.walletNetworkId)?.w.address ?? null, ...eventSummary(e) })),
    alerts: alerts.map((n) => ({ kind: n.kind, severity: n.severity, title: n.title, createdAt: iso(n.createdAt), read: Boolean(n.readAt) })),
    contractChecks: contracts.map((c) => ({ networkId: c.networkId, address: c.address, status: c.status, contractName: c.contractName, requestedAt: iso(c.createdAt), completedAt: iso(c.completedAt) })),
  };
}
