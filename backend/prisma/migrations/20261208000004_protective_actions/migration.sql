-- Phase 8: wallet ownership proof, approvals and protective actions
-- (DATABASE_SCHEMA.md 5.4, 10.4, 11; SECURITY_MODEL.md 9; PRD PO-3, PO-4).
--
-- Requires: roles.sql has run, including GRANT cupa_event_writer TO cupa_migrate,
-- so the two event functions can be owned by cupa_event_writer (section 20.2).
--
-- Deviation from DATABASE_SCHEMA.md 10.4: `approval` stores the token contract
-- address instead of `asset_id`, because the asset table (10.1) is not built.
-- The approval, its wallet and its token are still on one network: the token
-- address is checked against the network's ecosystem and the scope columns are
-- immutable.
--
-- `expires_at` exists but nothing sets it: expiry is unresolved (section 22).
-- No column stores a signature, private key, seed phrase or raw signed transaction.

-- 5.4 Ownership proof for a connected wallet. The owner signs a one-time message
-- in their own wallet (personal_sign). The message never authorises a transaction.
CREATE TABLE wallet_ownership_challenge (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    wallet_id   uuid NOT NULL REFERENCES wallet (id) ON DELETE RESTRICT,
    address     text NOT NULL,
    message     text NOT NULL,
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT wallet_ownership_challenge_address CHECK (address ~ '^0x[0-9a-f]{40}$'),
    CONSTRAINT wallet_ownership_challenge_message_length CHECK (char_length(message) BETWEEN 1 AND 1000),
    CONSTRAINT wallet_ownership_challenge_expiry CHECK (expires_at > created_at)
);
CREATE INDEX wallet_ownership_challenge_wallet_idx ON wallet_ownership_challenge (wallet_id, created_at DESC);

-- The challenge must name the wallet's own address and owner. Only used_at can change, once.
CREATE FUNCTION wallet_ownership_challenge_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(NEW) - 'used_at') <> (to_jsonb(OLD) - 'used_at') OR OLD.used_at IS NOT NULL THEN
            RAISE EXCEPTION 'a challenge can only be used once and is otherwise immutable' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM wallet w
        WHERE w.id = NEW.wallet_id AND w.user_id = NEW.user_id AND w.address = NEW.address
          AND w.ecosystem = 'evm' AND w.removed_at IS NULL
    ) THEN
        RAISE EXCEPTION 'a challenge must name the owner''s own active EVM wallet' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER wallet_ownership_challenge_guard BEFORE INSERT OR UPDATE ON wallet_ownership_challenge
    FOR EACH ROW EXECUTE FUNCTION wallet_ownership_challenge_guard();

-- 10.4 approval
CREATE TYPE approval_kind AS ENUM ('allowance', 'delegate', 'authority');
CREATE TYPE approval_state AS ENUM ('active', 'revoked', 'unknown');

CREATE TABLE approval (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_network_id  uuid NOT NULL,
    network_id         text NOT NULL,
    ecosystem          ecosystem NOT NULL,
    token_address      text NOT NULL,
    token_symbol       text,
    spender            text NOT NULL,
    spender_name       text,
    kind               approval_kind NOT NULL,
    amount_raw         numeric(78,0),
    is_unlimited       boolean NOT NULL DEFAULT false,
    coverage           coverage_status NOT NULL,
    source             text NOT NULL,
    -- Block the allowance was read at, when it was read on-chain.
    block_ref          text,
    retrieved_at       timestamptz NOT NULL,
    state              approval_state NOT NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT approval_wallet_network_fkey FOREIGN KEY (wallet_network_id, network_id, ecosystem)
        REFERENCES wallet_network (id, network_id, ecosystem) ON DELETE RESTRICT,
    CONSTRAINT approval_identity UNIQUE (wallet_network_id, token_address, spender, kind),
    CONSTRAINT approval_id_wallet_network_key UNIQUE (id, wallet_network_id),
    CONSTRAINT approval_kind_matches_ecosystem CHECK (
        (kind = 'allowance' AND ecosystem = 'evm') OR (kind IN ('delegate', 'authority') AND ecosystem = 'solana')
    ),
    CONSTRAINT approval_evm_addresses CHECK (
        ecosystem <> 'evm' OR (token_address ~ '^0x[0-9a-f]{40}$' AND spender ~ '^0x[0-9a-f]{40}$')
    ),
    CONSTRAINT approval_amount_non_negative CHECK (amount_raw IS NULL OR amount_raw >= 0),
    -- Active means a positive amount was read; revoked means zero was read. Otherwise unknown.
    CONSTRAINT approval_state_matches_amount CHECK (
        (state = 'active' AND amount_raw > 0) OR (state = 'revoked' AND amount_raw = 0) OR state = 'unknown'
    )
);

