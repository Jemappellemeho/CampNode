const assert = require('node:assert/strict');
const { startBrowser, isolatedContext } = require('./browser');

async function checkQuizPlayer(t, apiOrigin, token, db) {
  const ui = await startBrowser(t);
  const { uiOrigin } = ui;
  const scenarios = [
    { name: 'Normaler Abschluss', skip: false, topic: 'child', answers: ['False', 'A ist nicht A.'],
      score: 1, completed: ['child'], resources: [], synced: [] },
    { name: 'Skip unter 70 Prozent', skip: true, topic: 'root', answers: ['False', 'A ist nicht A.'],
      score: 1, completed: [], resources: [], synced: [] },
    { name: 'Skip über 70 Prozent', skip: true, topic: 'root', answers: ['True', 'A ist A.'],
      score: 3, completed: ['attached', 'root'], resources: ['attached', 'root'], synced: ['attached', 'root'] },
  ];
  for (const scenario of scenarios) {
    await t.test(scenario.name, async subtest => {
      await db.$transaction([db.quizResult.deleteMany(), db.progress.deleteMany()]);
      const context = await isolatedContext(subtest, ui, apiOrigin, token);
      await context.addInitScript(({ skip }) => {
        localStorage.setItem('user', JSON.stringify({ id: 'anna', role: 'STUDENT', email: 'anna@example.test' }));
        sessionStorage.setItem('campnode:guide:anna:STUDENT:dashboard', 'true');
        history.replaceState({ usr: { markAsSkip: skip, includeSubtopics: skip }, idx: 0 }, '');
      }, { skip: scenario.skip });

      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      await page.goto(uiOrigin + '/quiz/' + scenario.topic);
      const waits = [];
      for (const [index, answer] of scenario.answers.entries()) {
        await page.getByRole('button', { name: answer, exact: true }).click();
        await page.getByRole('button', { name: 'Check Answer' }).click();
        if (index === scenario.answers.length - 1) {
          waits.push(page.waitForResponse(r => r.url().endsWith('/statistics/quiz-result') && r.status() === 201));
          // The player writes progress once for each completed topic.
          for (const topic of scenario.synced) {
            waits.push(page.waitForResponse(r => r.url().endsWith('/api/progress') &&
              r.request().postDataJSON()?.topicId === topic && r.status() === 200));
          }
        }
        await Promise.all([page.getByRole('button', { name: 'Continue' }).click(), ...waits]);
      }
      await page.getByRole('heading', { name: 'Final Results' }).waitFor();
      await page.getByText(scenario.score + ' / 4', { exact: true }).waitFor();
      if (scenario.skip) {
        const message = scenario.synced.length ? 'Topic skipped. All nested topics are complete.' : 'You need 70% to skip this topic.';
        await page.getByText(message, { exact: true }).waitFor();
      }
      const flags = await page.evaluate(() => ({
        completed: JSON.parse(localStorage.getItem('campnode:quiz-completed:anna') || '[]').sort(),
        resources: JSON.parse(localStorage.getItem('campnode:resource-opened:anna') || '[]').sort(),
      }));
      assert.deepEqual(flags, { completed: scenario.completed, resources: scenario.resources });
      const result = await db.quizResult.findFirstOrThrow({ where: { userId: 'anna', quizId: 'quiz-' + scenario.topic } });
      assert.equal(result.score, scenario.score);
      assert.equal(result.totalQuestions, 4);
      const progress = await db.progress.findMany({ where: { userId: 'anna', completed: true } });
      assert.deepEqual(progress.map(p => p.topicId).sort(), scenario.synced);
      if (scenario.synced.length) {
        await page.goto(uiOrigin + '/dashboard');
        // Two of the three course topics are complete. Progress is also visible after navigation.
        await page.getByText('67%', { exact: true }).first().waitFor();
      }
    });
  }
}

module.exports = { checkQuizPlayer };
