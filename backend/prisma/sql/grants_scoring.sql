-- Grants for the scoring configuration history (D-19). Run as cupa_migrate after the scoring_v2_configuration migration. Idempotent.
-- Every application role can read which version is active. Nobody but the owner role inserts, and nobody updates or deletes
-- (the append-only triggers refuse it even for the owner). Users cannot reach these tables.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE scoring_activation FROM PUBLIC, cupa_api, cupa_worker, cupa_retention;
GRANT SELECT ON TABLE scoring_activation TO cupa_api, cupa_worker;
