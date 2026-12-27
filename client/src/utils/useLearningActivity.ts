import { useEffect, useLayoutEffect, useRef } from 'react';
import { sendActivity } from './activityDelivery';
import { observePanel } from './activityIntervals';
import { onSessionChange } from './api';

const configuredSeconds = Number(import.meta.env.VITE_ACTIVITY_IDLE_SECONDS);
const idleMs = Number.isFinite(configuredSeconds) && configuredSeconds >= 1
  ? configuredSeconds * 1000 : 300_000;

export function useActivityVisit(owner?: string, courseId?: string) {
  const last = useRef<{ owner?: string; courseId?: string } | null>(null);
  useEffect(() => {
    if (!owner) { last.current = null; return; }
    if (last.current?.owner === owner && last.current.courseId === courseId) return;
    last.current = { owner, courseId };
    sendActivity(owner, { kind: 'VISIT', courseId });
  }, [owner, courseId]);
}

export function usePanelActivity(owner?: string, courseId?: string, topicId?: string, rootTopicId?: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!ref.current || !owner || !courseId || !topicId || !rootTopicId) return;
    let endingSession = false;
    const stop = observePanel(ref.current, idleMs, (start, end) => {
      sendActivity(owner, { kind: 'INTERVAL', courseId, topicId, rootTopicId,
        startedAt: new Date(start).toISOString(), endedAt: new Date(end).toISOString() }, endingSession);
    });
    const unsubscribe = onSessionChange(() => { endingSession = true; stop(); });
    return () => { unsubscribe(); stop(); };
  }, [owner, courseId, topicId, rootTopicId]);
  return ref;
}
