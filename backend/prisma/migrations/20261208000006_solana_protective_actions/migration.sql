-- Solana ownership proof and SPL Token / Token-2022 delegate revocation.
--
-- A Solana wallet proves control with an ed25519 signature over the challenge
-- message. The only Solana protective action is Revoke on one token account the
-- owner holds, which removes that account's delegate. CUPA never signs or sends it.
--
-- For a Solana delegate, approval.token_address holds the token account (the
-- account Revoke acts on) and token_mint holds its mint. spender holds the delegate.
-- The intent and lifecycle rules of 20261208000004 apply unchanged: the database
-- still hashes both intents, sets the mismatch flag and enforces every transition.

ALTER TYPE protective_action_type ADD VALUE IF NOT EXISTS 'solana_delegate_revocation';

-- Ownership challenge: an EVM or a Solana wallet.
ALTER TABLE wallet_ownership_challenge DROP CONSTRAINT wallet_ownership_challenge_address;
ALTER TABLE wallet_ownership_challenge ADD CONSTRAINT wallet_ownership_challenge_address
    CHECK (address ~ '^0x[0-9a-f]{40}$' OR address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$');

CREATE OR REPLACE FUNCTION wallet_ownership_challenge_guard() RETURNS trigger LANGUAGE plpgsql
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
          AND w.ecosystem IN ('evm', 'solana') AND w.removed_at IS NULL
    ) THEN
        RAISE EXCEPTION 'a challenge must name the owner''s own active wallet' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

-- Approval: Solana delegates carry the token account and its mint, all base58.
ALTER TABLE approval ADD COLUMN token_mint text;
ALTER TABLE approval ADD CONSTRAINT approval_solana_addresses CHECK (
    ecosystem <> 'solana' OR (
        token_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' AND spender ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'
        AND token_mint IS NOT NULL AND token_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'
    )
);
ALTER TABLE approval ADD CONSTRAINT approval_mint_solana_only CHECK (ecosystem = 'solana' OR token_mint IS NULL);

CREATE OR REPLACE FUNCTION approval_immutable() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.wallet_network_id IS DISTINCT FROM OLD.wallet_network_id
       OR NEW.network_id IS DISTINCT FROM OLD.network_id OR NEW.ecosystem IS DISTINCT FROM OLD.ecosystem
       OR NEW.token_address IS DISTINCT FROM OLD.token_address OR NEW.spender IS DISTINCT FROM OLD.spender
       OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.token_mint IS DISTINCT FROM OLD.token_mint THEN
        RAISE EXCEPTION 'approval scope columns are immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

-- Protective action: the transaction id and the intent shape follow the action type.
ALTER TABLE protective_action DROP CONSTRAINT protective_action_tx_hash_format;
ALTER TABLE protective_action DROP CONSTRAINT protective_action_prepared_intent_canonical;
ALTER TABLE protective_action DROP CONSTRAINT protective_action_submitted_payload_canonical;
ALTER TABLE protective_action DROP CONSTRAINT protective_action_tx_details_safe;

-- Enum values added in this transaction cannot be used here, so the Solana side is
-- written as "not the EVM type". The only other type is solana_delegate_revocation.
ALTER TABLE protective_action ADD CONSTRAINT protective_action_tx_hash_format CHECK (
    tx_hash IS NULL
    OR (action_type = 'evm_approval_revocation' AND tx_hash ~ '^0x[0-9a-f]{64}$')
    OR (action_type <> 'evm_approval_revocation' AND tx_hash ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$')
);
ALTER TABLE protective_action ADD CONSTRAINT protective_action_prepared_intent_canonical CHECK (
    (action_type = 'evm_approval_revocation' AND prepared_intent ~
        '^\{"chainId":"[1-9][0-9]*","data":"0x([0-9a-f]{2})*","from":"0x[0-9a-f]{40}","to":"0x[0-9a-f]{40}","value":"(0|[1-9][0-9]*)"\}$')
    OR (action_type <> 'evm_approval_revocation' AND prepared_intent ~
        '^\{"accounts":\["[1-9A-HJ-NP-Za-km-z]{32,44}","[1-9A-HJ-NP-Za-km-z]{32,44}"\],"cluster":"mainnet-beta","data":"05","feePayer":"[1-9A-HJ-NP-Za-km-z]{32,44}","programId":"(TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA|TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb)"\}$')
);
ALTER TABLE protective_action ADD CONSTRAINT protective_action_submitted_payload_canonical CHECK (
    submitted_payload IS NULL
    OR (action_type = 'evm_approval_revocation' AND submitted_payload ~
        '^\{"chainId":"[1-9][0-9]*","data":"0x([0-9a-f]{2})*","from":"0x[0-9a-f]{40}","to":"0x[0-9a-f]{40}","value":"(0|[1-9][0-9]*)"\}$')
    OR (action_type <> 'evm_approval_revocation' AND submitted_payload ~
        '^\{"accounts":\[("[1-9A-HJ-NP-Za-km-z]{32,44}"(,"[1-9A-HJ-NP-Za-km-z]{32,44}")*)?\],"cluster":"mainnet-beta","data":"([0-9a-f]{2})*","feePayer":"[1-9A-HJ-NP-Za-km-z]{32,44}","programId":"[1-9A-HJ-NP-Za-km-z]{32,44}"\}$')
);
ALTER TABLE protective_action ADD CONSTRAINT protective_action_tx_details_safe CHECK (
    submitted_tx_details IS NULL OR (
        jsonb_typeof(submitted_tx_details) = 'object'
        AND NOT submitted_tx_details ?| ARRAY['r', 's', 'v', 'yParity', 'signature', 'signatures', 'raw', 'rawTransaction']
    )
);

-- Eligibility: a connected wallet with an open connection, and an active approval of
-- the kind the action type acts on (EVM allowance, or Solana token account delegate).
CREATE OR REPLACE FUNCTION protective_action_eligibility() RETURNS trigger LANGUAGE plpgsql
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
    IF NEW.action_type::text = 'evm_approval_revocation' THEN
        IF w.ecosystem <> 'evm' THEN
            RAISE EXCEPTION 'EVM approval revocation needs an EVM wallet' USING ERRCODE = 'check_violation';
        END IF;
        PERFORM 1 FROM approval a WHERE a.id = NEW.approval_id AND a.kind = 'allowance' AND a.state = 'active';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'the approval must be an active allowance' USING ERRCODE = 'check_violation';
        END IF;
    ELSIF NEW.action_type::text = 'solana_delegate_revocation' THEN
        IF w.ecosystem <> 'solana' THEN
            RAISE EXCEPTION 'Solana delegate revocation needs a Solana wallet' USING ERRCODE = 'check_violation';
        END IF;
        PERFORM 1 FROM approval a WHERE a.id = NEW.approval_id AND a.kind = 'delegate' AND a.state = 'active';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'the approval must be an active token account delegate' USING ERRCODE = 'check_violation';
        END IF;
    ELSE
        RAISE EXCEPTION 'unknown protective action type' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
