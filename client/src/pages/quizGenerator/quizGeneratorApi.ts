// API calls of the test generation page. They use the existing topic quiz endpoints,
// so single-topic tests are stored in the CampNode database as before.
import axios from 'axios';
import { api } from '../../utils/api';

export interface TopicEntry {
  id: string;
  name: string;
  parentName: string | null;
  hasMaterial: boolean;
  // Main topics with subtopics: the test covers the whole topic tree (the existing "skip test").
  coversSubtopics: boolean;
  quiz: any | null;
}

// Root topics and their subtopics in course order, without AI suggestions.
export function flattenCourseTopics(course: any): TopicEntry[] {
  if (!Array.isArray(course?.topics)) return [];
  const toEntry = (topic: any, parentName: string | null): TopicEntry => ({
    id: topic.id,
    name: topic.name,
    parentName,
    hasMaterial: Boolean(topic.articleUrl || topic.wikidataId || topic.content),
    coversSubtopics:
      parentName === null && Array.isArray(topic.subtopics) && topic.subtopics.length > 0,
    quiz: Array.isArray(topic.quizzes) && topic.quizzes.length > 0 ? topic.quizzes[0] : null,
  });
  return course.topics.flatMap((topic: any) => [
    ...(topic.aiSuggested ? [] : [toEntry(topic, null)]),
    ...(Array.isArray(topic.subtopics)
      ? topic.subtopics
          .filter((subtopic: any) => !subtopic.aiSuggested)
          .map((subtopic: any) => toEntry(subtopic, topic.name))
      : []),
  ]);
}

export async function fetchCourse(courseId: string) {
  const res = await api.get(`/courses/${courseId}`);
  return res.data;
}

// Generates a draft for one topic without saving it.
export async function generateTopicQuizDraft(topic: TopicEntry, signal?: AbortSignal) {
  const res = await api.post(
    `/topics/${topic.id}/enrich`,
    { includeSubtopics: topic.coversSubtopics, draftOnly: true },
    { signal },
  );
  const quiz = res.data?.topic?.quizzes?.[0];
  return Array.isArray(quiz?.questions) ? quiz.questions : [];
}

// Cleans questions before saving (moved here from the former quiz editor in the course manager).
export function normalizeQuestions(questions: any[]) {
  return questions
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
}

// Updates the topic's existing quiz, or creates one if the topic has none.
export async function saveTopicQuiz(
  topicId: string,
  existingQuizId: string | null,
  questions: any[],
) {
  const cleaned = normalizeQuestions(questions);
  if (existingQuizId) {
    await api.put(`/topics/quizzes/${existingQuizId}`, { questions: cleaned });
  } else {
    await api.post(`/quizzes`, { topicId, questions: cleaned });
  }
}

export async function deleteTopicQuiz(quizId: string) {
  await api.delete(`/topics/quizzes/${quizId}`);
}

export function errorMessage(err: unknown, fallback: string) {
  return axios.isAxiosError(err) ? err.response?.data?.error || fallback : fallback;
}

export function isCancelled(err: unknown) {
  return axios.isCancel(err);
}
