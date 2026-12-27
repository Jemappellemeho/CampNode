const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { startBrowser, isolatedContext } = require('./browser');

const { WFP2_TEST_PORT: port, WFP2_TEST_PASSWORD: password } = process.env;
assert.ok(/^\d+$/.test(port || '') && /^[0-9a-f]{48}$/.test(password || ''), 'Start via test:wfp2-activity-client');
process.env.DATABASE_URL = 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/wfp2_baseline';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_SECRET = randomUUID();
const db = require('../../src/utils/prisma');
const token = id => jwt.sign({ userId: id, role: 'STUDENT' }, process.env.JWT_SECRET);
const course = 's6-course', root = 's6-root', child = 's6-child', peer = 's6-peer';
const trackURL = '**/api/statistics/track';

test('S6 learning activity in the course player and dashboard', async t => {
  for (const id of ['s6-owner', 's6-student', peer]) {
    await db.user.create({ data: { id, email: id + '@example.test', password: 'unused' } });
  }
  await db.course.create({ data: { id: course, title: 'S6 Course', instructorId: 's6-owner', joinCode: course,
    students: { connect: [{ id: 's6-student' }, { id: peer }] } } });
  await db.topic.create({ data: { id: root, name: 'S6 Root', courseId: course } });
  await db.topic.createMany({ data: [child, 's6-second'].map((id, order) => ({
    id, order, name: id, parentTopicId: root,
  })) });
  const app = express();
  app.use(express.json());
  for (const [prefix, routes] of [['courses', 'course'], ['statistics', 'statistics'], ['progress', 'progress']]) {
    app.use('/api/' + prefix, require('../../src/routes/' + routes + 'Routes'));
  }
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await db.$disconnect(); });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const ui = await startBrowser(t);
  const tokenForStudent = token('s6-student');
  const cors = { 'access-control-allow-origin': ui.uiOrigin };

  async function setup(sub, path) {
    const context = await isolatedContext(sub, ui, origin, tokenForStudent);
    await context.addInitScript(() => {
      // Let real HTTP responses settle between jumps of the simulated browser clock.
      // Otherwise advancing 30 seconds can time out a still-in-flight local DB write.
      const writes = new Set();
      const fetch = window.fetch.bind(window);
      window.fetch = (...args) => {
        const response = fetch(...args);
        if (String(args[0]).endsWith('/statistics/track')) {
          const done = response.then(r => r.clone().text()).catch(() => {});
          writes.add(done);
          done.finally(() => writes.delete(done));
        }
        return response;
      };
      window.settleActivity = async () => { await Promise.all([...writes]); };
      localStorage.setItem('user', JSON.stringify({ id: 's6-student', role: 'STUDENT' }));
      for (const guide of ['dashboard', 'student-course']) {
        sessionStorage.setItem('campnode:guide:s6-student:STUDENT:' + guide, 'true');
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const received = [];
    page.on('request', req => {
      if (req.url().endsWith('/statistics/track')) received.push(req.postDataJSON());
    });
    await page.clock.install({ time: new Date('2025-01-16T08:00:00Z') });
    await page.clock.pauseAt(new Date('2025-01-16T08:01:00Z'));
    await page.goto(ui.uiOrigin + path);
    if (path === '/landing') await page.getByText('Your learning playground awaits').waitFor();
    return { page, received };
  }
  const settle = page => page.evaluate(() => window.settleActivity());
  async function advance(page, ms, jump = false) {
    await settle(page);
    if (jump) await page.clock.fastForward(ms);
    else await page.clock.runFor(ms);
    await settle(page);
  }
  const clickNode = (page, n) => page.locator('button.retro-node-sub, button.retro-node-sub-dim').nth(n).dispatchEvent('click');
  const closePanel = page => page.getByRole('heading', { name: /^s6-(child|second)$/ }).locator('..').getByRole('button').dispatchEvent('click');
  const end = p => p.waitForResponse(r => r.url().endsWith('/statistics/track') && r.request().postDataJSON().kind === 'INTERVAL');

  await t.test('Visible panel, 30/30/5, topic switch, close and both VISIT entry points', async sub => {
    const { page, received } = await setup(sub, '/retro/' + course);
    await clickNode(page, 0);
    await page.getByRole('heading', { name: child }).waitFor();
    await advance(page, 30_000);
    await advance(page, 30_000);
    await advance(page, 5_000);
    await Promise.all([end(page), clickNode(page, 1)]);
    await page.getByRole('heading', { name: 's6-second' }).waitFor();
    await advance(page, 7_000);
    await Promise.all([end(page), closePanel(page)]);
    await advance(page, 31_000);
    await page.goto(ui.uiOrigin + '/dashboard');
    await page.getByText('S6 Course', { exact: true }).first().waitFor();
    const visits = received.filter(e => e.kind === 'VISIT');
    assert.deepEqual(visits.map(v => v.courseId), [course, undefined]);
    const events = received.filter(e => e.kind === 'INTERVAL');
    assert.equal(new Set(received.map(e => e.id)).size, received.length);
    assert.deepEqual(events.map(e => (Date.parse(e.endedAt) - Date.parse(e.startedAt)) / 1000), [30, 30, 5, 7]);
    assert.deepEqual(events.map(e => e.topicId), [child, child, child, 's6-second']);
    for (const [i, e] of events.entries()) {
      if (i) assert.equal(e.startedAt, events[i - 1].endedAt);
      assert.deepEqual(Object.keys(e).sort(), ['courseId','endedAt','id','kind','rootTopicId','startedAt','topicId']);
      assert.deepEqual([e.courseId, e.rootTopicId], [course, root]);
      const row = await db.activityLog.findUniqueOrThrow({ where: { id: e.id } });
      assert.equal(row.seconds, [30, 30, 5, 7][i]);
    }
  });

  await t.test('Delayed timers, hidden panel, return, pagehide and five-minute inactivity', async sub => {
    const { page, received } = await setup(sub, '/retro/' + course);
    async function visible(value) {
      await page.evaluate(v => {
        Object.defineProperty(document, 'hidden', { value: !v, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, value);
    }
    await visible(false);
    await clickNode(page, 0);
    await advance(page, 70_000, true);
    assert.equal(received.filter(e => e.kind === 'INTERVAL').length, 0);
    await visible(true);
    await advance(page, 65_000, true);
    await Promise.all([end(page), visible(false)]);
    await advance(page, 100_000, true);
    await visible(true);
    await advance(page, 360_000, true);
    await page.evaluate(() => document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })));
    await advance(page, 60_000, true);
    await page.getByRole('heading', { name: child }).dispatchEvent('keydown', { key: 'x' });
    await advance(page, 7_000, true);
    await Promise.all([end(page), page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))]);
    const events = received.filter(e => e.kind === 'INTERVAL').sort((a,b) => a.startedAt.localeCompare(b.startedAt));
    const duration = e => (Date.parse(e.endedAt) - Date.parse(e.startedAt)) / 1000;
    assert.deepEqual(events.map(duration), [30,30,5,...Array(10).fill(30),7]);
    assert.equal(Date.parse(events[3].startedAt) - Date.parse(events[2].endedAt), 100_000);
    assert.equal(Date.parse(events.at(-1).startedAt) - Date.parse(events.at(-2).endedAt), 120_000);
  });

  await t.test('Each local signal resumes the panel while raw interactions stay local', async sub => {
    const { page } = await setup(sub, '/landing');
    const spans = await page.evaluate(async () => {
      const { observePanel } = await import('/src/utils/activityIntervals.ts');
      const panel = document.createElement('section');
      document.body.append(panel);
      const spans = [];
      const now = Date.now;
      let ms = now();
      Date.now = () => ms;
      const stop = observePanel(panel, 1000, (a, b) => spans.push([a, b]));
      try {
        for (const type of ['mousemove', 'click', 'scroll', 'keydown', 'touchstart', 'touchmove']) {
          ms += 2000; // Intentionally do not execute the overdue timer before input.
          panel.dispatchEvent(new Event(type));
        }
        ms += 100;
      } finally { stop(); Date.now = now; panel.remove(); }
      return spans;
    });
    assert.deepEqual(spans.map(([a,b]) => b - a), [...Array(6).fill(1000),100]);
    for (let i = 1; i < spans.length; i++) assert.equal(spans[i][0] - spans[i-1][1], 1000);
  });

  await t.test('A lost acknowledgement, offline and 503 retry identical bytes exactly once in PostgreSQL', async sub => {
    const { page } = await setup(sub, '/landing');
    const bodies = [];
    const storedStatuses = [];
    await page.route(trackURL, async route => {
      const attempt = bodies.push(route.request().postData());
      if (attempt === 1) return route.abort('internetdisconnected');
      if (attempt === 2) return route.fulfill({ status: 503, headers: cors, json: {} });
      const response = await route.fetch({ url: origin + '/api/statistics/track' });
      storedStatuses.push(response.status());
      if (attempt === 3) return route.abort('connectionreset');
      return route.fulfill({ response, headers: { ...response.headers(), ...cors } });
    });
    await page.evaluate(async ({course,root,child}) => {
      const { sendActivity } = await import('/src/utils/activityDelivery.ts');
      sendActivity('s6-student', { kind:'INTERVAL', courseId:course, rootTopicId:root, topicId:child,
        startedAt:'2025-01-16T07:00:00Z', endedAt:'2025-01-16T07:00:05Z' });
    }, {course,root,child});
    await settle(page);
    await advance(page, 30_001);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await settle(page);
    await advance(page, 30_001);
    await advance(page, 30_001);
    assert.deepEqual(storedStatuses, [201, 200]);
    assert.equal(bodies.length, 4);
    assert.equal(new Set(bodies).size, 1);
    assert.equal(await db.activityLog.count({ where: { id: JSON.parse(bodies[0]).id } }), 1);
  });

  await t.test('Logout attempts the last interval with the old bearer and stops the panel', async sub => {
    const { page, received } = await setup(sub, '/retro/' + course);
    await clickNode(page, 0);
    await page.getByRole('heading', { name: child }).waitFor();
    await advance(page, 7000);
    const [response] = await Promise.all([end(page), page.evaluate(async () => {
      const { clearToken } = await import('/src/utils/api.ts');
      clearToken();
      localStorage.removeItem('user');
    })]);
    assert.equal(response.status(), 201);
    await page.getByRole('heading', { name: child }).dispatchEvent('mousemove');
    await advance(page, 60_000);
    const intervals = received.filter(e => e.kind === 'INTERVAL');
    assert.equal(intervals.length, 1);
    const stored = await db.activityLog.findUniqueOrThrow({ where: { id: intervals[0].id } });
    assert.deepEqual([stored.seconds, stored.userId], [7, 's6-student']);
  });

  await t.test('Access-token renewal keeps the captured owner, including a different refresh-cookie account', async sub => {
    const { page, received } = await setup(sub, '/landing');
    const expired = jwt.sign({ userId: 's6-student', exp: 1 }, process.env.JWT_SECRET);
    const visitWithExpiredToken = () => page.evaluate(async expiredToken => {
      const { replaceToken } = await import('/src/utils/api.ts');
      const { sendActivity } = await import('/src/utils/activityDelivery.ts');
      replaceToken(expiredToken);
      sendActivity('s6-student', { kind: 'VISIT' });
    }, expired);
    let responseToken = tokenForStudent;
    const matchesRefresh = request => request.url().endsWith('/auth/refresh');
    await page.route('**/api/auth/refresh', route => route.fulfill({
      headers: { ...cors, 'access-control-allow-credentials': 'true' }, json: { token: responseToken },
    }));
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/statistics/track') && r.status() === 201),
      visitWithExpiredToken()]);
    await settle(page);
    responseToken = token(peer);
    await Promise.all([page.waitForEvent('requestfinished', matchesRefresh), visitWithExpiredToken()]);
    await advance(page, 60_000);
    assert.equal(received.length, 1);
    const stored = await db.activityLog.findUniqueOrThrow({ where: { id: received[0].id } });
    assert.equal(stored.userId, 's6-student');
    assert.equal(await db.activityLog.count({ where: { userId: peer } }), 0);
  });

  await t.test('Permanent S5 rejections stop; logout and account switch discard unconfirmed work', async sub => {
    const { page } = await setup(sub, '/landing');
    const calls = [];
    const statuses = [400, 401, 403, 404, 409, 500];
    await page.route(trackURL, async route => {
      calls.push(route.request().headers().authorization);
      await route.fulfill({ status: statuses.shift() ?? 201, headers: cors, json: { error:'synthetic' } });
    });
    const visit = () => page.evaluate(async () => {
      const { sendActivity } = await import('/src/utils/activityDelivery.ts');
      sendActivity('s6-student', { kind:'VISIT' });
    });
    for (let i=0; i<6; i++) {
      await Promise.all([page.waitForEvent('requestfinished', r => r.url().endsWith('/statistics/track')), visit()]);
      if (i < 5) await advance(page, 30_001);
    }
    await page.evaluate(async peerToken => {
      const { clearToken, setToken } = await import('/src/utils/api.ts');
      clearToken();
      localStorage.setItem('user', JSON.stringify({ id:'s6-peer', role:'STUDENT' }));
      setToken(peerToken);
      window.dispatchEvent(new Event('online'));
    }, token(peer));
    await visit();
    await advance(page, 90_000);
    assert.deepEqual(calls, Array(6).fill('Bearer ' + tokenForStudent));
  });
});
