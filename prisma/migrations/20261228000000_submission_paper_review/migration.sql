-- Existing publications retain their frozen grading and visibility rules (NULL).
-- New homework and regular exams explicitly store the teacher's choice at publication.
ALTER TABLE "Assignment" ADD COLUMN "allowPaperReview" BOOLEAN;
ALTER TABLE "ExamPaperDraft" ADD COLUMN "allowPaperReview" BOOLEAN NOT NULL DEFAULT false;
-- Rollback after reverting the app and draining grading jobs: export the two
-- settings first, then DROP COLUMN "allowPaperReview" from both tables.
-- No submitted answers, grades or evidence snapshots are rewritten.
