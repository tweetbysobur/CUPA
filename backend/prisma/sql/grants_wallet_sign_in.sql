-- Grants for wallet sign-in (migration 20261212000000_wallet_sign_in). Run as cupa_migrate after
-- grants_auth.sql. Idempotent.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE wallet_identity, wallet_sign_in_challenge FROM PUBLIC, cupa_api, cupa_worker;

GRANT SELECT, INSERT ON TABLE wallet_identity TO cupa_api;
GRANT UPDATE (unlinked_at) ON TABLE wallet_identity TO cupa_api;
GRANT SELECT, INSERT ON TABLE wallet_sign_in_challenge TO cupa_api;
GRANT UPDATE (used_at) ON TABLE wallet_sign_in_challenge TO cupa_api;

-- cupa_worker needs neither table. It reads app_user only by id.
