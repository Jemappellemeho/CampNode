const revisions = require("../services/quizRevisionService");
const { getTopicContext, getCourseAccess } = require("../utils/courseAccess");
const { sanitizeQuestionsForStudent } = require("../services/quizGrading");
const prisma = require("../utils/prisma");

// 1. Create a new Quiz (POST)
exports.createQuiz = async (req, res) => {
  try {
    const { topicId, questions } = req.body;

    if (req.user.role !== "PROFESSOR") return res.status(403).json({ error: "Access denied" });

    const quiz = await revisions.createQuiz(topicId, questions, req.body);

    res.status(201).json({ message: "Quiz created", quiz });
  } catch (error) {
    if (error instanceof revisions.QuizWriteError) return res.status(error.status).json({ error: error.message });
    res.status(500).json({ error: "Failed to create quiz" });
  }
};

// 2. Fetch all Quizzes for a specific topic (GET)
exports.getQuizzesByTopic = async (req, res) => {
  try {
    const { topicId } = req.params;
    const userId = req.user.userId || req.user.id;
    const quizzes = await prisma.$transaction(async tx => {
      const topic = await getTopicContext(topicId, tx);
      if (!topic) return [];
      let canEdit = req.user.role === "PROFESSOR";
      if (topic.courseId) {
        const access = await getCourseAccess(userId, topic.courseId, tx);
        if (!access.allowed) return null;
        canEdit = canEdit && access.isOwner;
      }
      const rows = await tx.quiz.findMany({ where: { topicId } });
      return canEdit ? rows.map(revisions.forEditor) :
        rows.map(quiz => ({ ...quiz, questions: sanitizeQuestionsForStudent(quiz.questions) }));
    }, { isolationLevel: "RepeatableRead" });
    if (quizzes === null) return res.status(403).json({ error: "Access denied" });
    res.json(quizzes);
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch quizzes" });
  }
};

// 3. Update an existing Quiz (PUT)
exports.updateQuiz = async (req, res) => {
  try {
    const { id } = req.params;
    const { questions } = req.body;

    if (req.user.role !== "PROFESSOR") return res.status(403).json({ error: "Access denied" });

    const updatedQuiz = await revisions.updateQuiz(id, questions, req.body);

    res.json({ message: "Quiz updated", quiz: updatedQuiz });
  } catch (error) {
    if (error instanceof revisions.QuizWriteError) return res.status(error.status).json({ error: error.message });
    res.status(500).json({ error: "Failed to update quiz" });
  }
};

// 4. Delete a Quiz (DELETE)
exports.deleteQuiz = async (req, res) => {
  try {
    const { id } = req.params;

    if (req.user.role !== "PROFESSOR") return res.status(403).json({ error: "Access denied" });

    await prisma.quiz.delete({ where: { id } });

    res.json({ message: "Quiz deleted" });
  } catch (error) {
    res.status(500).json({ error: "Failed to delete quiz" });
  }
};
