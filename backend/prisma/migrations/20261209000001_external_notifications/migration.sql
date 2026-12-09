-- Email and Telegram notification channels (PRD 7.9, capabilities 19 and 20).
-- Both are opt-in per user. A delivery is one row per notification and channel, so a repeated
-- run never sends twice. The message body is built from the stored notification only.

ALTER TYPE notification_channel ADD VALUE IF NOT EXISTS 'email';
ALTER TYPE notification_channel ADD VALUE IF NOT EXISTS 'telegram';

CREATE TYPE notification_delivery_status AS ENUM ('queued', 'sent', 'failed');

CREATE TABLE notification_delivery (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_id uuid NOT NULL REFERENCES notification (id) ON DELETE RESTRICT,
    channel         text NOT NULL,
    status          notification_delivery_status NOT NULL DEFAULT 'queued',
    attempts        integer NOT NULL DEFAULT 0,
    last_error      text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    sent_at         timestamptz,
    CONSTRAINT notification_delivery_channel CHECK (channel IN ('email', 'telegram')),
    CONSTRAINT notification_delivery_once UNIQUE (notification_id, channel),
    CONSTRAINT notification_delivery_sent_at CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
    CONSTRAINT notification_delivery_error_length CHECK (last_error IS NULL OR char_length(last_error) <= 300)
);
CREATE INDEX notification_delivery_queue_idx ON notification_delivery (created_at) WHERE status = 'queued';

-- One Telegram chat per user, one user per chat.
CREATE TABLE telegram_link (
    user_id   uuid PRIMARY KEY REFERENCES app_user (id) ON DELETE RESTRICT,
    chat_id   bigint NOT NULL UNIQUE,
    linked_at timestamptz NOT NULL DEFAULT now()
);

-- Single-use link codes. Only the hash is stored.
CREATE TABLE telegram_link_code (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    code_hash  text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at    timestamptz,
    CONSTRAINT telegram_link_code_hash_format CHECK (code_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT telegram_link_code_expiry CHECK (expires_at > created_at)
);
CREATE INDEX telegram_link_code_user_idx ON telegram_link_code (user_id, created_at DESC);
