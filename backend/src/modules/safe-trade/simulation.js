// Turns a simulation retrieval result into what Safe Trade shows. A simulation is provider
// evidence about one moment. It is never a guarantee and never a reason to call something safe.
// A failed or unavailable simulation stays unavailable. A reverted one is a potential risk.

export function simulationSection(result) {
  if (!result || result.status === 'unavailable') {
    return {
      simulation: null,
      unavailable: { role: 'simulation', roleLabel: 'Transaction simulation', address: null, check: 'simulation', reason: result?.reason ?? 'not_available' },
      potential: [],
    };
  }
  const d = result.data;
  const simulation = {
    status: 'available',
    providerId: result.providerId,
    retrievedAt: result.retrievedAt,
    ecosystem: d.ecosystem,
    success: d.success,
    error: d.error,
    changes: d.changes,
    droppedChanges: d.droppedChanges ?? 0,
    changesUnavailable: d.changesUnavailable === true,
    logs: d.logs,
    unitsConsumed: d.unitsConsumed,
    slot: d.slot,
    note: `A simulation shows what the provider computed at one moment. Chain state can change before you sign. It is not a guarantee.${d.changesUnavailable ? ' The provider could not list the asset changes, so only success or failure is known.' : ''}`,
  };
  const potential = [];
  if (!d.success) {
    potential.push({
      classification: 'potential_risk',
      role: 'simulation',
      roleLabel: 'Transaction simulation',
      address: null,
      severity: 'medium',
      title: 'The simulation of this transaction failed',
      note: d.error ? `The provider reported: ${d.error}. The transaction may fail if you sign it now.` : 'The transaction may fail if you sign it now.',
      providerId: result.providerId,
      retrievedAt: result.retrievedAt,
    });
  }
  return { simulation, unavailable: null, potential };
}
