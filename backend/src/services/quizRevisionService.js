// All persisted question edits (manual, generated and legacy initialization) go through here.
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual: equal } = require('node:util');
const prisma = require('../utils/prisma');
const { getOpenAnswerGradingMode, getReorderCorrectItems } = require('./quizGrading');

class QuizWriteError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const conflict = () => new QuizWriteError(409, 'This quiz has changed. Reload the current quiz before saving.');
// The generator stamps _source with a new timestamp even for identical questions.
const nonRevisionKeys = new Set(['style', 'className', 'theme', 'color', '_source']);

function revisionContent(questions) {
  return questions.map(question => {
    const content = Object.fromEntries(Object.entries(question).filter(([key]) => !nonRevisionKeys.has(key)));
    // Old editors materialize these defaults on a plain save.
    content.points ??= 1;
    content.explanation ??= '';
    content.partialCreditThreshold ??= content.type === 'reorder'
      ? Math.max(1, Math.ceil(getReorderCorrectItems(content).length / 2)) : 1;
    if (content.type === 'open_answer') {
      content.gradingMode = getOpenAnswerGradingMode(content, content.acceptedAnswers || []);
    }
    return content;
  });
}

function withoutId({ questionId, ...question }) {
  return question;
}

function questionList(questions) {
  return Array.isArray(questions) && questions.every(q => q && typeof q === 'object' && !Array.isArray(q));
}

function checkQuestions(questions) {
  if (!questionList(questions)) {
    throw new QuizWriteError(400, 'Questions must be an array of question objects.');
  }
}

function checkWeight(question, previous) {
  if (question.points === undefined || (previous && equal(question.points, previous.points))) return;
  const n = Number(question.points);
  if (!Number.isFinite(n) || Number(n.toFixed(2)) !== n) {
    throw new QuizWriteError(400, 'Question points must be finite with at most two decimal places.');
  }
}

function noteValue(note) {
  if (note == null) return null;
  if (typeof note !== 'string') throw new QuizWriteError(400, 'Change note must be text.');
  return note.trim() || null;
}

function freshQuestions(questions) {
  checkQuestions(questions);
  return questions.map(q => ({ ...q, questionId: randomUUID() }));
}

// Before the first revision the original slot is stable. Assign the same
// quiz-scoped ID on read and on initialization, then carry it with the question.
function forEditor(quiz) {
  if (quiz.currentRevisionId !== null || !questionList(quiz.questions)) return quiz;
  const questions = quiz.questions.map((q, index) => ({ ...q, questionId: `legacy:${quiz.id}:${index + 1}` }));
  return { ...quiz, questions };
}

async function append(tx, quiz, questions, changeNote) {
  const number = quiz.currentRevisionId
    ? (await tx.quizRevision.findUniqueOrThrow({ where: { id: quiz.currentRevisionId } })).revisionNumber + 1
    : 1;
  const revision = await tx.quizRevision.create({ data: {
    quizId: quiz.id, revisionNumber: number, questions, changeNote: noteValue(changeNote),
  } });
  return tx.quiz.update({ where: { id: quiz.id }, data: { questions, currentRevisionId: revision.id } });
}

async function lockQuiz(tx, id) {
  await tx.$queryRaw`SELECT id FROM "Quiz" WHERE id = ${id} FOR UPDATE`;
  return tx.quiz.findUnique({ where: { id } });
}

