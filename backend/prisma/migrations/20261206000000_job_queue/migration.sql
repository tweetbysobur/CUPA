-- CUPA job queue (DATABASE_SCHEMA.md section 15).
-- Hand-written. Applied by the cupa_migrate role with `prisma migrate deploy`.
-- Grants are applied separately by prisma/sql/grants_job.sql once roles exist.

CREATE TYPE job_status AS ENUM ('pending', 'running', 'succeeded', 'failed', 'cancelled');

CREATE TABLE job (
    id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    job_type        text        NOT NULL,
    payload         jsonb       NOT NULL DEFAULT '{}'::jsonb,
    status          job_status  NOT NULL DEFAULT 'pending',
    priority        smallint    NOT NULL DEFAULT 0,
    attempts        integer     NOT NULL DEFAULT 0,
    max_attempts    integer     NOT NULL,
    available_at    timestamptz NOT NULL DEFAULT now(),
    locked_by       text,
    locked_at       timestamptz,
    lock_expires_at timestamptz,
    dedup_key       text,
    last_error      text,
    completed_at    timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT job_payload_is_object CHECK (jsonb_typeof(payload) = 'object'),
    CONSTRAINT job_attempts_bounds CHECK (attempts >= 0 AND max_attempts >= 1 AND attempts <= max_attempts),
    CONSTRAINT job_succeeded_completed CHECK (status <> 'succeeded' OR completed_at IS NOT NULL),
    CONSTRAINT job_lock_iff_running CHECK (
        (status = 'running' AND locked_by IS NOT NULL AND locked_at IS NOT NULL AND lock_expires_at IS NOT NULL)
        OR
        (status <> 'running' AND locked_by IS NULL AND locked_at IS NULL AND lock_expires_at IS NULL)
    )
);

-- A duplicate enqueue while an equivalent job is pending or running is a no-op.
CREATE UNIQUE INDEX job_dedup_active ON job (dedup_key) WHERE status IN ('pending', 'running');

-- Claim order.
CREATE INDEX job_claim_order ON job (priority DESC, available_at) WHERE status = 'pending';

-- Recovery of abandoned locks.
CREATE INDEX job_lock_expiry ON job (lock_expires_at) WHERE status = 'running';

REVOKE ALL ON TABLE job FROM PUBLIC;
