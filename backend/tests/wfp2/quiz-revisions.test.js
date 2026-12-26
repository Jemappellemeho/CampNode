const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

// Never let Prisma resolve a project .env when this suite is invoked directly.
const { WFP2_TEST_PORT: port, WFP2_TEST_PASSWORD: password } = process.env;
assert.ok(/^\d+$/.test(port || '') && /^[0-9a-f]{48}$/.test(password || ''), 'Start via test:wfp2-revisions');
process.env.DATABASE_URL = 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/wfp2_baseline';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_SECRET = randomUUID();
const db = require('../../src/utils/prisma');
const ai = require('../../src/services/aiService');
let server, origin;

const teacher = 's3-lecturer';
const colleague = 's3-colleague';
const student = 's3-learner';
const courseId = 's3-course';
const questions = [
  { type: 'true_false', question: 'A?', correctAnswer: true },
  { type: 'multiple_choice', question: 'B?', options: ['Left', 'Right'], correctIndex: 1, points: 2.25 },
];

function token(user) {
  return jwt.sign({ userId: user, role: [teacher, colleague].includes(user) ? 'PROFESSOR' : 'STUDENT' }, process.env.JWT_SECRET);
}

before(async () => {
  for (const [id, role] of [[teacher, 'PROFESSOR'], [colleague, 'PROFESSOR'], [student, 'STUDENT']]) {
    await db.user.create({ data: { id, role, email: id + '@example.test', password: 'unused' } });
  }
  await db.course.create({ data: {
    id: courseId, title: courseId, joinCode: courseId, instructorId: teacher, students: { connect: { id: student } },
  } });
  const app = express();
  app.use(express.json());
  app.use('/api/quizzes', require('../../src/routes/quizRoutes'));
  app.use('/api/topics', require('../../src/routes/topicRoutes'));
  app.use('/api/courses', require('../../src/routes/courseRoutes'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await db.$disconnect();
});

async function request(method, url, body, status = 200, user = teacher) {
  const headers = { 'content-type': 'application/json' };
  if (user) headers.authorization = 'Bearer ' + token(user);
  const response = await fetch(origin + '/api' + url, { method, headers, body: JSON.stringify(body) });
  const json = await response.json();
  if (status !== null) assert.equal(response.status, status, url + ' ' + JSON.stringify(json));
  return status === null ? response.status : json;
}
async function topic(name) {
  const { id } = await db.topic.create({ data: { id: 's3-' + name, name, courseId, content: 'Synthetic source.' } });
  return id;
}
async function manual(name, extra = {}) {
  const topicId = await topic(name);
  return (await request('POST', '/quizzes', { topicId, questions, ...extra }, 201)).quiz;
}
function history(quizId) {
  return db.quizRevision.findMany({ where: { quizId }, orderBy: { revisionNumber: 'asc' } });
}

test('Both manual routes preserve identities and append immutable numbered snapshots', async () => {
  let quiz = await manual('manual', { changeNote: 'Initial' });
  const [first] = await history(quiz.id);
  const [a, b] = quiz.questions;
  assert.match(a.questionId, /^[0-9a-f-]{36}$/);
  assert.notEqual(a.questionId, b.questionId);
  assert.deepEqual([first.revisionNumber, first.changeNote, first.id, first.questions],
    [1, 'Initial', quiz.currentRevisionId, quiz.questions]);
  const changes = [
    [b, a],                                      // reorder questions
    [{ ...b, options: ['Right', 'Left'] }, a],   // options
    [{ ...b, options: ['Right', 'Left'], correctIndex: 0 }, a],
  ];
  changes.push(changes.at(-1).map(q => ({ ...q, points: 1.75 })));
  changes.push(changes.at(-1).map(q => ({ ...q, question: q.question + ' revised' })));
  changes.push([...changes.at(-1), { ...questions[0], question: 'New?' }]);
  for (const [index, next] of changes.entries()) {
    const route = index % 2 ? '/quizzes/' : '/topics/quizzes/';
    quiz = (await request('PUT', route + quiz.id, { questions: next, expectedRevisionId: quiz.currentRevisionId })).quiz;
    const rows = await history(quiz.id);
    assert.deepEqual([rows.length, rows.at(-1).revisionNumber, rows.at(-1).id, rows.at(-1).questions],
      [index + 2, index + 2, quiz.currentRevisionId, quiz.questions]);
    assert.deepEqual(quiz.questions.slice(0, 2).map(q => q.questionId), [b.questionId, a.questionId]);
    assert.equal(rows.at(-1).changeNote, null);
    assert.deepEqual(rows[0], first);
  }
  assert.equal(new Set(quiz.questions.map(q => q.questionId)).size, 3);
});

test('Unchanged saves, key order, optional notes and presentation do not advance history', async () => {
  const quiz = await manual('visual');
  const first = await history(quiz.id);
  for (const edited of [quiz.questions, quiz.questions.map(q => Object.fromEntries(Object.entries(q).reverse())),
    quiz.questions.map(q => ({ ...q, explanation: '', points: q.points ?? 1, partialCreditThreshold: 1 })),
    quiz.questions.map(q => ({ ...q, color: 'blue', style: { opacity: 0.9 } }))]) {
    const { quiz: saved } = await request('PUT', '/quizzes/' + quiz.id, { questions: edited, changeNote: 'Only presentation' });
    assert.equal(saved.currentRevisionId, quiz.currentRevisionId);
    assert.deepEqual(saved.questions, edited);
  }
  assert.deepEqual(await history(quiz.id), first);
});

test('Legacy editor defaults create a revision only when the effective grading changes', async () => {
  const initial = [
    { type: 'open_answer', question: 'List both terms.', acceptedAnswers: ['a', 'b'] },
    { type: 'reorder', question: 'Order the letters.', items: ['a', 'b', 'c'] },
  ];
  const quiz = await manual('defaults', { questions: initial });
  const explicit = [{ ...initial[0], gradingMode: 'all' }, { ...initial[1], partialCreditThreshold: 2 }];
  const url = '/quizzes/' + quiz.id;
  await request('PUT', url, { questions: explicit });
  assert.equal((await history(quiz.id)).length, 1);
  await request('PUT', url, { questions: [explicit[0], { ...initial[1], partialCreditThreshold: 1 }] });
  assert.equal((await history(quiz.id)).length, 2);
});

test('ID-less clients can reorder or edit uniquely; ambiguous changes return 409 and can be retried', async () => {
  const quiz = await manual('legacy-client');
  const url = '/quizzes/' + quiz.id;
  const { quiz: edited } = await request('PUT', url, { questions: [{ ...questions[1], points: 3 }, questions[0]] });
  assert.deepEqual(edited.questions.map(q => q.questionId), quiz.questions.map(q => q.questionId).reverse());
  const rewritten = questions.map((q, i) => ({ ...q, question: 'Other ' + i }));
  await request('PUT', url, { questions: rewritten }, 409);
  const [current] = await request('GET', '/quizzes/topic/' + quiz.topicId);
  const withIds = rewritten.map((q, i) => ({ ...q, questionId: current.questions[1 - i].questionId }));
  await request('PUT', url, { questions: withIds, expectedRevisionId: current.currentRevisionId, changeNote: 'Rewrite' });
  const rows = await history(quiz.id);
  assert.equal(rows.length, 3);
  assert.equal(rows[2].changeNote, 'Rewrite');
});

test('Explicit insertions get fresh identities even when a deleted question had the same text', async () => {
  const quiz = await manual('insert');
  const [a, b] = quiz.questions;
  const url = '/quizzes/' + quiz.id;
  const { quiz: edited } = await request('PUT', url, { questions: [questions[1], a] });
  assert.deepEqual(edited.questions.map(q => q.questionId), [b.questionId, a.questionId]);
  const { quiz: replaced } = await request('PUT', url, { questions: [a, questions[1]], identitiesProvided: true });
  assert.equal(replaced.questions[0].questionId, a.questionId);
  assert.notEqual(replaced.questions[1].questionId, b.questionId);
});

test('Two editors creating the first quiz from an empty overview cannot publish competing drafts', async () => {
  const topicId = await topic('empty');
  const payload = { topicId, questions, expectEmptyTopic: true };
  const statuses = await Promise.all([teacher, colleague].map(user => request('POST', '/quizzes', payload, null, user)));
  assert.deepEqual(statuses.sort(), [201, 409]);
  assert.equal(await db.quiz.count({ where: { topicId } }), 1);
  // An intentional second quiz via the original POST contract remains supported.
  await request('POST', '/quizzes', { topicId, questions }, 201);
  assert.equal(await db.quiz.count({ where: { topicId } }), 2);
});

test('Invalid IDs and weights leave the quiz and revision together at the previous version', async () => {
  const quiz = await manual('invalid');
  const [a, b] = quiz.questions;
  for (const [invalid, code] of [[[a, a], 409], [[{ ...a, questionId: 'unknown' }], 409], [[a, { ...b, points: 1.234 }], 400]]) {
    await request('PUT', '/quizzes/' + quiz.id, { questions: invalid }, code);
  }
  await request('PUT', '/quizzes/' + quiz.id, { questions: [a], changeNote: {} }, 400);
  assert.equal((await history(quiz.id)).length, 1);
  assert.deepEqual((await db.quiz.findUniqueOrThrow({ where: { id: quiz.id } })).questions, quiz.questions);
});

test('Parallel edits detect stale editor versions and serialize older writers', async () => {
  const quiz = await manual('race');
  const url = '/quizzes/' + quiz.id;
  const save = (suffix, version, user = teacher) => request('PUT', url, {
    expectedRevisionId: version, questions: quiz.questions.map(q => ({ ...q, question: q.question + suffix })),
  }, null, user);
  const status = await Promise.all([save('A', quiz.currentRevisionId), save('B', quiz.currentRevisionId, colleague)]);
  assert.deepEqual(status.sort(), [200, 409]);
  assert.deepEqual(await Promise.all(['C', 'D'].map(suffix => save(suffix))), [200, 200]);
  const rows = await history(quiz.id);
  assert.deepEqual(rows.map(r => r.revisionNumber), [1, 2, 3, 4]);
  const last = await db.quiz.findUniqueOrThrow({ where: { id: quiz.id } });
  assert.deepEqual([last.questions, last.currentRevisionId], [rows[3].questions, rows[3].id]);
});

test('Automatic creation, access checks and student projection', async t => {
  const topicId = await topic('auto');
  const url = '/topics/quizzes/topic/' + topicId;
  t.mock.method(ai, 'generateQuiz', async () => questions);
  await request('GET', url, undefined, 401, null);
  await request('GET', url, undefined, 403, 'not-enrolled');
  const [learner, owner] = await Promise.all([
    request('GET', url, undefined, 200, student), request('GET', url),
  ]);
  assert.equal(owner.id, learner.id);
  assert.equal(await db.quiz.count({ where: { topicId } }), 1);
  assert.equal((await history(owner.id)).length, 1);
  assert.ok(owner.questions[0].correctAnswer);
  assert.equal(learner.questions[0].correctAnswer, undefined);
  assert.equal(learner.questions[1].correctIndex, undefined);
  for (const field of ['revisions', 'currentRevision', 'changeNote']) assert.equal(learner[field], undefined);
  for (const [method, route, body] of [
    ['PUT', '/quizzes/' + owner.id, { questions }], ['PUT', '/topics/quizzes/' + owner.id, { questions }],
    ['POST', '/topics/' + topicId + '/enrich', {}], ['POST', '/quizzes', { topicId, questions }],
  ]) await request(method, route, body, 403, student);
  assert.equal((await history(owner.id)).length, 1);
});

test('AI drafts are read-only; partial overlap in a regenerated set still gets fresh identities', async t => {
  const topicId = await topic('ai');
  let generated = questions.map(q => ({ ...q, _source: { timestamp: '2026-01-01' } }));
  t.mock.method(ai, 'ingestToRAG', async () => {});
  t.mock.method(ai, 'generateQuiz', async () => generated);
  const url = '/topics/' + topicId + '/enrich';
  const [{ id: quizId, questions: original }] = (await request('POST', url, {})).topic.quizzes;
  generated = questions.map(q => ({ ...q, _source: { timestamp: '2026-01-02' } }));
  await request('POST', url, { changeNote: 'identical' });
  assert.equal((await history(quizId)).length, 1);
  generated = [questions[0], { ...questions[1], points: 3 }];
  const [draft] = (await request('POST', url, { draftOnly: true })).topic.quizzes;
  assert.deepEqual(draft.questions, generated);
  assert.equal((await history(quizId)).length, 1);
  const { quiz } = await request('PUT', '/topics/quizzes/' + quizId, {
    questions: draft.questions, expectedRevisionId: draft.currentRevisionId, regenerated: true, changeNote: 'New draft',
  });
  const oldIds = new Set(original.map(q => q.questionId));
  assert.ok(quiz.questions.every(q => !oldIds.has(q.questionId)));
  generated = [{ ...questions[0], question: 'Another set?' }];
  await request('POST', url, { changeNote: 'Direct generation' });
  assert.deepEqual((await history(quizId)).map(r => r.changeNote), [null, 'New draft', 'Direct generation']);
});

test('A slow AI response cannot overwrite a concurrent manual edit', async t => {
  const quiz = await manual('slow');
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  t.mock.method(ai, 'ingestToRAG', async () => {});
  t.mock.method(ai, 'generateQuiz', async () => { entered.resolve(); return finish.promise; });
  const pending = request('POST', '/topics/' + quiz.topicId + '/enrich', {}, 409);
  await entered.promise;
  try {
    await request('PUT', '/quizzes/' + quiz.id, { questions: quiz.questions.slice(1) });
  } finally { finish.resolve(questions); }
  await pending;
  assert.equal((await history(quiz.id)).length, 2);
});

test('Legacy initialization, reload with identities, idempotent command and unchanged historical result', async () => {
  const topicId = await topic('legacy');
  const legacy = await db.quiz.create({ data: { topicId, questions } });
  const result = await db.quizResult.create({ data: { userId: student, topicId, quizId: legacy.id, totalQuestions: 2, maxPoints: 2, score: 1 } });
  const command = (...args) => execFileSync(process.execPath, [
    path.resolve(__dirname, '../../scripts/initializeQuizRevisions.js'), ...args,
  ], { encoding: 'utf8' });
  assert.match(command(), /without a revision: [1-9]/);
  const rewrite = questions.map((q, i) => ({ ...q, question: 'Replacement ' + i }));
  await request('PUT', '/quizzes/' + legacy.id, { questions: rewrite }, 409);
  const [editable] = await request('GET', '/quizzes/topic/' + topicId);
  assert.equal((await history(legacy.id)).length, 0);
  const identified = rewrite.map((q, i) => ({ ...q, questionId: editable.questions[1 - i].questionId }));
  await request('PUT', '/quizzes/' + legacy.id, { questions: identified, expectedRevisionId: null });
  const [initial, updated] = await history(legacy.id);
  assert.deepEqual(initial.questions, editable.questions);
  assert.deepEqual(initial.questions.map(({ questionId, ...q }) => q), questions);
  assert.deepEqual(updated.questions.map(q => q.questionId), initial.questions.map(q => q.questionId).reverse());

  const untouched = await db.quiz.create({ data: { topicId, questions } });
  command('--apply');
  const rows = await history(untouched.id);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].questions.map(({ questionId, ...q }) => q), questions);
  assert.match(command('--apply'), /initialized: 0/);
  assert.deepEqual(await history(untouched.id), rows);
  assert.deepEqual(await db.quizResult.findUniqueOrThrow({ where: { id: result.id } }), result);
});

