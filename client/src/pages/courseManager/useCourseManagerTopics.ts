import { useEffect, useState } from 'react';
import { api } from '../../utils/api';
import { findViolations } from '../../utils/prerequisiteViolations';
import { planSubtopicMove, applyMoveResult } from '../../utils/subtopicMove';
import { SHOW_LIST_WARNINGS } from './courseManagerConstants';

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
  const handleSubtopicDrop = async (
    srcId: string,
    targetId: string,
    parentTopicId: string,
    targetParentId: string
  ) => {
    if (!course || !srcId || !parentTopicId || !targetParentId) return;
    setReorderError('');

    const plan = planSubtopicMove(course.topics || [], {
      subtopicId: srcId,
      sourceParentId: parentTopicId,
      targetParentId,
      dropTargetId: targetId,
    });
    if (!plan) return;

    const previousTopics = course.topics;
    setCourse((prev: any) => (prev ? { ...prev, topics: plan.topics } : prev));

    try {
      const res = await api.put(`/courses/${courseId}/topics/${srcId}/move`, {
        targetParentId,
        targetIndex: plan.targetIndex,
      });
      const reconciled = applyMoveResult(plan.topics, res.data);
      if (reconciled) {
        setCourse((prev: any) => (prev ? { ...prev, topics: reconciled } : prev));
      } else {
        // The server order did not line up with what we hold: take its version instead.
        fetchCourse();
      }
    } catch (err: any) {
      console.error('Subtopic move failed:', err);
      const reason = err?.response?.data?.error;
      setReorderError(
        reason
          ? `Could not move subtopic: ${reason}`
          : 'Could not move subtopic. Restoring the saved course structure.'
      );
      // The move was all-or-nothing, so the pre-drop state is still the saved one.
      setCourse((prev: any) => (prev ? { ...prev, topics: previousTopics } : prev));
      fetchCourse();
    }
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
    saveTopicSettings, handleReplacementFile, clearAttachedPdf, handleTopicDrop,
    handleSubtopicDrop, startEditingName, saveName, deleteTopic,
  };
}
