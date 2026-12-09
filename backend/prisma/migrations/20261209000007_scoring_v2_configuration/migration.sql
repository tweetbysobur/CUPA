-- D-19 scoring v2 configuration (approved 9 December 2026).
-- 1. scoring_version.parameters holds the numeric parameters of a version. It stays NULL for v1-provisional, which is
--    in use, frozen and defined in code (SCORING_V1). Nothing about v1 changes.
-- 2. scoring_activation is the append-only history of which version is active. Separate from audit_log.
-- 3. v2-provisional is registered with the same ranges as v1. v1 is recorded as the active version, so applying this
--    migration changes no behaviour. Activating v2 is a separate, approved step (scripts/scoring-config.js).
-- 4. Existing accounts keep their notification minimum severity (low). New accounts get the new default in code.

ALTER TABLE scoring_version ADD COLUMN parameters jsonb;
ALTER TABLE scoring_version ADD CONSTRAINT scoring_version_parameters_object CHECK (parameters IS NULL OR jsonb_typeof(parameters) = 'object');

-- Returns NULL when the version's parameters and ranges satisfy every scoring invariant, otherwise the first problem.
CREATE FUNCTION scoring_parameters_error(v text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  p jsonb;
  cats text[] := ARRAY['informational', 'low', 'medium', 'high', 'critical'];
  c text;
  prev_base int := -1;
  base int;
  extra_max int;
  penalty int;
  r record;
  next_min int := 0;
  rmin int;
  rmax int;
BEGIN
  SELECT parameters INTO p FROM scoring_version WHERE id = v;
  IF NOT FOUND THEN RETURN 'version does not exist'; END IF;
  IF p IS NULL THEN RETURN 'version has no parameters'; END IF;
  IF p->>'engine' IS DISTINCT FROM 'v2' THEN RETURN 'engine must be v2'; END IF;
  IF jsonb_typeof(p->'basePoints') IS DISTINCT FROM 'object' THEN RETURN 'basePoints must be an object'; END IF;
  FOR r IN SELECT jsonb_typeof(p->k) AS t, k FROM unnest(ARRAY['extraPerGroup', 'extraMax', 'lowConfidencePenalty', 'carryForwardMaxAgeDays']) k LOOP
    IF r.t IS DISTINCT FROM 'number' OR (p->>r.k) !~ '^[0-9]+$' THEN RETURN r.k || ' must be a whole number'; END IF;
  END LOOP;
  extra_max := (p->>'extraMax')::int;
  penalty := (p->>'lowConfidencePenalty')::int;
  IF (p->>'extraPerGroup')::int > 5 THEN RETURN 'extraPerGroup must be 0 to 5'; END IF;
  IF extra_max > 15 THEN RETURN 'extraMax must be 0 to 15'; END IF;
  IF penalty > 10 THEN RETURN 'lowConfidencePenalty must be 0 to 10'; END IF;
  IF (p->>'carryForwardMaxAgeDays')::int NOT BETWEEN 1 AND 365 THEN RETURN 'carryForwardMaxAgeDays must be 1 to 365'; END IF;
  IF p->>'potentialOnlyCap' IS DISTINCT FROM 'high' THEN RETURN 'potentialOnlyCap must be high'; END IF;
  IF p->>'criticalRequires' NOT IN ('any_confirmed', 'confirmed_critical') THEN RETURN 'criticalRequires is not recognised'; END IF;

  -- Ranges cover 0 to 100 exactly once, in category order.
  FOR r IN SELECT category::text AS category, min_score, max_score FROM scoring_category_range WHERE scoring_version_id = v ORDER BY min_score LOOP
    IF r.min_score <> next_min THEN RETURN 'ranges must cover 0 to 100 with no gap or overlap'; END IF;
    next_min := r.max_score + 1;
  END LOOP;
  IF next_min <> 101 THEN RETURN 'ranges must cover 0 to 100 with no gap or overlap'; END IF;
  IF (SELECT count(*) FROM scoring_category_range WHERE scoring_version_id = v) <> 5 THEN RETURN 'all five categories need a range'; END IF;

  FOREACH c IN ARRAY cats LOOP
    IF jsonb_typeof(p->'basePoints'->c) IS DISTINCT FROM 'number' OR (p->'basePoints'->>c) !~ '^[0-9]+$' THEN RETURN 'basePoints.' || c || ' must be a whole number'; END IF;
    base := (p->'basePoints'->>c)::int;
    SELECT min_score, max_score INTO rmin, rmax FROM scoring_category_range WHERE scoring_version_id = v AND category::text = c;
    IF base <= prev_base THEN RETURN 'base points must strictly increase'; END IF;
    prev_base := base;
    IF c = 'informational' THEN
      IF base <> 0 OR rmin <> 0 OR rmax <> 0 THEN RETURN 'informational must be 0 only'; END IF;
    ELSE
      IF base < rmin OR base + extra_max > rmax THEN RETURN c || ': base plus extra maximum must stay inside its range'; END IF;
      IF base - penalty < rmin THEN RETURN c || ': base minus the low-confidence penalty must stay inside its range'; END IF;
    END IF;
  END LOOP;
  SELECT min_score INTO rmin FROM scoring_category_range WHERE scoring_version_id = v AND category::text = 'critical';
  IF rmin < 80 THEN RETURN 'the critical range must start at 80 or higher'; END IF;
  RETURN NULL;
END;
$$;

CREATE TABLE scoring_activation (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                 bigint GENERATED ALWAYS AS IDENTITY,
  scoring_version_id  text NOT NULL REFERENCES scoring_version (id) ON DELETE RESTRICT,
  kind                text NOT NULL,
  previous_version_id text REFERENCES scoring_version (id) ON DELETE RESTRICT,
  activated_by        text NOT NULL,
  approved_by         text NOT NULL,
  reason              text NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scoring_activation_kind CHECK (kind IN ('initial', 'activate', 'rollback')),
  CONSTRAINT scoring_activation_actor CHECK (activated_by ~ '^[a-z0-9][a-z0-9_.:-]{0,79}$' AND approved_by ~ '^[a-z0-9][a-z0-9_.:-]{0,79}$'),
  CONSTRAINT scoring_activation_reason CHECK (char_length(reason) BETWEEN 10 AND 500),
  CONSTRAINT scoring_activation_previous CHECK ((kind = 'initial') = (previous_version_id IS NULL))
);
CREATE UNIQUE INDEX scoring_activation_seq_idx ON scoring_activation (seq);

-- Append only for every role, the owner included.
CREATE FUNCTION scoring_activation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'scoring_activation is append-only' USING ERRCODE = '42501';
END;
$$;
CREATE TRIGGER scoring_activation_row_guard BEFORE UPDATE OR DELETE ON scoring_activation FOR EACH ROW EXECUTE FUNCTION scoring_activation_guard();
CREATE TRIGGER scoring_activation_truncate_guard BEFORE TRUNCATE ON scoring_activation FOR EACH STATEMENT EXECUTE FUNCTION scoring_activation_guard();

-- What an activation may be.
CREATE FUNCTION scoring_activation_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  current_id text;
  problem text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('scoring_activation'));
  SELECT scoring_version_id INTO current_id FROM scoring_activation ORDER BY seq DESC LIMIT 1;
  IF NEW.kind = 'initial' THEN
    IF current_id IS NOT NULL THEN RAISE EXCEPTION 'an initial activation already exists' USING ERRCODE = 'check_violation'; END IF;
    RETURN NEW;
  END IF;
  IF current_id IS NULL THEN RAISE EXCEPTION 'no active version to replace' USING ERRCODE = 'check_violation'; END IF;
  IF NEW.previous_version_id IS DISTINCT FROM current_id THEN RAISE EXCEPTION 'previous version must be the active version %', current_id USING ERRCODE = 'check_violation'; END IF;
  IF NEW.scoring_version_id = current_id THEN RAISE EXCEPTION 'that version is already active' USING ERRCODE = 'check_violation'; END IF;
  IF NEW.activated_by = NEW.approved_by THEN RAISE EXCEPTION 'the approver must differ from the person who activates' USING ERRCODE = 'check_violation'; END IF;
  IF NEW.kind = 'activate' THEN
    IF EXISTS (SELECT 1 FROM scoring_activation WHERE scoring_version_id = NEW.scoring_version_id) THEN
      RAISE EXCEPTION 'version % was activated before, use a rollback', NEW.scoring_version_id USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM scoring_activation WHERE scoring_version_id = NEW.scoring_version_id) THEN
      RAISE EXCEPTION 'a rollback needs a version that was activated before' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  -- Parameters are checked for every version that has them (v1 keeps its definition in code).
  IF EXISTS (SELECT 1 FROM scoring_version WHERE id = NEW.scoring_version_id AND parameters IS NOT NULL) OR NEW.kind = 'activate' THEN
    problem := scoring_parameters_error(NEW.scoring_version_id);
    IF problem IS NOT NULL THEN RAISE EXCEPTION 'scoring version % is invalid: %', NEW.scoring_version_id, problem USING ERRCODE = 'check_violation'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER scoring_activation_check BEFORE INSERT ON scoring_activation FOR EACH ROW EXECUTE FUNCTION scoring_activation_check();

