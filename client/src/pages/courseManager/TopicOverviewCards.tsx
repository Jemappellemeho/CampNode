import { Trash2 } from 'lucide-react';

interface QuizOverviewProps {
  topic: any;
  skipTest?: boolean;
  busy: boolean;
  onGenerate: (topic: any, includeSubtopics?: boolean) => void;
  onOpen: (topic: any, includeSubtopics?: boolean) => void;
  onDelete: (quizId: string) => void;
}

export function QuizOverview({
  topic,
  skipTest = false,
  busy,
  onGenerate,
  onOpen,
  onDelete,
}: QuizOverviewProps) {
  const existingQuiz = Array.isArray(topic?.quizzes) && topic.quizzes.length > 0
    ? topic.quizzes[0]
    : null;
  const questions = Array.isArray(existingQuiz?.questions) ? existingQuiz.questions : [];

  if (!existingQuiz || questions.length === 0) {
    if (!skipTest) return null;
    return (
      <div className="mt-3 rounded-2xl border border-purple-100 bg-purple-50/60 p-4 dark:border-purple-900/40 dark:bg-purple-950/20">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-purple-600 dark:text-purple-300">
              Skip Quiz Overview
            </p>
            <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">
              Covers this topic and all nested subtopics
            </p>
          </div>
          <button
            onClick={() => onGenerate(topic, true)}
            disabled={busy}
            className="rounded-xl bg-purple-600 px-3 py-2 text-[10px] font-black uppercase text-white disabled:opacity-50"
          >
            {busy ? 'Generating...' : 'Generate Quiz'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-purple-100 dark:border-purple-900/40 bg-purple-50/60 dark:bg-purple-950/20 p-4">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-purple-600 dark:text-purple-300">
            {skipTest ? 'Skip Quiz Overview' : 'Quiz Overview'}
          </p>
          <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">
            {questions.length} question{questions.length === 1 ? '' : 's'}{' '}
            {skipTest ? 'covering the full topic tree' : 'ready for review'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onOpen(topic, skipTest)}
            className="shrink-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-purple-200 dark:border-purple-800 text-[10px] font-black uppercase tracking-widest text-purple-600 dark:text-purple-300 hover:bg-purple-100/70 dark:hover:bg-purple-900/30 transition-colors"
          >
            Review Quiz
          </button>
          <button
            onClick={() => onDelete(existingQuiz.id)}
            title="Delete quiz"
            aria-label="Delete quiz"
            className="rounded-xl p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/20"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
      <div className="space-y-2">
        {questions.slice(0, 2).map((question: any, index: number) => (
          <div key={`${topic.id}-quiz-preview-${index}`} className="rounded-xl bg-white/80 dark:bg-gray-900/50 border border-white/70 dark:border-gray-800 px-3 py-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1">
              {question.type?.replace('_', ' ') || 'Question'}
            </p>
            <p className="text-xs font-semibold text-gray-700 dark:text-gray-200 line-clamp-2">
              {question.question}
            </p>
          </div>
        ))}
        {questions.length > 2 && (
          <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
            + {questions.length - 2} more questions inside
          </p>
        )}
      </div>
    </div>
  );
}

interface ResourceOverviewProps {
  topic: any;
}

export function ResourceOverview({ topic }: ResourceOverviewProps) {
  const items = [
    topic.videoUrl ? { label: 'Video', value: topic.videoUrl, tone: 'text-red-500' } : null,
    topic.articleUrl ? {
      label: topic.articleUrl.includes('/uploads/') ? 'PDF' : 'Article',
      value: topic.articleUrl,
      tone: 'text-blue-500',
    } : null,
    topic.podcastUrl ? { label: 'Podcast', value: topic.podcastUrl, tone: 'text-green-500' } : null,
    topic.wikidataId ? { label: 'Wikidata', value: topic.wikidataId, tone: 'text-violet-500' } : null,
  ].filter(Boolean) as Array<{ label: string; value: string; tone: string }>;

  if (items.length === 0) return null;

  return (
    <div className="mt-3 rounded-2xl border border-sky-100 dark:border-sky-900/40 bg-sky-50/60 dark:bg-sky-950/20 p-4">
      <div className="mb-3 flex items-center gap-2">
        <p className="text-[10px] font-black uppercase tracking-widest text-sky-600 dark:text-sky-300">
          Resource Overview
        </p>
      </div>
      <div className="space-y-2">
        {items.map((item, index) => {
          const href = item.label === 'Wikidata'
            ? `https://www.wikidata.org/wiki/${item.value}`
            : (item.value.startsWith('/') ? `http://localhost:5000${item.value}` : item.value);

          return (
            <a
              key={`${topic.id}-resource-${index}`}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-3 rounded-xl bg-white/80 dark:bg-gray-900/50 border border-white/70 dark:border-gray-800 px-3 py-2 hover:bg-white dark:hover:bg-gray-900 transition-colors"
              title={item.label === 'Wikidata' ? item.value : href}
            >
              <div className="min-w-0">
                <p className={`text-[10px] font-black uppercase tracking-widest ${item.tone}`}>
                  {item.label}
                </p>
                <p className="text-xs font-semibold text-gray-700 dark:text-gray-200 truncate">
                  {item.label === 'Wikidata' ? item.value : href}
                </p>
              </div>
              <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                Open
              </span>
            </a>
          );
        })}
      </div>
    </div>
  );
}
