-- All existing schools remain active. No existing user is in a handover.
-- Both fields default to NULL. No classroom, course or teaching records change.
-- Before rollback, resolve pending handovers and resume schools as appropriate,
-- deploy the previous application, then remove both new fields and their constraints.
ALTER TABLE "School" ADD COLUMN "pausedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "handoverFromId" TEXT;
CREATE UNIQUE INDEX "User_handoverFromId_key" ON "User"("handoverFromId");
ALTER TABLE "User" ADD CONSTRAINT "User_handoverFromId_fkey"
    FOREIGN KEY ("handoverFromId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