async function lockTopic(tx, id) {
  const rows = await tx.$queryRaw`SELECT id FROM "Topic" WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw new QuizWriteError(404, 'Topic not found.');
}

async function create(tx, topicId, questions, note) {
  const identified = freshQuestions(questions);
  identified.forEach(q => checkWeight(q));
  const quiz = await tx.quiz.create({ data: { topicId, questions: identified } });
  return append(tx, quiz, identified, note);
}

// Match an old ID-less payload as a whole; never guess from position after a reorder.
function matchLegacyQuestions(old, content, ids) {
  const values = old.map(withoutId);
  if (ids.every(id => !id) && equal(values, content)) {
    old.forEach((q, i) => { ids[i] = q.questionId; });
    return;
  }
  const supplied = new Set(ids);
  const remaining = new Set(old.flatMap((q, i) => supplied.has(q.questionId) ? [] : [i]));
  function matchUnique(key) {
    for (const [index, question] of content.entries()) {
      if (ids[index]) continue;
      const value = key(question);
      if (value === undefined) continue;
      const candidates = [...remaining].filter(i => equal(key(values[i]), value));
      const occurrences = content.filter((q, i) => !ids[i] && equal(key(q), value)).length;
      if (candidates.length === 1 && occurrences === 1) {
        ids[index] = old[candidates[0]].questionId;
        remaining.delete(candidates[0]);
      }
    }
  }
  matchUnique(q => q);
  matchUnique(q => q.question);
  const missing = ids.flatMap((id, i) => id ? [] : [i]);
  if (missing.length === 1 && remaining.size === 1) {
    const [oldIndex] = remaining;
    ids[missing[0]] = old[oldIndex].questionId;
  } else if (missing.length && remaining.size) {
    throw new QuizWriteError(409, 'Ambiguous question identities. Reload the quiz and send its question IDs.');
  }
}

function editQuestions(previous, incoming, options) {
  checkQuestions(incoming);
  const old = revisionContent(previous);
  const content = revisionContent(incoming).map(withoutId);
  if (options.regenerated === true) {
    const unchanged = equal(old.map(withoutId), content);
    return incoming.map((q, i) => {
      checkWeight(q, unchanged ? previous[i] : undefined);
      return { ...q, questionId: unchanged ? previous[i].questionId : randomUUID() };
    });
  }

  const byId = new Map(previous.map(q => [q.questionId, q]));
  const used = new Set();
  const ids = incoming.map(q => {
    const id = q.questionId;
    if (id === undefined) return null;
    if (!byId.has(id) || used.has(id)) throw new QuizWriteError(409, 'Unknown or duplicate question ID. Reload the quiz.');
    used.add(id);
    return id;
  });

  // ID-aware editors leave only newly inserted questions without an ID.
  if (options.identitiesProvided !== true && ids.some(id => id === null)) {
    matchLegacyQuestions(old, content, ids);
  }
  return incoming.map((q, i) => {
    checkWeight(q, byId.get(ids[i]));
    return { ...q, questionId: ids[i] || randomUUID() };
  });
}

async function edit(tx, quiz, questions, options) {
  if (options.expectedRevisionId !== undefined && options.expectedRevisionId !== quiz.currentRevisionId) throw conflict();
  const legacy = quiz.currentRevisionId === null;
  if (legacy) checkQuestions(quiz.questions);
  const previous = forEditor(quiz).questions;
  const next = editQuestions(previous, questions, options);
  const changed = !equal(revisionContent(previous), revisionContent(next));
  if (legacy) quiz = await append(tx, quiz, previous, changed ? null : options.changeNote);
  if (changed) return append(tx, quiz, next, options.changeNote);
  if (!equal(quiz.questions, next)) {
    return tx.quiz.update({ where: { id: quiz.id }, data: { questions: next } });
  }
  return quiz;
}

async function createQuiz(topicId, questions, options = {}) {
  return prisma.$transaction(async tx => {
    await lockTopic(tx, topicId);
    if (options.expectEmptyTopic === true && await tx.quiz.count({ where: { topicId } })) throw conflict();
    return create(tx, topicId, questions, options.changeNote);
  });
}

async function updateQuiz(id, questions, options = {}) {
  return prisma.$transaction(async tx => {
    const quiz = await lockQuiz(tx, id);
    if (!quiz) throw new QuizWriteError(404, 'Quiz not found.');
    return edit(tx, quiz, questions, options);
  });
}

const newest = [{ createdAt: 'desc' }, { id: 'asc' }];
function topicSlot(topicId) {
  return prisma.quiz.findFirst({ where: { topicId }, orderBy: newest, select: { id: true, currentRevisionId: true } });
}

// Generation runs outside the transaction. Recheck the slot before publishing the response.
async function saveGenerated(topicId, questions, { onlyIfMissing = false, original, changeNote } = {}) {
  return prisma.$transaction(async tx => {
    await lockTopic(tx, topicId);
    const latest = await tx.quiz.findFirst({ where: { topicId }, orderBy: newest, select: { id: true } });
    if (!onlyIfMissing && (original?.id ?? null) !== (latest?.id ?? null)) throw conflict();
    if (!latest) return create(tx, topicId, questions, changeNote);
    const quiz = await lockQuiz(tx, latest.id);
    if (!quiz) throw conflict();
    if (onlyIfMissing) return quiz;
    return edit(tx, quiz, questions, { regenerated: true, expectedRevisionId: original.currentRevisionId, changeNote });
  });
}

async function initializeQuiz(id) {
  return prisma.$transaction(async tx => {
    const quiz = await lockQuiz(tx, id);
    if (!quiz || quiz.currentRevisionId) return false;
    checkQuestions(quiz.questions);
    await append(tx, quiz, forEditor(quiz).questions, null);
    return true;
  });
}

module.exports = { forEditor, createQuiz, updateQuiz, topicSlot, saveGenerated, initializeQuiz, QuizWriteError };
