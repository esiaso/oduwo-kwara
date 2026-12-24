-- AlterEnum
ALTER TYPE "MessageChannel" ADD VALUE 'WHATSAPP' BEFORE 'SMS';

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "template" JSONB;
