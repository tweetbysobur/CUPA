-- Authentication and accounts (D-9 and D-17, resolved 6 December 2026; DATABASE_SCHEMA.md 5.1, 5.2, 5.5 to 5.8).
-- Hand-written. Applied by the cupa_migrate role with `prisma migrate deploy`.
-- Grants are applied separately by prisma/sql/grants_auth.sql.
--
-- app_user gains NOT NULL columns. This is safe only because no environment holds
-- app_user rows yet (the wallet_intelligence migration has not been applied to any
-- shared database). Reversible: drop the new tables, then the new app_user columns.

CREATE TYPE auth_token_purpose AS ENUM ('email_verification', 'password_reset');

-- 5.1 app_user identity fields. Email is stored lowercase and trimmed.
ALTER TABLE app_user
    ADD COLUMN email             text NOT NULL,
    ADD COLUMN name              text NOT NULL,
    ADD COLUMN email_verified_at timestamptz,
    ADD CONSTRAINT app_user_email_format CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND char_length(email) <= 254),
    ADD CONSTRAINT app_user_name_length CHECK (char_length(name) BETWEEN 1 AND 100);
CREATE UNIQUE INDEX app_user_email_key ON app_user (email);

-- 5.5 user_password. Argon2id PHC string only; never plaintext. Separate table so no
-- query that reads app_user can return a hash by accident.
CREATE TABLE user_password (
    user_id       uuid        PRIMARY KEY REFERENCES app_user (id) ON DELETE RESTRICT,
    password_hash text        NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT user_password_argon2id CHECK (password_hash LIKE '$argon2id$%')
);

-- 5.6 oauth_identity. One Google identity belongs to at most one account, and an
-- account has at most one linked Google identity. Unlinking is soft (unlinked_at).
CREATE TABLE oauth_identity (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    provider    text        NOT NULL,
    subject     text        NOT NULL,
    email       text        NOT NULL,
    linked_at   timestamptz NOT NULL DEFAULT now(),
    unlinked_at timestamptz,
    CONSTRAINT oauth_identity_provider CHECK (provider IN ('google')),
    CONSTRAINT oauth_identity_subject_length CHECK (char_length(subject) BETWEEN 1 AND 255)
);
CREATE UNIQUE INDEX oauth_identity_subject_active_key ON oauth_identity (provider, subject) WHERE unlinked_at IS NULL;
CREATE UNIQUE INDEX oauth_identity_user_active_key ON oauth_identity (user_id, provider) WHERE unlinked_at IS NULL;

CREATE FUNCTION oauth_identity_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.provider IS DISTINCT FROM OLD.provider OR NEW.subject IS DISTINCT FROM OLD.subject THEN
        RAISE EXCEPTION 'oauth_identity id, user_id, provider and subject are immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER oauth_identity_immutable BEFORE UPDATE ON oauth_identity FOR EACH ROW EXECUTE FUNCTION oauth_identity_immutable();

-- 5.2 user_session. Only the SHA-256 of the session token is stored.
CREATE TABLE user_session (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid        NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    token_hash   text        NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT user_session_token_hash_key UNIQUE (token_hash),
    CONSTRAINT user_session_token_hash_format CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT user_session_expiry CHECK (expires_at > created_at)
);
CREATE INDEX user_session_user_id_idx ON user_session (user_id) WHERE revoked_at IS NULL;

-- 5.7 auth_token. Single-use email verification and password reset tokens. Hash only.
CREATE TABLE auth_token (
    id         uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid               NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    purpose    auth_token_purpose NOT NULL,
    token_hash text               NOT NULL,
    created_at timestamptz        NOT NULL DEFAULT now(),
    expires_at timestamptz        NOT NULL,
    used_at    timestamptz,
    CONSTRAINT auth_token_token_hash_key UNIQUE (token_hash),
    CONSTRAINT auth_token_token_hash_format CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT auth_token_expiry CHECK (expires_at > created_at)
);
CREATE INDEX auth_token_user_purpose_idx ON auth_token (user_id, purpose) WHERE used_at IS NULL;

-- 5.8 rate_limit_bucket. Fixed-window counters shared by every API instance
-- (serverless instances cannot share memory). Keys are SHA-256 hashes, never raw emails or IPs.
CREATE TABLE rate_limit_bucket (
    key          text        NOT NULL,
    window_start timestamptz NOT NULL,
    count        integer     NOT NULL DEFAULT 1,
    PRIMARY KEY (key, window_start),
    CONSTRAINT rate_limit_bucket_key_format CHECK (key ~ '^[a-z_]+:[0-9a-f]{64}$'),
    CONSTRAINT rate_limit_bucket_count CHECK (count >= 1)
);

REVOKE ALL ON TABLE user_password, oauth_identity, user_session, auth_token, rate_limit_bucket FROM PUBLIC;
REVOKE ALL ON FUNCTION oauth_identity_immutable() FROM PUBLIC;
