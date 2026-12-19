-- Monad network (19 December 2026). Adds one EVM network row: Monad mainnet, chain 143, native MON.
-- Hand-written. Applied by the cupa_migrate role with `prisma migrate deploy`.
-- One row only. No table, column, type or grant changes. Starts `planned`, like every other network,
-- until its read and security capabilities are tested live (PRD section 6).
-- Reversible while no wallet uses it: DELETE FROM network WHERE id = 'monad';
INSERT INTO network (id, ecosystem, chain_id, name, native_currency) VALUES
    ('monad', 'evm', 143, 'Monad', 'MON')
ON CONFLICT (id) DO NOTHING;
