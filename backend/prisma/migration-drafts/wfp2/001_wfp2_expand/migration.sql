-- Additive expansion. Existing rows and writers use legacy defaults.
BEGIN;

-- CreateEnum
CREATE TYPE "ActivityKind" AS ENUM ('LEGACY', 'VISIT', 'INTERVAL');

-- CreateEnum
CREATE TYPE "QuizResultKind" AS ENUM ('LEGACY_LAST', 'ATTEMPT');

-- AlterTable
ALTER TABLE "Quiz" ADD COLUMN     "currentRevisionId" TEXT;

-- AlterTable
ALTER TABLE "ActivityLog" ADD COLUMN     "endedAt" TIMESTAMP(3),
ADD COLUMN     "kind" "ActivityKind" NOT NULL DEFAULT 'LEGACY',
ADD COLUMN     "rootTopicId" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "QuizResult" ADD COLUMN     "courseIdAtSubmission" TEXT,
ADD COLUMN     "kind" "QuizResultKind" NOT NULL DEFAULT 'LEGACY_LAST',
ADD COLUMN     "maxPoints" DOUBLE PRECISION,
ADD COLUMN     "quizRevisionId" TEXT,
ADD COLUMN     "recordedAt" TIMESTAMP(3),
ADD COLUMN     "rootTopicIdAtSubmission" TEXT;

-- CreateTable
CREATE TABLE "QuizRevision" (
    "id" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "questions" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changeNote" TEXT,

    CONSTRAINT "QuizRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QuizRevision_quizId_revisionNumber_key" ON "QuizRevision"("quizId", "revisionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "QuizRevision_id_quizId_key" ON "QuizRevision"("id", "quizId");

-- CreateIndex
CREATE UNIQUE INDEX "Quiz_currentRevisionId_id_key" ON "Quiz"("currentRevisionId", "id");

-- AddForeignKey
ALTER TABLE "Quiz" ADD CONSTRAINT "Quiz_currentRevisionId_id_fkey" FOREIGN KEY ("currentRevisionId", "id") REFERENCES "QuizRevision"("id", "quizId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "QuizRevision" ADD CONSTRAINT "QuizRevision_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "QuizResult" ADD CONSTRAINT "QuizResult_quizRevisionId_quizId_fkey" FOREIGN KEY ("quizRevisionId", "quizId") REFERENCES "QuizRevision"("id", "quizId") ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT;
