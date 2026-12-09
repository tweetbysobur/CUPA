-- Grants for the account audit log. Run as cupa_migrate after the audit_log migration. Idempotent.
-- The API and the worker append and read. Nobody updates. The retention role deletes, and the
-- audit_log_guard trigger refuses any delete of a row younger than one year.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE audit_log FROM PUBLIC, cupa_api, cupa_worker, cupa_retention;
GRANT SELECT, INSERT ON TABLE audit_log TO cupa_api, cupa_worker;
GRANT SELECT, DELETE ON TABLE audit_log TO cupa_retention;
