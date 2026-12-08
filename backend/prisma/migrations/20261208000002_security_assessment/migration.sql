-- Phase 5 and 6: Threat Detection and Deterministic Risk Assessment.
-- DATABASE_SCHEMA.md 8.2 to 9.5 and 14.4.
--
-- The database guarantees the three user-facing classes:
--   * an unavailable check never carries an outcome, so it can never read as clean;
--   * a finding can only rest on a completed check with a finding outcome;
--   * a risk assessment links every check it used, by role, and the role must match the check.
-- Model output has no write path to any of these tables.

-- 1. Enums
CREATE TYPE security_target_type AS ENUM ('wallet', 'token', 'contract', 'transaction', 'approval');
CREATE TYPE security_check_status AS ENUM ('completed', 'unavailable');
CREATE TYPE security_check_outcome AS ENUM ('confirmed_finding', 'potential_risk', 'no_issue_detected');
CREATE TYPE security_unavailable_reason AS ENUM (
    'unsupported_network', 'unsupported_asset', 'unsupported_capability', 'provider_timeout', 'provider_error',
    'rate_limited', 'invalid_response', 'missing_data', 'stale_data', 'incomplete_indexing'
);
CREATE TYPE security_confidence AS ENUM ('high', 'medium', 'low');
CREATE TYPE security_freshness AS ENUM ('current', 'stale');
CREATE TYPE finding_classification AS ENUM ('confirmed_finding', 'potential_risk');
CREATE TYPE risk_category AS ENUM ('critical', 'high', 'medium', 'low', 'informational');
CREATE TYPE finding_status AS ENUM ('open', 'resolved', 'superseded');
CREATE TYPE risk_assessment_check_role AS ENUM ('contributing', 'completed_no_issue', 'unavailable');

-- 2. Evidence: what a provider returned, as normalised by its adapter. Append-only.
CREATE TABLE evidence (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    network_id    text NOT NULL REFERENCES network (id) ON DELETE RESTRICT,
    provider_id   text NOT NULL,
    capability    text NOT NULL,
    target_ref    text NOT NULL,
    retrieved_at  timestamptz NOT NULL,
    data          jsonb NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT evidence_id_network_key UNIQUE (id, network_id),
    CONSTRAINT evidence_data_object CHECK (jsonb_typeof(data) = 'object')
);

-- 3. Check registry
CREATE TABLE check_definition (
    id           text NOT NULL,
    version      integer NOT NULL,
    check_type   text NOT NULL,
    ecosystem    ecosystem,
    description  text NOT NULL,
    active       boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (id, version)
);

-- 4. One run of one check against one target
CREATE TABLE security_check (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    check_id            text NOT NULL,
    check_version       integer NOT NULL,
    network_id          text NOT NULL REFERENCES network (id) ON DELETE RESTRICT,
    target_type         security_target_type NOT NULL,
    target_ref          text NOT NULL,
    wallet_network_id   uuid,
    status              security_check_status NOT NULL,
    outcome             security_check_outcome,
    unavailable_reason  security_unavailable_reason,
    failure_detail      text,
    confidence          security_confidence,
    freshness           security_freshness NOT NULL DEFAULT 'current',
    -- What the rule saw, for the explanation. Deterministic rule output, never model text.
    detail              jsonb NOT NULL DEFAULT '{}'::jsonb,
    retrieved_at        timestamptz,
    run_key             text NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT security_check_definition_fkey FOREIGN KEY (check_id, check_version)
        REFERENCES check_definition (id, version) ON DELETE RESTRICT,
    CONSTRAINT security_check_wallet_network_fkey FOREIGN KEY (wallet_network_id, network_id)
        REFERENCES wallet_network (id, network_id) ON DELETE RESTRICT,
    CONSTRAINT security_check_run_key UNIQUE (run_key),
    CONSTRAINT security_check_id_network_key UNIQUE (id, network_id),
    CONSTRAINT security_check_completed_shape CHECK (
        (status = 'completed' AND outcome IS NOT NULL AND unavailable_reason IS NULL)
        OR (status = 'unavailable' AND outcome IS NULL AND unavailable_reason IS NOT NULL)
    ),
    CONSTRAINT security_check_detail_object CHECK (jsonb_typeof(detail) = 'object')
);
CREATE INDEX security_check_scope_idx ON security_check (wallet_network_id, created_at DESC);

