// Professor test page: choose how to create a test and manage the tests of a course.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import QuizEditorModal from './courseManager/QuizEditorModal';
import ExistingQuizList from './quizGenerator/ExistingQuizList';
import TopicQuizPanel from './quizGenerator/TopicQuizPanel';
import FinalQuizPanel from './quizGenerator/FinalQuizPanel';
import { QuizKindEmblem } from './quizGenerator/QuizKindBadge';
import { QUIZ_KIND_STYLE } from './quizGenerator/quizKindStyle';
import {
  deleteTopicQuiz,
  errorMessage,
  fetchCourse,
  flattenCourseTopics,
  generateTopicQuizDraft,
  isCancelled,
  saveTopicQuiz,
  type TopicEntry,
} from './quizGenerator/quizGeneratorApi';

type Mode = 'topic' | 'final';

export default function QuizGenerator() {
  const { courseId } = useParams<{ courseId: string }>();
  const navigate = useNavigate();
  // The chosen mode is kept in the URL (?mode=topic|final), so it survives a reload.
  const [searchParams, setSearchParams] = useSearchParams();
  const modeParam = searchParams.get('mode');
  const mode: Mode | null = modeParam === 'topic' || modeParam === 'final' ? modeParam : null;

  const [course, setCourse] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Editing an existing test
  const [editing, setEditing] = useState<TopicEntry | null>(null);
  const [editQuestions, setEditQuestions] = useState<any[]>([]);
  const [editSaving, setEditSaving] = useState(false);
  const [editGenerating, setEditGenerating] = useState(false);

  const loadCourse = useCallback(async () => {
    if (!courseId) return;
    try {
      setCourse(await fetchCourse(courseId));
      setLoadError('');
    } catch {
      setLoadError('Could not load the course.');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    loadCourse();
  }, [loadCourse]);

  const setMode = (next: Mode | null) => {
    setSearchParams(next ? { mode: next } : {}, { replace: true });
  };

  const topics = flattenCourseTopics(course);
  const existingTests = topics.filter(
    (topic) => Array.isArray(topic.quiz?.questions) && topic.quiz.questions.length > 0,
  );

  const openEditor = (entry: TopicEntry) => {
    setEditing(entry);
    setEditQuestions(entry.quiz?.questions || []);
  };

  const saveEdit = async () => {
    if (!editing) return;
    setEditSaving(true);
    try {
      await saveTopicQuiz(editing.id, editing.quiz?.id ?? null, editQuestions);
      setEditing(null);
      loadCourse();
    } catch {
      alert('Could not save the test.');
    } finally {
      setEditSaving(false);
    }
  };

  const regenerateEdit = async () => {
    if (!editing) return;
    setEditGenerating(true);
    try {
      setEditQuestions(await generateTopicQuizDraft(editing));
    } catch (err) {
      if (!isCancelled(err)) alert(errorMessage(err, 'AI generation failed.'));
    } finally {
      setEditGenerating(false);
    }
  };

  const deleteTest = async (entry: TopicEntry) => {
    if (!entry.quiz?.id || !window.confirm(`Delete the test for "${entry.name}" permanently?`))
      return;
    try {
      await deleteTopicQuiz(entry.quiz.id);
      loadCourse();
    } catch {
      alert('Could not delete the test.');
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-gray-400 text-sm">Loading...</div>;
  }

  if (loadError || !course) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 text-sm text-gray-500">
        {loadError || 'Course not found.'}
      </div>
    );
  }

  const modeCard = (value: Mode, title: string, text: string) => {
    const active = mode === value;
    const style = QUIZ_KIND_STYLE[value];
    return (
      <button
        onClick={() => setMode(active ? null : value)}
        aria-pressed={active}
        className={`flex-1 text-left p-5 rounded-3xl border-2 transition-all flex items-center gap-4 ${
          active
            ? `${style.border} ${style.tint} shadow-lg`
            : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-gray-300 dark:hover:border-gray-600'
        }`}
      >
        <QuizKindEmblem kind={value} size="lg" />
        <span>
          <span
            className={`block text-sm font-black uppercase tracking-widest ${active ? style.text : 'text-gray-900 dark:text-white'}`}
          >
            {title}
          </span>
          <span className="block text-xs mt-1 text-gray-500 dark:text-gray-400">{text}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2 sm:py-4 space-y-4">
      <div>
        <button
          onClick={() => navigate(`/prof/course/${courseId}`)}
          className="flex items-center gap-2 text-gray-400 font-bold text-xs mb-2 hover:text-blue-600 transition-all uppercase"
        >
          <ChevronLeft size={14} /> Back to course
        </button>
        <h1 className="text-3xl font-black text-gray-900 dark:text-white leading-tight">Tests</h1>
        <p className="text-gray-500 text-sm font-medium">{course.title}</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        {modeCard(
          'topic',
          'Test for one topic',
          'Generate questions from the material of one topic.',
        )}
        {modeCard('final', 'Final test', 'One test that covers several topics of the course.')}
      </div>

      {mode === 'topic' && (
        <TopicQuizPanel topics={topics} onSaved={loadCourse} onClose={() => setMode(null)} />
      )}
      {mode === 'final' && <FinalQuizPanel onClose={() => setMode(null)} />}

      <ExistingQuizList entries={existingTests} onEdit={openEditor} onDelete={deleteTest} />

      <QuizEditorModal
        open={Boolean(editing)}
        topic={editing}
        includesSubtopics={Boolean(editing?.coversSubtopics)}
        busy={editGenerating}
        saving={editSaving}
        questions={editQuestions}
        setQuestions={setEditQuestions}
        onClose={() => setEditing(null)}
        onSave={saveEdit}
        onGenerateDraft={regenerateEdit}
      />
    </div>
  );
}
