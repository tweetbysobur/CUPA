-- Partial balance snapshots for wallets with more holdings than one read can page (Decision 1 follow-up).
-- completeness 'complete': every holding the provider reported was captured.
-- completeness 'partial': the first rows the provider returned, ordered by USD value, were captured.
--   holdings_discovered counts every holding the provider reported (native included).
--   holdings_captured counts the items stored.
--   capture_floor_usd is the smallest priced value captured. Holdings below it may be missing.
ALTER TABLE balance_snapshot
  ADD COLUMN completeness text NOT NULL DEFAULT 'complete',
  ADD COLUMN holdings_discovered integer,
  ADD COLUMN holdings_captured integer,
  ADD COLUMN capture_floor_usd numeric(38, 6);
UPDATE balance_snapshot SET holdings_discovered = asset_count, holdings_captured = asset_count;
ALTER TABLE balance_snapshot
  ALTER COLUMN holdings_discovered SET NOT NULL,
  ALTER COLUMN holdings_captured SET NOT NULL,
  ADD CONSTRAINT balance_snapshot_completeness CHECK (completeness IN ('complete', 'partial')),
  ADD CONSTRAINT balance_snapshot_holdings CHECK (holdings_captured >= 0 AND holdings_discovered >= holdings_captured),
  ADD CONSTRAINT balance_snapshot_partial CHECK ((completeness = 'partial') = (holdings_discovered > holdings_captured)),
  ADD CONSTRAINT balance_snapshot_floor CHECK (capture_floor_usd IS NULL OR capture_floor_usd >= 0);
