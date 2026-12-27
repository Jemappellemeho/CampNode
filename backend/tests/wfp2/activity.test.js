const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const express = require('express');

// Like S1–S4, direct invocation must never pick up a development .env.
const { WFP2_TEST_PORT: port, WFP2_TEST_PASSWORD: password } = process.env;
assert.ok(/^\d+$/.test(port || '') && /^[0-9a-f]{48}$/.test(password || ''), 'Start via test:wfp2-activity');
process.env.DATABASE_URL = 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/wfp2_baseline';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_SECRET = randomUUID();
const db = require('../../src/utils/prisma');
const owner = 's5-owner', learner = 's5-learner', peer = 's5-peer', outsider = 's5-outsider';
const course = 's5-course', other = 's5-other', root = 's5-root', child = 's5-child';
const secondRoot = 's5-second-root';
const t0 = '2025-01-16T08:00:00.000Z';
const t1 = '2025-01-16T08:00:30.500Z';
let server, origin, original;

before(async () => {
  for (const id of [owner, learner, peer, outsider]) {
    await db.user.create({ data: { id, email: id + '@example.test', password: 'unused', role: id === owner ? 'PROFESSOR' : 'STUDENT' } });
  }
  for (const id of [course, other]) {
    await db.course.create({ data: { id, title: id, joinCode: id, instructorId: owner,
      students: { connect: [{ id: learner }, { id: peer }] } } });
  }
  for (const [id, courseId] of [[root, course], [secondRoot, course], ['s5-other-root', other], ['s5-orphan', null]]) {
    await db.topic.create({ data: { id, name: id, courseId } });
  }
  await db.topic.create({ data: { id: child, name: child, parentTopicId: root } });
  original = await db.activityLog.create({ data: { id: 's5-original', userId: learner, courseId: course, topicId: child,
    seconds: 123, createdAt: new Date('2020-03-16T12:00:00Z') } });
  const app = express();
  app.use(express.json());
  app.use('/api/statistics', require('../../src/routes/statisticsRoutes'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port + '/api/statistics';
});
after(async () => {
  try {
    if (server) await new Promise(resolve => server.close(resolve));
    if (original) assert.deepEqual(await find(original.id), original);
  } finally { await db.$disconnect(); }
});

const find = id => db.activityLog.findUnique({ where: { id } });
const interval = (id, patch = {}) => ({ id, kind: 'INTERVAL', startedAt: t0, endedAt: t1,
  courseId: course, topicId: child, rootTopicId: root, ...patch });
function headers(user) {
  return user ? { authorization: 'Bearer ' + jwt.sign({ userId: user, role: user === owner ? 'PROFESSOR' : 'STUDENT' }, process.env.JWT_SECRET) } : {};
}
async function track(body, user = learner) {
  const response = await fetch(origin + '/track', { method: 'POST', headers: { ...headers(user), 'content-type': 'application/json' },
    body: JSON.stringify(body) });
  return { status: response.status, json: await response.json() };
}

test('VISIT covers dashboard, course and topic visits with zero seconds', async () => {
  const contexts = [
    {}, { courseId: course }, { courseId: course, topicId: child, rootTopicId: root },
    { courseId: null, topicId: 's5-orphan', rootTopicId: 's5-orphan' },
  ];
  for (const [i, context] of contexts.entries()) {
    const id = 's5-visit-' + i;
    assert.deepEqual(await track({ id, kind: 'VISIT', ...context }), { status: 201, json: { ok: true } });
    const row = await find(id);
    assert.deepEqual([row.kind, row.userId, row.seconds, row.startedAt, row.endedAt, row.courseId, row.topicId, row.rootTopicId],
      ['VISIT', learner, 0, null, null, context.courseId ?? null, context.topicId ?? null, context.rootTopicId ?? null]);
  }
});

test('INTERVAL uses actual boundaries, half-up rounding, receipt time and nested root', async () => {
  const nested = await db.topic.create({ data: { name: 'nested', parentTopicId: child } });
  for (const [ms, seconds] of [[1, 0], [499, 0], [500, 1], [30499, 30], [30500, 31], [3600000, 3600]]) {
    const id = 's5-round-' + ms;
    const endedAt = new Date(Date.parse(t0) + ms);
    assert.equal((await track(interval(id, { topicId: nested.id, endedAt: endedAt.toISOString() }))).status, 201);
    const row = await find(id);
    assert.deepEqual([row.kind, row.startedAt, row.endedAt, row.seconds, row.rootTopicId], ['INTERVAL', new Date(t0), endedAt, seconds, root]);
    assert.ok(row.createdAt > row.endedAt);
  }
});

test('Malformed, contradictory and future events cannot create records', async () => {
  const id = 's5-invalid';
  const base = interval(id);
  const patches = [
    { id: '' }, { kind: 'other' }, { startedAt: null }, { endedAt: t0 }, { endedAt: '2025-01-15T00:00:00Z' },
    { startedAt: '2025-02-30T00:00:00Z' }, { startedAt: '2025-01-16T08:00:00' },
    { endedAt: '2025-01-16T09:00:00.001Z' }, { startedAt: '2999-01-01T00:00:00Z', endedAt: '2999-01-01T00:00:01Z' },
    { seconds: 555 }, { rootTopicId: null }, { courseId: undefined }, { topicId: null }, { userId: owner },
    { kind: 'VISIT' }, { kind: 'VISIT', startedAt: null, endedAt: null, seconds: 1 },
  ];
  for (const patch of patches) {
    const response = await track({ ...base, ...patch });
    assert.equal(response.status, 400, JSON.stringify(patch));
    assert.equal(response.json.ok, undefined);
  }
  for (const body of [{}, { seconds: 'NaN' }, { seconds: null }, { kind: 'VISIT' }]) {
    assert.equal((await track(body)).status, 400);
  }
  assert.equal(await find(id), null);
});

test('Course access, inherited topic assignment and authenticated identity are enforced', async () => {
  const event = interval('s5-access');
  assert.equal((await track(event, null)).status, 401);
  assert.equal((await track(event, outsider)).status, 403);
  assert.equal((await track({ seconds: 5, courseId: course }, outsider)).status, 403);
  assert.equal((await track({ ...event, topicId: 's5-missing' })).status, 404);
  assert.equal((await track({ ...event, courseId: other })).status, 409);
  assert.equal((await track({ ...event, rootTopicId: secondRoot })).status, 409);
  assert.equal(await find(event.id), null);
  assert.equal((await track(event, owner)).status, 201);
  assert.equal((await find(event.id)).userId, owner);
});

test('Concurrent identical submissions have one creator and share the first confirmation', async () => {
  const event = interval('s5-repeat');
  const replies = await Promise.all(Array.from({ length: 8 }, () => track(event)));
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 200, 200, 200, 200, 200, 200, 201]);
  assert.ok(replies.every(r => r.json.ok === true));
  const first = await find(event.id);
  const equivalent = { ...event, seconds: 31, startedAt: '2025-01-16T09:00:00+01:00' };
  assert.deepEqual(await track(equivalent), { status: 200, json: { ok: true } });
  for (const patch of [
    { endedAt: '2025-01-16T08:00:30.600Z' }, // same rounded duration, different instant
    { courseId: other }, { rootTopicId: secondRoot }, { topicId: secondRoot },
    { kind: 'VISIT', startedAt: null, endedAt: null },
  ]) assert.equal((await track({ ...event, ...patch })).status, 409);
  assert.equal((await track(event, peer)).status, 409);
  assert.deepEqual(await find(event.id), first);
});

