import { api, getToken, sessionSubject, tokenClaims, onSessionChange, replaceToken } from './api';

type TopicContext = Readonly<{ courseId: string; topicId: string; rootTopicId: string }>;
type Activity = { kind: 'VISIT'; courseId?: string } |
  (TopicContext & { kind: 'INTERVAL'; startedAt: string; endedAt: string });
type Renewal = { status: number; token?: string };
type Pending = { owner: string; body: string; sending: boolean };
const pending = new Set<Pending>();
let retryTimer: number | undefined;
let renewal: { token: string; result: Promise<Renewal> } | undefined;

function sessionMatches(owner: string) {
  // The stored profile also changes when another tab logs out or switches accounts.
  try {
    return sessionSubject(getToken()) === owner && JSON.parse(localStorage.getItem('user') || 'null')?.id === owner;
  } catch { return false; }
}

onSessionChange(() => {
  pending.clear();
  window.clearTimeout(retryTimer);
  retryTimer = undefined;
});
window.addEventListener('storage', e => {
  if (e.key === 'user' || e.key === null) {
    for (const item of pending) if (!sessionMatches(item.owner)) pending.delete(item);
  }
});

function retryPending() {
  window.clearTimeout(retryTimer);
  retryTimer = undefined;
  for (const item of pending) void deliver(item);
}
window.addEventListener('online', retryPending);

function retryLater() {
  if (retryTimer === undefined) retryTimer = window.setTimeout(retryPending, 30_000);
}

// Refresh only an expired access token. A refresh cookie can now belong to a different
// account. Check the original session AND the returned subject before using its token.
async function renew(token: string): Promise<Renewal> {
  if (renewal?.token === token) return renewal.result;
  const result = fetch(api.getUri({ url: '/auth/refresh' }), {
    method: 'POST', credentials: 'include', signal: AbortSignal.timeout(15_000),
  }).then(async response => ({
    status: response.status, token: response.ok ? (await response.json()).token : undefined,
  }));
  renewal = { token, result };
  try { return await result; }
  finally { if (renewal?.result === result) renewal = undefined; }
}

function temporary(status: number) {
  return status >= 500 || status === 408 || status === 429;
}

async function deliver(item: Pending) {
  if (item.sending) return;
  if (!sessionMatches(item.owner)) { pending.delete(item); return; }
  item.sending = true;
  try {
    let token = getToken()!;
    const claims = tokenClaims(token);
    if (claims?.exp && claims.exp * 1000 <= Date.now()) {
      const response = await renew(token);
      if (!response.token) {
        if (!temporary(response.status)) pending.delete(item);
        return;
      }
      const refreshed = response.token;
      if (!pending.has(item) || !sessionMatches(item.owner) || sessionSubject(refreshed) !== item.owner) {
        pending.delete(item);
        return;
      }
      if (getToken() === token) replaceToken(refreshed);
      token = getToken()!;
    }
    // Pin the bearer synchronously. An automatic HTTP interceptor must never retry
    // this body under another account. keepalive also covers the final pagehide chunk.
    const response = await fetch(api.getUri({ url: '/statistics/track' }), {
      method: 'POST', keepalive: true, credentials: 'omit', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: item.body,
    });
    if (response.status === 200 || response.status === 201) {
      if ((await response.json()).ok === true) pending.delete(item);
    } else if (!temporary(response.status)) {
      pending.delete(item);
    }
  } catch {
    // Includes lost responses. A retry sends the exact same serialized body.
  } finally {
    item.sending = false;
    if (pending.has(item)) retryLater();
  }
}

export function sendActivity(owner: string, activity: Activity, endingSession = false) {
  if (!sessionMatches(owner)) return;
  const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  const item = { owner, body: JSON.stringify({ id, ...activity }), sending: false };
  pending.add(item);
  void deliver(item);
  // At logout only the immediate request with the old bearer may complete.
  if (endingSession) pending.delete(item);
}
