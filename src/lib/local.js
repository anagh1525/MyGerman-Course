// The course keeps a copy of your progress in localStorage (so it works offline).
// These keys are namespaced to the signed-in user so two people on one browser never mix data.
export const LS_STATE = 'deutschkurs.state.v1';
// The A2 course's own copy (its engine saves under this key, see course-source/deutschkurs-a2.html).
export const LS_STATE_A2 = 'deutschkurs.a2.state.v1';
export const localStateKey = (level) => (level === 'a2' ? LS_STATE_A2 : LS_STATE);
export const LS_OWNER = 'dk.owner';
// The demo (sample lessons) keeps its own copy, so it can never overwrite full-course progress.
export const LS_DEMO_STATE = 'deutschkurs.demo.state.v1';

export function clearLocalCourseState() {
  try { localStorage.removeItem(LS_STATE); localStorage.removeItem(LS_STATE_A2); localStorage.removeItem(LS_DEMO_STATE); localStorage.removeItem(LS_OWNER); } catch { /* ignore */ }
}

/** Makes sure the local copy belongs to uid. Returns true if a foreign copy was removed. */
export function claimLocalCourseState(uid) {
  try {
    const owner = localStorage.getItem(LS_OWNER);
    if (owner === uid) return false;
    const hadState = owner !== null || localStorage.getItem(LS_STATE) !== null || localStorage.getItem(LS_STATE_A2) !== null;
    localStorage.removeItem(LS_STATE);
    localStorage.removeItem(LS_STATE_A2);
    if (owner !== null) localStorage.removeItem(LS_DEMO_STATE); // a guest's demo progress carries over
    localStorage.setItem(LS_OWNER, uid);
    return hadState;
  } catch { return false; }
}
