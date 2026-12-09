-- AI Security Investigator (PRD 7.7, DATABASE_SCHEMA.md 12). D-4 reversed on 9 December 2026.
-- An investigation never writes findings, assessments or protective actions. It stores the
-- question, the approved tool calls it made, the report built from those results, and the
-- model's explanation kept apart from the evidence.

CREATE TYPE investigation_status AS ENUM ('queued', 'running', 'completed', 'failed');
CREATE TYPE investigation_tool_status AS ENUM ('completed', 'unavailable', 'rejected', 'failed');

CREATE TABLE investigation (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                 uuid NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
    parent_investigation_id uuid REFERENCES investigation (id) ON DELETE RESTRICT,
    question                text NOT NULL,
    status                  investigation_status NOT NULL DEFAULT 'queued',
    -- Entities extracted from the question by deterministic code, not by the model.
    entities                jsonb NOT NULL DEFAULT '{}'::jsonb,
    model_provider          text,
    model_name              text,
    -- Built by code from tool results. The only source of facts.
    report                  jsonb,
    -- Written by the model, stored apart from the report. Explanation only.
    explanation             text,
    guard_notes             jsonb NOT NULL DEFAULT '[]'::jsonb,
    failure_reason          text,
    created_at              timestamptz NOT NULL DEFAULT now(),
    started_at              timestamptz,
    completed_at            timestamptz,
    CONSTRAINT investigation_question_length CHECK (char_length(question) BETWEEN 3 AND 2000),
    CONSTRAINT investigation_failure_reason_length CHECK (failure_reason IS NULL OR char_length(failure_reason) <= 500)
);
CREATE INDEX investigation_user_idx ON investigation (user_id, created_at DESC, id DESC);
CREATE INDEX investigation_parent_idx ON investigation (parent_investigation_id) WHERE parent_investigation_id IS NOT NULL;

CREATE TABLE investigation_tool_call (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    investigation_id uuid NOT NULL REFERENCES investigation (id) ON DELETE RESTRICT,
    seq              integer NOT NULL,
    tool             text NOT NULL,
    input            jsonb NOT NULL DEFAULT '{}'::jsonb,
    status           investigation_tool_status NOT NULL,
    -- The tool's own result. This is the evidence.
    result           jsonb,
    error            text,
    started_at       timestamptz NOT NULL DEFAULT now(),
    finished_at      timestamptz,
    CONSTRAINT investigation_tool_call_seq UNIQUE (investigation_id, seq),
    CONSTRAINT investigation_tool_call_seq_positive CHECK (seq >= 1)
);
