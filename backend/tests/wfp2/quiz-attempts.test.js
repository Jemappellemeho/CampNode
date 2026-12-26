const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');
const express = require('express');

const { WFP2_TEST_PORT: port, WFP2_TEST_PASSWORD: password } = process.env;
assert.ok(/^\d+$/.test(port || '') && /^[0-9a-f]{48}$/.test(password || ''), 'Start via test:wfp2-attempts');
process.env.DATABASE_URL = 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/wfp2_baseline';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_SECRET = randomUUID();
const db = require('../../src/utils/prisma');
const revisions = require('../../src/services/quizRevisionService');
let server, origin;
const owner = 's4-owner', learner = 's4-learner', peer = 's4-peer';
before(async () => {
  for (const id of [owner, learner, peer]) {
    await db.user.create({ data: { id, email: id + '@example.test', password: 'unused', role: id === owner ? 'PROFESSOR' : 'STUDENT' } });
  }
  for (const id of ['s4-one', 's4-two']) {
    await db.course.create({ data: { id, title: id, joinCode: id, instructorId: owner, students: { connect: [{ id: learner }, { id: peer }] } } });
    await db.topic.create({ data: { id: id + '-root', courseId: id, name: id } });
  }
  const app = express();
  app.use(express.json());
  app.use('/api/quizzes', require('../../src/routes/quizRoutes'));
  app.use('/api/topics', require('../../src/routes/topicRoutes'));
  app.use('/api/statistics', require('../../src/routes/statisticsRoutes'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await db.$disconnect();
});
async function post(route, body, expected = 200, user = learner) {
  const headers = { 'content-type': 'application/json' };
  if (user) headers.authorization = 'Bearer ' + jwt.sign({ userId: user, role: user === owner ? 'PROFESSOR' : 'STUDENT' }, process.env.JWT_SECRET);
  const response = await fetch(origin + '/api' + route, { method: 'POST', headers, body: JSON.stringify(body) });
  const result = await response.json();
  assert.equal(response.status, expected, route + ' ' + JSON.stringify(result));
  return result;
}
async function fixture(name, questions) {
  const topic = await db.topic.create({ data: { name, parentTopicId: 's4-one-root' } });
  return revisions.createQuiz(topic.id, questions);
}
const start = quiz => post('/topics/quizzes/topic/' + quiz.topicId + '/attempts', {}, 201);
const grade = (quiz, questionIndex, answer, expected, user) => post('/topics/quizzes/' + quiz.id + '/grade',
  { attemptId: quiz.attemptId, questionIndex, answer }, expected, user);
const finish = (quiz, extra = {}, expected = 201, user) => post('/statistics/quiz-result',
  { attemptId: quiz.attemptId, quizId: quiz.id, topicId: quiz.topicId, ...extra }, expected, user);
const result = id => db.quizResult.findUniqueOrThrow({ where: { id } });

test('Pinned revision, fractional scores, immutable concurrent retries and submission-time context', async () => {
  const quiz = await fixture('fractional', [
    { type: 'multiple_select', question: 'Choose two', options: ['A', 'B', 'C'], correctIndices: [0, 1], points: 2.75 },
  ]);
  const first = await start(quiz);
  assert.equal(first.questions[0].correctIndices, undefined);
  const updated = await revisions.updateQuiz(quiz.id, [{ ...quiz.questions[0], correctIndices: [2], points: 4 }]);
  assert.notEqual(updated.currentRevisionId, quiz.currentRevisionId);
  assert.equal((await grade(first, 0, [0])).pointsEarned, 1.38);
  // Move during the attempt: first submission must capture the new location.
  await db.topic.update({ where: { id: quiz.topicId }, data: { parentTopicId: 's4-two-root' } });
  const replies = await Promise.all([finish(first, { score: 200, totalQuestions: 200 }), finish(first)]);
  assert.deepEqual(replies, [{ success: true }, { success: true }]);
  const original = await result(first.attemptId);
  assert.deepEqual([original.score, original.maxPoints, original.quizRevisionId, original.rootTopicIdAtSubmission,
    original.courseIdAtSubmission], [1.38, 2.75, quiz.currentRevisionId, 's4-two-root', 's4-two']);
  assert.deepEqual(original.questionStats, [{
    type: 'multiple_select', questionId: quiz.questions[0].questionId, correct: false, pointsEarned: 1.38,
  }]);
  await db.topic.update({ where: { id: quiz.topicId }, data: { parentTopicId: 's4-one-root' } });
  const next = await start(quiz);
  assert.notEqual(next.attemptId, first.attemptId);
  assert.equal((await grade(next, 0, [2])).pointsEarned, 4);
  await finish(next);
  const second = await result(next.attemptId);
  assert.deepEqual([second.score, second.maxPoints, second.quizRevisionId, second.rootTopicIdAtSubmission],
    [4, 4, updated.currentRevisionId, 's4-one-root']);
  await finish(first, { score: -3 });
  assert.deepEqual(await result(first.attemptId), original);
  assert.equal(await db.quizResult.count({ where: { quizId: quiz.id } }), 2);
});

test('Attempt ownership, course access, completeness and legacy restart', async () => {
  const quiz = await fixture('access', [{ type: 'true_false', question: 'A?', correctAnswer: true }]);
  const route = '/topics/quizzes/topic/' + quiz.topicId + '/attempts';
  await post(route, {}, 401, null);
  await post(route, {}, 403, 'outsider');
  const first = await start(quiz);
  await grade(first, 0, true, 403, peer);
  await grade(first, 7, true, 400);
  await finish(first, {}, 409);
  await finish(first, {}, 403, peer);
  await post('/statistics/quiz-result', { quizId: quiz.id, topicId: quiz.topicId, score: 1, totalQuestions: 1 }, 409);
  const other = await fixture('other', quiz.questions);
  await grade({ ...first, id: other.id }, 0, true, 400);
  await db.course.update({ where: { id: 's4-one' }, data: { students: { disconnect: { id: learner } } } });
  try {
    await grade(first, 0, true, 403);
    await finish(first, {}, 403);
  } finally {
    await db.course.update({ where: { id: 's4-one' }, data: { students: { connect: { id: learner } } } });
  }
  assert.equal(await db.quizResult.count({ where: { quizId: quiz.id } }), 0);
});

test('Tied timestamps select the higher storage order, including across legacy and new results', async () => {
  const quiz = await fixture('tie', [{ type: 'true_false', question: 'A?', correctAnswer: true }]);
  await db.quizResult.create({ data: { userId: peer, quizId: quiz.id, topicId: quiz.topicId,
    score: 0, maxPoints: 1, totalQuestions: 1, kind: 'LEGACY_LAST' } });
  const attempt = await post('/topics/quizzes/topic/' + quiz.topicId + '/attempts', {}, 201, peer);
  await grade(attempt, 0, true, 200, peer);
  await finish(attempt, {}, 201, peer);
  await db.quizResult.updateMany({ where: { quizId: quiz.id }, data: { recordedAt: new Date('2026-04-04') } });
  const token = jwt.sign({ userId: owner, role: 'PROFESSOR' }, process.env.JWT_SECRET);
  const response = await fetch(origin + '/api/statistics/course/s4-one', { headers: { authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  const { topics } = await response.json();
  const { stats } = topics.flatMap(t => t.subtopics).find(t => t.id === quiz.topicId);
  assert.deepEqual([stats.attempts, stats.students, stats.averagePercent, stats.scores], [1, 1, 100, [100]]);
});

test('First confirmed grade survives parallel checks; completion removes just the open attempt', async () => {
  const quiz = await fixture('first-answer', [{ type: 'true_false', question: 'Same?', correctAnswer: true }]);
  const attempt = await start(quiz);
  const other = await start(quiz);
  const [left, right] = await Promise.all([grade(attempt, 0, true), grade(attempt, 0, false)]);
  assert.deepEqual(left, right);
  assert.deepEqual(await grade(attempt, 0, !left.correct), left);
  const open = await db.openQuizAttempt.findUniqueOrThrow({ where: { id: attempt.attemptId } });
  assert.equal(open.grades.length, 1);
  assert.deepEqual(Object.keys(open.grades[0]).sort(), ['correct', 'partial', 'pointsEarned', 'questionId']);
  await finish(attempt);
  assert.equal((await result(attempt.attemptId)).score, left.pointsEarned);
  assert.equal(await db.openQuizAttempt.count({ where: { id: attempt.attemptId } }), 0);
  assert.equal(await db.openQuizAttempt.count({ where: { id: other.attemptId } }), 1);
  await finish(attempt, {}, 403, peer);
});

test('Existing quiz deletion still cascades through open and completed attempts on synthetic data', async () => {
  const quiz = await fixture('deletion', [{ type: 'true_false', question: 'Temporary?', correctAnswer: true }]);
  const pending = await start(quiz);
  const submitted = await start(quiz);
  await grade(submitted, 0, true);
  await finish(submitted);
  await db.quiz.delete({ where: { id: quiz.id } });
  assert.equal(await db.quizResult.count({ where: { id: submitted.attemptId } }), 0);
  assert.equal(await db.openQuizAttempt.count({ where: { id: pending.attemptId } }), 0);
  assert.equal(await db.quizRevision.count({ where: { quizId: quiz.id } }), 0);
});

test('Latest result is selected globally before the course filter on a reassigned quiz', async () => {
  const quiz = await fixture('reassigned', [{ type: 'true_false', question: 'A?', correctAnswer: true }]);
  const first = await start(quiz);
  await grade(first, 0, false);
  await finish(first);
  const moved = await db.topic.create({ data: { name: 'new topic', parentTopicId: 's4-two-root' } });
  await db.quiz.update({ where: { id: quiz.id }, data: { topicId: moved.id } });
  const second = await start({ ...quiz, topicId: moved.id });
  await grade(second, 0, true);
  await finish(second);
  const token = jwt.sign({ userId: owner, role: 'PROFESSOR' }, process.env.JWT_SECRET);
  for (const [course, topic, count] of [['s4-one', quiz.topicId, 0], ['s4-two', moved.id, 1]]) {
    const response = await fetch(origin + '/api/statistics/course/' + course, { headers: { authorization: 'Bearer ' + token } });
    assert.equal(response.status, 200);
    const { topics } = await response.json();
    assert.equal(topics.flatMap(root => root.subtopics).find(t => t.id === topic).stats.attempts, count);
  }
  await finish(first);
  assert.equal((await result(first.attemptId)).topicId, quiz.topicId);
});

test('Quizplayer retries a lost completion acknowledgement with the same attempt and score', async t => {
  const { startBrowser, isolatedContext } = require('./browser');
  const quiz = await fixture('retry-ui', [{ type: 'true_false', question: 'Retry?', correctAnswer: true, points: 1.25 }]);
  const ui = await startBrowser(t);
  const token = jwt.sign({ userId: learner, role: 'STUDENT' }, process.env.JWT_SECRET);
  const context = await isolatedContext(t, ui, origin, token);
  await context.addInitScript(id => {
    localStorage.setItem('user', JSON.stringify({ id, role: 'STUDENT', email: id + '@example.test' }));
  }, learner);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.route('**/api/statistics/quiz-result', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const recorded = await route.fetch({ url: origin + '/api/statistics/quiz-result' });
    assert.equal(recorded.status(), 201);
    await route.abort('failed');
  }, { times: 1 });
  await page.goto(ui.uiOrigin + '/quiz/' + quiz.topicId);
  await page.getByRole('button', { name: 'True', exact: true }).click();
  await page.getByRole('button', { name: 'Check Answer' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Final Results' }).count(), 0);
  const confirmed = await db.quizResult.findFirstOrThrow({ where: { quizId: quiz.id } });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: 'Final Results' }).waitFor();
  await page.getByText('1.25 / 1.25', { exact: true }).waitFor();
  assert.deepEqual(await db.quizResult.findMany({ where: { quizId: quiz.id } }), [confirmed]);
  assert.equal(await db.openQuizAttempt.count({ where: { quizId: quiz.id } }), 0);
});

test('Existing course-less quiz with legacy precision and fallback choices can still be completed', async () => {
  const topic = await db.topic.create({ data: { name: 'Course-less legacy topic' } });
  const quiz = await db.quiz.create({ data: { topicId: topic.id, questions: [
    { type: 'multiple_choice', question: 'Fallback?', correctIndex: 1, points: 2.125 },
  ] } });
  const attempt = await start(quiz);
  assert.equal(attempt.maxPoints, 2.125);
  assert.equal((await grade(attempt, 0, 1)).pointsEarned, 2.125);
  await finish(attempt);
  const stored = await result(attempt.attemptId);
  assert.deepEqual([stored.courseIdAtSubmission, stored.rootTopicIdAtSubmission, stored.score, stored.maxPoints],
    [null, topic.id, 2.125, 2.125]);
  assert.equal(stored.questionStats[0].pointsEarned, 2.125);
});

function retentionClock(t, days) {
  const name = 'QUIZ_ATTEMPT_RETENTION_DAYS';
  const original = process.env[name];
  if (days === undefined) delete process.env[name];
  else process.env[name] = String(days);
  t.after(() => {
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  });
  const base = Date.now();
  let time = base;
  t.mock.method(Date, 'now', () => time);
  return offset => { time = base + offset; };
}

const day = 24 * 60 * 60 * 1000;
const openAttempt = id => db.openQuizAttempt.findUnique({ where: { id } });

test('Seven-day cleanup removes only idle attempts; a successful answer resets the deadline', async t => {
  const at = retentionClock(t);
  const quiz = await fixture('seven-days', [{ type: 'true_false', question: 'Active?', correctAnswer: true }]);
  const archived = await start(quiz);
  await grade(archived, 0, true);
  await finish(archived);
  const confirmed = await result(archived.attemptId);
  const idle = await start(quiz);
  const active = await start(quiz);
  at(6 * day);
  await grade(active, 0, true);
  const touched = (await openAttempt(active.attemptId)).lastActivityAt;
  // A repeated, authorized grading request is activity, although its first grade stays fixed.
  at(7 * day - 1);
  assert.equal((await grade(active, 0, false)).correct, true);
  assert.ok((await openAttempt(active.attemptId)).lastActivityAt > touched);
  await start(quiz);
  assert.ok(await openAttempt(idle.attemptId));
  at(7 * day);
  await start(quiz);
  assert.equal(await openAttempt(idle.attemptId), null);
  assert.ok(await openAttempt(active.attemptId));
  await grade(idle, 0, true, 409);
  await finish(archived);
  assert.deepEqual(await result(archived.attemptId), confirmed);
  assert.equal(await db.quizResult.count({ where: { id: idle.attemptId } }), 0);
});

test('Configured deadline is enforced on grade and completion even without another quiz start', async t => {
  const at = retentionClock(t, 2);
  const quiz = await fixture('two-days', [{ type: 'true_false', question: 'Time?', correctAnswer: true }]);
  const pending = await start(quiz);
  const graded = await start(quiz);
  await grade(graded, 0, true);
  at(day);
  await grade(pending, 9, true, 400);
  await grade(pending, 0, true, 403, peer);
  at(2 * day);
  assert.ok(await openAttempt(pending.attemptId)); // No background task.
  await grade(pending, 0, true, 409);
  assert.equal(await openAttempt(pending.attemptId), null);
  await finish(graded, {}, 409);
  assert.equal(await openAttempt(graded.attemptId), null);
  assert.equal(await db.quizResult.count({ where: { quizId: quiz.id } }), 0);
});

test('New completion caps pre-fix open grades and preserves previously confirmed results', async () => {
  const topic = await db.topic.create({ data: { name: 'Precision', parentTopicId: 's4-one-root' } });
  const quiz = await db.quiz.create({ data: { topicId: topic.id, questions: [
    { type: 'true_false', question: 'A?', correctAnswer: true, points: 2.125 },
    { type: 'true_false', question: 'B?', correctAnswer: true, points: 1.005 },
  ] } });
  const attempt = await start(quiz);
  const historical = await db.quizResult.create({ data: {
    quizId: quiz.id, userId: learner, topicId: topic.id, kind: 'ATTEMPT', quizRevisionId: attempt.currentRevisionId,
    score: 2.13, maxPoints: 2.125, recordedAt: new Date('2020-01-01'), questionStats: [],
  } });
  await db.openQuizAttempt.update({ where: { id: attempt.attemptId }, data: { grades: [
    { questionId: attempt.questions[0].questionId, correct: true, partial: false, pointsEarned: 2.13 },
  ] } });
  assert.equal((await grade(attempt, 0, false)).pointsEarned, 2.125);
  await grade(attempt, 1, true);
  const { score } = await finish(attempt, { includeScore: true });
  const saved = await result(attempt.attemptId);
  assert.equal(score, saved.score);
  assert.equal(saved.questionStats[0].pointsEarned, 2.125);
  assert.ok(saved.score <= saved.maxPoints);
  const token = jwt.sign({ userId: owner, role: 'PROFESSOR' }, process.env.JWT_SECRET);
  const response = await fetch(origin + '/api/statistics/course/s4-one', { headers: { authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  const stats = (await response.json()).topics.flatMap(root => root.subtopics).find(t => t.id === topic.id).stats;
  assert.deepEqual(stats.scores, [saved.score / saved.maxPoints * 100]);
  assert.ok(stats.scores[0] <= 100);
  await finish({ ...attempt, attemptId: historical.id });
  assert.deepEqual(await result(historical.id), historical);
});

test('Enrolled player and topic preview expose the student question format before grading', async () => {
  const quiz = await fixture('student-format', [
    { type: 'true_false', question: 'A?', correctAnswer: true },
    { type: 'multiple_choice', question: 'B?', options: ['A', 'B'], correctIndex: 1 },
    { type: 'multiple_select', question: 'C?', options: ['A', 'B'], correctIndices: [0, 1] },
    { type: 'open_answer', question: 'D?', acceptedAnswers: ['D'] },
    { type: 'reorder', question: 'E?', items: ['Left', 'Right'], correctOrder: [1, 0] },
  ].map(q => ({ ...q, points: 2, explanation: 'Teacher feedback.' })));
  const token = jwt.sign({ userId: learner, role: 'STUDENT' }, process.env.JWT_SECRET);
  const response = await fetch(origin + '/api/topics/quizzes/topic/' + quiz.topicId, { headers: { authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  const preview = await response.json();
  const attempt = await start(quiz);
  for (const payload of [preview, attempt]) {
    assert.equal(payload.questions.length, 5);
    for (const [i, q] of payload.questions.entries()) {
      const expected = quiz.questions[i];
      const fields = ['questionId', 'question', 'points', 'type'];
      if (expected.options) fields.push('options');
      if (expected.items) fields.push('items');
      assert.deepEqual(q, Object.fromEntries(fields.map(key => [key, expected[key]])));
    }
  }
});

test('Quiz list keeps its array contract for enrolled learners and the owning editor', async () => {
  const quiz = await fixture('list-format', [
    { type: 'open_answer', question: 'A?', acceptedAnswers: ['A'], explanation: 'Feedback' },
  ]);
  const list = async (id, role) => {
    const headers = id ? { authorization: 'Bearer ' + jwt.sign({ userId: id, role }, process.env.JWT_SECRET) } : {};
    return fetch(origin + '/api/quizzes/topic/' + quiz.topicId, { headers });
  };
  const expectedStudent = await start(quiz);
  const learnerResponse = await list(learner, 'STUDENT');
  assert.equal(learnerResponse.status, 200);
  const rows = await learnerResponse.json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, quiz.id);
  assert.deepEqual(rows[0].questions, expectedStudent.questions);
  const editor = await list(owner, 'PROFESSOR');
  assert.equal(editor.status, 200);
  assert.deepEqual((await editor.json())[0].questions, quiz.questions);
  assert.equal((await list('outsider', 'STUDENT')).status, 403);
  assert.equal((await list('other-teacher', 'PROFESSOR')).status, 403);
  assert.equal((await list(null)).status, 401);
});
