-- School and bursary rules the database enforces itself.

INSERT INTO counters (name, value) VALUES ('bursary_no', 0), ('disbursement_no', 0);

INSERT INTO education_levels (id, name, position)
SELECT gen_random_uuid(), name, position FROM unnest(ARRAY[
  'Pre-primary (PP1 and PP2)', 'Primary (Grade 1 to 6)', 'Junior school (Grade 7 to 9)', 'Senior school (Grade 10 to 12)',
  'Secondary, 8-4-4 (Form 1 to 4)', 'TVET or college', 'University, first degree', 'Postgraduate'
]) WITH ORDINALITY AS level(name, position);

INSERT INTO scoring_criteria (id, name, guidance, max_points, measure, position) VALUES
  (gen_random_uuid(), 'Need at home', 'How hard would it be for this household to pay? Read the household situation.', 40, 'MANUAL', 1),
  (gen_random_uuid(), 'Orphan status', 'Full points when both parents have died, half when one has.', 20, 'ORPHAN', 2),
  (gen_random_uuid(), 'Fee balance', 'More points when more of the year''s fees are still unpaid.', 25, 'FEE_BALANCE', 3),
  (gen_random_uuid(), 'Previous support', 'Full points for a student not helped in the last three years, and fewer for each year they were.', 15, 'PREVIOUS_SUPPORT', 4);

-- School records --------------------------------------------------------------

ALTER TABLE school_records
  ADD CONSTRAINT sensible_year CHECK (year BETWEEN 1950 AND 2200),
  ADD CONSTRAINT amounts_not_negative CHECK (fees_cents >= 0 AND fee_balance_cents >= 0 AND support_cents > 0),
  ADD CONSTRAINT school_details_needed CHECK (state <> 'IN_SCHOOL' OR (school_id IS NOT NULL AND level_id IS NOT NULL AND class_name IS NOT NULL)),
  ADD CONSTRAINT outcome_needed CHECK (state = 'IN_SCHOOL' OR outcome_note IS NOT NULL),
  ADD CONSTRAINT support_reason_needed CHECK (NOT needs_support OR support_reason IS NOT NULL);

-- Applications ----------------------------------------------------------------

ALTER TABLE bursary_applications
  ADD CONSTRAINT sensible_year CHECK (year BETWEEN 1950 AND 2200),
  ADD CONSTRAINT positive_amount CHECK (requested_cents > 0 AND award_cents > 0 AND fee_balance_cents >= 0),
  ADD CONSTRAINT award_within_request CHECK (award_cents <= requested_cents),
  ADD CONSTRAINT award_needed CHECK (status NOT IN ('APPROVED', 'DISBURSED', 'CONFIRMED') OR award_cents IS NOT NULL),
  ADD CONSTRAINT confirmed_by_someone CHECK ((status = 'CONFIRMED') = (confirmed_at IS NOT NULL AND confirmed_by_id IS NOT NULL)),
  ADD CONSTRAINT release_has_reason CHECK ((released_at IS NULL) = (release_reason IS NULL));

-- One application per student and year, not counting an appeal or an award that was never paid.
CREATE UNIQUE INDEX one_bursary_per_year ON bursary_applications (membership_id, year)
  WHERE appeal_of_id IS NULL AND status <> 'CANCELLED';

-- An appeal is about the same student and year, and cannot itself be appealed.
CREATE FUNCTION check_bursary_appeal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM bursary_applications first
    WHERE first.id = NEW.appeal_of_id AND first.appeal_of_id IS NULL
      AND first.membership_id = NEW.membership_id AND first.year = NEW.year
  ) THEN
    RAISE EXCEPTION 'only_one_appeal' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bursary_appeal BEFORE INSERT OR UPDATE OF appeal_of_id, membership_id, year ON bursary_applications
  FOR EACH ROW WHEN (NEW.appeal_of_id IS NOT NULL) EXECUTE FUNCTION check_bursary_appeal();

-- An award needs enough different people to have agreed to that same amount.
-- Once agreed, the award itself never changes.
CREATE FUNCTION check_bursary_award() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) FROM approvals a
      WHERE a.bursary_id = NEW.id AND a.round = NEW.round AND a.decision = 'APPROVE' AND a.amount_cents = NEW.award_cents)
     < GREATEST(1, NEW.approvals_needed) THEN
    RAISE EXCEPTION 'not_enough_approvals' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bursary_is_approved BEFORE INSERT OR UPDATE ON bursary_applications
  FOR EACH ROW WHEN (NEW.status IN ('APPROVED', 'DISBURSED', 'CONFIRMED')) EXECUTE FUNCTION check_bursary_award();

