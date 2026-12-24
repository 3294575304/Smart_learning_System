-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN "autoPublishOnGraded" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ExamSession" ADD COLUMN "autoPublishOnGraded" BOOLEAN NOT NULL DEFAULT false;
