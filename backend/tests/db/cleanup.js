// Rows that reference wallet_network (Phase 5 onward), children first.
// Each DB test calls this before it clears wallets, so a RESTRICT key never blocks cleanup.
export const DEPENDENT_TABLES = [
  'balance_snapshot_item', 'balance_snapshot',
  'investigation_tool_call', 'investigation',
  'protective_action_event', 'protective_action', 'approval', 'wallet_ownership_challenge',
  'notification_delivery', 'telegram_link_code', 'telegram_link',
  'notification', 'notification_preference',
  'risk_assessment_check', 'risk_assessment', 'security_finding', 'security_check_evidence', 'security_check', 'evidence',
];

export async function clearDependents(owner) {
  for (const t of DEPENDENT_TABLES) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
}
