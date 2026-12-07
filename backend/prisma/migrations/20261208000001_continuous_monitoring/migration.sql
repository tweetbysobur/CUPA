-- Continuous Monitoring (DATABASE_SCHEMA.md 6.2, 8.1; Phase 4).
--
-- 1. `not_started` monitoring status: a row the user turned on that has no
--    successful check yet. Proposed in DATABASE_SCHEMA.md 6.2, adopted here so
--    monitoring is never shown as active before it starts.
-- 2. wallet_network.monitoring_enabled: the user's on/off choice. Separate from
--    monitoring_selected, which means "network is part of this wallet".
-- 3. monitoring_run: one check of one wallet network (section 8.1).
-- 4. monitoring_event: an activity observed by monitoring, with provider
--    provenance. Observations only, never findings. Append-only.

ALTER TYPE monitoring_status ADD VALUE IF NOT EXISTS 'not_started';

ALTER TABLE wallet_network ADD COLUMN monitoring_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE wallet_network ADD COLUMN consecutive_failures integer NOT NULL DEFAULT 0;
ALTER TABLE wallet_network ADD CONSTRAINT wallet_network_consecutive_failures CHECK (consecutive_failures >= 0);

-- The scheduler's query: enabled, selected rows that are due.
CREATE INDEX wallet_network_due_idx ON wallet_network (next_scheduled_check_at)
    WHERE monitoring_enabled AND monitoring_selected;

CREATE TYPE monitoring_run_status AS ENUM ('completed', 'partial', 'failed', 'skipped_unsupported');

CREATE TABLE monitoring_run (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_network_id uuid NOT NULL,
    network_id        text NOT NULL,
    job_id            uuid REFERENCES job (id) ON DELETE SET NULL,
    scheduled_for     timestamptz NOT NULL,
    started_at        timestamptz NOT NULL,
    finished_at       timestamptz NOT NULL,
    status            monitoring_run_status NOT NULL,
    -- Per capability: { status, providerId, reason, windowFrom, windowTo, pages, events }
    capabilities      jsonb NOT NULL DEFAULT '{}'::jsonb,
    checkpoint_from   jsonb,
    checkpoint_to     jsonb,
    events_recorded   integer NOT NULL DEFAULT 0,
    error_type        text,
    error_message     text,
    CONSTRAINT monitoring_run_wallet_network_fkey FOREIGN KEY (wallet_network_id, network_id)
        REFERENCES wallet_network (id, network_id) ON DELETE RESTRICT,
    CONSTRAINT monitoring_run_finished_after_start CHECK (finished_at >= started_at),
    CONSTRAINT monitoring_run_events_recorded CHECK (events_recorded >= 0),
    CONSTRAINT monitoring_run_capabilities_object CHECK (jsonb_typeof(capabilities) = 'object'),
    CONSTRAINT monitoring_run_error_message_length CHECK (error_message IS NULL OR char_length(error_message) <= 1000),
    CONSTRAINT monitoring_run_id_network_key UNIQUE (id, network_id)
);
CREATE INDEX monitoring_run_wallet_network_idx ON monitoring_run (wallet_network_id, finished_at DESC);

CREATE TYPE monitoring_event_type AS ENUM ('native_transfer', 'token_transfer', 'dex_trade', 'approval_observed', 'approval_removed');

CREATE TABLE monitoring_event (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_network_id uuid NOT NULL,
    network_id        text NOT NULL,
    run_id            uuid NOT NULL,
    event_type        monitoring_event_type NOT NULL,
    -- Stable identity of the observation, built from provider fields only.
    dedup_key         text NOT NULL,
    tx_hash           text,
    block_ref         text,
    -- When the provider says it happened. Null when the provider did not say.
    occurred_at       timestamptz,
    direction         text,
    provider_id       text NOT NULL,
    retrieved_at      timestamptz NOT NULL,
    -- The normalised provider item, as the adapter produced it.
    evidence          jsonb NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT monitoring_event_wallet_network_fkey FOREIGN KEY (wallet_network_id, network_id)
        REFERENCES wallet_network (id, network_id) ON DELETE RESTRICT,
    -- Checked at commit, so a run row can be written after its events with the true event count.
    CONSTRAINT monitoring_event_run_fkey FOREIGN KEY (run_id, network_id)
        REFERENCES monitoring_run (id, network_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT monitoring_event_dedup UNIQUE (wallet_network_id, dedup_key),
    CONSTRAINT monitoring_event_dedup_key_length CHECK (char_length(dedup_key) BETWEEN 1 AND 512),
    CONSTRAINT monitoring_event_direction CHECK (direction IS NULL OR direction IN ('in', 'out', 'self')),
    CONSTRAINT monitoring_event_evidence_object CHECK (jsonb_typeof(evidence) = 'object')
);
CREATE INDEX monitoring_event_feed_idx ON monitoring_event (wallet_network_id, created_at DESC, id DESC);

-- Events and runs are records of what was observed: never edited.
CREATE FUNCTION monitoring_record_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER monitoring_event_immutable BEFORE UPDATE ON monitoring_event FOR EACH ROW EXECUTE FUNCTION monitoring_record_immutable();

-- A run may lose its job link when the job is purged (ON DELETE SET NULL). Nothing else changes.
CREATE FUNCTION monitoring_run_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.job_id IS NULL AND (to_jsonb(NEW) - 'job_id') = (to_jsonb(OLD) - 'job_id') THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'monitoring_run rows are append-only' USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER monitoring_run_immutable BEFORE UPDATE ON monitoring_run FOR EACH ROW EXECUTE FUNCTION monitoring_run_immutable();
