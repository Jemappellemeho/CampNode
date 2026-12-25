// Professor course manager - coordinates tabs, curriculum nodes, and graph/list workspace
import { useEffect, useState, useCallback } from 'react';
import ProfessorGraph from '../components/graph/ProfessorGraph';
import { useParams, useNavigate } from 'react-router-dom';
import { Trash2, ChevronLeft, Globe, Lock, List, Network, Undo2, Maximize2, Minimize2 } from 'lucide-react';
import { api } from '../utils/api';
import GuideOverlay from '../components/GuideOverlay';
import { hasSeenGuide, markGuideSeen } from '../utils/guideSession';
import WikidataSearchField from './courseManager/WikidataSearchField';
import TopicCard from './courseManager/TopicCard';
import QuizEditorModal from './courseManager/QuizEditorModal';
import { QuizOverview, ResourceOverview } from './courseManager/TopicOverviewCards';
import CourseStatisticsTab from './courseManager/CourseStatisticsTab';
import { useCourseManagerTopics } from './courseManager/useCourseManagerTopics';
import { useCourseManagerQuiz } from './courseManager/useCourseManagerQuiz';
import {
  OverviewTab,
  StudentsTab,
  FeedbackTab,
} from './courseManager/CourseTabs';

export default function CourseManager() {
  const { courseId } = useParams<{ courseId: string }>();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'overview' | 'students' | 'nodes' | 'statistics' | 'feedback'>('overview');
  // F-01: Toggle between list editor and professor prerequisite graph
  const [nodesViewMode, setNodesViewMode] = useState<'list' | 'graph'>('list');
  const [reorderError, setReorderError] = useState('');

  const [course, setCourse] = useState<any>(null);
  const [user] = useState<any>(() => {
    const saved = localStorage.getItem('user');
    if (!saved) return null;
    try {
      return JSON.parse(saved);
    } catch {
      return null;
    }
  });

  const [feedback, setFeedback] = useState<any[]>([]);
  const [feedbackError, setFeedbackError] = useState('');
  const [statistics, setStatistics] = useState<any>(null);
  const [statisticsError, setStatisticsError] = useState('');
  const [loading, setLoading] = useState(true);

  const [showGuide, setShowGuide] = useState(false);

  const fetchCourse = useCallback(async () => {
    try {
      const res = await api.get(`/courses/${courseId}`);
      setCourse(res.data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  const {
    addingSubTo, setAddingSubTo, newSubForm, setNewSubForm, editingSubId, setEditingSubId,
    linkData, setLinkData, prereqSelection, setPrereqSelection, isAddingTopic, setIsAddingTopic,
    newTopicForm, setNewTopicForm, newTopicWikiQuery, setNewTopicWikiQuery,
    newTopicWikiResults, setNewTopicWikiResults, newSubWikiQuery, setNewSubWikiQuery,
    newSubWikiResults, setNewSubWikiResults,
    suggestionsByTopic, suggestLoadingTopic, suggestErrorTopic, expandedTopics, setExpandedTopics,
    expandedMainTopics, setExpandedMainTopics, editingNameId, setEditingNameId, editingNameValue,
    setEditingNameValue, searchWiki, selectWikiResult, addSubtopic, addTopic,
    loadSubtopicSuggestions, acceptSuggestion, listViolations, saveTopicSettings,
    handleReplacementFile, clearAttachedPdf, handleTopicDrop, handleSubtopicDrop,
    startEditingName, saveName, deleteTopic,
    moveBusy, moveMessage, movingSubtopicId, draggingSubtopicId, setDraggingSubtopicId,
    undoStack, undoLastMove, performMoveForViews, prereqBusy, saveSubtopicPrerequisites,
    isListFullscreen, listRootRef, openListFullscreen, closeListFullscreen,
    saveLinks, showUndo,
    dropBusyVisible,
  } = useCourseManagerTopics({ courseId, course, setCourse, fetchCourse, setReorderError });
  const {
    quizEditorTopic, quizEditorQuestions, setQuizEditorQuestions, changeNote, setChangeNote,
    quizEditorOpen, quizEditorBusy, quizEditorSaving,
    quizEditorIncludesSubtopics, openQuizEditor, generateQuizDraft, closeQuizEditor,
    saveQuizEditor, deleteQuizFromOverview,
  } = useCourseManagerQuiz({ fetchCourse });

  useEffect(() => {
    fetchCourse();
  }, [fetchCourse]);

  useEffect(() => {
    if (course && user && !hasSeenGuide(user, 'professor-course')) {
      setShowGuide(true);
    }
  }, [course, user]);

  const closeGuide = () => {
    markGuideSeen(user, 'professor-course');
    setShowGuide(false);
  };

  const fetchFeedback = useCallback(async () => {
    if (!courseId) return;
    setFeedbackError('');
    try {
      const res = await api.get(`/feedback/course/${courseId}`);
      setFeedback(res.data || []);
    } catch (error: any) {
      setFeedbackError(error.response?.data?.error || 'Could not load feedback.');
      setFeedback([]);
    }
  }, [courseId]);

  useEffect(() => {
    if (tab === 'feedback') fetchFeedback();
  }, [tab, fetchFeedback]);

  const fetchStatistics = useCallback(async () => {
    if (!courseId) return;
    setStatisticsError('');
    try {
      const res = await api.get(`/statistics/course/${courseId}`);
      setStatistics(res.data);
    } catch (error: any) {
      setStatisticsError(error.response?.data?.error || 'Could not load statistics.');
      setStatistics(null);
    }
  }, [courseId]);

  useEffect(() => {
    if (tab === 'statistics') fetchStatistics();
  }, [tab, fetchStatistics]);

  const toggleVisibility = async () => {
    const nextStatus = !course.isPublic;
    try {
      await api.put(`/courses/${courseId}`, { isPublic: nextStatus });
      setCourse({ ...course, isPublic: nextStatus });
    } catch (e) {
      console.error(e);
    }
  };

  const renderQuizOverview = (topic: any, options: { skipTest?: boolean } = {}) => (
    <QuizOverview
      topic={topic}
      skipTest={options.skipTest}
      busy={quizEditorBusy}
      onGenerate={generateQuizDraft}
      onOpen={openQuizEditor}
      onDelete={deleteQuizFromOverview}
    />
  );

  const renderResourceOverview = (topic: any) => <ResourceOverview topic={topic} />;

  const undoButton = showUndo ? (
    <button onClick={() => void undoLastMove()} disabled={moveBusy || undoStack.length === 0}
      title="Undo the last subtopic move"
      className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 border border-red-500 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 shadow-[0_0_10px_rgba(239,68,68,0.6)] disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed transition-all">
      <Undo2 size={12} /> Undo move
    </button>
  ) : null;
  const fullscreenMoveMessage = moveMessage ? (
    <div role="alert" className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-2 p-3 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold shadow-lg pointer-events-none">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 text-[10px] font-black text-black">!</span>{moveMessage}
    </div>
  ) : null;
  const listFullscreenButton = (
    <button onClick={() => (isListFullscreen ? closeListFullscreen() : openListFullscreen())}
      title={isListFullscreen ? 'Close full screen (Esc)' : 'Open full screen'}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-black uppercase tracking-wider transition-all border bg-blue-600 border-blue-600 text-white hover:bg-blue-700 shadow-md">
      {isListFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}<span>{isListFullscreen ? 'Close' : 'Full screen'}</span>
    </button>
  );

  const getContentPreviewMeta = (topic: any) => {
    if (!topic?.content) return null;
    if (topic.wikidataId) return { title: 'Wikidata Overview', actionOpen: 'Collapse', actionClosed: 'Expand' };
    if (typeof topic.articleUrl === 'string' && topic.articleUrl.includes('/uploads/')) return { title: 'PDF Extract', actionOpen: 'Hide Preview', actionClosed: 'Show Preview' };
    return { title: 'Source Notes', actionOpen: 'Hide Preview', actionClosed: 'Show Preview' };
  };

  if (loading) return <div className="py-20 text-center text-gray-400 text-xs uppercase tracking-widest">Synchronizing...</div>;
  if (!course) return null;

  const flatCourseTopics = Array.isArray(course.topics)
    ? course.topics.flatMap((topic: any) => [
        ...(topic.aiSuggested ? [] : [{ id: topic.id, name: topic.name }]),
        ...(Array.isArray(topic.subtopics)
          ? topic.subtopics
              .filter((subtopic: any) => !subtopic.aiSuggested)
              .map((subtopic: any) => ({ id: subtopic.id, name: subtopic.name }))
          : []),
      ])
    : [];

  return (
    <>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-8">
        <button onClick={() => navigate('/dashboard')} className="flex items-center gap-2 text-gray-400 font-bold text-xs mb-4 hover:text-blue-600 transition-all uppercase"><ChevronLeft size={14} /> Back to Dashboard</button>

        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 mb-8">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-3xl font-black text-gray-900 dark:text-white leading-tight">{course.title}</h1>
              <button 
                onClick={toggleVisibility}
                className={`px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest border transition-all flex items-center gap-1.5 ${course.isPublic ? 'bg-green-50 text-green-600 border-green-200' : 'bg-blue-50 text-blue-600 border-blue-200'}`}
              >
                {course.isPublic ? <><Globe size={10} /> Public</> : <><Lock size={10} /> Private</>}
              </button>
            </div>
            <p className="text-gray-500 text-sm font-medium">{course.description || "Course Management"}</p>
          </div>
          <button onClick={async () => { if(window.confirm("Delete?")) { await api.delete(`/courses/${courseId}`); navigate('/dashboard'); } }} className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-red-500 border border-red-100 rounded-xl hover:bg-red-50 transition-all"><Trash2 size={14} /> Delete Course</button>
        </div>

        <div className="bg-gray-100/80 dark:bg-gray-900/50 p-1 rounded-xl flex gap-1 mb-8 border dark:border-gray-800 w-full overflow-x-auto sm:w-fit">
          {(["overview", "students", "nodes", "statistics", "feedback"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`shrink-0 px-6 sm:px-8 py-2 text-xs font-bold rounded-lg transition-all ${tab === t ? "bg-blue-600 text-white shadow-lg shadow-blue-500/30" : "text-gray-400"}`}>{t.toUpperCase()}</button>
          ))}
        </div>

        <main>
          {tab === "overview" && <OverviewTab course={course} />}
          {tab === "students" && <StudentsTab course={course} flatCourseTopics={flatCourseTopics} />}
          {tab === "statistics" && <CourseStatisticsTab statistics={statistics} statisticsError={statisticsError} onRefresh={fetchStatistics} />}
          {tab === "feedback" && <FeedbackTab feedback={feedback} feedbackError={feedbackError} onRefresh={fetchFeedback} />}

          {tab === "nodes" && (
            <div className="space-y-4 animate-in slide-in-from-bottom-2">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
                <div className="flex items-center gap-3">
                  <h2 className="text-sm font-black dark:text-white uppercase tracking-widest">Curriculum Nodes</h2>
                  {/* F-01: Toggle between list editor and professor graph */}
                  <div className="bg-gray-100 dark:bg-gray-900 p-1 rounded-xl flex items-center border dark:border-gray-800">
                    <button
                      onClick={() => setNodesViewMode('list')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all ${nodesViewMode === 'list' ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:text-gray-600'}`}
                    >
                      <List size={12} /> List
                    </button>
                    <button
                      onClick={() => setNodesViewMode('graph')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all ${nodesViewMode === 'graph' ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:text-gray-600'}`}
                    >
                      <Network size={12} /> Graph
                    </button>
                  </div>
                </div>
                <button onClick={() => setIsAddingTopic(true)} className="bg-blue-600 text-white px-4 py-2 rounded-xl font-bold text-xs uppercase shadow-md">+ Add Topic</button>
              </div>

              {reorderError && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 text-xs font-bold">
                  {reorderError}
                </div>
              )}

              {nodesViewMode === 'graph' ? (
                <ProfessorGraph
                  courseId={courseId || ''}
                  courseTitle={course?.title || 'Course Manager'}
                  topics={course?.topics || []}
                  onDashboardClick={() => navigate('/dashboard')}
                  performMove={performMoveForViews}
                  movingSubtopicId={movingSubtopicId}
                  undoButton={undoButton}
                  fullscreenMoveMessage={fullscreenMoveMessage}
                  onRefreshCourse={fetchCourse}
                />
              ) : (
                <>
                  {moveMessage && <div role="alert" className="mb-3 rounded-xl bg-amber-100 border border-amber-300 px-3 py-2 text-xs font-bold text-amber-800">{moveMessage}</div>}
                  {isAddingTopic && (
                    <div className="bg-white dark:bg-gray-800 p-6 rounded-3xl border dark:border-gray-700 shadow-sm mb-4 flex gap-2">
                      <input autoFocus className="flex-1 px-3 py-2 text-sm rounded-lg border dark:bg-gray-900 outline-none dark:text-white" placeholder="New Topic Name..." value={newTopicForm.name} onChange={(e) => setNewTopicForm((prev) => ({ ...prev, name: e.target.value }))} />
                      <div className="space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Wikidata</p>
                        <WikidataSearchField
                          query={newTopicWikiQuery}
                          results={newTopicWikiResults}
                          placeholder="Search a topic in Wikidata"
                          onQueryChange={(value) => {
                            setNewTopicForm((prev) => ({ ...prev, wikidataId: '' }));
                            searchWiki(value, setNewTopicWikiQuery, setNewTopicWikiResults);
                          }}
                          onSelect={(item) => selectWikiResult(item, setNewTopicWikiQuery, setNewTopicWikiResults, setNewTopicForm)}
                        />
                      </div>
                      <div className="flex items-center justify-between rounded-2xl border border-dashed dark:border-gray-700 px-4 py-3">
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">PDF Source</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">{newTopicForm.file?.name || 'No file selected'}</p>
                        </div>
                        <label className="cursor-pointer rounded-xl bg-gray-100 dark:bg-gray-900 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-gray-600 dark:text-gray-300">
                          Upload PDF
                          <input type="file" accept="application/pdf" className="hidden" onChange={(e) => setNewTopicForm((prev) => ({ ...prev, file: e.target.files?.[0] || null }))} />
                        </label>
                      </div>
                      <div className="flex gap-2 justify-end">
                        <button onClick={() => { setIsAddingTopic(false); setNewTopicForm({ name: '', sourceUrl: '', wikidataId: '', file: null }); setNewTopicWikiQuery(''); setNewTopicWikiResults([]); }} className="px-4 py-2 rounded-lg text-xs font-bold uppercase text-gray-500">Cancel</button>
                        <button onClick={addTopic} className="bg-blue-600 text-white px-4 rounded-lg text-xs font-bold uppercase">Add</button>
                      </div>
                    </div>
                  )}

                  <div ref={listRootRef} className={isListFullscreen ? 'fixed inset-0 z-[100] overflow-y-auto overflow-x-hidden p-6' : ''} style={isListFullscreen ? { backgroundColor: 'var(--cn-page)' } : undefined}>
                  {isListFullscreen && fullscreenMoveMessage}
                  {dropBusyVisible && (
                    <div role="alert" className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-2 p-3 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold shadow-lg pointer-events-none">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 text-[10px] font-black text-black">!</span>
                      The last move is still being saved. Please try again in a moment.
                    </div>
                  )}
                  {isListFullscreen && <div className="flex items-center justify-end gap-2 mb-3">{undoButton}{listFullscreenButton}</div>}
                  {!isListFullscreen && <div className="flex justify-end gap-2 mb-3">{undoButton}{listFullscreenButton}</div>}
                  {course.topics?.map((topic: any, i: number) => (
                    <TopicCard
                      key={topic.id}
                      topic={topic}
                      i={i}
                      course={course}
                      editingNameId={editingNameId}
                      editingNameValue={editingNameValue}
                      setEditingNameValue={setEditingNameValue}
                      setEditingNameId={setEditingNameId}
                      saveName={saveName}
                      startEditingName={startEditingName}
                      deleteTopic={deleteTopic}
                      expandedMainTopics={expandedMainTopics}
                      setExpandedMainTopics={setExpandedMainTopics}
                      expandedTopics={expandedTopics}
                      setExpandedTopics={setExpandedTopics}
                      editingSubId={editingSubId}
                      setEditingSubId={setEditingSubId}
                      linkData={linkData}
                      setLinkData={setLinkData}
                      prereqSelection={prereqSelection}
                      setPrereqSelection={setPrereqSelection}
                      addingSubTo={addingSubTo}
                      setAddingSubTo={setAddingSubTo}
                      newSubForm={newSubForm}
                      setNewSubForm={setNewSubForm}
                      newSubWikiQuery={newSubWikiQuery}
                      newSubWikiResults={newSubWikiResults}
                      suggestLoadingTopic={suggestLoadingTopic}
                      suggestionsByTopic={suggestionsByTopic}
                      suggestErrorTopic={suggestErrorTopic}
                      handleTopicDrop={handleTopicDrop}
                      handleSubtopicDrop={handleSubtopicDrop}
                      draggingSubtopicId={draggingSubtopicId}
                      setDraggingSubtopicId={setDraggingSubtopicId}
                      prereqBusy={prereqBusy}
                      onPrerequisiteToggle={saveSubtopicPrerequisites}
                      handleReplacementFile={handleReplacementFile}
                      saveTopicSettings={saveTopicSettings}
                      saveSubtopicLinks={saveLinks}
                      clearAttachedPdf={clearAttachedPdf}
                      renderQuizOverview={renderQuizOverview}
                      renderResourceOverview={renderResourceOverview}
                      getContentPreviewMeta={getContentPreviewMeta}
                      openQuizEditor={openQuizEditor}
                      generateQuizDraft={generateQuizDraft}
                      loadSubtopicSuggestions={loadSubtopicSuggestions}
                      acceptSuggestion={acceptSuggestion}
                      addSubtopic={addSubtopic}
                      searchWiki={searchWiki}
                      selectWikiResult={selectWikiResult}
                      setNewSubWikiQuery={setNewSubWikiQuery}
                      setNewSubWikiResults={setNewSubWikiResults}
                      warnings={listViolations}
                    />
                  ))}
                  </div>
                  </>
              )}
            </div>
          )}
        </main>

        <QuizEditorModal
          open={quizEditorOpen}
          topic={quizEditorTopic}
          includesSubtopics={quizEditorIncludesSubtopics}
          busy={quizEditorBusy}
          saving={quizEditorSaving}
          questions={quizEditorQuestions}
          changeNote={changeNote}
          setChangeNote={setChangeNote}
          setQuestions={setQuizEditorQuestions}
          onClose={closeQuizEditor}
          onSave={saveQuizEditor}
          onGenerateDraft={generateQuizDraft}
        />

        {showGuide && (
          <GuideOverlay
            onClose={closeGuide}
            arrows={[
              { d: 'M24 23 C31 28 37 33 43 39' },
              { d: 'M50 26 C50 30 50 33 50 36' },
              { d: 'M76 66 C68 58 60 51 52 45' },
            ]}
            steps={[
              {
                number: 1,
                title: 'Course Overview',
                className: 'left-4 top-28 lg:left-12 lg:top-32',
                body: <p>Copy the join code and review the visibility your students will see.</p>,
              },
              {
                number: 2,
                title: 'Course Sections',
                className: 'left-1/2 top-32 -translate-x-1/2',
                body: <p>Use these tabs for students, curriculum nodes, quiz statistics, and feedback.</p>,
              },
              {
                number: 3,
                title: 'Build Nodes',
                className: 'right-4 bottom-20 lg:right-16',
                body: <p>Open Nodes to add topics, resources, quizzes, and the course structure.</p>,
              },
            ]}
          />
        )}
      </div>
    </>
  );
}