test('Course manager saves an optional change note and preserves sparse questions on a no-op save', async t => {
  const { startBrowser, isolatedContext } = require('./browser');
  const quiz = await manual('editor');
  const ui = await startBrowser(t);
  const context = await isolatedContext(t, ui, origin, token(teacher));
  await context.addInitScript(teacherId => {
    localStorage.setItem('user', JSON.stringify({ id: teacherId, email: teacherId + '@example.test', role: 'PROFESSOR' }));
    sessionStorage.setItem('campnode:guide:' + teacherId + ':PROFESSOR:professor-course', 'true');
  }, teacher);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(ui.uiOrigin + '/prof/course/' + courseId);
  await page.getByRole('button', { name: 'NODES', exact: true }).click();
  const card = page.locator('[draggable=true]').filter({ has: page.getByRole('heading', { name: 'editor', exact: true }) });
  await card.locator('button').filter({ has: page.locator('svg.lucide-chevron-down') }).first().click();
  const open = card.getByRole('button', { name: 'Review Quiz' });
  async function save() {
    const response = page.waitForResponse(r => r.url().endsWith('/topics/quizzes/' + quiz.id) && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    assert.equal((await response).status(), 200);
    await page.getByRole('button', { name: 'Save Changes' }).waitFor({ state: 'hidden' });
  }
  await open.click();
  await page.getByLabel('Change note (optional)').fill('A note alone');
  await save();
  assert.equal((await history(quiz.id)).length, 1);
  await open.click();
  assert.equal(await page.getByLabel('Change note (optional)').inputValue(), '');
  await page.locator('input[value="A?"]').fill('A revised?');
  await page.getByLabel('Change note (optional)').fill('Clarified the question');
  await save();
  const [first, second] = await history(quiz.id);
  assert.deepEqual(second.questions, [{ ...first.questions[0], question: 'A revised?' }, first.questions[1]]);
  assert.equal(second.changeNote, 'Clarified the question');
});