CREATE FUNCTION approval_immutable() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.wallet_network_id IS DISTINCT FROM OLD.wallet_network_id
       OR NEW.network_id IS DISTINCT FROM OLD.network_id OR NEW.ecosystem IS DISTINCT FROM OLD.ecosystem
       OR NEW.token_address IS DISTINCT FROM OLD.token_address OR NEW.spender IS DISTINCT FROM OLD.spender
       OR NEW.kind IS DISTINCT FROM OLD.kind THEN
        RAISE EXCEPTION 'approval scope columns are immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER approval_immutable BEFORE UPDATE ON approval FOR EACH ROW EXECUTE FUNCTION approval_immutable();

-- 11.1 protective_action
CREATE TYPE protective_action_type AS ENUM ('evm_approval_revocation');
CREATE TYPE protective_action_status AS ENUM (
    'prepared', 'presented', 'submitted_by_owner', 'verification_pending',
    'verified_successful', 'verified_failed', 'unverified', 'rejected', 'cancelled', 'expired'
);
CREATE TYPE protective_action_onchain_status AS ENUM ('succeeded', 'reverted');
CREATE TYPE protective_action_actor AS ENUM ('user', 'system');

CREATE TABLE protective_action (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_network_id       uuid NOT NULL,
    approval_id             uuid NOT NULL,
    action_type             protective_action_type NOT NULL,
    status                  protective_action_status NOT NULL,
    payload                 jsonb NOT NULL,
    payload_hash            text NOT NULL,
    preview                 jsonb NOT NULL,
    idempotency_key         text NOT NULL UNIQUE,
    prepared_at             timestamptz NOT NULL DEFAULT now(),
    expires_at              timestamptz,
    tx_hash                 text,
    status_changed_at       timestamptz NOT NULL DEFAULT now(),
    verified_at             timestamptz,
    prepared_intent         text NOT NULL,
    prepared_intent_hash    text,
    submitted_payload       text,
    submitted_payload_hash  text,
    payload_compared_at     timestamptz,
    payload_mismatch        boolean,
    onchain_status          protective_action_onchain_status,
    submitted_tx_details    jsonb,
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT protective_action_approval_fkey FOREIGN KEY (approval_id, wallet_network_id)
        REFERENCES approval (id, wallet_network_id) ON DELETE RESTRICT,
    CONSTRAINT protective_action_payload_object CHECK (jsonb_typeof(payload) = 'object' AND jsonb_typeof(preview) = 'object'),
    CONSTRAINT protective_action_payload_hash_format CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT protective_action_idempotency_key_format CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
    CONSTRAINT protective_action_tx_hash_format CHECK (tx_hash IS NULL OR tx_hash ~ '^0x[0-9a-f]{64}$'),
    CONSTRAINT protective_action_prepared_intent_canonical CHECK (prepared_intent ~
        '^\{"chainId":"[1-9][0-9]*","data":"0x([0-9a-f]{2})*","from":"0x[0-9a-f]{40}","to":"0x[0-9a-f]{40}","value":"(0|[1-9][0-9]*)"\}$'),
    CONSTRAINT protective_action_submitted_payload_canonical CHECK (submitted_payload IS NULL OR submitted_payload ~
        '^\{"chainId":"[1-9][0-9]*","data":"0x([0-9a-f]{2})*","from":"0x[0-9a-f]{40}","to":"0x[0-9a-f]{40}","value":"(0|[1-9][0-9]*)"\}$'),
    CONSTRAINT protective_action_tx_hash_after_submit CHECK (
        (status IN ('submitted_by_owner', 'verification_pending', 'verified_successful', 'verified_failed', 'unverified') AND tx_hash IS NOT NULL)
        OR (status IN ('prepared', 'presented', 'rejected', 'cancelled', 'expired') AND tx_hash IS NULL)
    ),
    CONSTRAINT protective_action_verified_at CHECK (
        status NOT IN ('verified_successful', 'verified_failed', 'unverified') OR verified_at IS NOT NULL
    ),
    CONSTRAINT protective_action_comparison_pair CHECK ((submitted_payload IS NULL) = (payload_compared_at IS NULL)),
    CONSTRAINT protective_action_comparison_needs_tx CHECK (submitted_payload IS NULL OR tx_hash IS NOT NULL),
    CONSTRAINT protective_action_execution_only_when_verified CHECK (
        status IN ('verified_successful', 'verified_failed', 'unverified')
        OR (submitted_payload IS NULL AND onchain_status IS NULL AND submitted_tx_details IS NULL)
    ),
    -- Written NULL-safe on purpose: a CHECK that evaluates to NULL passes, so every
    -- comparison with a nullable column is guarded by IS NOT NULL or IS NOT DISTINCT FROM.
    CONSTRAINT protective_action_successful CHECK (
        status <> 'verified_successful'
        OR (submitted_payload IS NOT NULL AND submitted_payload = prepared_intent AND onchain_status IS NOT DISTINCT FROM 'succeeded')
    ),
    CONSTRAINT protective_action_failed CHECK (
        status <> 'verified_failed'
        OR (submitted_payload IS NOT NULL AND (submitted_payload <> prepared_intent OR onchain_status IS NOT DISTINCT FROM 'reverted'))
    ),
    CONSTRAINT protective_action_unverified CHECK (
        status <> 'unverified' OR submitted_payload IS NULL OR (submitted_payload = prepared_intent AND onchain_status IS NULL)
    ),
    CONSTRAINT protective_action_tx_details_safe CHECK (
        submitted_tx_details IS NULL OR (
            jsonb_typeof(submitted_tx_details) = 'object'
            AND NOT submitted_tx_details ?| ARRAY['r', 's', 'v', 'yParity', 'signature', 'raw', 'rawTransaction']
        )
    )
);
CREATE INDEX protective_action_wallet_network_idx ON protective_action (wallet_network_id, created_at DESC);
-- 9.5 duplicate prevention: one open action per approval.
CREATE UNIQUE INDEX protective_action_one_open ON protective_action (approval_id)
    WHERE status IN ('prepared', 'presented', 'submitted_by_owner', 'verification_pending');

