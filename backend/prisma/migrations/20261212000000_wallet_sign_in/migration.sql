-- Wallet sign-in (12 December 2026). A person can open a CUPA account and sign in by signing a
-- message with a Solana or EVM wallet, instead of Google. Such an account has no email.
-- Hand-written. Applied by the cupa_migrate role with `prisma migrate deploy`.
-- Grants are applied separately by prisma/sql/grants_wallet_sign_in.sql.
-- Reversible while no wallet account exists: drop the two new tables, then set email NOT NULL again.

-- An account opened with a wallet has no email. The format check and the unique index already
-- accept NULL, and several NULLs never collide.
ALTER TABLE app_user ALTER COLUMN email DROP NOT NULL;

-- A wallet used to sign in. One wallet belongs to at most one account, and an account has at most
-- one sign-in wallet per ecosystem. This is a sign-in method only: it is separate from the wallets
-- a user saves for monitoring. Unlinking is soft (unlinked_at). Addresses are stored as
-- normalised by the API: lowercase hex for EVM, base58 as given for Solana.
CREATE TABLE wallet_identity (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    ecosystem   text        NOT NULL,
    address     text        NOT NULL,
    linked_at   timestamptz NOT NULL DEFAULT now(),
    unlinked_at timestamptz,
    CONSTRAINT wallet_identity_ecosystem CHECK (ecosystem IN ('solana', 'evm')),
    CONSTRAINT wallet_identity_address_format CHECK (
        (ecosystem = 'evm' AND address ~ '^0x[0-9a-f]{40}$')
        OR (ecosystem = 'solana' AND address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'))
);
CREATE UNIQUE INDEX wallet_identity_address_active_key ON wallet_identity (ecosystem, address) WHERE unlinked_at IS NULL;
CREATE UNIQUE INDEX wallet_identity_user_active_key ON wallet_identity (user_id, ecosystem) WHERE unlinked_at IS NULL;

CREATE FUNCTION wallet_identity_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.ecosystem IS DISTINCT FROM OLD.ecosystem OR NEW.address IS DISTINCT FROM OLD.address
       OR NEW.linked_at IS DISTINCT FROM OLD.linked_at
       OR (OLD.unlinked_at IS NOT NULL AND NEW.unlinked_at IS DISTINCT FROM OLD.unlinked_at) THEN
        RAISE EXCEPTION 'wallet_identity is immutable except for setting unlinked_at once' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER wallet_identity_immutable BEFORE UPDATE ON wallet_identity FOR EACH ROW EXECUTE FUNCTION wallet_identity_immutable();

-- A message issued for one wallet to sign, single use, valid for 10 minutes. sign_in opens or
-- creates the wallet's account; link adds the wallet to the signed-in account named by user_id.
-- No signature is stored.
CREATE TABLE wallet_sign_in_challenge (
    id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    intent     text        NOT NULL,
    ecosystem  text        NOT NULL,
    address    text        NOT NULL,
    user_id    uuid        REFERENCES app_user (id) ON DELETE RESTRICT,
    message    text        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at    timestamptz,
    CONSTRAINT wallet_sign_in_challenge_intent CHECK (intent IN ('sign_in', 'link')),
    CONSTRAINT wallet_sign_in_challenge_ecosystem CHECK (ecosystem IN ('solana', 'evm')),
    CONSTRAINT wallet_sign_in_challenge_user CHECK ((intent = 'link') = (user_id IS NOT NULL)),
    CONSTRAINT wallet_sign_in_challenge_message_length CHECK (char_length(message) BETWEEN 1 AND 2000),
    CONSTRAINT wallet_sign_in_challenge_expiry CHECK (expires_at > created_at)
);
CREATE INDEX wallet_sign_in_challenge_open_idx ON wallet_sign_in_challenge (expires_at) WHERE used_at IS NULL;

REVOKE ALL ON TABLE wallet_identity, wallet_sign_in_challenge FROM PUBLIC;
REVOKE ALL ON FUNCTION wallet_identity_immutable() FROM PUBLIC;
