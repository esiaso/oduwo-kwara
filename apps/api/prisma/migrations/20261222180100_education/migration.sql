-- CreateEnum
CREATE TYPE "SchoolState" AS ENUM ('IN_SCHOOL', 'OUT_OF_SCHOOL', 'COMPLETED');

-- CreateEnum
CREATE TYPE "BursaryStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'DEFERRED', 'DISBURSED', 'CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ScoringMeasure" AS ENUM ('MANUAL', 'ORPHAN', 'FEE_BALANCE', 'PREVIOUS_SUPPORT');

-- CreateEnum
CREATE TYPE "PayeeKind" AS ENUM ('SCHOOL', 'FAMILY');

-- AlterTable
ALTER TABLE "reversals" ADD COLUMN     "disbursement_id" UUID;

-- AlterTable
ALTER TABLE "approvals" ADD COLUMN     "amount_cents" BIGINT,
ADD COLUMN     "bursary_id" UUID;

-- AlterTable
ALTER TABLE "ledger_entries" ADD COLUMN     "disbursement_id" UUID;

-- CreateTable
CREATE TABLE "education_levels" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "education_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schools" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "place" TEXT,
    "payment_details" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_records" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "state" "SchoolState" NOT NULL,
    "school_id" UUID,
    "level_id" UUID,
    "class_name" TEXT,
    "admission_no" TEXT,
    "is_boarding" BOOLEAN NOT NULL DEFAULT false,
    "fees_cents" BIGINT,
    "fee_balance_cents" BIGINT,
    "performance_note" TEXT,
    "report_card_file_id" UUID,
    "needs_support" BOOLEAN NOT NULL DEFAULT false,
    "support_reason" TEXT,
    "support_cents" BIGINT,
    "outcome_note" TEXT,
    "updated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "school_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bursary_applications" (
    "id" UUID NOT NULL,
    "ref_no" TEXT NOT NULL,
    "membership_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "appeal_of_id" UUID,
    "school_id" UUID NOT NULL,
    "class_name" TEXT NOT NULL,
    "fee_balance_cents" BIGINT NOT NULL,
    "requested_cents" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "household" TEXT NOT NULL,
    "other_support" TEXT,
    "fee_structure_file_id" UUID,
    "report_card_file_id" UUID,
    "status" "BursaryStatus" NOT NULL DEFAULT 'DRAFT',
    "round" INTEGER NOT NULL DEFAULT 1,
    "approvals_needed" INTEGER NOT NULL DEFAULT 0,
    "award_cents" BIGINT,
    "submitted_at" TIMESTAMPTZ,
    "released_at" TIMESTAMPTZ,
    "release_reason" TEXT,
    "confirmed_at" TIMESTAMPTZ,
    "confirmed_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bursary_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scoring_criteria" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "guidance" TEXT NOT NULL,
    "max_points" INTEGER NOT NULL,
    "measure" "ScoringMeasure" NOT NULL DEFAULT 'MANUAL',
    "position" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "scoring_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bursary_scores" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "criterion_id" UUID NOT NULL,
    "points" INTEGER NOT NULL,
    "scored_by_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bursary_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bursary_disbursements" (
    "id" UUID NOT NULL,
    "ref_no" TEXT NOT NULL,
    "application_id" UUID NOT NULL,
    "amount_cents" BIGINT NOT NULL,
    "paid_on" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "payee_kind" "PayeeKind" NOT NULL,
    "payee_name" TEXT NOT NULL,
    "payee_reason" TEXT,
    "proof_file_id" UUID NOT NULL,
    "paid_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversed_at" TIMESTAMPTZ,

    CONSTRAINT "bursary_disbursements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "href" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ,

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "education_levels_name_key" ON "education_levels"("name");

-- CreateIndex
CREATE UNIQUE INDEX "schools_name_key" ON "schools"("name");

-- CreateIndex
CREATE UNIQUE INDEX "school_records_report_card_file_id_key" ON "school_records"("report_card_file_id");

-- CreateIndex
CREATE INDEX "school_records_year_idx" ON "school_records"("year");

-- CreateIndex
CREATE UNIQUE INDEX "school_records_membership_id_year_key" ON "school_records"("membership_id", "year");

-- CreateIndex
CREATE UNIQUE INDEX "bursary_applications_ref_no_key" ON "bursary_applications"("ref_no");

-- CreateIndex
CREATE UNIQUE INDEX "bursary_applications_appeal_of_id_key" ON "bursary_applications"("appeal_of_id");

-- CreateIndex
CREATE UNIQUE INDEX "bursary_applications_fee_structure_file_id_key" ON "bursary_applications"("fee_structure_file_id");

-- CreateIndex
CREATE UNIQUE INDEX "bursary_applications_report_card_file_id_key" ON "bursary_applications"("report_card_file_id");

-- CreateIndex
CREATE INDEX "bursary_applications_status_idx" ON "bursary_applications"("status");

-- CreateIndex
CREATE INDEX "bursary_applications_membership_id_idx" ON "bursary_applications"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "scoring_criteria_name_key" ON "scoring_criteria"("name");

-- CreateIndex
CREATE UNIQUE INDEX "bursary_scores_application_id_criterion_id_key" ON "bursary_scores"("application_id", "criterion_id");

-- CreateIndex
CREATE UNIQUE INDEX "bursary_disbursements_ref_no_key" ON "bursary_disbursements"("ref_no");

-- CreateIndex
CREATE UNIQUE INDEX "bursary_disbursements_proof_file_id_key" ON "bursary_disbursements"("proof_file_id");

-- CreateIndex
CREATE INDEX "bursary_disbursements_application_id_idx" ON "bursary_disbursements"("application_id");

-- CreateIndex
CREATE INDEX "notices_user_id_read_at_idx" ON "notices"("user_id", "read_at");

-- CreateIndex
CREATE UNIQUE INDEX "approvals_bursary_id_round_user_id_key" ON "approvals"("bursary_id", "round", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_fund_id_disbursement_id_key" ON "ledger_entries"("fund_id", "disbursement_id");

-- AddForeignKey
ALTER TABLE "reversals" ADD CONSTRAINT "reversals_disbursement_id_fkey" FOREIGN KEY ("disbursement_id") REFERENCES "bursary_disbursements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_bursary_id_fkey" FOREIGN KEY ("bursary_id") REFERENCES "bursary_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_disbursement_id_fkey" FOREIGN KEY ("disbursement_id") REFERENCES "bursary_disbursements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_records" ADD CONSTRAINT "school_records_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_records" ADD CONSTRAINT "school_records_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_records" ADD CONSTRAINT "school_records_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "education_levels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_records" ADD CONSTRAINT "school_records_report_card_file_id_fkey" FOREIGN KEY ("report_card_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_records" ADD CONSTRAINT "school_records_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_applications" ADD CONSTRAINT "bursary_applications_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_applications" ADD CONSTRAINT "bursary_applications_appeal_of_id_fkey" FOREIGN KEY ("appeal_of_id") REFERENCES "bursary_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_applications" ADD CONSTRAINT "bursary_applications_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_applications" ADD CONSTRAINT "bursary_applications_fee_structure_file_id_fkey" FOREIGN KEY ("fee_structure_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_applications" ADD CONSTRAINT "bursary_applications_report_card_file_id_fkey" FOREIGN KEY ("report_card_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_applications" ADD CONSTRAINT "bursary_applications_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_applications" ADD CONSTRAINT "bursary_applications_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_scores" ADD CONSTRAINT "bursary_scores_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "bursary_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_scores" ADD CONSTRAINT "bursary_scores_criterion_id_fkey" FOREIGN KEY ("criterion_id") REFERENCES "scoring_criteria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_scores" ADD CONSTRAINT "bursary_scores_scored_by_id_fkey" FOREIGN KEY ("scored_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_disbursements" ADD CONSTRAINT "bursary_disbursements_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "bursary_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_disbursements" ADD CONSTRAINT "bursary_disbursements_proof_file_id_fkey" FOREIGN KEY ("proof_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bursary_disbursements" ADD CONSTRAINT "bursary_disbursements_paid_by_id_fkey" FOREIGN KEY ("paid_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notices" ADD CONSTRAINT "notices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

