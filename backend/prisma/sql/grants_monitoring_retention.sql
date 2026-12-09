-- Run as cupa_migrate after the monitoring_event_retention migration. Idempotent.
-- cupa_retention reads and deletes monitoring events. The monitoring_event_retention_guard trigger refuses any
-- delete of a row younger than 90 days. It needs SELECT on job to skip events of a wallet network with an active check.
\set ON_ERROR_STOP on

GRANT SELECT, DELETE ON TABLE monitoring_event TO cupa_retention;
