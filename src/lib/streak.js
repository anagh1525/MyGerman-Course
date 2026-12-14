// Learning streaks are computed from the list of days (YYYY-MM-DD, learner's local time)
// on which progress was saved.
export const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const toDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = toDate(k); d.setDate(d.getDate() + n); return dayKey(d.getTime()); };

export function computeStreak(days, today = dayKey()) {
  const set = new Set(days || []);
  let current = 0;
  // A streak stays alive until the end of the day after the last study day.
  let k = set.has(today) ? today : addDays(today, -1);
  while (set.has(k)) { current++; k = addDays(k, -1); }
  let longest = 0, run = 0, prev = null;
  [...set].sort().forEach((d) => { run = prev && addDays(prev, 1) === d ? run + 1 : 1; longest = Math.max(longest, run); prev = d; });
  return { current, longest, studiedToday: set.has(today), totalDays: set.size };
}

export function lastNDays(n, today = dayKey()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDays(today, -i));
  return out;
}
