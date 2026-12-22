-- Well-being, event and message rules the database enforces itself.

INSERT INTO counters (name, value) VALUES ('case_no', 0);

-- Only active members receive support ------------------------------------------

CREATE FUNCTION require_active_member() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM memberships WHERE id = NEW.membership_id) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'support_needs_active_member' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER need_active_member BEFORE INSERT ON welfare_needs
  FOR EACH ROW EXECUTE FUNCTION require_active_member();
CREATE TRIGGER case_active_member BEFORE INSERT ON welfare_cases
  FOR EACH ROW EXECUTE FUNCTION require_active_member();
CREATE TRIGGER plan_active_member BEFORE INSERT ON check_in_plans
  FOR EACH ROW EXECUTE FUNCTION require_active_member();

CREATE FUNCTION check_case_support() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  own welfare_cases;
BEGIN
  SELECT * INTO own FROM welfare_cases WHERE id = NEW.case_id FOR UPDATE;
  IF own.status <> 'OPEN' THEN
    RAISE EXCEPTION 'case_is_closed' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT status FROM memberships WHERE id = own.membership_id) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'support_needs_active_member' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER support_allowed BEFORE INSERT ON case_support
  FOR EACH ROW EXECUTE FUNCTION check_case_support();

-- Money spent on a member's welfare is checked when it is asked for, approved and paid.
CREATE FUNCTION check_expense_beneficiary() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM memberships WHERE id = NEW.beneficiary_id) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'support_needs_active_member' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER expense_beneficiary_active BEFORE UPDATE OF status ON expenses
  FOR EACH ROW WHEN (NEW.beneficiary_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status
                     AND NEW.status IN ('SUBMITTED', 'APPROVED', 'PAID'))
  EXECUTE FUNCTION check_expense_beneficiary();

-- Needs, cases and check-ins ---------------------------------------------------

ALTER TABLE welfare_needs ADD CONSTRAINT end_not_before_start CHECK (ended_on >= since);
CREATE UNIQUE INDEX one_open_need ON welfare_needs (membership_id, kind) WHERE ended_on IS NULL AND kind <> 'OTHER';

ALTER TABLE welfare_cases ADD CONSTRAINT closed_with_outcome
  CHECK ((status = 'CLOSED') = (closed_on IS NOT NULL AND outcome_encrypted IS NOT NULL));
ALTER TABLE case_support ADD CONSTRAINT positive_amount CHECK (value_cents > 0);

ALTER TABLE check_in_plans ADD CONSTRAINT sensible_interval CHECK (every_days BETWEEN 1 AND 366);
CREATE UNIQUE INDEX one_check_in_plan ON check_in_plans (membership_id, reason) WHERE ended_on IS NULL;

ALTER TABLE events ADD CONSTRAINT cancelled_with_reason CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL));

-- What the API's own account may do ---------------------------------------------
-- Support given and check-ins done can be added, but never changed or removed.

GRANT SELECT, INSERT ON case_support, check_ins TO family_app;
GRANT SELECT, INSERT, UPDATE ON welfare_needs, welfare_cases, check_in_plans, events, announcements, notifications TO family_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON event_attendance, directory_entries, notification_preferences TO family_app;
