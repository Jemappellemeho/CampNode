const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');

const backend = path.resolve(__dirname, '../..');
const schema = path.join(backend, 'prisma/schema.prisma');
const drafts = path.join(backend, 'prisma/migration-drafts/wfp2');
const baseline = '000_provisional_baseline';
const expand = '001_wfp2_expand';
const dbNames = ['wfp2_baseline', 'wfp2_upgrade'];
const { WFP2_TEST_PORT: port, WFP2_TEST_PASSWORD: password } = process.env;
assert.ok(/^\d+$/.test(port || '') && /^[0-9a-f]{48}$/.test(password || ''), 'Start via npm run test:wfp2-migration');

function url(name) {
  assert.ok(dbNames.includes(name));
  return 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/' + name;
}

function prisma(name, ...args) {
  return execFileSync(path.join(backend, 'node_modules/.bin/prisma'), args, {
    cwd: backend, encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: url(name), DIRECT_URL: url(name) },
  });
}

async function migrations(db) {
  const rows = await db.$queryRaw`
    SELECT migration_name FROM "_prisma_migrations"
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`;
  return rows.map(row => row.migration_name);
}

// JSONB also works on the pre-S2 layout. Compare every original column, including JSON and timestamp milliseconds.
async function snapshot(db) {
  const data = {};
  for (const table of ['User', 'Course', '_EnrolledCourses', 'Topic', 'Quiz', 'QuizResult', 'ActivityLog']) {
    data[table] = (await db.$queryRawUnsafe(
      'SELECT to_jsonb(t) AS row FROM "' + table + '" AS t ORDER BY to_jsonb(t)::text COLLATE "C"'
    )).map(item => item.row);
  }
  return data;
}

async function foreignKeys(db) {
  return db.$queryRaw`
    SELECT conrelid::regclass::text AS relation, conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace
    ORDER BY conname`;
}

