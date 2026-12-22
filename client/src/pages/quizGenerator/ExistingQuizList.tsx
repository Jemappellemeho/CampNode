// List of the tests that already exist in the course, with preview, edit and delete.
import { useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react';
import QuizPreview from './QuizPreview';
import { QuizKindEmblem, QuizKindPill } from './QuizKindBadge';
import type { TopicEntry } from './quizGeneratorApi';

interface ExistingQuizListProps {
  entries: TopicEntry[];
  onEdit: (entry: TopicEntry) => void;
  onDelete: (entry: TopicEntry) => void;
}

export default function ExistingQuizList({ entries, onEdit, onDelete }: ExistingQuizListProps) {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <section className="bg-white dark:bg-gray-800 rounded-3xl border dark:border-gray-700 shadow-sm p-5 sm:p-6">
      <h2 className="text-[10px] font-black uppercase tracking-widest text-gray-900 dark:text-white mb-4">
        Existing tests ({entries.length})
      </h2>

      {entries.length === 0 ? (
        <p className="text-sm text-gray-400">This course has no tests yet.</p>
      ) : (
        <ul className="divide-y dark:divide-gray-700">
          {entries.map((entry) => {
            const questions = Array.isArray(entry.quiz?.questions) ? entry.quiz.questions : [];
            const isOpen = openId === entry.id;
            return (
              <li key={entry.id} className="py-3">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setOpenId(isOpen ? null : entry.id)}
                    className="flex-1 min-w-0 flex items-center gap-2 text-left"
                    aria-expanded={isOpen}
                  >
                    {isOpen ? (
                      <ChevronUp size={14} className="shrink-0 text-gray-400" />
                    ) : (
                      <ChevronDown size={14} className="shrink-0 text-gray-400" />
                    )}
                    <QuizKindEmblem kind="topic" size="sm" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-bold text-gray-800 dark:text-gray-100 truncate">
                          {entry.name}
                        </span>
                        <QuizKindPill kind="topic" />
                      </span>
                      <span className="block text-[11px] text-gray-400 truncate">
                        {entry.coversSubtopics
                          ? 'Covers all subtopics'
                          : entry.parentName
                            ? `In ${entry.parentName}`
                            : 'Main topic'}
                        {' · '}
                        {questions.length} question
                        {questions.length === 1 ? '' : 's'}
                        {entry.quiz?.createdAt
                          ? ` · ${new Date(entry.quiz.createdAt).toLocaleDateString()}`
                          : ''}
                      </span>
                    </span>
                  </button>
                  <button
                    onClick={() => onEdit(entry)}
                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-purple-200 dark:border-purple-800 text-[10px] font-black uppercase tracking-widest text-purple-600 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/30"
                  >
                    <Pencil size={12} /> Edit
                  </button>
                  <button
                    onClick={() => onDelete(entry)}
                    title="Delete test"
                    aria-label={`Delete test for ${entry.name}`}
                    className="shrink-0 rounded-xl p-2 text-gray-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/20"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                {isOpen && (
                  <div className="mt-3">
                    <QuizPreview questions={questions} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
