-- Phase 10: in-app notifications (DATABASE_SCHEMA.md 13, PRD 7.9).
-- In-app only: email (D-7) and Telegram (D-8) are not decided, so no external
-- channel or recipient address exists in this schema.
--
-- Deviation from DATABASE_SCHEMA.md 13.1: notifications cite a security finding,
-- not an incident, because the incident layer (16.2) is not built. The same
-- owner rule applies: a user is never notified about another user's finding.

CREATE TYPE notification_kind AS ENUM ('finding_opened', 'finding_escalated', 'finding_resolved');
CREATE TYPE notification_channel AS ENUM ('in_app');

CREATE TABLE notification (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    finding_id  uuid REFERENCES security_finding (id) ON DELETE RESTRICT,
    kind        notification_kind NOT NULL,
    severity    risk_category,
    title       text NOT NULL,
    body        text NOT NULL,
    -- An in-app path such as /wallets/<id>. Never an external URL.
    link        text,
    -- One notification per material change: finding id plus the change.
    dedup_key   text NOT NULL,
    read_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT notification_dedup UNIQUE (user_id, dedup_key),
    CONSTRAINT notification_link_internal CHECK (link IS NULL OR link ~ '^/[A-Za-z0-9/_-]*$'),
    CONSTRAINT notification_title_length CHECK (char_length(title) BETWEEN 1 AND 300),
    CONSTRAINT notification_body_length CHECK (char_length(body) BETWEEN 1 AND 2000)
);
CREATE INDEX notification_feed_idx ON notification (user_id, created_at DESC, id DESC);
CREATE INDEX notification_unread_idx ON notification (user_id) WHERE read_at IS NULL;

-- The cited finding must belong to the recipient. Only read_at may change afterwards.
CREATE FUNCTION notification_finding_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(NEW) - 'read_at') <> (to_jsonb(OLD) - 'read_at') THEN
            RAISE EXCEPTION 'only read_at of a notification can change' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.finding_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM security_finding f
        JOIN wallet_network wn ON wn.id = f.wallet_network_id
        JOIN wallet w ON w.id = wn.wallet_id
        WHERE f.id = NEW.finding_id AND w.user_id = NEW.user_id
    ) THEN
        RAISE EXCEPTION 'a notification can only cite the recipient''s own finding' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER notification_finding_owner BEFORE INSERT OR UPDATE ON notification FOR EACH ROW EXECUTE FUNCTION notification_finding_owner();

CREATE TABLE notification_preference (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    channel     notification_channel NOT NULL,
    enabled     boolean NOT NULL DEFAULT true,
    -- { "minSeverity": "low" }. Thresholds for other event types wait for D-23.
    settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT notification_preference_user_channel UNIQUE (user_id, channel),
    CONSTRAINT notification_preference_settings_object CHECK (jsonb_typeof(settings) = 'object')
);