-- Eligibility (11.1): connected, not removed, connection open, EVM, active allowance.
CREATE FUNCTION protective_action_eligibility() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
    w record;
BEGIN
    IF TG_OP = 'UPDATE' AND NOT (NEW.status = 'presented' AND OLD.status IS DISTINCT FROM 'presented') THEN
        RETURN NEW;
    END IF;
    SELECT wl.id, wl.access_type, wl.removed_at, wn.ecosystem INTO w
    FROM wallet_network wn JOIN wallet wl ON wl.id = wn.wallet_id
    WHERE wn.id = NEW.wallet_network_id
    FOR SHARE OF wl;
    IF w.id IS NULL OR w.access_type <> 'connected' OR w.removed_at IS NOT NULL THEN
        RAISE EXCEPTION 'protective actions need a connected, active wallet' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM 1 FROM wallet_connection c WHERE c.wallet_id = w.id AND c.status = 'connected' FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'protective actions need an open wallet connection' USING ERRCODE = 'check_violation';
    END IF;
    IF w.ecosystem <> 'evm' THEN
        RAISE EXCEPTION 'only EVM approval revocation is approved' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM 1 FROM approval a WHERE a.id = NEW.approval_id AND a.kind = 'allowance' AND a.state = 'active';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'the approval must be an active allowance' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION protective_action_immutable() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.payload IS DISTINCT FROM OLD.payload OR NEW.payload_hash IS DISTINCT FROM OLD.payload_hash
       OR NEW.prepared_intent IS DISTINCT FROM OLD.prepared_intent OR NEW.preview IS DISTINCT FROM OLD.preview
       OR NEW.action_type IS DISTINCT FROM OLD.action_type OR NEW.approval_id IS DISTINCT FROM OLD.approval_id
       OR NEW.wallet_network_id IS DISTINCT FROM OLD.wallet_network_id OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
       OR NEW.id IS DISTINCT FROM OLD.id OR NEW.prepared_at IS DISTINCT FROM OLD.prepared_at THEN
        RAISE EXCEPTION 'prepared protective action fields are immutable' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$;

