const assert = require('node:assert/strict');
const { before, after, beforeEach, test } = require('node:test');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { seedCourses, seedActivity } = require('./fixtures');
const { checkQuizPlayer } = require('./quiz-player');

// Direct invocation without the disposable runner must never fall back to a project's .env.
const { WFP2_TEST_PORT: port, WFP2_TEST_PASSWORD: password } = process.env;
assert.ok(/^\d+$/.test(port || '') && /^[0-9a-f]{48}$/.test(password || ''), 'Start via npm run test:wfp2-baseline');
process.env.DATABASE_URL = 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/wfp2_baseline';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_SECRET = randomUUID();
process.env.TZ = 'UTC';
const db = require('../../src/utils/prisma');
let server;
let origin;

function token(userId) {
  const role = userId.startsWith('teacher-') ? 'PROFESSOR' : 'STUDENT';
  return jwt.sign({ userId, role, type: 'access' }, process.env.JWT_SECRET);
}

async function request(path, userId, body, expectedStatus = 200) {
  const headers = { 'content-type': 'application/json' };
  if (userId) headers.authorization = 'Bearer ' + token(userId);
  const response = await fetch(origin + '/api' + path, {
    method: body === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(body),
  });
  const result = await response.json();
  assert.equal(response.status, expectedStatus, path + ': ' + JSON.stringify(result));
  return result;
}

before(async () => {
  await seedCourses(db);
  const app = express();
  app.use(express.json());
  app.use('/api/statistics', require('../../src/routes/statisticsRoutes'));
  app.use('/api/topics', require('../../src/routes/topicRoutes'));
  app.use('/api/courses', require('../../src/routes/courseRoutes'));
  app.use('/api/progress', require('../../src/routes/progressRoutes'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await db.$disconnect();
});
beforeEach(async () => {
  await db.$transaction([db.quizResult.deleteMany(), db.activityLog.deleteMany(), db.progress.deleteMany()]);
});

async function submit(user, topic, firstCorrect, secondCorrect) {
  const quiz = await request('/topics/quizzes/topic/' + topic + '/attempts', user, {}, 201);
  for (const [questionIndex, answer] of [firstCorrect, secondCorrect ? 1 : 0].entries()) {
    await request('/topics/quizzes/' + quiz.id + '/grade', user, { attemptId: quiz.attemptId, questionIndex, answer });
  }
  const result = await request('/statistics/quiz-result', user, {
    topicId: topic, quizId: quiz.id, attemptId: quiz.attemptId,
  }, 201);
  assert.deepEqual(result, { success: true });
}

function stats(attempts, students, averageScore, averagePercent, scores, trueFalseCorrect, choiceCorrect) {
  return { attempts, students, averageScore, averagePercent, scores,
    questionTypes: attempts ? {
      true_false: { total: attempts, correct: trueFalseCorrect },
      multiple_choice: { total: attempts, correct: choiceCorrect },
    } : {} };
}

// The read query doesn't promise an order for individual scores.
function sortScores(group) {
  group.scores.sort((a, b) => a - b);
}

test('Zwei historische Abgaben mit 1/4 und 3/4 ergeben einen Statistikstand mit 75 Prozent', async () => {
  await submit('anna', 'root', false, true);
  const first = await db.quizResult.findFirstOrThrow();
  assert.equal(first.score, 1);
  await submit('anna', 'root', true, false);
  const rows = await db.quizResult.findMany({ orderBy: { recordOrder: 'asc' } });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], first);
  const last = rows[1];
  assert.notEqual(last.id, first.id);
  assert.deepEqual([last.kind, last.userId, last.topicId, last.quizId, last.score, last.maxPoints],
    ['ATTEMPT', 'anna', 'root', 'quiz-root', 3, 4]);
  const revision = await db.quizRevision.findUniqueOrThrow({ where: { id: last.quizRevisionId } });
  assert.deepEqual(last.questionStats, [
    { questionId: revision.questions[0].questionId, type: 'true_false', correct: true, pointsEarned: 3 },
    { questionId: revision.questions[1].questionId, type: 'multiple_choice', correct: false, pointsEarned: 0 },
  ]);
  const course = await request('/statistics/course/course-a', 'teacher-a');
  assert.deepEqual(course.overallStats, stats(1, 1, 3, 75, [75], 1, 0));
});

test('Kursstatistik trennt Personen, Kurse, Hauptthema und geerbtes Unterthema', async () => {
  await submit('anna', 'root', true, false);
  await submit('ben', 'root', true, true);
  await submit('anna', 'child', false, true);
  await submit('cara', 'other', true, true);
  const course = await request('/statistics/course/course-a', 'teacher-a');
  assert.deepEqual(Object.keys(course).sort(), ['dailyEngagement', 'overallStats', 'timeOnTask', 'topics']);
  const [root] = course.topics;
  sortScores(root.ownStats);
  sortScores(root.combinedStats);
  sortScores(course.overallStats);
  const combined = stats(3, 2, 2.7, 67, [25, 75, 100], 2, 2);
  assert.deepEqual(course.overallStats, combined);
  assert.deepEqual(course.topics, [{
    id: 'root', name: 'Logik', quizCount: 1,
    ownStats: stats(2, 2, 3.5, 88, [75, 100], 2, 1), combinedStats: combined,
    subtopics: [
      { id: 'child', name: 'Aussagen', quizCount: 1, stats: stats(1, 1, 1, 25, [25], 0, 1) },
      { id: 'attached', name: 'Beispiel', quizCount: 0, stats: stats(0, 0, 0, 0, [], 0, 0) },
    ],
  }]);
  const other = await request('/statistics/course/course-b', 'teacher-b');
  assert.deepEqual(other.overallStats, stats(1, 1, 4, 100, [100], 1, 1));
});