test('Conflicting parallel submissions preserve exactly one of the proposed events', async () => {
  const left = interval('s5-contended');
  const right = { ...left, endedAt: '2025-01-16T08:00:08Z' };
  const replies = await Promise.all([track(left), track(right)]);
  assert.deepEqual(replies.map(r => r.status).sort(), [201, 409]);
  assert.equal((await find(left.id)).seconds, replies[0].status === 201 ? 31 : 8);
});

test('Late delivery checks capture-time context; an identical retry survives a move', async () => {
  const moved = await db.topic.create({ data: { name: 'moving', parentTopicId: root } });
  const event = interval('s5-moved', { topicId: moved.id });
  assert.equal((await track(event)).status, 201);
  const first = await find(event.id);
  await db.topic.update({ where: { id: moved.id }, data: { parentTopicId: secondRoot } });
  assert.equal((await track({ ...event, id: 's5-late' })).status, 409);
  await db.topic.update({ where: { id: moved.id }, data: { parentTopicId: 's5-other-root' } });
  assert.equal((await track({ ...event, id: 's5-late' })).status, 409);
  assert.equal(await find('s5-late'), null);
  assert.equal((await track(event)).status, 200);
  assert.deepEqual(await find(event.id), first);
});

test('Legacy duration remains legacy; durations still feed the established statistics', async () => {
  const legacyUser = 's5-legacy-reader';
  await db.user.create({ data: { id: legacyUser, email: legacyUser + '@example.test', password: 'unused' } });
  await db.course.update({ where: { id: course }, data: { students: { connect: { id: legacyUser } } } });
  assert.deepEqual(await track({ seconds: 90.5, topicId: child }, legacyUser), { status: 201, json: { ok: true } });
  const [legacy] = await db.activityLog.findMany({ where: { userId: legacyUser } });
  assert.deepEqual([legacy.kind, legacy.courseId, legacy.rootTopicId, legacy.startedAt, legacy.endedAt, legacy.seconds],
    ['LEGACY', course, root, null, null, 91]);
  assert.equal((await track(interval('s5-stats', { endedAt: '2025-01-16T08:00:29Z' }), legacyUser)).status, 201);
  assert.equal((await track({ id: 's5-stats-visit', kind: 'VISIT' }, legacyUser)).status, 201);
  const res = await fetch(origin + '/me', { headers: headers(legacyUser) });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { todayMinutes: 2, streak: 1 });
  const identified = { id: 's5-legacy-id', seconds: 0 };
  assert.equal((await track(identified, legacyUser)).status, 201);
  assert.equal((await track(identified, legacyUser)).status, 200);
  assert.equal((await find(identified.id)).kind, 'LEGACY');
  assert.deepEqual(await find(original.id), original);
});

test('A real database write rejection returns an error; retry can subsequently commit', async () => {
  const event = interval('s5-fault');
  // A test-only constraint rejects this synthetic ID after input and authorization have passed.
  await db.$executeRaw`ALTER TABLE "ActivityLog" ADD CONSTRAINT s5_failure_fixture CHECK (id <> 's5-fault')`;
  try {
    const response = await track(event);
    assert.equal(response.status, 500);
    assert.equal(response.json.ok, undefined);
    assert.equal(await find(event.id), null);
  } finally {
    await db.$executeRaw`ALTER TABLE "ActivityLog" DROP CONSTRAINT s5_failure_fixture`;
  }
  assert.deepEqual(await track(event), { status: 201, json: { ok: true } });
  assert.equal((await find(event.id)).seconds, 31);
});