-- 11.2 validation triggers. Names sort so validation runs before the hash trigger:
-- protective_action_a_eligibility, protective_action_b_immutable,
-- protective_action_c_validate_insert / _c_validate_transition, protective_action_hash.
CREATE FUNCTION protective_action_validate_insert() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status <> 'prepared' OR NEW.tx_hash IS NOT NULL OR NEW.verified_at IS NOT NULL
       OR NEW.submitted_payload IS NOT NULL OR NEW.payload_compared_at IS NOT NULL
       OR NEW.onchain_status IS NOT NULL OR NEW.submitted_tx_details IS NOT NULL THEN
        RAISE EXCEPTION 'a protective action starts as prepared, unsubmitted and unverified' USING ERRCODE = 'check_violation';
    END IF;
    NEW.status_changed_at := now();
    RETURN NEW;
END;
$$;

CREATE FUNCTION protective_action_validate_transition() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    allowed boolean;
    to_verified boolean := NEW.status IN ('verified_successful', 'verified_failed', 'unverified');
BEGIN
    IF OLD.status IN ('rejected', 'cancelled', 'expired', 'verified_successful', 'verified_failed', 'unverified') THEN
        RAISE EXCEPTION 'a protective action in a terminal status cannot change' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        allowed := CASE OLD.status
            WHEN 'prepared' THEN NEW.status IN ('presented', 'cancelled', 'expired')
            WHEN 'presented' THEN NEW.status IN ('submitted_by_owner', 'rejected', 'cancelled', 'expired')
            WHEN 'submitted_by_owner' THEN NEW.status = 'verification_pending'
            WHEN 'verification_pending' THEN to_verified
            ELSE false
        END;
        IF NOT allowed THEN
            RAISE EXCEPTION 'protective action cannot move from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
        END IF;
        NEW.status_changed_at := now();
    ELSE
        NEW.status_changed_at := OLD.status_changed_at;
    END IF;
    IF NEW.tx_hash IS DISTINCT FROM OLD.tx_hash AND NEW.status <> 'submitted_by_owner' THEN
        RAISE EXCEPTION 'tx_hash is set only on the move to submitted_by_owner' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'submitted_by_owner' AND OLD.status = 'presented' AND NEW.tx_hash IS NULL THEN
        RAISE EXCEPTION 'submitting needs the transaction hash from the owner''s wallet' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.verified_at IS DISTINCT FROM OLD.verified_at AND NOT (to_verified AND OLD.status = 'verification_pending') THEN
        RAISE EXCEPTION 'verified_at is set only on the move to a verification outcome' USING ERRCODE = 'check_violation';
    END IF;
    IF (NEW.submitted_payload IS DISTINCT FROM OLD.submitted_payload OR NEW.payload_compared_at IS DISTINCT FROM OLD.payload_compared_at
        OR NEW.onchain_status IS DISTINCT FROM OLD.onchain_status OR NEW.submitted_tx_details IS DISTINCT FROM OLD.submitted_tx_details)
       AND NOT (to_verified AND OLD.status = 'verification_pending') THEN
        RAISE EXCEPTION 'comparison and execution fields are set only on the move to a verification outcome' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

-- PO-4: the database computes the hashes and the mismatch flag. Supplied values are overwritten.
CREATE FUNCTION protective_action_hash() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    NEW.prepared_intent_hash := encode(sha256(convert_to(NEW.prepared_intent, 'UTF8')), 'hex');
    IF NEW.submitted_payload IS NULL THEN
        NEW.submitted_payload_hash := NULL;
        NEW.payload_mismatch := NULL;
    ELSE
        NEW.submitted_payload_hash := encode(sha256(convert_to(NEW.submitted_payload, 'UTF8')), 'hex');
        NEW.payload_mismatch := NEW.submitted_payload_hash <> NEW.prepared_intent_hash;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER protective_action_a_eligibility BEFORE INSERT OR UPDATE ON protective_action
    FOR EACH ROW EXECUTE FUNCTION protective_action_eligibility();
