-- Grants for Threat Detection and Risk Assessment (Phases 5 and 6). Run as
-- cupa_migrate after the security_assessment migration. Idempotent.
-- The API only reads. The worker writes checks, evidence, findings and assessments.
-- No role can update a check, evidence row or assessment (append-only triggers).
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE evidence, check_definition, security_check, security_check_evidence, security_finding,
    scoring_version, scoring_category_range, risk_assessment, risk_assessment_check FROM PUBLIC, cupa_api, cupa_worker;

GRANT SELECT ON TABLE evidence, check_definition, security_check, security_check_evidence, security_finding,
    scoring_version, scoring_category_range, risk_assessment, risk_assessment_check TO cupa_api;

GRANT SELECT ON TABLE check_definition, scoring_version, scoring_category_range TO cupa_worker;
GRANT SELECT, INSERT ON TABLE evidence, security_check, security_check_evidence, risk_assessment, risk_assessment_check TO cupa_worker;
GRANT SELECT, INSERT ON TABLE security_finding TO cupa_worker;
GRANT UPDATE (latest_check_id, classification, severity, title, uncertainty_note, status, last_seen_at, resolved_at,
              resolution_check_id, updated_at)
    ON TABLE security_finding TO cupa_worker;
