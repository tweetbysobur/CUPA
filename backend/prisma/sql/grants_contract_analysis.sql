-- Grants for Slither contract analysis. Run as cupa_migrate after the contract_analysis
-- migration. Idempotent. The API requests and reads. The worker fills in the result.
-- The retention role may delete old rows.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE contract_analysis FROM PUBLIC, cupa_api, cupa_worker, cupa_retention;
GRANT SELECT, INSERT ON TABLE contract_analysis TO cupa_api;
GRANT SELECT ON TABLE contract_analysis TO cupa_worker;
GRANT UPDATE (status, reason, source_match, compiler, contract_name, slither_version, findings, completed_at) ON TABLE contract_analysis TO cupa_worker;
GRANT SELECT, DELETE ON TABLE contract_analysis TO cupa_retention;