CREATE FUNCTION security_check_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'security_check rows are append-only' USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER security_check_immutable BEFORE UPDATE ON security_check FOR EACH ROW EXECUTE FUNCTION security_check_immutable();

CREATE TABLE security_check_evidence (
    security_check_id  uuid NOT NULL,
    evidence_id        uuid NOT NULL,
    network_id         text NOT NULL,
    PRIMARY KEY (security_check_id, evidence_id),
    CONSTRAINT security_check_evidence_check_fkey FOREIGN KEY (security_check_id, network_id)
        REFERENCES security_check (id, network_id) ON DELETE CASCADE,
    CONSTRAINT security_check_evidence_evidence_fkey FOREIGN KEY (evidence_id, network_id)
        REFERENCES evidence (id, network_id) ON DELETE RESTRICT
);

CREATE FUNCTION evidence_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER evidence_immutable BEFORE UPDATE ON evidence FOR EACH ROW EXECUTE FUNCTION evidence_immutable();

-- 5. Findings: one stable identity per issue per scope
CREATE TABLE security_finding (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    finding_key        text NOT NULL,
    network_id         text NOT NULL REFERENCES network (id) ON DELETE RESTRICT,
    wallet_network_id  uuid,
    first_check_id     uuid NOT NULL,
    latest_check_id    uuid NOT NULL,
    classification     finding_classification NOT NULL,
    severity           risk_category NOT NULL,
    title              text NOT NULL,
    uncertainty_note   text,
    status             finding_status NOT NULL DEFAULT 'open',
    first_seen_at      timestamptz NOT NULL,
    last_seen_at       timestamptz NOT NULL,
    resolved_at        timestamptz,
    resolution_check_id uuid,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT security_finding_wallet_network_fkey FOREIGN KEY (wallet_network_id, network_id)
        REFERENCES wallet_network (id, network_id) ON DELETE RESTRICT,
    CONSTRAINT security_finding_first_check_fkey FOREIGN KEY (first_check_id, network_id)
        REFERENCES security_check (id, network_id) ON DELETE RESTRICT,
    CONSTRAINT security_finding_latest_check_fkey FOREIGN KEY (latest_check_id, network_id)
        REFERENCES security_check (id, network_id) ON DELETE RESTRICT,
    CONSTRAINT security_finding_resolution_check_fkey FOREIGN KEY (resolution_check_id, network_id)
        REFERENCES security_check (id, network_id) ON DELETE RESTRICT,
    CONSTRAINT security_finding_uncertainty CHECK (classification <> 'potential_risk' OR uncertainty_note IS NOT NULL),
    CONSTRAINT security_finding_resolved CHECK (status <> 'resolved' OR (resolved_at IS NOT NULL AND resolution_check_id IS NOT NULL)),
    CONSTRAINT security_finding_seen_order CHECK (first_seen_at <= last_seen_at)
);
CREATE UNIQUE INDEX security_finding_open_key ON security_finding (finding_key, wallet_network_id) NULLS NOT DISTINCT WHERE status = 'open';
CREATE INDEX security_finding_scope_idx ON security_finding (wallet_network_id, status);

-- A finding rests only on completed checks with a finding outcome, of one target.
-- It is resolved only by a later completed no-issue check of the same target: never by missing data.
CREATE FUNCTION security_finding_matches_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    f security_check;
    l security_check;
    r security_check;
