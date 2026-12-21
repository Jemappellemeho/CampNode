import { useEffect, useRef, useState } from 'react';
import { api } from '../../utils/api';
import { findViolations } from '../../utils/prerequisiteViolations';
import { moveSubtopic } from '../../utils/moveSubtopic';
import { SHOW_LIST_WARNINGS, SHOW_UNDO } from './courseManagerConstants';

interface UseCourseManagerTopicsOptions {
  courseId?: string;
  course: any;
  setCourse: (course: any) => void;
  fetchCourse: () => Promise<void>;
  setReorderError: (message: string) => void;
}

export function useCourseManagerTopics({
  courseId,
  course,
  setCourse,
  fetchCourse,
  setReorderError,
}: UseCourseManagerTopicsOptions) {
  // Node & Topic editing states
  const [addingSubTo, setAddingSubTo] = useState<string | null>(null);
  const [newSubForm, setNewSubForm] = useState({
    name: '',
    sourceUrl: '',
    wikidataId: '',
    video: '',
    article: '',
    podcast: '',
    file: null as File | null,
  });
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [linkData, setLinkData] = useState({
    video: '',
    article: '',
    podcast: '',
    sourceUrl: '',
    file: null as File | null,
  });
  const [prereqSelection, setPrereqSelection] = useState<string[]>([]);
  const [isAddingTopic, setIsAddingTopic] = useState(false);
  const [newTopicForm, setNewTopicForm] = useState({
    name: '',
    sourceUrl: '',
    wikidataId: '',
    file: null as File | null,
  });
  const [newTopicWikiQuery, setNewTopicWikiQuery] = useState('');
  const [newTopicWikiResults, setNewTopicWikiResults] = useState<any[]>([]);
  const [newSubWikiQuery, setNewSubWikiQuery] = useState('');
  const [newSubWikiResults, setNewSubWikiResults] = useState<any[]>([]);
  const [suggestionsByTopic, setSuggestionsByTopic] = useState<Record<string, any[]>>({});
  const [suggestLoadingTopic, setSuggestLoadingTopic] = useState<string | null>(null);
  const [suggestErrorTopic, setSuggestErrorTopic] = useState<Record<string, string>>({});

  // F-02: Shared expansion state between list and graph
  const [expandedTopics, setExpandedTopics] = useState<Record<string, boolean>>({});
  const [expandedMainTopics, setExpandedMainTopics] = useState<Record<string, boolean>>({});
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [editingNameValue, setEditingNameValue] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveMessage, setMoveMessage] = useState<string | null>(null);
  const [movingSubtopicId, setMovingSubtopicId] = useState<string | null>(null);
  const [draggingSubtopicId, setDraggingSubtopicId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<{ subtopicId: string; fromParentId: string; fromIndex: number }[]>([]);
  const [prereqBusy, setPrereqBusy] = useState(false);
  const moveBusyRef = useRef(false);
  const [dropBusyVisible, setDropBusyVisible] = useState(false);
  const dropBusyTimerRef = useRef<number | null>(null);
  const showDropBusyMessage = () => {
    setDropBusyVisible(true);
    if (dropBusyTimerRef.current !== null) window.clearTimeout(dropBusyTimerRef.current);
    dropBusyTimerRef.current = window.setTimeout(() => setDropBusyVisible(false), 4000);
  };
  useEffect(() => () => {
    if (dropBusyTimerRef.current !== null) window.clearTimeout(dropBusyTimerRef.current);
  }, []);
  const moveMessageTimerRef = useRef<number | null>(null);
  const prereqBusyRef = useRef(false);
  const [isListFullscreen, setIsListFullscreen] = useState(false);
  const listRootRef = useRef<HTMLDivElement>(null);
  const openListFullscreen = () => {
    setIsListFullscreen(true);
    listRootRef.current?.requestFullscreen?.().catch(() => {});
  };
  const closeListFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setIsListFullscreen(false);
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) setIsListFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isListFullscreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !draggingSubtopicId) closeListFullscreen();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isListFullscreen, draggingSubtopicId]);

  useEffect(() => {
    if (!draggingSubtopicId) return;
    const EDGE = 120;
    const MAX_SPEED = 20;
    let pointerY: number | null = null;
    let frame = 0;
    const onDragOver = (event: DragEvent) => { pointerY = event.clientY; };
    const scroller: { scrollBy: (x: number, y: number) => void } =
      (isListFullscreen && listRootRef.current) || window;
    const step = () => {
      if (pointerY !== null) {
        const height = window.innerHeight;
        if (pointerY < EDGE) scroller.scrollBy(0, -MAX_SPEED * (1 - pointerY / EDGE));
        else if (pointerY > height - EDGE) scroller.scrollBy(0, MAX_SPEED * (1 - (height - pointerY) / EDGE));
      }
      frame = requestAnimationFrame(step);
    };
    const onDrop = () => setDraggingSubtopicId(null);
    document.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop, true);
    frame = requestAnimationFrame(step);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop, true);
      cancelAnimationFrame(frame);
    };
  }, [draggingSubtopicId, isListFullscreen]);

  const restoreCourse = (previous: any) => setCourse(previous);
  const showMoveMessage = (message: string) => {
    setMoveMessage(message);
    if (moveMessageTimerRef.current !== null) window.clearTimeout(moveMessageTimerRef.current);
    moveMessageTimerRef.current = window.setTimeout(() => {
      setMoveMessage(null);
      moveMessageTimerRef.current = null;
    }, 4000);
  };

  const moveSubtopicLocal = (subtopicId: string, targetParentId: string, targetIndex: number) => {
    if (!course?.topics) return course;
    const sourceParent = course.topics.find((topic: any) => topic.subtopics?.some((subtopic: any) => subtopic.id === subtopicId));
    const targetParent = course.topics.find((topic: any) => topic.id === targetParentId);
    if (!sourceParent || !targetParent) return course;
    const movedSubtopic = sourceParent.subtopics.find((subtopic: any) => subtopic.id === subtopicId);
    const sourceSubtopics = sourceParent.subtopics.filter((subtopic: any) => subtopic.id !== subtopicId);
    const targetSubtopics = sourceParent.id === targetParentId ? [...sourceSubtopics] : [...(targetParent.subtopics || [])];
    targetSubtopics.splice(targetIndex, 0, { ...movedSubtopic, parentTopicId: targetParentId });
    const renumber = (subtopics: any[]) => subtopics.map((subtopic, order) => ({ ...subtopic, order }));
    const nextCourse = { ...course, topics: course.topics.map((topic: any) => {
      if (topic.id === sourceParent.id && topic.id === targetParentId) return { ...topic, subtopics: renumber(targetSubtopics) };
      if (topic.id === sourceParent.id) return { ...topic, subtopics: renumber(sourceSubtopics) };
      if (topic.id === targetParentId) return { ...topic, subtopics: renumber(targetSubtopics) };
      return topic;
    }) };
    setCourse(nextCourse);
    return course;
  };

  const performMove = async (subtopicId: string, targetParentId: string, targetIndex: number, recordUndo = true): Promise<boolean> => {
    if (moveBusy || moveBusyRef.current) return false;
    moveBusyRef.current = true;
    const moveStartedAt = Date.now();
    setMoveBusy(true);
    setMovingSubtopicId(subtopicId);
    const fromParent = course?.topics?.find((topic: any) => topic.subtopics?.some((subtopic: any) => subtopic.id === subtopicId));
    const fromIndex = fromParent?.subtopics?.findIndex((subtopic: any) => subtopic.id === subtopicId) ?? -1;
    try {
      const previous = moveSubtopicLocal(subtopicId, targetParentId, targetIndex);
      const result = await moveSubtopic(courseId || '', subtopicId, targetParentId, targetIndex);
      if (result.ok) {
        setMoveMessage(null);
        if (moveMessageTimerRef.current !== null) {
          window.clearTimeout(moveMessageTimerRef.current);
          moveMessageTimerRef.current = null;
        }
        if (recordUndo && fromParent && fromIndex >= 0) setUndoStack((stack) => [...stack, { subtopicId, fromParentId: fromParent.id, fromIndex }]);
        await fetchCourse();
        return true;
      }
      restoreCourse(previous);
      showMoveMessage(result.message || 'Move failed, nothing was changed.');
      return false;
    } finally {
      const remainingSpinnerTime = 300 - (Date.now() - moveStartedAt);
      if (remainingSpinnerTime > 0) await new Promise((resolve) => window.setTimeout(resolve, remainingSpinnerTime));
      moveBusyRef.current = false;
      setMoveBusy(false);
      setMovingSubtopicId(null);
    }
  };
  const performMoveForViews = async (subtopicId: string, targetParentId: string, targetIndex: number) => { await performMove(subtopicId, targetParentId, targetIndex); };
  const undoLastMove = async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    const ok = await performMove(last.subtopicId, last.fromParentId, last.fromIndex, false);
    if (ok) setUndoStack((stack) => stack.slice(0, -1));
  };
  useEffect(() => () => { if (moveMessageTimerRef.current !== null) window.clearTimeout(moveMessageTimerRef.current); }, []);

  const searchWiki = async (
    query: string,
    setQuery: (value: string) => void,
    setResults: (value: any[]) => void
  ) => {
    setQuery(query);
    if (query.trim().length < 3) {
      setResults([]);
      return;
    }
    try {
      const res = await api.get(`/wiki/search?q=${encodeURIComponent(query.trim())}`);
      setResults(res.data || []);
    } catch (error) {
      console.error('Wikidata search failed', error);
    }
  };

  const selectWikiResult = (
    item: any,
    setQuery: (value: string) => void,
    setResults: (value: any[]) => void,
    setForm: any
  ) => {
    setQuery(item.label);
    setResults([]);
    setForm((prev: any) => ({ ...prev, wikidataId: item.id }));
  };

  const addSubtopic = async (parentId: string) => {
    if (!newSubForm.name.trim()) return;
    try {
      const formData = new FormData();
      formData.append('name', newSubForm.name.trim());
      formData.append('parentTopicId', parentId);
      if (newSubForm.sourceUrl.trim()) formData.append('sourceUrl', newSubForm.sourceUrl.trim());
      if (newSubForm.wikidataId.trim()) formData.append('wikidataId', newSubForm.wikidataId.trim());
      if (newSubForm.video.trim()) formData.append('videoUrl', newSubForm.video.trim());
      if (newSubForm.article.trim()) formData.append('articleUrl', newSubForm.article.trim());
      if (newSubForm.podcast.trim()) formData.append('podcastUrl', newSubForm.podcast.trim());
      if (newSubForm.file) formData.append('pdf', newSubForm.file);

      await api.post(`/courses/${courseId}/topics`, formData);
      setNewSubForm({ name: '', sourceUrl: '', wikidataId: '', video: '', article: '', podcast: '', file: null });
      setAddingSubTo(null);
      fetchCourse();
    } catch (e) {
      console.error(e);
    }
  };

  const addTopic = async () => {
    if (!newTopicForm.name.trim()) return;
    try {
      const formData = new FormData();
      formData.append('name', newTopicForm.name.trim());
      if (newTopicForm.sourceUrl.trim()) formData.append('sourceUrl', newTopicForm.sourceUrl.trim());
      if (newTopicForm.wikidataId.trim()) formData.append('wikidataId', newTopicForm.wikidataId.trim());
      if (newTopicForm.file) formData.append('pdf', newTopicForm.file);

      await api.post(`/courses/${courseId}/topics`, formData);
      setNewTopicForm({ name: '', sourceUrl: '', wikidataId: '', file: null });
      setIsAddingTopic(false);
      fetchCourse();
    } catch (e) {
      console.error(e);
    }
  };

  const loadSubtopicSuggestions = async (topic: any) => {
    if (!topic?.wikidataId) return;
    setSuggestLoadingTopic(topic.id);
    setSuggestErrorTopic((prev) => ({ ...prev, [topic.id]: '' }));
    try {
      const res = await api.get(`/wiki/suggestions/${topic.wikidataId}`);
      const data = Array.isArray(res.data) ? res.data : [];
      setSuggestionsByTopic((prev) => ({ ...prev, [topic.id]: data }));
      if (data.length === 0) {
        setSuggestErrorTopic((prev) => ({
          ...prev,
          [topic.id]: 'No related concepts found for this topic.',
        }));
      }
    } catch {
      setSuggestErrorTopic((prev) => ({ ...prev, [topic.id]: 'Could not load suggestions.' }));
    } finally {
      setSuggestLoadingTopic(null);
    }
  };

  const acceptSuggestion = async (topic: any, suggestion: any) => {
    try {
      await api.post(`/courses/${courseId}/topics`, {
        name: suggestion.label,
        parentTopicId: topic.id,
        aiSuggested: true,
        ...(suggestion.wikidataId ? { wikidataId: suggestion.wikidataId } : {}),
      });
      setSuggestionsByTopic((prev) => ({
        ...prev,
        [topic.id]: (prev[topic.id] || []).filter((s) => s.uri !== suggestion.uri),
      }));
      fetchCourse();
    } catch (e) {
      console.error('Accept suggestion failed', e);
    }
  };

  const saveLinks = async (subId: string) => {
    try {
      const formData = new FormData();
      formData.append('videoUrl', linkData.video);
      formData.append('articleUrl', linkData.article);
      formData.append('podcastUrl', linkData.podcast);
      if (linkData.sourceUrl.trim()) formData.append('sourceUrl', linkData.sourceUrl.trim());
      if (linkData.file) formData.append('pdf', linkData.file);

      await api.put(`/courses/${courseId}/topics/${subId}`, formData);
      setEditingSubId(null);
      fetchCourse();
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    if (!editingSubId || !course?.topics) {
      setPrereqSelection([]);
      return;
    }
    const current = course.topics
      .flatMap((t: any) => [t, ...(t.subtopics || [])])
      .find((t: any) => t.id === editingSubId);
    setPrereqSelection(
      Array.isArray(current?.prerequisites) ? current.prerequisites.map((p: any) => p.id) : []
    );
  }, [editingSubId, course]);

  // F-14: Saves prerequisites and links for BOTH topics and subtopics
  const listViolations = SHOW_LIST_WARNINGS ? findViolations(course?.topics || []) : [];
  const saveTopicSettings = async (topicId: string) => {
    try {
      await api.put(`/topics/${topicId}`, { prerequisiteIds: prereqSelection });
    } catch (e) {
      console.error('Could not save prerequisites:', e);
    }
    await saveLinks(topicId);
  };

  const saveSubtopicPrerequisites = async (subtopicId: string, prerequisiteId: string, checked: boolean) => {
    if (!course?.topics || prereqBusyRef.current) return;
    const subtopic = course.topics.flatMap((topic: any) => topic.subtopics || []).find((item: any) => item.id === subtopicId);
    if (!subtopic) return;
    const currentIds: string[] = (subtopic.prerequisites || []).map((item: any) => item.id);
    const nextIds = checked ? [...currentIds, prerequisiteId] : currentIds.filter((id) => id !== prerequisiteId);
    const previous = course;
    const prerequisiteById = new Map(
      course.topics.flatMap((topic: any) => [topic, ...(topic.subtopics || [])]).map((item: any) => [item.id, item] as const)
    );
    const nextCourse = {
      ...course,
      topics: course.topics.map((topic: any) => ({
        ...topic,
        subtopics: (topic.subtopics || []).map((item: any) => item.id === subtopicId
          ? { ...item, prerequisites: nextIds.map((id) => prerequisiteById.get(id)).filter(Boolean).map((item: any) => ({ id: item.id, name: item.name })) }
          : item),
      })),
    };
    prereqBusyRef.current = true;
    setPrereqBusy(true);
    setCourse(nextCourse);
    try {
      await api.put(`/topics/${subtopicId}`, { prerequisiteIds: nextIds });
      await fetchCourse();
    } catch (error) {
      restoreCourse(previous);
      console.error('Could not save prerequisites:', error);
      showMoveMessage('Saving failed, nothing was changed.');
    } finally {
      prereqBusyRef.current = false;
      setPrereqBusy(false);
    }
  };

  const handleReplacementFile = (file: File | null) => {
    setLinkData((prev) => ({
      ...prev,
      file,
      sourceUrl: file ? '' : prev.sourceUrl,
      article: file && prev.article.includes('/uploads/') ? '' : prev.article,
    }));
  };

  const clearAttachedPdf = async (topicId: string) => {
    try {
      await api.put(`/courses/${courseId}/topics/${topicId}`, { articleUrl: '' });
      if (editingSubId === topicId) {
        setLinkData((prev) => ({ ...prev, article: '', file: null, sourceUrl: '' }));
      }
      fetchCourse();
    } catch (e) {
      console.error(e);
    }
  };

  // F-12 & F-11: Reorder topics with server rollback on error
  const handleTopicDrop = async (srcId: string, targetId: string) => {
    if (!course || srcId === targetId) return;
    setReorderError('');
    const topics = [...course.topics];
    const srcIdx = topics.findIndex((t: any) => t.id === srcId);
    const tgtIdx = topics.findIndex((t: any) => t.id === targetId);
    if (srcIdx === -1 || tgtIdx === -1) return;

    const [moved] = topics.splice(srcIdx, 1);
    topics.splice(tgtIdx, 0, moved);
    const updatedTopics = topics.map((t, idx) => ({ ...t, order: idx }));
    setCourse({ ...course, topics: updatedTopics });

    try {
      for (let i = 0; i < updatedTopics.length; i++) {
        await api.put(`/courses/${courseId}/topics/${updatedTopics[i].id}`, { order: i });
      }
    } catch (err) {
      console.error('Topic reorder failed:', err);
      setReorderError('Could not save new topic order. Restoring server order.');
      fetchCourse();
    }
  };

  // F-09, F-10, F-11: Drag-drop subtopics inside the same topic OR into another topic.
  // One drop = one request = one transaction on the server. The optimistic update is
  // applied first, then replaced by the renumbered lists the server sends back. If the
  // request fails, nothing was written: we roll the UI back, reload the course and
  // explain why.
  const handleSubtopicDrop = (srcId: string, targetParentId: string, dropIndex: number) => {
    if (!course || !srcId || !targetParentId) return;
    const sourceParent = course.topics.find((topic: any) => topic.subtopics?.some((subtopic: any) => subtopic.id === srcId));
    if (!sourceParent) return;
    const sourceIndex = sourceParent.subtopics.findIndex((subtopic: any) => subtopic.id === srcId);
    const sameTopic = sourceParent.id === targetParentId;
    const finalIndex = dropIndex - (sameTopic && sourceIndex < dropIndex ? 1 : 0);
    if (sameTopic && finalIndex === sourceIndex) return;
    if (moveBusyRef.current) {
      showDropBusyMessage();
      return;
    }
    void performMove(srcId, targetParentId, finalIndex);
  };

  const startEditingName = (id: string, currentName: string) => {
    setEditingNameId(id);
    setEditingNameValue(currentName);
  };

  const saveName = async (id: string) => {
    if (!editingNameValue.trim()) {
      setEditingNameId(null);
      return;
    }
    try {
      await api.put(`/courses/${courseId}/topics/${id}`, { name: editingNameValue });
      setEditingNameId(null);
      fetchCourse();
    } catch (e) {
      console.error(e);
    }
  };

  const deleteTopic = async (id: string) => {
    if (!window.confirm('Delete this topic/subtopic permanently?')) return;
    try {
      await api.delete(`/courses/${courseId}/topics/${id}`);
      if (editingSubId === id) setEditingSubId(null);
      fetchCourse();
    } catch (e) {
      console.error(e);
    }
  };


  return {
    addingSubTo, setAddingSubTo, newSubForm, setNewSubForm,
    editingSubId, setEditingSubId, linkData, setLinkData,
    prereqSelection, setPrereqSelection, isAddingTopic, setIsAddingTopic,
    newTopicForm, setNewTopicForm, newTopicWikiQuery, setNewTopicWikiQuery,
    newTopicWikiResults, setNewTopicWikiResults, newSubWikiQuery, setNewSubWikiQuery,
    newSubWikiResults, setNewSubWikiResults, suggestionsByTopic, suggestLoadingTopic,
    suggestErrorTopic, expandedTopics, setExpandedTopics, expandedMainTopics,
    setExpandedMainTopics, editingNameId, setEditingNameId, editingNameValue,
    setEditingNameValue, searchWiki, selectWikiResult, addSubtopic, addTopic,
    loadSubtopicSuggestions, acceptSuggestion, listViolations,
    saveTopicSettings, saveLinks, handleReplacementFile, clearAttachedPdf, handleTopicDrop,
    handleSubtopicDrop, startEditingName, saveName, deleteTopic,
    moveBusy, moveMessage, movingSubtopicId, draggingSubtopicId, setDraggingSubtopicId,
    undoStack, undoLastMove, performMoveForViews, prereqBusy, saveSubtopicPrerequisites,
    isListFullscreen, listRootRef, openListFullscreen, closeListFullscreen,
    dropBusyVisible,
    showUndo: SHOW_UNDO,
  };
}