CREATE TRIGGER protective_action_b_immutable BEFORE UPDATE ON protective_action
    FOR EACH ROW EXECUTE FUNCTION protective_action_immutable();
CREATE TRIGGER protective_action_c_validate_insert BEFORE INSERT ON protective_action
    FOR EACH ROW EXECUTE FUNCTION protective_action_validate_insert();
CREATE TRIGGER protective_action_c_validate_transition BEFORE UPDATE ON protective_action
    FOR EACH ROW EXECUTE FUNCTION protective_action_validate_transition();
CREATE TRIGGER protective_action_hash BEFORE INSERT OR UPDATE ON protective_action
    FOR EACH ROW EXECUTE FUNCTION protective_action_hash();

-- 11.3 protective_action_event: append-only, written only by the two AFTER triggers.
CREATE TABLE protective_action_event (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    protective_action_id  uuid NOT NULL REFERENCES protective_action (id) ON DELETE RESTRICT,
    from_status           protective_action_status,
    to_status             protective_action_status NOT NULL,
    actor                 protective_action_actor NOT NULL,
    occurred_at           timestamptz NOT NULL,
    detail                jsonb,
    CONSTRAINT protective_action_event_detail_object CHECK (detail IS NULL OR jsonb_typeof(detail) = 'object')
);
CREATE INDEX protective_action_event_action_idx ON protective_action_event (protective_action_id, occurred_at);

-- Reads cupa.actor and cupa.event_detail (transaction-local). A missing or invalid actor
-- rolls the change back. The detail is only copied, never used for validation.
CREATE FUNCTION protective_action_event_write(action_id uuid, from_s protective_action_status, to_s protective_action_status, at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
    a text := current_setting('cupa.actor', true);
    d text := current_setting('cupa.event_detail', true);
    dj jsonb;
BEGIN
    IF a IS NULL OR a NOT IN ('user', 'system') THEN
        RAISE EXCEPTION 'cupa.actor must be user or system' USING ERRCODE = 'check_violation';
    END IF;
    IF d IS NOT NULL AND d <> '' THEN
        IF octet_length(d) > 4096 THEN
            RAISE EXCEPTION 'cupa.event_detail is too large' USING ERRCODE = 'check_violation';
        END IF;
        dj := d::jsonb;
        IF jsonb_typeof(dj) <> 'object' THEN
            RAISE EXCEPTION 'cupa.event_detail must be a JSON object' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    INSERT INTO protective_action_event (protective_action_id, from_status, to_status, actor, occurred_at, detail)
    VALUES (action_id, from_s, to_s, a::protective_action_actor, at, dj);
END;
$$;

CREATE FUNCTION protective_action_event_on_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
    PERFORM protective_action_event_write(NEW.id, NULL, NEW.status, NEW.status_changed_at);
    RETURN NULL;
END;
$$;

CREATE FUNCTION protective_action_event_on_status_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
    PERFORM protective_action_event_write(NEW.id, OLD.status, NEW.status, NEW.status_changed_at);
    RETURN NULL;
END;
$$;

-- PostgreSQL requires the new owner to hold CREATE on the schema while ownership moves.
-- It is granted only for these three statements and revoked straight after.
GRANT CREATE ON SCHEMA public TO cupa_event_writer;
ALTER FUNCTION protective_action_event_write(uuid, protective_action_status, protective_action_status, timestamptz) OWNER TO cupa_event_writer;
ALTER FUNCTION protective_action_event_on_insert() OWNER TO cupa_event_writer;
ALTER FUNCTION protective_action_event_on_status_change() OWNER TO cupa_event_writer;
REVOKE CREATE ON SCHEMA public FROM cupa_event_writer;
REVOKE ALL ON FUNCTION protective_action_event_write(uuid, protective_action_status, protective_action_status, timestamptz) FROM PUBLIC;

CREATE TRIGGER protective_action_event_on_insert AFTER INSERT ON protective_action
    FOR EACH ROW EXECUTE FUNCTION protective_action_event_on_insert();
CREATE TRIGGER protective_action_event_on_status_change AFTER UPDATE ON protective_action
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION protective_action_event_on_status_change();

REVOKE ALL ON TABLE protective_action_event FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE protective_action_event TO cupa_event_writer;
