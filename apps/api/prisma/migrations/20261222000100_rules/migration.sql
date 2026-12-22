-- Rules the database enforces itself, so that a mistake in the application
-- cannot get past them.

-- Numbers come from a table, not a sequence, so that work which is cancelled
-- (such as an import preview) does not use any up.
INSERT INTO counters (name, value) VALUES ('person_ref', 0), ('member_no', 0);

-- People --------------------------------------------------------------------

ALTER TABLE persons
  ADD CONSTRAINT death_not_before_birth
    CHECK (death_date IS NULL OR birth_date IS NULL OR birth_precision <> 'EXACT' OR death_date >= birth_date),
  ADD CONSTRAINT death_details_only_if_deceased
    CHECK (is_deceased OR (death_date IS NULL AND burial_place IS NULL AND tribute IS NULL));

-- Parents and children ------------------------------------------------------

ALTER TABLE parent_child
  ADD CONSTRAINT not_own_parent CHECK (parent_id <> child_id);

CREATE FUNCTION check_parent_child() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- One relationship change at a time, so two simultaneous inserts cannot
  -- together create a loop.
  PERFORM pg_advisory_xact_lock(7201);

  IF EXISTS (
    WITH RECURSIVE ancestors(id) AS (
      SELECT parent_id FROM parent_child WHERE child_id = NEW.parent_id AND id <> NEW.id
      UNION
      SELECT pc.parent_id FROM parent_child pc JOIN ancestors a ON pc.child_id = a.id WHERE pc.id <> NEW.id
    )
    SELECT 1 FROM ancestors WHERE id = NEW.child_id
  ) THEN
    RAISE EXCEPTION 'relationship_loop' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.kind = 'BIOLOGICAL' THEN
    IF (SELECT count(*) FROM parent_child
        WHERE child_id = NEW.child_id AND kind = 'BIOLOGICAL' AND id <> NEW.id) >= 2 THEN
      RAISE EXCEPTION 'too_many_biological_parents' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM parent_child pc
      JOIN persons p ON p.id = pc.parent_id
      JOIN persons n ON n.id = NEW.parent_id
      WHERE pc.child_id = NEW.child_id AND pc.kind = 'BIOLOGICAL'
        AND pc.id <> NEW.id AND p.gender = n.gender
    ) THEN
      RAISE EXCEPTION 'same_gender_biological_parents' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.marriage_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM marriages
    WHERE id = NEW.marriage_id AND NEW.parent_id IN (partner_a_id, partner_b_id)
  ) THEN
    RAISE EXCEPTION 'marriage_does_not_include_parent' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER parent_child_rules
  BEFORE INSERT OR UPDATE ON parent_child
  FOR EACH ROW EXECUTE FUNCTION check_parent_child();

-- Marriages -----------------------------------------------------------------

ALTER TABLE marriages
  ADD CONSTRAINT two_different_people CHECK (partner_a_id <> partner_b_id),
  ADD CONSTRAINT end_not_before_start CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date);

CREATE UNIQUE INDEX one_open_marriage_per_pair
  ON marriages (LEAST(partner_a_id, partner_b_id), GREATEST(partner_a_id, partner_b_id))
  WHERE status IN ('MARRIED', 'SEPARATED');

-- Tables that can only be added to -------------------------------------------

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is a permanent record and cannot be changed', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER membership_events_permanent
  BEFORE UPDATE OR DELETE ON membership_events
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER membership_events_no_truncate
  BEFORE TRUNCATE ON membership_events EXECUTE FUNCTION refuse_change();

CREATE TRIGGER audit_log_permanent
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON audit_log EXECUTE FUNCTION refuse_change();

-- Audit chain ---------------------------------------------------------------
-- Each row carries a hash of itself and of the row before it, so a change made
-- by someone with full control of the server can still be detected.

CREATE SEQUENCE audit_log_seq;

CREATE FUNCTION audit_row_hash(r audit_log) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT encode(sha256(convert_to(
    jsonb_build_array(
      r.previous_hash, r.id, extract(epoch FROM r.at)::text, r.user_id, r.user_name, r.action,
      r.entity, r.entity_id, r.summary, r.old_values, r.new_values, r.ip
    )::text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION chain_audit_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(7202);
  NEW.id := nextval('audit_log_seq');
  NEW.at := clock_timestamp();
  NEW.previous_hash := COALESCE((SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1), '');
  NEW.hash := audit_row_hash(NEW);
  RETURN NEW;
END $$;

CREATE TRIGGER audit_log_chain
  BEFORE INSERT ON audit_log
  FOR EACH ROW EXECUTE FUNCTION chain_audit_row();

-- Returns the first broken row, or nothing if the log is intact.
CREATE FUNCTION audit_log_first_break() RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT id FROM (
    SELECT a.id, a.hash, a.previous_hash,
           audit_row_hash(a) AS expected,
           COALESCE(lag(a.hash) OVER (ORDER BY a.id), '') AS prior
    FROM audit_log a
  ) t
  WHERE hash <> expected OR previous_hash <> prior
  ORDER BY id LIMIT 1
$$;

-- What the API's own account may do -----------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'family_app') THEN
    RAISE EXCEPTION 'Create the family_app role before running migrations (see README)';
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO family_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  persons, parent_child, marriages, memberships, consents, next_of_kin, skills, person_skills,
  review_flags, import_batches, import_rows, users, user_roles, sessions, policy_settings, files
  TO family_app;
GRANT SELECT, UPDATE ON counters TO family_app;
GRANT SELECT, INSERT ON membership_events, audit_log TO family_app;
GRANT USAGE, SELECT ON SEQUENCE audit_log_seq TO family_app;
