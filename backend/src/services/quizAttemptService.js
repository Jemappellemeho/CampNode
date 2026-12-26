const prisma = require('../utils/prisma');
const { getCourseAccess } = require('../utils/courseAccess');
const { QuizWriteError, initializeQuiz } = require('./quizRevisionService');
const { gradeQuestion, getQuestionPoints, getCorrectAnswerDisplay } = require('./quizGrading');

const restart = () => new QuizWriteError(409, 'Attempt unavailable or expired. Reload CampNode and start the quiz again.');

function expiryCutoff() {
  const days = Number(process.env.QUIZ_ATTEMPT_RETENTION_DAYS ?? 7);
  const cutoff = new Date(Date.now() - days * 86_400_000);
  if (!Number.isSafeInteger(days) || days < 1 || !Number.isFinite(cutoff.getTime())) {
    throw new Error('QUIZ_ATTEMPT_RETENTION_DAYS must be a positive whole number of days within the date range.');
  }
  return cutoff;
}

async function submissionContext(tx, topicId, userId) {
  if (!userId) throw new QuizWriteError(401, 'Please sign in again.');
  const seen = new Set();
  let courseId = null;
  let id = topicId;
  while (id) {
    if (seen.has(id)) throw new QuizWriteError(409, 'The topic hierarchy contains a cycle.');
    seen.add(id);
    const topic = await tx.topic.findUnique({ where: { id }, select: { courseId: true, parentTopicId: true } });
    if (!topic) throw new QuizWriteError(404, 'Topic no longer exists.');
    courseId ??= topic.courseId;
    if (!topic.parentTopicId) break;
    id = topic.parentTopicId;
  }
  if (courseId && !(await getCourseAccess(userId, courseId, tx)).allowed) {
    throw new QuizWriteError(403, 'You are not enrolled in this course.');
  }
  return { courseIdAtSubmission: courseId, rootTopicIdAtSubmission: id };
}

function checkAnswer(question, answer) {
  // The existing player offers two fallback choices for old multiple-choice rows without options.
  const optionCount = Array.isArray(question.options) ? question.options.length : question.type === 'multiple_choice' ? 2 : 0;
  const validOption = i => Number.isInteger(i) && i >= 0 && i < optionCount;
  let valid;
  switch (question.type) {
    case 'multiple_choice': valid = validOption(answer); break;
    case 'true_false': valid = typeof answer === 'boolean'; break;
    case 'open_answer': valid = typeof answer === 'string'; break;
    case 'multiple_select':
      valid = Array.isArray(answer) && answer.every(validOption) && new Set(answer).size === answer.length;
      break;
    case 'reorder': {
      const expected = question.items || [];
      valid = Array.isArray(answer) && answer.length === expected.length &&
        answer.every(item => typeof item === 'string') &&
        JSON.stringify([...answer].sort()) === JSON.stringify([...expected].sort());
      break;
    }
    default: valid = false;
  }
  if (!valid) throw new QuizWriteError(400, 'Invalid answer for this question.');
  return gradeQuestion(question, answer);
}

async function ensureRevision(id) {
  const quiz = await prisma.quiz.findUnique({ where: { id }, select: { currentRevisionId: true } });
  if (!quiz) throw new QuizWriteError(404, 'Quiz no longer exists.');
  if (!quiz.currentRevisionId) await initializeQuiz(id);
}

// A topic move or enrolment change must not mix two different snapshots. PostgreSQL may
// ask a waiting writer to restart after a concurrent grade/completion changed its row.
async function transaction(work) {
  for (let retry = 0; ; retry++) {
    try {
      const result = await prisma.$transaction(work, { isolationLevel: 'RepeatableRead' });
      // Commit deletion of an expired open attempt before reporting the need to restart.
      if (result === null) throw restart();
      return result;
    } catch (error) {
      const concurrent = error.code === 'P2034' ||
        (error.code === 'P2010' && ['40001', '40P01'].includes(error.meta?.code));
      if (!concurrent) throw error;
      if (retry >= 4) throw new QuizWriteError(409, 'Concurrent save. Please retry with the same attempt.');
    }
  }
}

function sumPoints(values) {
  // Keep cent sums exact when representable and preserve finer legacy weights.
  if (values.every(value => Number(value.toFixed(2)) === value)) {
    const cents = values.reduce((sum, value) => sum + Math.round(value * 100), 0);
    if (Number.isSafeInteger(cents)) return cents / 100;
  }
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isFinite(total)) throw new QuizWriteError(409, 'Quiz points exceed the supported range.');
  return total;
}

