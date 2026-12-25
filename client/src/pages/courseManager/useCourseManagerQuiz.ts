import { useRef, useState } from 'react';
import axios from 'axios';
import { api } from '../../utils/api';
import { getEmptyQuestion } from './QuizEditorModal';

interface UseCourseManagerQuizOptions {
  fetchCourse: () => Promise<void>;
}

export function useCourseManagerQuiz({ fetchCourse }: UseCourseManagerQuizOptions) {
  // Quiz Editor state
  const [quizEditorTopic, setQuizEditorTopic] = useState<any>(null);
  const [quizEditorQuiz, setQuizEditorQuiz] = useState<any>(null);
  const [quizEditorQuestions, setQuizEditorQuestions] = useState<any[]>([]);
  const [quizEditorOpen, setQuizEditorOpen] = useState(false);
  const [quizEditorBusy, setQuizEditorBusy] = useState(false);
  const [quizEditorSaving, setQuizEditorSaving] = useState(false);
  const [quizEditorIncludesSubtopics, setQuizEditorIncludesSubtopics] = useState(false);
  const [changeNote, setChangeNote] = useState('');
  const [generatedDraft, setGeneratedDraft] = useState(false);
  const quizGenerationController = useRef<AbortController | null>(null);
  const openQuizEditor = (topic: any, includeSubtopics = false) => {
    const existingQuiz =
      Array.isArray(topic.quizzes) && topic.quizzes.length > 0 ? topic.quizzes[0] : null;
    setChangeNote('');
    setGeneratedDraft(false);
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
    if (!quizEditorOpen || quizEditorTopic?.id !== topic.id) {
      setChangeNote('');
      setGeneratedDraft(false);
      setQuizEditorTopic(topic);
      setQuizEditorQuiz(existingQuiz);
      setQuizEditorQuestions(Array.isArray(existingQuiz?.questions) ? existingQuiz.questions : []);
    }
    quizGenerationController.current = controller;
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
      setGeneratedDraft(true);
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
    if (!quizEditorTopic || quizEditorBusy || quizEditorSaving) return;
    try {
      setQuizEditorSaving(true);
      const originals = new Map<string, any>(
        (quizEditorQuiz?.questions || []).filter((q: any) => q.questionId)
          .map((q: any) => [q.questionId, q])
      );
      const questions = quizEditorQuestions.flatMap(question => {
        const previous = originals.get(question.questionId);
        // Keep existing JSON defaults (and absent properties) on an unchanged save.
        const text = previous && question.question === previous.question
          ? question.question : (question.question || '').trim();
        if (!text && !(previous && previous.question === text)) return [];
        const next = { ...question, question: text };
        if (typeof next.explanation === 'string' && next.explanation !== previous?.explanation) {
          next.explanation = next.explanation.trim();
        }
        if (next.partialCreditThreshold !== undefined && next.partialCreditThreshold !== previous?.partialCreditThreshold) {
          next.partialCreditThreshold = Math.max(1, Math.round(Number(next.partialCreditThreshold) || 1));
        }
        if (!generatedDraft && next.type === 'open_answer' && next.acceptedAnswers?.length > 1 &&
            !next.gradingMode && (!previous || previous.type !== next.type || previous.acceptedAnswers !== next.acceptedAnswers)) {
          next.gradingMode = 'all';
        }
        return [next];
      });
      const payload = { questions, changeNote, identitiesProvided: true };
      if (quizEditorQuiz?.id) {
        await api.put(`/topics/quizzes/${quizEditorQuiz.id}`, {
          ...payload, expectedRevisionId: quizEditorQuiz.currentRevisionId, regenerated: generatedDraft,
        });
      } else {
        await api.post('/quizzes', { ...payload, topicId: quizEditorTopic.id, expectEmptyTopic: true });
      }

      setQuizEditorOpen(false);
      setQuizEditorTopic(null);
      setQuizEditorQuiz(null);
      setQuizEditorQuestions([]);
      setQuizEditorIncludesSubtopics(false);
      fetchCourse();
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 409) await fetchCourse();
      alert(axios.isAxiosError(error) && error.response?.data?.error || 'Could not save quiz.');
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
    changeNote, setChangeNote, quizEditorOpen, quizEditorBusy, quizEditorSaving,
    quizEditorIncludesSubtopics, openQuizEditor, generateQuizDraft,
    closeQuizEditor, saveQuizEditor, deleteQuizFromOverview,
  };
}
