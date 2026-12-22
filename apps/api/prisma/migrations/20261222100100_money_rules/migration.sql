-- Money rules the database enforces itself, so that a mistake in the
-- application cannot get past them.

INSERT INTO counters (name, value)
VALUES ('receipt_no', 0), ('expense_no', 0), ('transfer_no', 0), ('reversal_no', 0);

INSERT INTO funds (id, code, name, kind) VALUES
  (gen_random_uuid(), 'GENERAL', 'General Fund', 'GENERAL'),
  (gen_random_uuid(), 'EDUCATION', 'Education Fund', 'EDUCATION');

INSERT INTO expense_categories (id, name)
SELECT gen_random_uuid(), name FROM unnest(ARRAY[
  'Administration', 'Bank charges', 'Funeral support', 'Medical support', 'Meetings and events', 'Transport', 'Other'
]) AS name;

-- Amounts ---------------------------------------------------------------------

ALTER TABLE contribution_rules ADD CONSTRAINT positive_amount CHECK (amount_cents > 0);
ALTER TABLE charges ADD CONSTRAINT positive_amount CHECK (amount_cents > 0);
ALTER TABLE payments ADD CONSTRAINT positive_amount CHECK (amount_cents > 0);
ALTER TABLE payment_allocations ADD CONSTRAINT positive_amount CHECK (amount_cents > 0);
ALTER TABLE other_income ADD CONSTRAINT positive_amount CHECK (amount_cents > 0);
ALTER TABLE appeals ADD CONSTRAINT positive_amount CHECK (target_cents > 0);
ALTER TABLE budget_lines ADD CONSTRAINT positive_amount CHECK (amount_cents > 0);
ALTER TABLE expenses ADD CONSTRAINT positive_amount CHECK (amount_cents > 0);
ALTER TABLE fund_transfers ADD CONSTRAINT positive_amount CHECK (amount_cents > 0);
ALTER TABLE ledger_entries ADD CONSTRAINT amount_not_zero CHECK (amount_cents <> 0);

-- One source each -------------------------------------------------------------

ALTER TABLE ledger_entries ADD CONSTRAINT exactly_one_source
  CHECK (num_nonnulls(payment_id, income_id, expense_id, transfer_id, reversal_id) = 1);
ALTER TABLE reversals ADD CONSTRAINT exactly_one_source
  CHECK (num_nonnulls(payment_id, income_id, expense_id) = 1);
ALTER TABLE approvals ADD CONSTRAINT exactly_one_request
  CHECK (num_nonnulls(expense_id, transfer_id, reversal_id) = 1);

-- Payments --------------------------------------------------------------------

ALTER TABLE payments
  ADD CONSTRAINT reference_needed CHECK (method = 'CASH' OR reference IS NOT NULL),
  ADD CONSTRAINT one_kind_of_payer CHECK (payer_person_id IS NULL OR payer_name IS NULL);

-- A reversed payment frees its reference, so it can be entered again correctly.
CREATE UNIQUE INDEX payment_reference_used ON payments (method, reference)
  WHERE reversed_at IS NULL AND reference IS NOT NULL;

CREATE FUNCTION check_payment_split() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  payment uuid := CASE WHEN TG_TABLE_NAME = 'payments' THEN NEW.id ELSE (to_jsonb(NEW) ->> 'payment_id')::uuid END;
BEGIN
  IF (SELECT amount_cents FROM payments WHERE id = payment)
     IS DISTINCT FROM (SELECT sum(amount_cents) FROM payment_allocations WHERE payment_id = payment) THEN
    RAISE EXCEPTION 'split_must_equal_payment' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

-- Checked when the transaction ends, once every part of the split is in.
CREATE CONSTRAINT TRIGGER payment_is_split AFTER INSERT ON payments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_payment_split();
CREATE CONSTRAINT TRIGGER split_adds_up AFTER INSERT ON payment_allocations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_payment_split();

-- Posted money records never change. They can only be marked as reversed, once.
CREATE FUNCTION keep_posted_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NULL
     OR to_jsonb(NEW) - 'reversed_at' <> to_jsonb(OLD) - 'reversed_at' THEN
    RAISE EXCEPTION 'posted_record_is_permanent' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_permanent BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION keep_posted_record();
CREATE TRIGGER income_permanent BEFORE UPDATE ON other_income
  FOR EACH ROW EXECUTE FUNCTION keep_posted_record();

CREATE UNIQUE INDEX one_opening_balance ON other_income (fund_id)
  WHERE kind = 'OPENING_BALANCE' AND reversed_at IS NULL;

CREATE UNIQUE INDEX one_exemption ON exemptions
  (membership_id, year, COALESCE(fund_id, '00000000-0000-0000-0000-000000000000'))
  WHERE revoked_at IS NULL;

