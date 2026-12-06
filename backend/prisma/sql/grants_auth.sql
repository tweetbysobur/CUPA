-- Grants for the authentication tables (DATABASE_SCHEMA.md 20.3). Run as cupa_migrate after the
-- authentication migration. Idempotent. Run grants_wallet.sql first: it resets app_user.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE user_password, oauth_identity, user_session, auth_token, rate_limit_bucket FROM PUBLIC, cupa_api, cupa_worker;

-- app_user identity columns. Email is immutable: a change of address is not supported yet.
GRANT UPDATE (name, email_verified_at) ON TABLE app_user TO cupa_api;

GRANT SELECT, INSERT ON TABLE user_password TO cupa_api;
GRANT UPDATE (password_hash, updated_at) ON TABLE user_password TO cupa_api;
GRANT SELECT, INSERT ON TABLE oauth_identity TO cupa_api;
GRANT UPDATE (email, unlinked_at) ON TABLE oauth_identity TO cupa_api;
GRANT SELECT, INSERT ON TABLE user_session TO cupa_api;
GRANT UPDATE (revoked_at, last_seen_at) ON TABLE user_session TO cupa_api;
GRANT SELECT, INSERT ON TABLE auth_token TO cupa_api;
GRANT UPDATE (used_at) ON TABLE auth_token TO cupa_api;
GRANT SELECT, INSERT ON TABLE rate_limit_bucket TO cupa_api;
GRANT UPDATE (count) ON TABLE rate_limit_bucket TO cupa_api;

-- cupa_worker needs none of these. cupa_retention (pruning expired sessions, tokens and buckets)
-- waits for D-10, as for every other table.
