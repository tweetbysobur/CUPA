-- Grants for the Wallet Intelligence tables, exactly as the DATABASE_SCHEMA.md 20.3 matrix states.
-- Run as cupa_migrate after the wallet_intelligence migration. Idempotent.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE app_user, network, wallet, wallet_connection, wallet_network FROM PUBLIC, cupa_api, cupa_worker;

-- cupa_api
GRANT SELECT, INSERT ON TABLE app_user TO cupa_api;
GRANT UPDATE (status, deleted_at, updated_at) ON TABLE app_user TO cupa_api;
GRANT SELECT, INSERT ON TABLE wallet TO cupa_api;
GRANT UPDATE (access_type, label, removed_at, updated_at) ON TABLE wallet TO cupa_api;
GRANT SELECT, INSERT ON TABLE wallet_connection TO cupa_api;
GRANT UPDATE (status, disconnected_at, updated_at) ON TABLE wallet_connection TO cupa_api;
GRANT SELECT ON TABLE network TO cupa_api;
GRANT SELECT, INSERT ON TABLE wallet_network TO cupa_api;
GRANT UPDATE (monitoring_selected, updated_at) ON TABLE wallet_network TO cupa_api;

-- cupa_worker
GRANT SELECT ON TABLE app_user, network, wallet, wallet_connection, wallet_network TO cupa_worker;
GRANT UPDATE (monitoring_status, coverage, coverage_reason, expected_delay_seconds, last_successful_check_at,
              last_attempted_check_at, next_scheduled_check_at, checkpoint, last_error_type, last_error_at,
              last_error_message, status_reason, updated_at)
    ON TABLE wallet_network TO cupa_worker;

-- cupa_retention: SELECT and DELETE are granted only once D-10 defines retention (as for job).
