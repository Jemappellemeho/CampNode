// One cursor per visible panel. Only closed intervals leave this module.
const CHUNK_MS = 30_000;

export function observePanel(
  panel: HTMLElement,
  idleMs: number,
  emit: (start: number, end: number) => void,
) {
  let cursor: number | null = null;
  let lastInteraction = 0;
  let timer: number | undefined;
  let pageActive = true;

  function advance(now: number, close = false) {
    if (cursor === null) return;
    const deadline = lastInteraction + idleMs;
    const end = Math.min(now, deadline);
    while (cursor + CHUNK_MS <= end) {
      emit(cursor, cursor + CHUNK_MS);
      cursor += CHUNK_MS;
    }
    if (close || now >= deadline) {
      if (cursor < end) emit(cursor, end);
      cursor = null;
      window.clearTimeout(timer);
    }
  }

  function schedule() {
    if (cursor === null) return;
    const next = Math.min(cursor + CHUNK_MS, lastInteraction + idleMs);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      advance(Date.now(), document.hidden || !pageActive);
      schedule();
    }, Math.max(0, next - Date.now()));
  }

  function interact() {
    if (document.hidden || !pageActive) return;
    const now = Date.now();
    // An input can arrive before an overdue background timer.
    advance(now);
    lastInteraction = now;
    if (cursor === null) {
      cursor = now;
      schedule();
    }
  }

  function visibility() {
    if (document.hidden || !pageActive) advance(Date.now(), true);
    else if (cursor === null) interact();
  }
  function hide() { pageActive = false; visibility(); }
  function show() { pageActive = true; visibility(); }

  function signal(event: Event) {
    // While active, application interactions extend the deadline. After inactivity,
    // only interaction with the visible panel starts another interval.
    const now = Date.now();
    if ((cursor !== null && now < lastInteraction + idleMs) ||
        (event.target instanceof Node && panel.contains(event.target))) interact();
    else advance(now);
  }

  const signals = ['mousemove', 'click', 'scroll', 'keydown', 'touchstart', 'touchmove'];
  for (const type of signals) document.addEventListener(type, signal, { passive: true, capture: true });
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  visibility();
  return () => {
    hide();
    for (const type of signals) document.removeEventListener(type, signal, true);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', show);
  };
}
