-- Provisional, test-only. Coordinate the result writer and all statistics readers at cutover.
BEGIN;
LOCK TABLE "QuizResult" IN ACCESS EXCLUSIVE MODE;
UPDATE "QuizResult"
SET "recordedAt" = "updatedAt", "maxPoints" = "totalQuestions"
WHERE kind = 'LEGACY_LAST';

ALTER TABLE "QuizResult"
  ALTER COLUMN "recordedAt" SET NOT NULL,
  ALTER COLUMN "recordedAt" SET DEFAULT clock_timestamp(),
  ALTER COLUMN "maxPoints" SET NOT NULL,
  ALTER COLUMN "totalQuestions" DROP NOT NULL,
  ADD COLUMN "recordOrder" BIGSERIAL NOT NULL;

DROP INDEX "QuizResult_userId_quizId_key";
CREATE UNIQUE INDEX "QuizResult_recordOrder_key" ON "QuizResult" ("recordOrder");
CREATE INDEX "QuizResult_userId_quizId_recordedAt_recordOrder_idx"
  ON "QuizResult" ("userId", "quizId", "recordedAt" DESC, "recordOrder" DESC);

CREATE TABLE "OpenQuizAttempt" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL CONSTRAINT "OpenQuizAttempt_userId_fkey" REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "quizId" TEXT NOT NULL,
  "quizRevisionId" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "grades" JSONB NOT NULL DEFAULT '[]',
  CONSTRAINT "OpenQuizAttempt_quizRevisionId_quizId_fkey" FOREIGN KEY ("quizRevisionId", "quizId")
    REFERENCES "QuizRevision"("id", "quizId") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "OpenQuizAttempt_quizId_idx" ON "OpenQuizAttempt" ("quizId");
CREATE INDEX "OpenQuizAttempt_userId_idx" ON "OpenQuizAttempt" ("userId");
COMMIT;