-- Expenses, transfers and reversals -------------------------------------------

ALTER TABLE expenses ADD CONSTRAINT paid_details CHECK (
  (status = 'PAID') = (paid_on IS NOT NULL AND paid_method IS NOT NULL AND paid_by_id IS NOT NULL)
);
ALTER TABLE fund_transfers ADD CONSTRAINT two_different_funds CHECK (from_fund_id <> to_fund_id);

CREATE UNIQUE INDEX one_reversal_per_payment ON reversals (payment_id) WHERE status <> 'REJECTED';
CREATE UNIQUE INDEX one_reversal_per_income ON reversals (income_id) WHERE status <> 'REJECTED';
CREATE UNIQUE INDEX one_reversal_per_expense ON reversals (expense_id) WHERE status <> 'REJECTED';

-- After payment, only a missing receipt can be added, or the expense marked as reversed.
CREATE FUNCTION keep_paid_expense() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - ARRAY['receipt_file_id', 'reversed_at', 'updated_at']
     <> to_jsonb(OLD) - ARRAY['receipt_file_id', 'reversed_at', 'updated_at']
     OR (OLD.receipt_file_id IS NOT NULL AND NEW.receipt_file_id IS DISTINCT FROM OLD.receipt_file_id)
     OR (OLD.reversed_at IS NOT NULL AND NEW.reversed_at IS DISTINCT FROM OLD.reversed_at) THEN
    RAISE EXCEPTION 'posted_record_is_permanent' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER paid_expense_permanent BEFORE UPDATE ON expenses
  FOR EACH ROW WHEN (OLD.status = 'PAID') EXECUTE FUNCTION keep_paid_expense();

CREATE FUNCTION check_approver() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id = COALESCE(
    (SELECT requested_by_id FROM expenses WHERE id = NEW.expense_id),
    (SELECT requested_by_id FROM fund_transfers WHERE id = NEW.transfer_id),
    (SELECT requested_by_id FROM reversals WHERE id = NEW.reversal_id)
  ) THEN
    RAISE EXCEPTION 'not_own_request' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER approver_is_someone_else BEFORE INSERT ON approvals
  FOR EACH ROW EXECUTE FUNCTION check_approver();

-- Nothing counts as approved or paid without enough different people agreeing.
CREATE FUNCTION check_enough_approvals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  request jsonb := to_jsonb(NEW);
  given int;
BEGIN
  SELECT count(*) INTO given FROM approvals a
  WHERE a.decision = 'APPROVE' AND CASE TG_TABLE_NAME
    WHEN 'expenses' THEN a.expense_id = NEW.id AND a.round = (request ->> 'round')::int
    WHEN 'fund_transfers' THEN a.transfer_id = NEW.id
    ELSE a.reversal_id = NEW.id
  END;
  IF given < GREATEST(1, COALESCE((request ->> 'approvals_needed')::int, 1)) THEN
    RAISE EXCEPTION 'not_enough_approvals' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER expense_is_approved BEFORE INSERT OR UPDATE OF status ON expenses
  FOR EACH ROW WHEN (NEW.status IN ('APPROVED', 'PAID')) EXECUTE FUNCTION check_enough_approvals();
CREATE TRIGGER transfer_is_approved BEFORE INSERT OR UPDATE OF status ON fund_transfers
  FOR EACH ROW WHEN (NEW.status = 'APPROVED') EXECUTE FUNCTION check_enough_approvals();
CREATE TRIGGER reversal_is_approved BEFORE INSERT OR UPDATE OF status ON reversals
  FOR EACH ROW WHEN (NEW.status = 'APPROVED') EXECUTE FUNCTION check_enough_approvals();

-- A fund never pays out more than it holds. Undoing a wrong payment is allowed
-- even then, because hiding the shortfall would be worse.
CREATE FUNCTION check_fund_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM funds WHERE id = NEW.fund_id FOR UPDATE;
  IF (SELECT COALESCE(sum(amount_cents), 0) FROM ledger_entries WHERE fund_id = NEW.fund_id) + NEW.amount_cents < 0 THEN
    RAISE EXCEPTION 'fund_would_be_overspent' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fund_not_overspent BEFORE INSERT ON ledger_entries
  FOR EACH ROW WHEN (NEW.amount_cents < 0 AND NEW.kind IN ('EXPENSE', 'TRANSFER'))
  EXECUTE FUNCTION check_fund_balance();

-- What the API's own account may do ---------------------------------------------

GRANT SELECT, INSERT ON payment_allocations, approvals, ledger_entries TO family_app;
GRANT SELECT, INSERT, UPDATE ON
  funds, exemptions, payments, other_income, appeals, expense_categories, fund_transfers, reversals
  TO family_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON contribution_rules, charges, budget_lines, expenses TO family_app;
