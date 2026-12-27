const prisma = require('../utils/prisma');
const { getCourseAccess, getTopicContext } = require('../utils/courseAccess');

const MAX_SECONDS = 3600; // Existing limit for one tracking request.
const fields = new Set(['id', 'kind', 'seconds', 'courseId', 'topicId', 'rootTopicId', 'startedAt', 'endedAt']);

class ActivityError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function optionalId(value) {
  if (value == null) return null;
  if (typeof value !== 'string' || value.trim() !== value || !value || value.includes('\0')) {
    throw new ActivityError(400, 'Invalid identifier.');
  }
  return value;
}

function instant(value) {
  // Require a calendar date, an explicit offset and at most PostgreSQL millisecond precision.
  const format = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
  const match = typeof value === 'string' && format.exec(value);
  if (!match) throw new ActivityError(400, 'Invalid interval timestamp.');
  const date = new Date(value);
  const day = new Date(match[1] + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(day.getTime()) ||
      !day.toISOString().startsWith(match[1]) || day.getUTCFullYear() === 0) {
    throw new ActivityError(400, 'Invalid interval timestamp.');
  }
  return date;
}

function measurement(body, kind, id) {
  if (kind === 'INTERVAL') {
    const startedAt = instant(body.startedAt);
    const endedAt = instant(body.endedAt);
    const elapsed = endedAt - startedAt;
    if (elapsed <= 0 || elapsed > MAX_SECONDS * 1000 || endedAt.getTime() > Date.now()) {
      throw new ActivityError(400, 'Invalid interval boundaries.');
    }
    const seconds = Math.round(elapsed / 1000);
    if (body.seconds !== undefined && body.seconds !== seconds) {
      throw new ActivityError(400, 'Duration does not match interval.');
    }
    return { startedAt, endedAt, seconds };
  }
  if (body.startedAt != null || body.endedAt != null) throw new ActivityError(400, 'Unexpected interval boundaries.');
  let seconds = 0;
  if (kind === 'VISIT') {
    if (body.seconds !== undefined && body.seconds !== 0) throw new ActivityError(400, 'A visit has zero seconds.');
  } else {
    const value = body.seconds;
    if ((typeof value !== 'number' && !(typeof value === 'string' && value.trim())) || !Number.isFinite(Number(value))) {
      throw new ActivityError(400, 'A legacy request requires a finite duration.');
    }
    seconds = Math.max(0, Math.min(MAX_SECONDS, Math.round(Number(value))));
    if (id && seconds !== value) throw new ActivityError(400, 'An identified legacy event requires whole seconds in range.');
  }
  return { startedAt: null, endedAt: null, seconds };
}

function parseEvent(body, userId) {
  if (!userId) throw new ActivityError(401, 'Please sign in.');
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !fields.has(key))) {
    throw new ActivityError(400, 'Invalid activity fields.');
  }
  const kind = body.kind === undefined ? 'LEGACY' : body.kind;
  if (!['LEGACY', 'VISIT', 'INTERVAL'].includes(kind)) throw new ActivityError(400, 'Unknown activity kind.');
  const id = optionalId(body.id);
  if (!id && kind !== 'LEGACY') throw new ActivityError(400, 'Event ID required.');
  const courseId = optionalId(body.courseId);
  const topicId = optionalId(body.topicId);
  const rootTopicId = optionalId(body.rootTopicId);
  if (kind === 'INTERVAL' && !topicId) throw new ActivityError(400, 'An interval requires a topic.');
  if (rootTopicId && !topicId) throw new ActivityError(400, 'A root topic requires a concrete topic.');
  if (id && topicId && (!rootTopicId || !Object.hasOwn(body, 'courseId'))) {
    throw new ActivityError(400, 'Send the course and root topic from the time of capture.');
  }
  return { id, userId, kind, courseId, topicId, rootTopicId, ...measurement(body, kind, id) };
}

async function verifiedContext(tx, event) {
  let context = { courseId: event.courseId, rootTopicId: null };
  if (event.topicId) {
    context = await getTopicContext(event.topicId, tx);
    if (!context) throw new ActivityError(404, 'Topic unavailable.');
  }
  if (context.courseId && !(await getCourseAccess(event.userId, context.courseId, tx)).allowed) {
    throw new ActivityError(403, 'Course access required.');
  }
  const courseClaimed = event.id !== null || event.courseId !== null;
  if ((courseClaimed && event.courseId !== context.courseId) ||
      (event.rootTopicId && event.rootTopicId !== context.rootTopicId)) {
    throw new ActivityError(409, 'Captured topic context no longer matches.');
  }
  return context;
}

// Only canonical payload fields define an event. createdAt is server receipt time.
function confirm(row, event) {
  const keys = ['userId', 'kind', 'courseId', 'topicId', 'rootTopicId', 'seconds'];
  if (keys.some(key => row[key] !== event[key]) ||
      row.startedAt?.getTime() !== event.startedAt?.getTime() ||
      row.endedAt?.getTime() !== event.endedAt?.getTime()) {
    throw new ActivityError(409, 'Event ID already used for a different event.');
  }
  return false; // already recorded
}

async function recordActivity(userId, body) {
  const event = parseEvent(body, userId);
  const { id, ...data } = event;
  try {
    return await prisma.$transaction(async tx => {
      if (id) {
        const previous = await tx.activityLog.findUnique({ where: { id } });
        if (previous) return confirm(previous, event);
      }
      const context = await verifiedContext(tx, event);
      await tx.activityLog.create({ data: { ...data, ...context, ...(id ? { id } : {}) }, select: { id: true } });
      return true;
    }, { isolationLevel: 'RepeatableRead' });
  } catch (error) {
    // A competing insert can win after our snapshot. Compare the committed row in a fresh read.
    if (id && ['P2002', 'P2034'].includes(error.code)) {
      const winner = await prisma.activityLog.findUnique({ where: { id } });
      if (winner) return confirm(winner, event);
    }
    throw error;
  }
}

module.exports = { recordActivity, ActivityError };
