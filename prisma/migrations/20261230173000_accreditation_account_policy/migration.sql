-- Match the existing SystemConfig schema and preserve policies on previously provisioned schools.
-- Keep the column when rolling back the web release so configured policies are retained.
ALTER TABLE "SystemConfig"
  ADD COLUMN IF NOT EXISTS "accreditationAccountPolicy" TEXT NOT NULL DEFAULT 'COLLEGE_AUTONOMOUS';
