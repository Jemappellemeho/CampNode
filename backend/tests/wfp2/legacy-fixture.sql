-- Input for the isolated pre-S2 database. The values deliberately use only old columns.
INSERT INTO "User" (id, email, password, role, "updatedAt") VALUES
 ('old-prof', 'prof@example.test', 'fixture', 'PROFESSOR', '2026-01-01'),
 ('old-student', 'student@example.test', 'fixture', 'STUDENT', '2026-01-02');
INSERT INTO "Course" (id, title, "joinCode", "instructorId") VALUES
 ('course', 'Logik', 'S2-FIXTURE', 'old-prof');
INSERT INTO "_EnrolledCourses" ("A", "B") VALUES ('course', 'old-student');
INSERT INTO "Topic" (id, name, "courseId", "parentTopicId") VALUES
 ('root', 'Logik', 'course', NULL), ('child', 'Aussagen', NULL, 'root');
INSERT INTO "Quiz" (id, "topicId", questions, "createdAt") VALUES
 ('quiz', 'child', '[{"question":"A ist A.","type":"true_false","correctAnswer":true,"points":3}]', '2026-01-02'),
 ('unused', 'root', '[]', '2026-01-03');
INSERT INTO "QuizResult" (id, "quizId", "userId", "topicId", score, "totalQuestions", "questionStats", "createdAt", "updatedAt")
 VALUES ('last', 'quiz', 'old-student', 'child', 1.5, 3,
         '[{"type":"true_false","correct":false,"pointsEarned":1.5}]',
         '2026-01-04 10:11:12.123', '2026-02-05 13:14:15.456');
INSERT INTO "ActivityLog" (id, "userId", "courseId", "topicId", seconds, "createdAt") VALUES
 ('visit-like', 'old-student', NULL, NULL, 0, '2026-01-05 00:00:00.001'),
 ('time-like', 'old-student', 'course', 'child', 91, '2026-01-06 23:59:59.999');
