-- Grants for Continuous Monitoring. Run as cupa_migrate after the
-- continuous_monitoring migration and grants_wallet.sql. Idempotent.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE monitoring_run, monitoring_event FROM PUBLIC, cupa_api, cupa_worker;

-- cupa_api: reads monitoring history and sets the user's on/off choice.
GRANT SELECT ON TABLE monitoring_run, monitoring_event TO cupa_api;
GRANT UPDATE (monitoring_enabled, monitoring_selected, updated_at) ON TABLE wallet_network TO cupa_api;

-- cupa_worker: writes runs and events, and owns monitoring state.
GRANT SELECT, INSERT ON TABLE monitoring_run, monitoring_event TO cupa_worker;
GRANT UPDATE (monitoring_status, coverage, coverage_reason, expected_delay_seconds, last_successful_check_at,
              last_attempted_check_at, next_scheduled_check_at, checkpoint, last_error_type, last_error_at,
              last_error_message, status_reason, consecutive_failures, updated_at)
    ON TABLE wallet_network TO cupa_worker;