async function start(quizId, topicId, userId) {
  await ensureRevision(quizId);
  return transaction(async tx => {
    const quiz = await tx.quiz.findUnique({ where: { id: quizId }, select: {
      topicId: true, currentRevision: { select: { id: true, questions: true } },
    } });
    if (!quiz?.currentRevision || quiz.topicId !== topicId) throw restart();
    await submissionContext(tx, quiz.topicId, userId);
    const { id: quizRevisionId, questions } = quiz.currentRevision;
    if (!Array.isArray(questions) || !questions.length) throw new QuizWriteError(409, 'This quiz has no questions.');
    const ids = questions.map(q => q?.questionId);
    if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) {
      throw new QuizWriteError(409, 'This revision has incomplete question identities.');
    }
    await tx.openQuizAttempt.deleteMany({ where: { lastActivityAt: { lte: expiryCutoff() } } });
    const attempt = await tx.openQuizAttempt.create({ data: {
      userId, quizId, quizRevisionId, lastActivityAt: new Date(Date.now()),
    }, select: { id: true } });
    return { attemptId: attempt.id, currentRevisionId: quizRevisionId, questions, maxPoints: sumPoints(questions.map(getQuestionPoints)) };
  });
}

function assertBinding(row, quizId, userId) {
  if (row.userId !== userId) throw new QuizWriteError(403, 'This attempt belongs to a different user.');
  if (row.quizId !== quizId) throw new QuizWriteError(400, 'Quiz does not match attempt.');
}

async function lockOpen(tx, attemptId, quizId, userId) {
  if (typeof attemptId !== 'string' || !attemptId) throw restart();
  await tx.$queryRaw`SELECT id FROM "OpenQuizAttempt" WHERE id = ${attemptId} FOR UPDATE`;
  const attempt = await tx.openQuizAttempt.findUnique({ where: { id: attemptId }, include: { revision: {
    select: { questions: true, quiz: { select: { topicId: true } } },
  } } });
  if (!attempt) return null;
  assertBinding(attempt, quizId, userId);
  if (attempt.lastActivityAt <= expiryCutoff()) {
    await tx.openQuizAttempt.delete({ where: { id: attemptId } });
    return null;
  }
  return attempt;
}

async function grade(quizId, userId, { attemptId, questionIndex, answer } = {}) {
  return transaction(async tx => {
    const attempt = await lockOpen(tx, attemptId, quizId, userId);
    if (!attempt) return null;
    await submissionContext(tx, attempt.revision.quiz.topicId, userId);
    const question = Number.isInteger(questionIndex) && attempt.revision.questions[questionIndex];
    if (!question) throw new QuizWriteError(400, 'Invalid question index');
    const previous = attempt.grades.find(item => item.questionId === question.questionId);
    const lastActivityAt = new Date(Date.now());
    if (previous) {
      await tx.openQuizAttempt.update({ where: { id: attemptId }, data: { lastActivityAt } });
      return {
        correct: previous.correct, partial: previous.partial, pointsEarned: Math.min(previous.pointsEarned, getQuestionPoints(question)),
        maxPoints: getQuestionPoints(question), correctAnswer: getCorrectAnswerDisplay(question),
        explanation: question.explanation || '',
      };
    }
    const feedback = checkAnswer(question, answer);
    const { correct, partial, pointsEarned } = feedback;
    await tx.openQuizAttempt.update({
      where: { id: attemptId }, data: { lastActivityAt, grades: [...attempt.grades, { questionId: question.questionId, correct, partial, pointsEarned }] },
    });
    return feedback;
  });
}

async function complete(userId, { attemptId, topicId, quizId } = {}) {
  if (typeof topicId !== 'string' || typeof quizId !== 'string') throw new QuizWriteError(400, 'Invalid quiz result payload');
  return transaction(async tx => {
    const quiz = await tx.quiz.findUnique({ where: { id: quizId }, select: { topicId: true } });
    if (!quiz || (!attemptId && quiz.topicId !== topicId)) throw new QuizWriteError(400, 'Quiz does not match topic');
    const context = await submissionContext(tx, quiz.topicId, userId);
    const attempt = await lockOpen(tx, attemptId, quizId, userId);
    if (!attempt) {
      const recorded = await tx.quizResult.findUnique({ where: { id: attemptId }, select: { userId: true, quizId: true, topicId: true, kind: true, score: true } });
      if (recorded?.kind !== 'ATTEMPT') return null;
      assertBinding(recorded, quizId, userId);
      if (recorded.topicId !== topicId) throw new QuizWriteError(400, 'Quiz does not match topic');
      return recorded.score;
    }
    if (quiz.topicId !== topicId) throw new QuizWriteError(400, 'Quiz does not match topic');
    const byId = new Map(attempt.grades.map(grade => [grade.questionId, grade]));
    const questions = attempt.revision.questions;
    const questionStats = questions.map(question => {
      const { questionId, type } = question;
      const stored = byId.get(questionId);
      if (!stored) throw new QuizWriteError(409, 'Check every answer before submitting.');
      return { questionId, type, correct: stored.correct, pointsEarned: Math.min(stored.pointsEarned, getQuestionPoints(question)) };
    });
    const maxPoints = sumPoints(questions.map(getQuestionPoints));
    const score = Math.min(maxPoints, sumPoints(questionStats.map(item => item.pointsEarned)));
    await tx.quizResult.create({ data: {
      id: attemptId, kind: 'ATTEMPT', userId, quizId, topicId, quizRevisionId: attempt.quizRevisionId,
      score, maxPoints, questionStats, ...context,
    }, select: { id: true } });
    await tx.openQuizAttempt.delete({ where: { id: attemptId } });
    return score;
  });
}

module.exports = { start, grade, complete };
