// Builds the small dashboard summary (users/{uid}) from the course's own state and helpers.
// `dk` is window.__dk, exposed by the course (see scripts/build-course.mjs).
import { dayKey } from './streak.js';

const kindOf = (l) => (l.exam ? 'exam' : l.revision ? 'revision' : 'lesson');

/** Every day on which the course recorded something (tests, exercises, role-plays, ...). */
export function activityDays(state) {
  const days = new Set();
  const add = (t) => { if (typeof t === 'number' && t > 1e12) days.add(dayKey(t)); };
  (state.mistakes || []).forEach((m) => add(m.at));
  Object.values(state.lessons || {}).forEach((s) => {
    add(s.completedAt);
    (s.test && s.test.attempts || []).forEach((a) => { add(a.startedAt); add(a.finishedAt); });
    Object.values(s.mini || {}).forEach((g) => Object.values(g || {}).forEach((r) => add(r && r.t)));
    (s.roleplay && s.roleplay.log || []).forEach((m) => add(m && m.t));
    if (s.homework) add(s.homework.submittedAt);
    if (s.checks && s.checks.selqFirst) add(s.checks.selqFirst.t);
  });
  return days;
}

export function buildSummary(dk, user, previousDays = []) {
  const state = dk.getState();
  const cur = dk.pickLesson();
  const lessons = dk.LESSONS.map((l) => {
    const s = dk.S(l.id);
    const off = dk.officialOf(l);
    const best = (s.test.attempts || []).reduce((m, x) => Math.max(m, Number(x.score) || 0), -1);
    return {
      id: l.id,
      week: dk.wkOf(l),
      label: dk.LBL(l),
      title: String(l.title || l.short || dk.LBL(l)).slice(0, 120),
      kind: kindOf(l),
      done: !!s.completedAt,
      completedAt: s.completedAt || null,
      started: !!dk.startedL(l),
      unlocked: !!dk.unlocked(l),
      part: s.part || 1,
      parts: (dk.PARTS[l.id] || []).length || 7,
      score: off ? Math.round(off.score) : null,
      testAt: off ? (off.finishedAt || off.startedAt || null) : null,
      best: best >= 0 ? Math.round(best) : null,
    };
  });
  const curRow = lessons.find((x) => x.id === cur.id);
  const scored = lessons.filter((x) => x.score != null);
  const lastTest = scored.slice().sort((a, b) => (b.testAt || 0) - (a.testAt || 0))[0] || null;

  const days = new Set(previousDays);
  activityDays(state).forEach((d) => days.add(d));
  if (state.updatedAt) days.add(dayKey(state.updatedAt));

  return {
    profile: {
      name: user.displayName || '',
      email: user.email || '',
      provider: (user.providerData[0] && user.providerData[0].providerId) || 'password',
    },
    current: curRow ? { id: curRow.id, label: curRow.label, title: curRow.title, week: curRow.week, part: curRow.part, parts: curRow.parts, done: curRow.done } : null,
    stats: {
      totalLessons: lessons.length,
      completed: lessons.filter((x) => x.done).length,
      coreLessonsCompleted: lessons.filter((x) => x.done && x.kind === 'lesson').length,
      coreLessonsTotal: lessons.filter((x) => x.kind === 'lesson').length,
      testsTaken: scored.length,
      averageScore: scored.length ? Math.round(scored.reduce((a, x) => a + x.score, 0) / scored.length) : null,
      lastScore: lastTest ? { id: lastTest.id, label: lastTest.label, score: lastTest.score } : null,
      mistakes: (state.mistakes || []).length,
    },
    lessons,
    activeDays: [...days].sort().slice(-3650),
    needsRefresh: false,
  };
}
