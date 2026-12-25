// Run after the S3 writers have been deployed. With no arguments this only counts candidates.
const prisma = require('../src/utils/prisma');
const { initializeQuiz } = require('../src/services/quizRevisionService');

async function main(args) {
  if (args.length > 1 || (args.length && args[0] !== '--apply')) {
    throw new Error('Usage: node scripts/initializeQuizRevisions.js [--apply]');
  }
  const where = { currentRevisionId: null };
  if (!args.length) {
    console.log('Quizzes without a revision:', await prisma.quiz.count({ where }));
    return;
  }
  let afterId;
  let initialized = 0;
  while (true) {
    const batch = await prisma.quiz.findMany({
      where: { ...where, ...(afterId ? { id: { gt: afterId } } : {}) },
      orderBy: { id: 'asc' }, select: { id: true }, take: 100,
    });
    if (!batch.length) break;
    for (const { id } of batch) {
      if (await initializeQuiz(id)) initialized++;
    }
    afterId = batch.at(-1).id;
  }
  console.log('Quizzes initialized:', initialized);
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