CREATE FUNCTION keep_bursary_award() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.membership_id, NEW.year, NEW.award_cents, NEW.requested_cents, NEW.round, NEW.approvals_needed)
     IS DISTINCT FROM (OLD.membership_id, OLD.year, OLD.award_cents, OLD.requested_cents, OLD.round, OLD.approvals_needed)
     OR NEW.status NOT IN ('APPROVED', 'DISBURSED', 'CONFIRMED', 'CANCELLED') THEN
    RAISE EXCEPTION 'award_is_permanent' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bursary_award_permanent BEFORE UPDATE ON bursary_applications
  FOR EACH ROW WHEN (OLD.status IN ('APPROVED', 'DISBURSED', 'CONFIRMED', 'CANCELLED')) EXECUTE FUNCTION keep_bursary_award();

ALTER TABLE scoring_criteria ADD CONSTRAINT sensible_points CHECK (max_points BETWEEN 1 AND 100);
ALTER TABLE bursary_scores ADD CONSTRAINT points_not_negative CHECK (points >= 0);

-- Payments --------------------------------------------------------------------

ALTER TABLE bursary_disbursements
  ADD CONSTRAINT positive_amount CHECK (amount_cents > 0),
  ADD CONSTRAINT reference_needed CHECK (method = 'CASH' OR reference IS NOT NULL),
  ADD CONSTRAINT payee_reason_needed CHECK (payee_kind = 'SCHOOL' OR payee_reason IS NOT NULL);

CREATE FUNCTION check_disbursement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  application bursary_applications;
BEGIN
  SELECT * INTO application FROM bursary_applications WHERE id = NEW.application_id FOR UPDATE;
  IF application.status <> 'APPROVED' OR application.released_at IS NOT NULL THEN
    RAISE EXCEPTION 'bursary_not_payable' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT COALESCE(sum(amount_cents), 0) FROM bursary_disbursements
      WHERE application_id = NEW.application_id AND reversed_at IS NULL) + NEW.amount_cents > application.award_cents THEN
    RAISE EXCEPTION 'more_than_awarded' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER disbursement_within_award BEFORE INSERT ON bursary_disbursements
  FOR EACH ROW EXECUTE FUNCTION check_disbursement();
CREATE TRIGGER disbursement_permanent BEFORE UPDATE ON bursary_disbursements
  FOR EACH ROW EXECUTE FUNCTION keep_posted_record();

-- Bursaries join the rules made for other money ---------------------------------

ALTER TABLE ledger_entries DROP CONSTRAINT exactly_one_source, ADD CONSTRAINT exactly_one_source
  CHECK (num_nonnulls(payment_id, income_id, expense_id, transfer_id, reversal_id, disbursement_id) = 1);
ALTER TABLE reversals DROP CONSTRAINT exactly_one_source, ADD CONSTRAINT exactly_one_source
  CHECK (num_nonnulls(payment_id, income_id, expense_id, disbursement_id) = 1);
ALTER TABLE approvals DROP CONSTRAINT exactly_one_request, ADD CONSTRAINT exactly_one_request
  CHECK (num_nonnulls(expense_id, transfer_id, reversal_id, bursary_id) = 1);
ALTER TABLE approvals
  ADD CONSTRAINT bursary_amount CHECK ((amount_cents IS NOT NULL) = (bursary_id IS NOT NULL AND decision = 'APPROVE')),
  ADD CONSTRAINT only_bursaries_wait CHECK (decision <> 'DEFER' OR bursary_id IS NOT NULL);

CREATE UNIQUE INDEX one_reversal_per_disbursement ON reversals (disbursement_id) WHERE status <> 'REJECTED';

CREATE OR REPLACE FUNCTION check_approver() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id = COALESCE(
    (SELECT requested_by_id FROM expenses WHERE id = NEW.expense_id),
    (SELECT requested_by_id FROM fund_transfers WHERE id = NEW.transfer_id),
    (SELECT requested_by_id FROM reversals WHERE id = NEW.reversal_id),
    (SELECT created_by_id FROM bursary_applications WHERE id = NEW.bursary_id)
  ) THEN
    RAISE EXCEPTION 'not_own_request' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER fund_not_overspent ON ledger_entries;
CREATE TRIGGER fund_not_overspent BEFORE INSERT ON ledger_entries
  FOR EACH ROW WHEN (NEW.amount_cents < 0 AND NEW.kind IN ('EXPENSE', 'TRANSFER', 'BURSARY'))
  EXECUTE FUNCTION check_fund_balance();

-- What the API's own account may do ---------------------------------------------

GRANT SELECT, INSERT, UPDATE ON education_levels, schools, school_records, scoring_criteria, bursary_disbursements, notices TO family_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON bursary_applications, bursary_scores TO family_app;
