// "Test for one topic": pick a topic, generate a draft, review it, then save it.
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, RefreshCw, Sparkles, X } from 'lucide-react';
import QuizEditorModal from '../courseManager/QuizEditorModal';
import QuizPreview from './QuizPreview';
import { QuizKindEmblem, QuizKindPill } from './QuizKindBadge';
import {
  errorMessage,
  generateTopicQuizDraft,
  isCancelled,
  saveTopicQuiz,
  type TopicEntry,
} from './quizGeneratorApi';

interface TopicQuizPanelProps {
  topics: TopicEntry[];
  onSaved: () => void;
  onClose: () => void;
}

export default function TopicQuizPanel({ topics, onSaved, onClose }: TopicQuizPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<any[] | null>(null);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const controller = useRef<AbortController | null>(null);
  // Copy of the draft when the editor opens, restored if the editor is cancelled.
  const draftBeforeEdit = useRef<any[] | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const selected = topics.find((topic) => topic.id === selectedId) || null;

  const generate = async () => {
    if (!selected) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setError('');
    setGenerating(true);
    try {
      const questions = await generateTopicQuizDraft(selected, current.signal);
      if (current.signal.aborted) return;
      setDraft(questions);
      if (questions.length === 0) setError('The model returned no questions. Try again.');
    } catch (err) {
      if (isCancelled(err) || current.signal.aborted) return;
      setError(errorMessage(err, 'AI generation failed.'));
    } finally {
      if (controller.current === current) {
        controller.current = null;
        setGenerating(false);
      }
    }
  };

  const cancelGeneration = () => {
    controller.current?.abort();
    controller.current = null;
    setGenerating(false);
  };

  const save = async () => {
    if (!selected || !draft) return;
    setSaving(true);
    setError('');
    try {
      await saveTopicQuiz(selected.id, selected.quiz?.id ?? null, draft);
      setDraft(null);
      setSelectedId(null);
      onSaved();
    } catch {
      setError('Could not save the test.');
    } finally {
      setSaving(false);
    }
  };

  const discardDraft = () => {
    setDraft(null);
    setError('');
  };

  return (
    <section className="bg-white dark:bg-gray-800 rounded-3xl border dark:border-gray-700 shadow-sm p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <QuizKindEmblem kind="topic" />
          <div>
            <h2 className="text-[10px] font-black uppercase tracking-widest text-purple-700 dark:text-purple-300">
              Test for one topic
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {draft
                ? `Review the generated questions for "${selected?.name}" and save them.`
                : 'Choose the topic the test should be generated from.'}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          className="p-1.5 rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          <X size={16} />
        </button>
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Step 1: topic selection */}
      {!draft && (
        <>
          {topics.length === 0 ? (
            <p className="text-sm text-gray-400">This course has no topics yet.</p>
          ) : (
            <ul className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
              {topics.map((topic) => {
                const checked = topic.id === selectedId;
                return (
                  <li key={topic.id}>
                    <label
                      className={`flex items-center gap-3 rounded-xl border px-3 py-2 cursor-pointer transition-colors ${
                        topic.parentName ? 'ml-6' : ''
                      } ${
                        checked
                          ? 'border-purple-400 bg-purple-50 dark:border-purple-700 dark:bg-purple-950/30'
                          : 'border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-900/40'
                      } ${generating ? 'pointer-events-none opacity-60' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setSelectedId(checked ? null : topic.id)}
                        className="accent-purple-600"
                      />
                      <span className="flex-1 min-w-0 text-sm font-semibold text-gray-800 dark:text-gray-100 truncate">
                        {topic.name}
                      </span>
                      {!topic.hasMaterial && (
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                          No material
                        </span>
                      )}
                      {topic.coversSubtopics && (
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                          + subtopics
                        </span>
                      )}
                      {topic.quiz && (
                        <span className="shrink-0">
                          <QuizKindPill kind="topic" label="Quiz" />
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}

          {selected?.quiz && !generating && (
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
              This topic already has a test. Saving the new one will replace it.
            </p>
          )}

          <div className="mt-4 flex items-center justify-end gap-2">
            {generating ? (
              <>
                <span className="flex items-center gap-2 text-xs font-bold text-purple-600 dark:text-purple-300">
                  <Loader2 size={14} className="animate-spin" /> Generating test...
                </span>
                <button
                  onClick={cancelGeneration}
                  className="px-4 py-2 rounded-xl text-xs font-bold uppercase text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                onClick={generate}
                disabled={!selected}
                className="flex items-center gap-2 px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-xs font-black uppercase tracking-widest shadow-md"
              >
                <Sparkles size={14} /> Generate
              </button>
            )}
          </div>
        </>
      )}

      {/* Step 2: review the draft */}
      {draft && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              onClick={generate}
              disabled={generating || saving}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-[10px] font-black uppercase tracking-widest text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-900/40 disabled:opacity-50"
            >
              {generating ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <RefreshCw size={12} />
              )}
              {generating ? 'Generating...' : 'Regenerate'}
            </button>
            <button
              onClick={() => {
                draftBeforeEdit.current = draft;
                setEditorOpen(true);
              }}
              disabled={generating || saving}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-purple-200 dark:border-purple-800 text-[10px] font-black uppercase tracking-widest text-purple-600 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/30 disabled:opacity-50"
            >
              <Pencil size={12} /> Edit questions
            </button>
            <span className="text-xs text-gray-400">
              {draft.length} question{draft.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className={generating ? 'opacity-50' : ''}>
            <QuizPreview questions={draft} />
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              onClick={discardDraft}
              disabled={saving}
              className="px-4 py-2 rounded-xl text-xs font-bold uppercase text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
            >
              Back to topics
            </button>
            <button
              onClick={save}
              disabled={saving || generating || draft.length === 0}
              className="px-6 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-xs font-black uppercase tracking-widest shadow-md"
            >
              {saving ? 'Saving...' : 'Save test'}
            </button>
          </div>
        </>
      )}

      {/* Edits stay in the draft; the test is stored only with "Save test". */}
      <QuizEditorModal
        open={editorOpen}
        topic={selected}
        includesSubtopics={Boolean(selected?.coversSubtopics)}
        busy={generating}
        saving={false}
        questions={draft || []}
        setQuestions={(update) =>
          setDraft((prev) => (typeof update === 'function' ? update(prev || []) : update))
        }
        onClose={() => {
          if (draftBeforeEdit.current) setDraft(draftBeforeEdit.current);
          setEditorOpen(false);
        }}
        onSave={() => setEditorOpen(false)}
        onGenerateDraft={generate}
      />
    </section>
  );
}
