-- Account audit history (DATABASE_SCHEMA.md 16.1, SECURITY_MODEL.md 17).
-- Append-only for every database role. The only delete path is the retention role, and only for rows
-- older than one year. This guards against application faults. It is not cryptographic immutability.
CREATE TABLE audit_log (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at        timestamptz NOT NULL DEFAULT now(),
  actor_type         text NOT NULL,
  actor_id           text,
  -- The user the event concerns. Set by the server. Not a foreign key, so rows outlive account handling.
  subject_user_id    uuid,
  action             text NOT NULL,
  category           text NOT NULL,
  target_type        text,
  target_id          text,
  outcome            text NOT NULL,
  detail             jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_model_generated boolean NOT NULL DEFAULT false,
  CONSTRAINT audit_log_actor CHECK (actor_type IN ('user', 'system', 'worker', 'operator')),
  CONSTRAINT audit_log_outcome CHECK (outcome IN ('success', 'failure', 'refused')),
  CONSTRAINT audit_log_action CHECK (action ~ '^[a-z_]{1,40}\.[a-z_]{1,40}$'),
  CONSTRAINT audit_log_category CHECK (category ~ '^[a-z_]{1,40}$'),
  CONSTRAINT audit_log_detail CHECK (jsonb_typeof(detail) = 'object' AND pg_column_size(detail) <= 2048),
  CONSTRAINT audit_log_target CHECK ((target_type IS NULL) = (target_id IS NULL))
);
CREATE INDEX audit_log_subject_idx ON audit_log (subject_user_id, occurred_at DESC, id DESC);
CREATE INDEX audit_log_subject_category_idx ON audit_log (subject_user_id, category, occurred_at DESC, id DESC);
CREATE INDEX audit_log_occurred_idx ON audit_log (occurred_at);

-- No update, ever. Delete only by the retention role, and only after one year, whatever period it is told to use.
CREATE FUNCTION audit_log_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'audit_log rows cannot be updated' USING ERRCODE = '42501';
  ELSIF TG_OP = 'DELETE' THEN
    IF current_user <> 'cupa_retention' THEN
      RAISE EXCEPTION 'audit_log rows can only be deleted by the retention role' USING ERRCODE = '42501';
    END IF;
    IF OLD.occurred_at >= now() - interval '365 days' THEN
      RAISE EXCEPTION 'audit_log rows are kept for at least one year' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_log cannot be truncated' USING ERRCODE = '42501';
END;
$$;
CREATE TRIGGER audit_log_row_guard BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_guard();
CREATE TRIGGER audit_log_truncate_guard BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION audit_log_guard();
