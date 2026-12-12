// Rows that reference wallet_network (Phase 5 onward), children first.
// Each DB test calls this before it clears wallets, so a RESTRICT key never blocks cleanup.
export const DEPENDENT_TABLES = [
  'balance_snapshot_item', 'balance_snapshot',
  'investigation_tool_call', 'investigation',
  'protective_action_event', 'protective_action', 'approval', 'wallet_ownership_challenge',
  'notification_delivery', 'telegram_link_code', 'telegram_link',
  'notification', 'notification_preference',
  'risk_assessment_check', 'risk_assessment', 'security_finding', 'security_check_evidence', 'security_check', 'evidence',
  'wallet_sign_in_challenge', 'wallet_identity',
];

export async function clearDependents(owner) {
  for (const t of DEPENDENT_TABLES) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearAuditLog(owner);
}

// The audit log refuses deletes from every role but retention, and only after a year. Tests clear it as the table
// owner by switching the guard off inside one transaction.
export async function clearAuditLog(owner) {
  await owner.$transaction([
    owner.$executeRawUnsafe('ALTER TABLE audit_log DISABLE TRIGGER audit_log_row_guard'),
    owner.$executeRawUnsafe('DELETE FROM audit_log'),
    owner.$executeRawUnsafe('ALTER TABLE audit_log ENABLE TRIGGER audit_log_row_guard'),
  ]);
}