BEGIN
    SELECT * INTO f FROM security_check WHERE id = NEW.first_check_id;
    SELECT * INTO l FROM security_check WHERE id = NEW.latest_check_id;
    IF f.status <> 'completed' OR f.outcome NOT IN ('confirmed_finding', 'potential_risk')
       OR l.status <> 'completed' OR l.outcome NOT IN ('confirmed_finding', 'potential_risk') THEN
        RAISE EXCEPTION 'a finding needs completed checks with a finding outcome' USING ERRCODE = 'check_violation';
    END IF;
    IF l.outcome::text <> NEW.classification::text THEN
        RAISE EXCEPTION 'finding classification must equal the latest check outcome' USING ERRCODE = 'check_violation';
    END IF;
    IF f.check_id <> l.check_id OR f.target_type <> l.target_type OR f.target_ref <> l.target_ref
       OR f.wallet_network_id IS DISTINCT FROM NEW.wallet_network_id OR l.wallet_network_id IS DISTINCT FROM NEW.wallet_network_id
       OR l.created_at < f.created_at THEN
        RAISE EXCEPTION 'finding checks must share one target and scope' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.resolution_check_id IS NOT NULL THEN
        SELECT * INTO r FROM security_check WHERE id = NEW.resolution_check_id;
        IF r.status <> 'completed' OR r.outcome <> 'no_issue_detected' OR r.check_id <> l.check_id
           OR r.target_ref <> l.target_ref OR r.wallet_network_id IS DISTINCT FROM NEW.wallet_network_id
           OR r.created_at < l.created_at THEN
            RAISE EXCEPTION 'a finding is resolved only by a later completed no-issue check of the same target' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.first_check_id <> OLD.first_check_id OR NEW.finding_key <> OLD.finding_key OR NEW.network_id <> OLD.network_id
           OR NEW.wallet_network_id IS DISTINCT FROM OLD.wallet_network_id THEN
            RAISE EXCEPTION 'finding identity is immutable' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD.status <> 'open' THEN
            RAISE EXCEPTION 'a closed finding cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER security_finding_matches_check BEFORE INSERT OR UPDATE ON security_finding FOR EACH ROW EXECUTE FUNCTION security_finding_matches_check();

-- 6. Scoring versions (provisional until D-19)
CREATE TABLE scoring_version (
    id               text PRIMARY KEY,
    rules_reference  text NOT NULL,
    provisional      boolean NOT NULL DEFAULT true,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE scoring_category_range (
    scoring_version_id  text NOT NULL REFERENCES scoring_version (id) ON DELETE RESTRICT,
    category            risk_category NOT NULL,
    min_score           smallint NOT NULL,
    max_score           smallint NOT NULL,
    PRIMARY KEY (scoring_version_id, category),
    CONSTRAINT scoring_category_range_bounds CHECK (0 <= min_score AND min_score <= max_score AND max_score <= 100)
);

-- 7. Risk assessments
CREATE TABLE risk_assessment (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    target_type         security_target_type NOT NULL,
    target_ref          text NOT NULL,
    network_id          text NOT NULL REFERENCES network (id) ON DELETE RESTRICT,
    wallet_network_id   uuid,
    score               smallint NOT NULL,
    category            risk_category NOT NULL,
    scoring_version_id  text NOT NULL REFERENCES scoring_version (id) ON DELETE RESTRICT,
    explanation         jsonb NOT NULL,
    calculated_at       timestamptz NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT risk_assessment_wallet_network_fkey FOREIGN KEY (wallet_network_id, network_id)
        REFERENCES wallet_network (id, network_id) ON DELETE RESTRICT,
    CONSTRAINT risk_assessment_id_network_key UNIQUE (id, network_id),
    CONSTRAINT risk_assessment_score_range CHECK (score BETWEEN 0 AND 100),
    CONSTRAINT risk_assessment_explanation_object CHECK (jsonb_typeof(explanation) = 'object')
);
CREATE INDEX risk_assessment_scope_idx ON risk_assessment (wallet_network_id, calculated_at DESC);

CREATE FUNCTION risk_assessment_category_matches() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'risk_assessment rows are append-only' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM scoring_category_range
        WHERE scoring_version_id = NEW.scoring_version_id AND category = NEW.category
          AND NEW.score BETWEEN min_score AND max_score
    ) THEN
        RAISE EXCEPTION 'score % is not in category % for version %', NEW.score, NEW.category, NEW.scoring_version_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER risk_assessment_category_matches BEFORE INSERT OR UPDATE ON risk_assessment FOR EACH ROW EXECUTE FUNCTION risk_assessment_category_matches();

