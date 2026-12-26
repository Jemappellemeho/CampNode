-- The old layout did not record the last grade time. Give existing open
-- attempts a full retention period from this migration, regardless of age.
BEGIN;
ALTER TABLE "OpenQuizAttempt" ADD COLUMN "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "OpenQuizAttempt_lastActivityAt_idx" ON "OpenQuizAttempt" ("lastActivityAt");
COMMIT;
