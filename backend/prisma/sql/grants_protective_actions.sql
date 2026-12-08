-- Grants for Phase 8: ownership proof, approvals and protective actions. Run as
-- cupa_migrate after the protective_actions migration. Idempotent.
-- DATABASE_SCHEMA.md 20.3: the API prepares, presents and records the owner's
-- submission. Only the worker records verification. Nobody updates or deletes events,
-- and no runtime role inserts events directly (they come from the AFTER triggers).
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE wallet_ownership_challenge, approval, protective_action, protective_action_event FROM PUBLIC, cupa_api, cupa_worker;

GRANT SELECT, INSERT ON TABLE wallet_ownership_challenge TO cupa_api;
GRANT UPDATE (used_at) ON TABLE wallet_ownership_challenge TO cupa_api;

-- The API reads approvals freshly before preparing (SECURITY_MODEL.md 9.3) and stores what it read.
GRANT SELECT, INSERT ON TABLE approval TO cupa_api;
GRANT UPDATE (token_symbol, spender_name, amount_raw, is_unlimited, coverage, source, block_ref, retrieved_at, state, updated_at)
    ON TABLE approval TO cupa_api;
GRANT SELECT ON TABLE approval TO cupa_worker;

GRANT SELECT, INSERT ON TABLE protective_action TO cupa_api;
GRANT UPDATE (status, tx_hash, updated_at) ON TABLE protective_action TO cupa_api;
GRANT SELECT ON TABLE protective_action TO cupa_worker;
GRANT UPDATE (status, verified_at, submitted_payload, payload_compared_at, onchain_status, submitted_tx_details, updated_at)
    ON TABLE protective_action TO cupa_worker;

GRANT SELECT ON TABLE protective_action_event TO cupa_api, cupa_worker;