test('Aktivitätsstatistik zählt Tage, Personen und Minuten mit den bisherigen Zeitfenstern', async t => {
  await seedActivity(db);
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-15T12:00:00Z') });
  assert.deepEqual(await request('/statistics/me', 'anna'), { todayMinutes: 3, streak: 2 });
  assert.deepEqual(await request('/statistics/me', 'ben'), { todayMinutes: 0, streak: 2 });
  assert.deepEqual(await request('/statistics/me', 'cara'), { todayMinutes: 10, streak: 1 });
  const course = await request('/statistics/course/course-a', 'teacher-a');
  assert.deepEqual(course.timeOnTask, [{ id: 'root', name: 'Logik', expected: 8, actual: 2 }]);
  const labels = ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
  assert.deepEqual(course.dailyEngagement, labels.map((day, i) => ({
    day, date: '2026-01-' + String(9 + i).padStart(2, '0'), activeStudents: [0, 0, 0, 0, 0, 1, 2][i],
  })));
});

test('Null-Sekunden-Besuch wird gespeichert und zählt für Streak und tägliche Beteiligung', async t => {
  const visit = await request('/statistics/track', 'anna', { courseId: 'course-a', seconds: 0 }, 201);
  assert.deepEqual(visit, { ok: true });
  const [row] = await db.activityLog.findMany();
  t.mock.timers.enable({ apis: ['Date'], now: row.createdAt });
  assert.deepEqual([row.userId, row.courseId, row.topicId, row.seconds], ['anna', 'course-a', null, 0]);
  assert.deepEqual(await request('/statistics/me', 'anna'), { todayMinutes: 0, streak: 1 });
  const course = await request('/statistics/course/course-a', 'teacher-a');
  assert.equal(course.dailyEngagement.at(-1).activeStudents, 1);
  assert.equal(course.timeOnTask[0].actual, 0);
});

test('Gemeldete Panelzeit wird als Sekunden gespeichert und für Fokusminuten gerundet', async t => {
  const logged = await request('/statistics/track', 'anna', { courseId: 'course-a', topicId: 'child', seconds: 91 }, 201);
  assert.deepEqual(logged, { ok: true });
  const row = await db.activityLog.findFirstOrThrow();
  assert.deepEqual([row.userId, row.courseId, row.topicId, row.seconds], ['anna', 'course-a', 'child', 91]);
  t.mock.timers.enable({ apis: ['Date'], now: row.createdAt });
  assert.deepEqual(await request('/statistics/me', 'anna'), { todayMinutes: 2, streak: 1 });
});

test('Statistik verlangt Anmeldung, Kursstatistik die zuständige Kursleitung', async () => {
  for (const [path, body] of [
    ['/statistics/me'], ['/statistics/course/course-a'], ['/statistics/track', { seconds: 0 }],
    ['/statistics/quiz-result', {}],
  ]) {
    const denied = await request(path, null, body, 401);
    assert.deepEqual(Object.keys(denied), ['error']);
  }
  for (const user of ['anna', 'teacher-b']) {
    assert.deepEqual(await request('/statistics/course/course-a', user, undefined, 403),
      { error: 'Only the professor can view course statistics' });
  }
  assert.equal(await db.quizResult.count(), 0);
  assert.equal(await db.activityLog.count(), 0);
});

test('Quiz und Fortschritt eines Unterthemas verwenden die geerbte Kursberechtigung', async () => {
  const path = '/topics/quizzes/topic/child';
  const student = await request(path, 'anna');
  assert.equal(student.id, 'quiz-child');
  assert.deepEqual(student.scopeTopicIds, ['child']);
  assert.ok(student.questions.every(q => !Object.hasOwn(q, 'correctAnswer')));
  const owner = await request(path, 'teacher-a');
  assert.equal(owner.questions[0].correctAnswer, true);
  await request(path, 'cara', undefined, 403);
  await request('/progress', 'cara', { topicId: 'child', completed: true }, 403);
  assert.equal(await db.progress.count(), 0);
  const saved = await request('/progress', 'anna', { topicId: 'child', completed: true });
  assert.equal(saved.progress.userId, 'anna');
  assert.equal(saved.progress.completed, true);
  assert.deepEqual(await request('/progress', 'ben'), []);
});

test('Abgabe mit widersprüchlicher Quiz-/Themenzuordnung hinterlässt kein Ergebnis', async () => {
  const response = await request('/statistics/quiz-result', 'anna', {
    quizId: 'quiz-root', topicId: 'child', score: 3, totalQuestions: 4,
  }, 400);
  assert.deepEqual(response, { error: 'Quiz does not match topic' });
  assert.equal(await db.quizResult.count(), 0);
});

test('Quizplayer, lokale Fortschrittsanzeige und Skip-Modus', async t => {
  await checkQuizPlayer(t, origin, token('anna'), db);
});
