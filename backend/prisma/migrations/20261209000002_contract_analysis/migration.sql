-- Slither contract analysis. One row per analysis request for a verified EVM contract.
-- Public data only. The API inserts a queued row. The worker fills in the result.
CREATE TABLE contract_analysis (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  network_id    text NOT NULL REFERENCES network(id),
  address       text NOT NULL,
  status        text NOT NULL DEFAULT 'queued',
  reason        text,
  source_match  text,
  compiler      text,
  contract_name text,
  slither_version text,
  findings      jsonb,
  requested_by  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz,
  CONSTRAINT contract_analysis_status CHECK (status IN ('queued', 'running', 'completed', 'unavailable', 'failed')),
  CONSTRAINT contract_analysis_address CHECK (address ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT contract_analysis_done CHECK ((status IN ('queued', 'running')) = (completed_at IS NULL))
);
CREATE INDEX contract_analysis_lookup_idx ON contract_analysis (network_id, address, created_at DESC);
