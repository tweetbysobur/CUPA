-- Wallet Intelligence entities (DATABASE_SCHEMA.md 5.1, 5.3, 5.4, 6.1, 6.2; register rows 1, 2, 27).
-- Hand-written. Applied by the cupa_migrate role with `prisma migrate deploy`.
-- Grants are applied separately by prisma/sql/grants_wallet.sql.
--
-- Not included, because each depends on an open decision:
--   * app_user identity columns and user_session (D-9).
--   * monitoring_status value `not_started` (proposed, unapproved, DATABASE_SCHEMA.md 22).
--     Until it is approved, a new wallet_network starts as `unsupported` while no network
--     has a monitoring method (status assignment rule 1, section 6.2).
-- Reversible: drop the objects below in reverse order. No data exists before this migration.

CREATE TYPE ecosystem AS ENUM ('evm', 'solana');
CREATE TYPE user_status AS ENUM ('active', 'disabled', 'deletion_pending');
CREATE TYPE wallet_access_type AS ENUM ('connected', 'watch_only');
CREATE TYPE wallet_connection_status AS ENUM ('connected', 'disconnected');
CREATE TYPE network_support_status AS ENUM ('planned', 'limited', 'supported');
CREATE TYPE monitoring_status AS ENUM ('active', 'delayed', 'degraded', 'paused', 'unsupported', 'unavailable');
CREATE TYPE coverage_status AS ENUM ('complete', 'partial', 'unavailable');

-- 5.1 app_user. Identity fields pending D-9.
CREATE TABLE app_user (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    status      user_status NOT NULL DEFAULT 'active',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);

