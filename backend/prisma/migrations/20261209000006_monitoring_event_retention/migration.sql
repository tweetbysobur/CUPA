-- Monitoring event retention (D-10: 90 days). The retention role is the only role that will be granted DELETE on
-- monitoring_event. This guard stops it from deleting an event younger than 90 days, whatever period the app
-- passes. The table owner is not restricted, so migrations and test cleanup keep working. Updates stay refused
-- by monitoring_event_immutable. Runs are not pruned, so events never lose their run.
CREATE FUNCTION monitoring_event_retention_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'cupa_retention' AND OLD.created_at >= now() - interval '90 days' THEN
    RAISE EXCEPTION 'monitoring_event rows are kept for at least 90 days' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER monitoring_event_retention_guard BEFORE DELETE ON monitoring_event FOR EACH ROW EXECUTE FUNCTION monitoring_event_retention_guard();
