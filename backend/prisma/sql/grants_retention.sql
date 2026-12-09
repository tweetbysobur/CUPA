-- Grants for the retention role (D-10 pending). Run as cupa_migrate after the investigator
-- migration. Idempotent.
-- cupa_retention may read and delete only operational and expired records. It gets nothing on
-- findings, evidence, assessments, monitoring events, wallets, protective actions or their events:
-- those wait for D-10 to define what may be deleted.
\set ON_ERROR_STOP on

GRANT SELECT, DELETE ON TABLE rate_limit_bucket, job, user_session, auth_token, notification, investigation, investigation_tool_call TO cupa_retention;
