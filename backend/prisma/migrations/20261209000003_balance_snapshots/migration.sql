-- Portfolio balance history. One snapshot per wallet network per UTC day, stored only when
-- both balance reads were complete. Items hold non-zero balances only.
CREATE TABLE balance_snapshot (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_network_id uuid NOT NULL REFERENCES wallet_network(id),
  snapshot_date     date NOT NULL,
  taken_at          timestamptz NOT NULL DEFAULT now(),
  provider_data_at  timestamptz,
  source            text NOT NULL DEFAULT 'coingecko',
  asset_count       integer NOT NULL,
  priced_count      integer NOT NULL,
  value_usd         numeric(30, 6),
  CONSTRAINT balance_snapshot_counts CHECK (asset_count >= 0 AND priced_count >= 0 AND priced_count <= asset_count),
  CONSTRAINT balance_snapshot_value CHECK (value_usd IS NULL OR value_usd >= 0),
  CONSTRAINT balance_snapshot_day_key UNIQUE (wallet_network_id, snapshot_date)
);
CREATE INDEX balance_snapshot_taken_idx ON balance_snapshot (taken_at);

CREATE TABLE balance_snapshot_item (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id uuid NOT NULL REFERENCES balance_snapshot(id),
  asset_key   text NOT NULL,
  contract    text,
  symbol      text,
  name        text,
  decimals    smallint,
  raw_amount  numeric(78, 0) NOT NULL,
  price_usd   numeric(38, 18),
  value_usd   numeric(38, 6),
  CONSTRAINT balance_snapshot_item_amount CHECK (raw_amount > 0),
  CONSTRAINT balance_snapshot_item_decimals CHECK (decimals IS NULL OR decimals BETWEEN 0 AND 255),
  CONSTRAINT balance_snapshot_item_priced CHECK ((price_usd IS NULL) = (value_usd IS NULL)),
  CONSTRAINT balance_snapshot_item_key UNIQUE (snapshot_id, asset_key)
);
