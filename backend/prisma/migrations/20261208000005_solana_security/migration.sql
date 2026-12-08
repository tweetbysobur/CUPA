-- Solana token account delegates and mint authorities (Solana first-class support, batch S1 and S2).
--
-- On Solana the equivalent of an ERC-20 approval is a token account delegate
-- (SPL Token and Token-2022 Approve). Token-2022 also lets a mint name a
-- permanent delegate that can move every holder's balance. CUPA reads both
-- on-chain, so these checks give confirmed findings, not provider signals.

-- New enum values are only added here, never used in this migration.
ALTER TYPE security_target_type ADD VALUE IF NOT EXISTS 'token_account';
ALTER TYPE monitoring_event_type ADD VALUE IF NOT EXISTS 'delegate_observed';
ALTER TYPE monitoring_event_type ADD VALUE IF NOT EXISTS 'delegate_removed';

INSERT INTO check_definition (id, version, check_type, ecosystem, description) VALUES
    ('solana_token_delegate', 1, 'token_delegate', 'solana', 'Delegates and close authorities on the SPL Token and Token-2022 accounts the wallet owns, read on-chain.'),
    ('solana_mint_authority', 1, 'mint_authority', 'solana', 'Freeze authority, permanent delegate, transfer hook, transfer fee and pause authorities of each held mint, read on-chain.');
