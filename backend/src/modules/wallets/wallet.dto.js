import { toEip55 } from './address.js';

// Public shape of a wallet. Internal columns (user_id, checkpoints, raw
// errors) are never returned.
export function toWalletDto(w) {
  const connection = w.connections?.[0] ?? null;
  return {
    id: w.id,
    ecosystem: w.ecosystem,
    address: w.ecosystem === 'evm' ? toEip55(w.address) : w.address,
    accessType: w.accessType,
    label: w.label,
    connection: connection ? { status: connection.status, connector: connection.connector, connectedAt: connection.connectedAt.toISOString() } : null,
    networks: (w.walletNetworks ?? []).map((wn) => ({
      networkId: wn.networkId,
      name: wn.network?.name ?? null,
      nativeCurrency: wn.network?.nativeCurrency ?? null,
      monitoringSelected: wn.monitoringSelected,
      monitoringEnabled: wn.monitoringEnabled,
      monitoringStatus: wn.monitoringStatus,
      coverage: wn.coverage,
      coverageReason: wn.coverageReason,
      lastSuccessfulCheckAt: wn.lastSuccessfulCheckAt?.toISOString() ?? null,
    })),
    createdAt: w.createdAt.toISOString(),
    removedAt: w.removedAt?.toISOString() ?? null,
  };
}