test('Prisma migrate deploy: leere Datenbank und synthetischer Vorbestand', async t => {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'campnode-wfp2-'));
  t.after(() => fs.rmSync(stage, { recursive: true, force: true }));
  const stagedSchema = path.join(stage, 'schema.prisma');
  const stagedMigrations = path.join(stage, 'migrations');
  fs.copyFileSync(schema, stagedSchema);
  fs.mkdirSync(stagedMigrations);
  fs.copyFileSync(path.join(drafts, 'migration_lock.toml'), path.join(stagedMigrations, 'migration_lock.toml'));
  const deploy = name => prisma(name, 'migrate', 'deploy', '--schema', stagedSchema);
  const old = new PrismaClient({ datasourceUrl: url('wfp2_upgrade') });
  const empty = new PrismaClient({ datasourceUrl: url('wfp2_baseline') });
  t.after(async () => { await Promise.all([old.$disconnect(), empty.$disconnect()]); });

  fs.cpSync(path.join(drafts, baseline), path.join(stagedMigrations, baseline), { recursive: true });
  deploy('wfp2_upgrade');
  assert.deepEqual(await migrations(old), [baseline]);
  prisma('wfp2_upgrade', 'db', 'execute', '--schema', stagedSchema, '--file', path.join(__dirname, 'legacy-fixture.sql'));
  const before = await snapshot(old);
  const keysBefore = await foreignKeys(old);
  fs.cpSync(path.join(drafts, expand), path.join(stagedMigrations, expand), { recursive: true });

  await t.test('Leerer Aufbau und erneutes Deploy ohne ausstehende Migration', async () => {
    deploy('wfp2_baseline');
    deploy('wfp2_baseline');
    assert.deepEqual(await migrations(empty), [baseline, expand]);
    assert.equal(await empty.quizRevision.count(), 0);
    assert.equal(await empty.user.count(), 0);
    // Exit code 2 would indicate drift between the deployed SQL and the Prisma data model.
    prisma('wfp2_baseline', 'migrate', 'diff', '--from-schema-datasource', stagedSchema,
      '--to-schema-datamodel', stagedSchema, '--exit-code');
  });

  await t.test('Upgrade erhält Originalwerte, JSON, Zeitstempel und bestehende Fremdschlüssel', async () => {
    deploy('wfp2_upgrade');
    assert.deepEqual(await migrations(old), [baseline, expand]);
    const after = await snapshot(old);
    for (const [table, previousRows] of Object.entries(before)) {
      assert.equal(after[table].length, previousRows.length, table);
      for (const previous of previousRows) {
        const current = after[table].find(row => previous.id === undefined
          ? row.A === previous.A && row.B === previous.B : row.id === previous.id);
        assert.ok(current, 'Missing row in ' + table);
        for (const [key, value] of Object.entries(previous)) {
          assert.deepEqual(current[key], value, table + '.' + key);
        }
      }
    }
    const keysAfter = await foreignKeys(old);
    for (const key of keysBefore) assert.deepEqual(keysAfter.find(k => k.conname === key.conname && k.relation === key.relation), key);
    assert.equal(await old.quizRevision.count(), 0);
    assert.ok(after.Quiz.every(q => q.currentRevisionId === null));
    const [result] = after.QuizResult;
    assert.equal(result.kind, 'LEGACY_LAST');
    for (const field of ['quizRevisionId', 'courseIdAtSubmission', 'rootTopicIdAtSubmission', 'recordedAt', 'maxPoints']) {
      assert.equal(result[field], null, field);
    }
    for (const log of after.ActivityLog) {
      assert.deepEqual([log.kind, log.startedAt, log.endedAt, log.rootTopicId], ['LEGACY', null, null, null]);
    }
  });

  await t.test('Altes Upsert und alte Log-Schreibweise funktionieren nach dem Upgrade', async () => {
    const row = await old.quizResult.upsert({
      where: { userId_quizId: { userId: 'old-student', quizId: 'quiz' } },
      update: { score: 2.5, totalQuestions: 3 },
      create: { userId: 'old-student', quizId: 'quiz', topicId: 'child', score: 2.5, totalQuestions: 3 },
    });
    assert.equal(row.id, 'last');
    assert.equal(row.score, 2.5);
    assert.equal(row.kind, 'LEGACY_LAST');
    assert.equal(await old.quizResult.count(), 1);
    assert.doesNotThrow(() => JSON.stringify(row));
    const log = await old.activityLog.create({ data: { userId: 'old-student', seconds: 0 } });
    assert.equal(log.kind, 'LEGACY');
    assert.equal(log.startedAt, null);
  });

  await t.test('VISIT und INTERVAL sind speicherbar, der technische Ereignisschlüssel ist eindeutig', async () => {
    const visit = await old.activityLog.create({ data: { userId: 'old-student', kind: 'VISIT' } });
    assert.equal(visit.seconds, 0);
    const interval = { id: 'segment-1', userId: 'old-student', courseId: 'course', topicId: 'child',
      rootTopicId: 'root', kind: 'INTERVAL', startedAt: new Date('2026-03-01T10:00:00Z'),
      endedAt: new Date('2026-03-01T10:00:30Z'), seconds: 30 };
    const stored = await old.activityLog.create({ data: interval });
    for (const [field, value] of Object.entries(interval)) assert.deepEqual(stored[field], value);
    await assert.rejects(old.activityLog.create({ data: interval }), { code: 'P2002' });
  });

  await t.test('Revision gehört zum selben Quiz, Nummer ist pro Quiz eindeutig', async () => {
    // Synthetic relation probes only; the migration itself never creates a revision.
    const make = quizId => ({ quizId, revisionNumber: 1, questions: [{ id: 'q1', points: 2.75 }] });
    const first = await old.quizRevision.create({ data: make('quiz') });
    const other = await old.quizRevision.create({ data: make('unused') });
    await assert.rejects(old.quizRevision.create({ data: make('quiz') }), { code: 'P2002' });
    await assert.rejects(old.quizRevision.create({ data: make('missing') }), { code: 'P2003' });
    await assert.rejects(old.quiz.update({ where: { id: 'quiz' }, data: { currentRevisionId: other.id } }), { code: 'P2003' });
    const data = { userId: 'old-prof', topicId: 'child', quizId: 'quiz', kind: 'ATTEMPT',
      score: 1.38, totalQuestions: 3, maxPoints: 2.75, recordedAt: new Date('2026-01-02T10:00:00Z'),
      courseIdAtSubmission: 'course', rootTopicIdAtSubmission: 'root' };
    await assert.rejects(old.quizResult.create({ data: { ...data, quizRevisionId: other.id } }), { code: 'P2003' });
    const result = await old.quizResult.create({ data: { ...data, quizRevisionId: first.id }, include: { revision: true } });
    assert.equal(result.revision.id, first.id);
    assert.equal(result.maxPoints, 2.75);
    assert.equal(result.score, 1.38);
    await assert.rejects(old.quizRevision.delete({ where: { id: first.id } }), { code: 'P2003' });
    const quiz = await old.quiz.update({ where: { id: 'unused' }, data: { currentRevisionId: other.id }, include: { currentRevision: true } });
    assert.equal(quiz.currentRevision.id, other.id);
    await old.quiz.delete({ where: { id: 'unused' } });
    assert.equal(await old.quizRevision.count({ where: { id: other.id } }), 0);
  });
});
