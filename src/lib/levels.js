// The course levels, A1 to C1, in one list. Every level switch on the site (sign-in page, roadmap,
// dashboard and the course header) is drawn from it, so a new level appears everywhere by changing
// one entry here (and adding its course in scripts/course-lib.mjs).
//
// status: 'open'     the course is on the site (it has a page at `base`);
//         'growing'  on the site and still being written, week by week;
//         'planned'  not on the site yet: shown, but not a link.
// Pure data and strings, no DOM: also imported by the build (scripts/course-lib.mjs).

export const LEVELS = [
  { id: 'a1', code: 'A1', name: 'Beginner', status: 'open', base: '/course', note: '19 weeks, 86 lessons' },
  { id: 'a2', code: 'A2', name: 'Elementary', status: 'growing', base: '/a2', note: 'Being added week by week' },
  { id: 'b1', code: 'B1', name: 'Intermediate', status: 'planned', base: null, note: 'Planned, after A2' },
  { id: 'b2', code: 'B2', name: 'Upper intermediate', status: 'planned', base: null, note: 'Planned, after B1' },
  { id: 'c1', code: 'C1', name: 'Advanced', status: 'planned', base: null, note: 'Planned, after B2' },
];

export const levelById = (id) => LEVELS.find((l) => l.id === id) || LEVELS[0];
export const isOpen = (l) => l.status === 'open' || l.status === 'growing';

/**
 * The level switch: one badge per level on a line, A1 to C1.
 *   current   id of the level shown on this page
 *   href      (level) => link for an open level
 *   cls       extra classes for the <nav> (kept for older selectors: "nav levels", "dk-levels")
 *   labels    true: show the level names next to the codes (roomy places)
 *   tag       'nav' or 'div'
 */
export function ladderHtml({ current = 'a1', href = (l) => l.base, cls = '', labels = false, tag = 'nav', attrs = '' } = {}) {
  const items = LEVELS.map((l) => {
    const name = `<span class="lv-code">${l.code}</span>${labels ? `<span class="lv-name">${l.name}</span>` : ''}`;
    if (!isOpen(l)) {
      return `<span class="lv planned" data-planned="${l.id}" aria-disabled="true" title="${l.code} ${l.name}: ${l.note}">${name}<span class="sr">, ${l.note.toLowerCase()}</span></span>`;
    }
    const here = l.id === current;
    return `<a class="lv${here ? ' here' : ''}" href="${href(l)}" data-level="${l.id}" style="--lv:var(--lv-${l.id})"${here ? ' aria-current="page"' : ''} title="${l.code} ${l.name}${l.status === 'growing' ? ': ' + l.note.toLowerCase() : ''}">${name}</a>`;
  }).join('');
  return `<${tag} class="ladder${labels ? ' roomy' : ''}${cls ? ' ' + cls : ''}" aria-label="Course level"${attrs}>${items}</${tag}>`;
}

/** The route from A1 to C1, as stations on one line, with what is on the site at each. */
export function routeHtml({ current = null, href = (l) => l.base } = {}) {
  return `<ol class="route" aria-label="Course levels, A1 to C1">${LEVELS.map((l) => {
    const open = isOpen(l);
    const inner = `<span class="st-dot" aria-hidden="true"></span><span class="lv-badge">${l.code}</span><span class="st-name">${l.name}</span><span class="st-note">${l.note}</span>`;
    return `<li class="st ${l.status}${l.id === current ? ' here' : ''}" style="--lv:var(--lv-${l.id})">${open && href(l) ? `<a href="${href(l)}">${inner}</a>` : `<span>${inner}</span>`}</li>`;
  }).join('')}</ol>`;
}
