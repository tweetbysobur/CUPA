-- Grants for portfolio balance snapshots. Run as cupa_migrate after the balance_snapshots
-- migration. Idempotent. The worker writes snapshots and never changes or deletes them.
-- The API reads. The retention role prunes.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE balance_snapshot, balance_snapshot_item FROM PUBLIC, cupa_api, cupa_worker, cupa_retention;
GRANT SELECT ON TABLE balance_snapshot, balance_snapshot_item TO cupa_api;
GRANT SELECT, INSERT ON TABLE balance_snapshot, balance_snapshot_item TO cupa_worker;
GRANT SELECT, DELETE ON TABLE balance_snapshot, balance_snapshot_item TO cupa_retention;
