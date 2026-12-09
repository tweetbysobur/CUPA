-- Grants for the AI Security Investigator. Run as cupa_migrate after the investigator
-- migration. Idempotent.
-- The API creates a queued investigation and reads. The worker runs it: it updates the
-- investigation and records tool calls. Nobody can delete. Nothing here touches findings,
-- assessments or protective actions.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE investigation, investigation_tool_call FROM PUBLIC, cupa_api, cupa_worker;

GRANT SELECT, INSERT ON TABLE investigation TO cupa_api;
GRANT SELECT ON TABLE investigation_tool_call TO cupa_api;

GRANT SELECT ON TABLE investigation TO cupa_worker;
GRANT UPDATE (status, entities, model_provider, model_name, report, explanation, guard_notes, failure_reason, started_at, completed_at) ON TABLE investigation TO cupa_worker;
GRANT SELECT, INSERT ON TABLE investigation_tool_call TO cupa_worker;
