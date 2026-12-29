-- Existing accounts have only hashes. No historical credentials can be backfilled.
-- Roll back application code first. Dropping this table discards only temporary receipts.
CREATE TABLE "InitialCredential" (
  "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "envelope" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