-- A version cannot change once an assessment uses it.
CREATE FUNCTION scoring_version_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    -- Read through jsonb: the two tables name the version column differently.
    v text := COALESCE(to_jsonb(OLD)->>'scoring_version_id', to_jsonb(OLD)->>'id');
BEGIN
    IF EXISTS (SELECT 1 FROM risk_assessment WHERE scoring_version_id = v) THEN
        RAISE EXCEPTION 'scoring version % is in use and cannot change', v USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;
CREATE TRIGGER scoring_version_frozen BEFORE UPDATE OR DELETE ON scoring_version FOR EACH ROW EXECUTE FUNCTION scoring_version_frozen();
CREATE TRIGGER scoring_category_range_frozen BEFORE UPDATE OR DELETE ON scoring_category_range FOR EACH ROW EXECUTE FUNCTION scoring_version_frozen();

CREATE TABLE risk_assessment_check (
    risk_assessment_id  uuid NOT NULL,
    security_check_id   uuid NOT NULL,
    network_id          text NOT NULL,
    role                risk_assessment_check_role NOT NULL,
    PRIMARY KEY (risk_assessment_id, security_check_id),
    CONSTRAINT risk_assessment_check_assessment_fkey FOREIGN KEY (risk_assessment_id, network_id)
        REFERENCES risk_assessment (id, network_id) ON DELETE CASCADE,
    CONSTRAINT risk_assessment_check_check_fkey FOREIGN KEY (security_check_id, network_id)
        REFERENCES security_check (id, network_id) ON DELETE RESTRICT
);

-- The role must match the check: an unavailable check can never count as completed or clean.
CREATE FUNCTION risk_assessment_check_role() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    c security_check;
    a risk_assessment;
BEGIN
    SELECT * INTO c FROM security_check WHERE id = NEW.security_check_id;
    SELECT * INTO a FROM risk_assessment WHERE id = NEW.risk_assessment_id;
    IF NOT (
        (NEW.role = 'contributing' AND c.status = 'completed' AND c.outcome IN ('confirmed_finding', 'potential_risk'))
        OR (NEW.role = 'completed_no_issue' AND c.status = 'completed' AND c.outcome = 'no_issue_detected')
        OR (NEW.role = 'unavailable' AND c.status = 'unavailable')
    ) THEN
        RAISE EXCEPTION 'role % does not match the check', NEW.role USING ERRCODE = 'check_violation';
    END IF;
    -- Scope: a wallet-scoped check belongs to the assessment's wallet network. Public checks may be used by any assessment.
    IF c.wallet_network_id IS NOT NULL AND c.wallet_network_id IS DISTINCT FROM a.wallet_network_id THEN
        RAISE EXCEPTION 'check belongs to another wallet network' USING ERRCODE = 'check_violation';
    END IF;
    IF c.target_type = a.target_type AND c.target_ref <> a.target_ref THEN
        RAISE EXCEPTION 'check target does not match the assessment' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER risk_assessment_check_role BEFORE INSERT OR UPDATE ON risk_assessment_check FOR EACH ROW EXECUTE FUNCTION risk_assessment_check_role();

-- 8. Reference data
INSERT INTO scoring_version (id, rules_reference, provisional)
VALUES ('v1-provisional', 'backend/src/modules/security/scoring.js (SCORING_V1)', true);
INSERT INTO scoring_category_range (scoring_version_id, category, min_score, max_score) VALUES
    ('v1-provisional', 'informational', 0, 0),
    ('v1-provisional', 'low', 1, 34),
    ('v1-provisional', 'medium', 35, 59),
    ('v1-provisional', 'high', 60, 79),
    ('v1-provisional', 'critical', 80, 100);

INSERT INTO check_definition (id, version, check_type, ecosystem, description) VALUES
    ('wallet_address_reputation', 1, 'address_security', NULL, 'Provider-reported reputation flags for the wallet address.'),
    ('approval_spender_risk', 1, 'approval', 'evm', 'Risk signals for a token approval and its spender, with an on-chain allowance read where available.'),
    ('held_token_security', 1, 'token_security', NULL, 'Provider-reported contract risk flags for a token the wallet holds.');
