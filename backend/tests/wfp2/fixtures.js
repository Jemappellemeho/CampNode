// Fixed identifiers make membership, parent-child relationships and totals visible in failures.
async function seedCourses(db) {
  const people = [
    ['teacher-a', 'PROFESSOR'], ['teacher-b', 'PROFESSOR'],
    ['anna', 'STUDENT'], ['ben', 'STUDENT'], ['cara', 'STUDENT'],
  ];
  await db.user.createMany({
    data: people.map(([id, role]) => ({ id, role, email: id + '@example.test', password: 'unused' })),
  });
  for (const [id, instructorId, students] of [
    ['course-a', 'teacher-a', ['anna', 'ben']], ['course-b', 'teacher-b', ['cara']],
  ]) {
    await db.course.create({ data: {
      id, title: id, joinCode: id, instructorId, students: { connect: students.map(id => ({ id })) },
    } });
  }
  await db.topic.createMany({ data: [
    { id: 'root', name: 'Logik', courseId: 'course-a', videoMinutes: 5 },
    { id: 'other', name: 'Musik', courseId: 'course-b' },
  ] });
  await db.topic.createMany({ data: [
    { id: 'child', name: 'Aussagen', parentTopicId: 'root', quizMinutes: 3 },
    { id: 'attached', name: 'Beispiel', parentTopicId: 'root', courseId: 'course-a', order: 1 },
  ] });
  const questions = [
    { type: 'true_false', question: 'A ist A.', correctAnswer: true, points: 3 },
    { type: 'multiple_choice', question: 'Welche Aussage ist falsch?', options: ['A ist A.', 'A ist nicht A.'], correctIndex: 1, points: 1 },
  ];
  await db.quiz.createMany({ data: ['root', 'child', 'other'].map(topicId => ({
    id: 'quiz-' + topicId, topicId, questions,
  })) });
}

async function seedActivity(db) {
  const rows = [
    ['anna', 'course-a', 'root', 120, '2026-01-15'],
    ['anna', null, 'child', 60, '2026-01-15'],
    ['ben', 'course-a', null, 0, '2026-01-15'],
    ['ben', 'course-a', 'root', 60, '2026-01-14'],
    ['anna', null, null, 0, '2026-01-14'],
    ['anna', 'course-a', 'root', 1200, '2025-12-01'],
    ['cara', 'course-b', 'other', 600, '2026-01-15'],
  ];
  await db.activityLog.createMany({ data: rows.map(([userId, courseId, topicId, seconds, day], i) => ({
    id: 'log-' + i, userId, courseId, topicId, seconds, createdAt: new Date(day + 'T09:00:00Z'),
  })) });
}

module.exports = { seedCourses, seedActivity };