-- 6.1 network
CREATE TABLE network (
    id              text                   PRIMARY KEY,
    ecosystem       ecosystem              NOT NULL,
    chain_id        bigint,
    name            text                   NOT NULL,
    native_currency text                   NOT NULL,
    support_status  network_support_status NOT NULL DEFAULT 'planned',
    created_at      timestamptz            NOT NULL DEFAULT now(),
    updated_at      timestamptz            NOT NULL DEFAULT now(),
    CONSTRAINT network_id_ecosystem_key UNIQUE (id, ecosystem),
    CONSTRAINT network_chain_id_matches_ecosystem CHECK (
        (ecosystem = 'evm' AND chain_id IS NOT NULL AND chain_id > 0) OR (ecosystem <> 'evm' AND chain_id IS NULL)
    ),
    CONSTRAINT network_id_slug CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
CREATE UNIQUE INDEX network_chain_id_key ON network (chain_id) WHERE chain_id IS NOT NULL;

-- 5.3 wallet
CREATE TABLE wallet (
    id          uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid               NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    ecosystem   ecosystem          NOT NULL,
    address     text               NOT NULL,
    access_type wallet_access_type NOT NULL,
    label       text,
    created_at  timestamptz        NOT NULL DEFAULT now(),
    updated_at  timestamptz        NOT NULL DEFAULT now(),
    removed_at  timestamptz,
    CONSTRAINT wallet_id_ecosystem_key UNIQUE (id, ecosystem),
    -- Normalised forms (section 17): EVM lowercase hex; Solana base58, 32 to 44 characters.
    CONSTRAINT wallet_address_format CHECK (
        (ecosystem = 'evm' AND address ~ '^0x[0-9a-f]{40}$')
        OR (ecosystem = 'solana' AND address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$')
    ),
    CONSTRAINT wallet_label_length CHECK (label IS NULL OR char_length(label) BETWEEN 1 AND 64)
);
CREATE UNIQUE INDEX wallet_user_address_active_key ON wallet (user_id, ecosystem, address) WHERE removed_at IS NULL;
CREATE INDEX wallet_user_id_idx ON wallet (user_id);

CREATE FUNCTION wallet_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.ecosystem IS DISTINCT FROM OLD.ecosystem OR NEW.address IS DISTINCT FROM OLD.address THEN
        RAISE EXCEPTION 'wallet id, user_id, ecosystem and address are immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER wallet_immutable BEFORE UPDATE ON wallet FOR EACH ROW EXECUTE FUNCTION wallet_immutable();

-- 5.4 wallet_connection
CREATE TABLE wallet_connection (
    id              uuid                     PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id       uuid                     NOT NULL REFERENCES wallet (id) ON DELETE RESTRICT,
    connector       text                     NOT NULL,
    status          wallet_connection_status NOT NULL DEFAULT 'connected',
    connected_at    timestamptz              NOT NULL DEFAULT now(),
    disconnected_at timestamptz,
    updated_at      timestamptz              NOT NULL DEFAULT now(),
    CONSTRAINT wallet_connection_disconnected_at CHECK (
        (status = 'connected' AND disconnected_at IS NULL) OR (status = 'disconnected' AND disconnected_at IS NOT NULL)
    )
);
CREATE UNIQUE INDEX wallet_connection_one_connected ON wallet_connection (wallet_id) WHERE status = 'connected';

-- 6.2 wallet_network
CREATE TABLE wallet_network (
    id                       uuid              PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id                uuid              NOT NULL,
    network_id               text              NOT NULL,
    ecosystem                ecosystem         NOT NULL,
    monitoring_selected      boolean           NOT NULL,
    monitoring_status        monitoring_status NOT NULL,
    coverage                 coverage_status   NOT NULL,
    coverage_reason          text,
    expected_delay_seconds   integer,
    last_successful_check_at timestamptz,
    last_attempted_check_at  timestamptz,
    next_scheduled_check_at  timestamptz,
    checkpoint               jsonb,
    last_error_type          text,
    last_error_at            timestamptz,
    last_error_message       text,
    status_reason            text,
    created_at               timestamptz       NOT NULL DEFAULT now(),
    updated_at               timestamptz       NOT NULL DEFAULT now(),
    CONSTRAINT wallet_network_wallet_fkey FOREIGN KEY (wallet_id, ecosystem) REFERENCES wallet (id, ecosystem) ON DELETE RESTRICT,
    CONSTRAINT wallet_network_network_fkey FOREIGN KEY (network_id, ecosystem) REFERENCES network (id, ecosystem) ON DELETE RESTRICT,
    CONSTRAINT wallet_network_wallet_network_key UNIQUE (wallet_id, network_id),
    CONSTRAINT wallet_network_id_network_key UNIQUE (id, network_id),
    CONSTRAINT wallet_network_id_network_ecosystem_key UNIQUE (id, network_id, ecosystem),
    CONSTRAINT wallet_network_active_needs_success CHECK (monitoring_status <> 'active' OR last_successful_check_at IS NOT NULL),
    CONSTRAINT wallet_network_expected_delay CHECK (expected_delay_seconds IS NULL OR expected_delay_seconds >= 0),
    CONSTRAINT wallet_network_checkpoint_object CHECK (checkpoint IS NULL OR jsonb_typeof(checkpoint) = 'object')
);
CREATE INDEX wallet_network_network_id_idx ON wallet_network (network_id);
CREATE INDEX wallet_network_schedule_idx ON wallet_network (next_scheduled_check_at)
    WHERE monitoring_selected AND monitoring_status IN ('active', 'delayed', 'degraded', 'unavailable');

CREATE FUNCTION wallet_network_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.wallet_id IS DISTINCT FROM OLD.wallet_id
       OR NEW.network_id IS DISTINCT FROM OLD.network_id OR NEW.ecosystem IS DISTINCT FROM OLD.ecosystem THEN
        RAISE EXCEPTION 'wallet_network id, wallet_id, network_id and ecosystem are immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER wallet_network_immutable BEFORE UPDATE ON wallet_network FOR EACH ROW EXECUTE FUNCTION wallet_network_immutable();

REVOKE ALL ON TABLE app_user, network, wallet, wallet_connection, wallet_network FROM PUBLIC;
REVOKE ALL ON FUNCTION wallet_immutable(), wallet_network_immutable() FROM PUBLIC;

-- Initial networks (PRD 6). All start `planned`: no read or security capability is tested yet,
-- and none may be marked supported until it is (PRD 6, API_INTEGRATION.md 7.1).
INSERT INTO network (id, ecosystem, chain_id, name, native_currency) VALUES
    ('ethereum',       'evm',    1,     'Ethereum',        'ETH'),
    ('base',           'evm',    8453,  'Base',            'ETH'),
    ('bnb-smart-chain','evm',    56,    'BNB Smart Chain', 'BNB'),
    ('arbitrum',       'evm',    42161, 'Arbitrum One',    'ETH'),
    ('polygon',        'evm',    137,   'Polygon PoS',     'POL'),
    ('solana-mainnet', 'solana', NULL,  'Solana Mainnet',  'SOL');
