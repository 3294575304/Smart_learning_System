-- Retain existing college assignments on installations provisioned before this migration.
-- Older rows stay nullable. Roll back the application without dropping these shared columns.
BEGIN;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "collegeId" TEXT;
ALTER TABLE "QuestionCourseCategory" ADD COLUMN IF NOT EXISTS "collegeId" TEXT;
CREATE INDEX IF NOT EXISTS "User_collegeId_idx" ON "User" ("collegeId");
CREATE INDEX IF NOT EXISTS "QuestionCourseCategory_schoolId_collegeId_isActive_idx"
  ON "QuestionCourseCategory" ("schoolId", "collegeId", "isActive");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"User"'::regclass AND conname = 'User_collegeId_fkey') THEN
    ALTER TABLE "User" ADD CONSTRAINT "User_collegeId_fkey"
      FOREIGN KEY ("collegeId") REFERENCES "AccreditationCollege"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"QuestionCourseCategory"'::regclass AND conname = 'QuestionCourseCategory_collegeId_fkey') THEN
    ALTER TABLE "QuestionCourseCategory" ADD CONSTRAINT "QuestionCourseCategory_collegeId_fkey"
      FOREIGN KEY ("collegeId") REFERENCES "AccreditationCollege"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
COMMIT;
