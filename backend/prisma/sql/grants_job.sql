-- Grants for the job table only, exactly as the section 20.3 matrix states.
-- Run as cupa_migrate after the job queue migration.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE job FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE job TO cupa_api;
GRANT SELECT, INSERT ON TABLE job TO cupa_worker;
GRANT UPDATE (status, attempts, available_at, locked_by, locked_at, lock_expires_at, last_error, completed_at, updated_at)
    ON TABLE job TO cupa_worker;
-- cupa_retention: SELECT and DELETE are granted only once D-10 defines job retention.