-- A version that was ever activated cannot be edited or deleted, whether or not an assessment used it yet.
CREATE FUNCTION scoring_version_activated_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v text := COALESCE(to_jsonb(OLD)->>'scoring_version_id', to_jsonb(OLD)->>'id');
BEGIN
  IF EXISTS (SELECT 1 FROM scoring_activation WHERE scoring_version_id = v) THEN
    RAISE EXCEPTION 'scoring version % was activated and cannot change', v USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
CREATE TRIGGER scoring_version_activated_frozen BEFORE UPDATE OR DELETE ON scoring_version FOR EACH ROW EXECUTE FUNCTION scoring_version_activated_frozen();
CREATE TRIGGER scoring_category_range_activated_frozen BEFORE UPDATE OR DELETE ON scoring_category_range FOR EACH ROW EXECUTE FUNCTION scoring_version_activated_frozen();

-- Reference data. v2 uses every v1 weight and range.
INSERT INTO scoring_version (id, rules_reference, provisional, parameters) VALUES (
  'v2-provisional', 'backend/src/modules/security/scoring-v2.js (D-19, D23_SCORING_AUDIT.md section K)', true,
  '{"engine":"v2","basePoints":{"informational":0,"low":20,"medium":45,"high":65,"critical":85},"extraPerGroup":3,"extraMax":10,"lowConfidencePenalty":5,"potentialOnlyCap":"high","criticalRequires":"any_confirmed","carryForwardMaxAgeDays":30}'::jsonb);
INSERT INTO scoring_category_range (scoring_version_id, category, min_score, max_score) VALUES
  ('v2-provisional', 'informational', 0, 0),
  ('v2-provisional', 'low', 1, 34),
  ('v2-provisional', 'medium', 35, 59),
  ('v2-provisional', 'high', 60, 79),
  ('v2-provisional', 'critical', 80, 100);
INSERT INTO scoring_activation (scoring_version_id, kind, activated_by, approved_by, reason)
VALUES ('v1-provisional', 'initial', 'system:migration', 'system:migration', 'Initial record: v1-provisional is the active scoring version.');

-- Existing accounts keep today's behaviour. Without a stored value the code default now applies (medium), so write low.
INSERT INTO notification_preference (user_id, channel, enabled, settings)
SELECT id, 'in_app', true, '{"minSeverity":"low"}'::jsonb FROM app_user
ON CONFLICT (user_id, channel) DO NOTHING;
UPDATE notification_preference SET settings = settings || '{"minSeverity":"low"}'::jsonb
WHERE channel = 'in_app' AND NOT (settings ? 'minSeverity');
