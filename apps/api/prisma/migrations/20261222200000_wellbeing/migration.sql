-- CreateEnum
CREATE TYPE "WelfareKind" AS ENUM ('ILLNESS', 'DISABILITY', 'BEREAVEMENT', 'UNEMPLOYMENT', 'ELDERLY_CARE', 'ORPHANED', 'OTHER');

-- CreateEnum
CREATE TYPE "CaseStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CheckInReason" AS ENUM ('ELDERLY', 'WIDOWED', 'ORPHANED', 'UNWELL');

-- CreateEnum
CREATE TYPE "CheckInResult" AS ENUM ('WELL', 'NEEDS_HELP', 'NOT_REACHED');

-- CreateEnum
CREATE TYPE "HelpKind" AS ENUM ('MENTORSHIP', 'JOBS', 'SCHOOL_GUIDANCE');

-- CreateEnum
CREATE TYPE "EventKind" AS ENUM ('MEETING', 'CELEBRATION', 'FUNERAL', 'OTHER');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'APOLOGY');

-- CreateEnum
CREATE TYPE "MessageKind" AS ENUM ('BIRTHDAY', 'CONTRIBUTION', 'SCHOOL_UPDATE', 'MEETING');

-- CreateEnum
CREATE TYPE "MessageChannel" AS ENUM ('SMS', 'EMAIL');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'FAILED', 'TEST');

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "beneficiary_id" UUID;

-- AlterTable
ALTER TABLE "persons" ADD COLUMN     "message_token" TEXT;

-- CreateTable
CREATE TABLE "welfare_needs" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "kind" "WelfareKind" NOT NULL,
    "note_encrypted" TEXT,
    "since" DATE NOT NULL,
    "ended_on" DATE,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "welfare_needs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "welfare_cases" (
    "id" UUID NOT NULL,
    "ref_no" TEXT NOT NULL,
    "membership_id" UUID NOT NULL,
    "kind" "WelfareKind" NOT NULL,
    "summary_encrypted" TEXT NOT NULL,
    "status" "CaseStatus" NOT NULL DEFAULT 'OPEN',
    "contact_id" UUID NOT NULL,
    "follow_up_on" DATE,
    "opened_on" DATE NOT NULL,
    "closed_on" DATE,
    "outcome_encrypted" TEXT,
    "opened_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "welfare_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_support" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "given_on" DATE NOT NULL,
    "note_encrypted" TEXT NOT NULL,
    "value_cents" BIGINT,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "case_support_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "check_in_plans" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "reason" "CheckInReason" NOT NULL,
    "every_days" INTEGER NOT NULL,
    "assigned_to_id" UUID NOT NULL,
    "next_due_on" DATE NOT NULL,
    "ended_on" DATE,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "check_in_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "check_ins" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "done_on" DATE NOT NULL,
    "result" "CheckInResult" NOT NULL,
    "note_encrypted" TEXT,
    "done_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "directory_entries" (
    "person_id" UUID NOT NULL,
    "helps_with" "HelpKind"[],
    "about" TEXT,
    "shows_contact" BOOLEAN NOT NULL DEFAULT false,
    "agreed_on" DATE NOT NULL,

    CONSTRAINT "directory_entries_pkey" PRIMARY KEY ("person_id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "kind" "EventKind" NOT NULL,
    "title" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "place" TEXT,
    "details" TEXT,
    "minutes" TEXT,
    "minutes_file_id" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "cancel_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_attendance" (
    "event_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "status" "AttendanceStatus" NOT NULL,

    CONSTRAINT "event_attendance_pkey" PRIMARY KEY ("event_id","membership_id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "show_until" DATE,
    "withdrawn_at" TIMESTAMPTZ,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "kind" "MessageKind" NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "sent_to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "event_id" UUID,
    "once_key" TEXT NOT NULL,
    "status" "MessageStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "person_id" UUID NOT NULL,
    "kind" "MessageKind" NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("person_id","kind","channel")
);

-- CreateIndex
CREATE INDEX "welfare_needs_membership_id_idx" ON "welfare_needs"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "welfare_cases_ref_no_key" ON "welfare_cases"("ref_no");

-- CreateIndex
CREATE INDEX "welfare_cases_membership_id_idx" ON "welfare_cases"("membership_id");

-- CreateIndex
CREATE INDEX "welfare_cases_status_idx" ON "welfare_cases"("status");

-- CreateIndex
CREATE INDEX "case_support_case_id_idx" ON "case_support"("case_id");

-- CreateIndex
CREATE INDEX "check_in_plans_next_due_on_idx" ON "check_in_plans"("next_due_on");

-- CreateIndex
CREATE INDEX "check_ins_plan_id_idx" ON "check_ins"("plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "events_minutes_file_id_key" ON "events"("minutes_file_id");

-- CreateIndex
CREATE INDEX "events_starts_at_idx" ON "events"("starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_once_key_key" ON "notifications"("once_key");

-- CreateIndex
CREATE INDEX "notifications_status_idx" ON "notifications"("status");

-- CreateIndex
CREATE INDEX "notifications_person_id_kind_idx" ON "notifications"("person_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "persons_message_token_key" ON "persons"("message_token");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_beneficiary_id_fkey" FOREIGN KEY ("beneficiary_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "welfare_needs" ADD CONSTRAINT "welfare_needs_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "welfare_needs" ADD CONSTRAINT "welfare_needs_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "welfare_cases" ADD CONSTRAINT "welfare_cases_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "welfare_cases" ADD CONSTRAINT "welfare_cases_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "welfare_cases" ADD CONSTRAINT "welfare_cases_opened_by_id_fkey" FOREIGN KEY ("opened_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_support" ADD CONSTRAINT "case_support_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "welfare_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_support" ADD CONSTRAINT "case_support_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_in_plans" ADD CONSTRAINT "check_in_plans_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_in_plans" ADD CONSTRAINT "check_in_plans_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "check_in_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_done_by_id_fkey" FOREIGN KEY ("done_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "directory_entries" ADD CONSTRAINT "directory_entries_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_minutes_file_id_fkey" FOREIGN KEY ("minutes_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_attendance" ADD CONSTRAINT "event_attendance_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_attendance" ADD CONSTRAINT "event_attendance_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

