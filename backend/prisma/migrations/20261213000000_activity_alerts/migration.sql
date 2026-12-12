-- Live activity alerts (13 December 2026). A notification can now describe what a monitored
-- address just did: received, sent, swapped, or a new or removed approval or delegate.
-- Hand-written. Applied by the cupa_migrate role with `prisma migrate deploy`.
-- Adds one enum value only. No table, column or row changes, and no new grants are needed.
-- The new value is not used inside this migration, so it is safe outside a transaction block.
-- Not reversible in place (Postgres cannot drop an enum value); unused, it changes nothing.
ALTER TYPE notification_kind ADD VALUE IF NOT EXISTS 'activity';
