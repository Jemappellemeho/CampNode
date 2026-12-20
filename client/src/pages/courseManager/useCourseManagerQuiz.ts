import { useRef, useState } from 'react';
import axios from 'axios';
import { api } from '../../utils/api';
import { getEmptyQuestion } from './QuizEditorModal';

interface UseCourseManagerQuizOptions {
  courseId?: string;
  fetchCourse: () => Promise<void>;
}

export function useCourseManagerQuiz({ courseId, fetchCourse }: UseCourseManagerQuizOptions) {
  // Quiz Editor state
  const [quizEditorTopic, setQuizEditorTopic] = useState<any>(null);
  const [quizEditorQuiz, setQuizEditorQuiz] = useState<any>(null);
  const [quizEditorQuestions, setQuizEditorQuestions] = useState<any[]>([]);
  const [quizEditorOpen, setQuizEditorOpen] = useState(false);
  const [quizEditorBusy, setQuizEditorBusy] = useState(false);
  const [quizEditorSaving, setQuizEditorSaving] = useState(false);
  const [quizEditorIncludesSubtopics, setQuizEditorIncludesSubtopics] = useState(false);
  const quizGenerationController = useRef<AbortController | null>(null);
  const openQuizEditor = (topic: any, includeSubtopics = false) => {
    const existingQuiz =
      Array.isArray(topic.quizzes) && topic.quizzes.length > 0 ? topic.quizzes[0] : null;
    setQuizEditorIncludesSubtopics(includeSubtopics);
    setQuizEditorTopic(topic);
    setQuizEditorQuiz(existingQuiz);
    setQuizEditorQuestions(
      Array.isArray(existingQuiz?.questions) && existingQuiz.questions.length > 0
        ? existingQuiz.questions
        : [getEmptyQuestion()]
    );
    setQuizEditorOpen(true);
  };

  const generateQuizDraft = async (topic: any, includeSubtopics = false) => {
    quizGenerationController.current?.abort();
    const controller = new AbortController();
    const existingQuiz = Array.isArray(topic?.quizzes) ? topic.quizzes[0] : null;
    quizGenerationController.current = controller;
    setQuizEditorTopic(topic);
    setQuizEditorQuiz(existingQuiz);
    setQuizEditorQuestions(Array.isArray(existingQuiz?.questions) ? existingQuiz.questions : []);
    setQuizEditorOpen(true);

    try {
      setQuizEditorBusy(true);
      setQuizEditorIncludesSubtopics(includeSubtopics);
      const res = await api.post(
        `/topics/${topic.id}/enrich`,
        { includeSubtopics, draftOnly: true },
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;

      const updatedTopic = res.data?.topic || topic;
      const quiz =
        Array.isArray(updatedTopic?.quizzes) && updatedTopic.quizzes.length > 0
          ? updatedTopic.quizzes[0]
          : null;
      setQuizEditorTopic(updatedTopic);
      setQuizEditorQuiz(quiz);
      setQuizEditorQuestions(
        Array.isArray(quiz?.questions) && quiz.questions.length > 0
          ? quiz.questions
          : [getEmptyQuestion()]
      );
      setQuizEditorOpen(true);
      fetchCourse();
    } catch (err) {
      if (axios.isCancel(err) || controller.signal.aborted) return;
      const message = axios.isAxiosError(err)
        ? err.response?.data?.error || 'AI generation failed.'
        : 'AI generation failed.';
      alert(message);
    } finally {
      if (quizGenerationController.current === controller) {
        quizGenerationController.current = null;
        setQuizEditorBusy(false);
      }
    }
  };

  const closeQuizEditor = () => {
    quizGenerationController.current?.abort();
    quizGenerationController.current = null;
    setQuizEditorBusy(false);
    setQuizEditorOpen(false);
  };

  const saveQuizEditor = async () => {
    if (!quizEditorTopic) return;
    try {
      setQuizEditorSaving(true);
      const questions = quizEditorQuestions
        .map((question) => ({
          ...question,
          question: (question.question || '').trim(),
          explanation: (question.explanation || '').trim(),
          points: Number.isFinite(Number(question.points)) ? Number(question.points) : 1,
          gradingMode:
            question.type === 'open_answer' &&
            Array.isArray(question.acceptedAnswers) &&
            question.acceptedAnswers.length > 1
              ? question.gradingMode || 'all'
              : question.gradingMode,
          partialCreditThreshold: Number.isFinite(Number(question.partialCreditThreshold))
            ? Math.max(1, Math.round(Number(question.partialCreditThreshold)))
            : 1,
        }))
        .filter((question) => question.question.length > 0);

      if (quizEditorQuiz?.id) {
        await api.put(`/topics/quizzes/${quizEditorQuiz.id}`, { questions });
      } else {
        await api.post(`/quizzes`, { topicId: quizEditorTopic.id, questions });
      }

      setQuizEditorOpen(false);
      setQuizEditorTopic(null);
      setQuizEditorQuiz(null);
      setQuizEditorQuestions([]);
      setQuizEditorIncludesSubtopics(false);
      fetchCourse();
    } catch {
      alert('Could not save quiz.');
    } finally {
      setQuizEditorSaving(false);
    }
  };

  const deleteQuizFromOverview = async (quizId: string) => {
    if (!quizId || !window.confirm('Delete this quiz permanently?')) return;
    try {
      await api.delete(`/topics/quizzes/${quizId}`);
      fetchCourse();
    } catch {
      alert('Could not delete quiz.');
    }
  };


  return {
    quizEditorTopic, quizEditorQuiz, quizEditorQuestions, setQuizEditorQuestions,
    quizEditorOpen, quizEditorBusy, quizEditorSaving,
    quizEditorIncludesSubtopics, openQuizEditor, generateQuizDraft,
    closeQuizEditor, saveQuizEditor, deleteQuizFromOverview,
  };
}
