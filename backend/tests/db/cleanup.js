// Rows that reference wallet_network (Phase 5 onward), children first.
// Each DB test calls this before it clears wallets, so a RESTRICT key never blocks cleanup.
export const DEPENDENT_TABLES = [
  'notification', 'notification_preference',
  'risk_assessment_check', 'risk_assessment', 'security_finding', 'security_check_evidence', 'security_check', 'evidence',
];

export async function clearDependents(owner) {
  for (const t of DEPENDENT_TABLES) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
}
