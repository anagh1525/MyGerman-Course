// The site header, the same on every page: brand, level switch, the three places (Today, Course,
// Roadmap) and the account. On phones the three places become a tab bar at the bottom.
// Pure strings, no DOM: used by the Vite build for the static pages (vite.config.js) and by the
// course build (scripts/course-lib.mjs), so every page gets the same markup.
import { ladderHtml } from './levels.js';

const svg = (body, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const ICONS = {
  today: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.9" fill="currentColor" stroke="none"/>'),
  course: svg('<path d="M12 6.6C10.4 5.3 8.2 4.6 4 4.6v13.2c4.2 0 6.4.7 8 2 1.6-1.3 3.8-2 8-2V4.6c-4.2 0-6.4.7-8 2z"/><path d="M12 6.6v13.2"/>'),
  roadmap: svg('<circle cx="6" cy="6" r="2.25"/><circle cx="18" cy="18" r="2.25"/><path d="M8.25 6H15a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6.75"/>'),
  signin: svg('<path d="M14 4h3.5A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5H14M10 16l4-4-4-4M14 12H4"/>'),
  arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>', 'arrow'),
};

/** The brand: a station on a line, and the name. */
export const LOGO = '<svg class="logo" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="6" fill="currentColor"/>'
  + '<path d="M5 14h18" stroke="var(--surface)" stroke-width="3" stroke-linecap="round"/>'
  + '<circle cx="14" cy="14" r="4.6" fill="currentColor" stroke="var(--surface)" stroke-width="2.6"/></svg>';

const navItem = ({ id, href, label, icon, current }) =>
  `<a href="${href}"${id ? ` id="${id}"` : ''}${current ? ' aria-current="page"' : ''}>${ICONS[icon]}<span class="lbl">${label}</span></a>`;

/**
 * page: 'signin' | 'roadmap' | 'today' | 'course'
 * level: the course level shown ('a1', 'a2' ...)
 * base: the course address of that level ('/course', '/a2')
 */
export function shellHtml({ page, level = 'a1', base = '/course' }) {
  const brandHref = page === 'today' || page === 'course' ? '/dashboard' : '/';
  const brand = `<a class="brand" href="${brandHref}" aria-label="Deutschkurs, home">${LOGO}<span class="wordmark">Deutschkurs</span></a>`;
  let nav, acct = '', ladder = '';
  if (page === 'signin') {
    nav = [
      { href: '/', label: 'Sign in', icon: 'signin', current: true },
      { href: '/course', label: 'Free lessons', icon: 'course' },
      { href: '/overview', label: 'Roadmap', icon: 'roadmap' },
    ];
  } else if (page === 'roadmap') {
    // overview.js renames the first two for signed-in visitors (Today, Course).
    nav = [
      { id: 'signInLink', href: '/', label: 'Sign in', icon: 'signin' },
      { id: 'freeLessonsLink', href: '/course', label: 'Free lessons', icon: 'course' },
      { href: '/overview', label: 'Roadmap', icon: 'roadmap', current: true },
    ];
  } else if (page === 'today') {
    nav = [
      { href: '/dashboard', label: 'Today', icon: 'today', current: true },
      { id: 'navCourse', href: base, label: 'Course', icon: 'course' },
      { href: '/overview', label: 'Roadmap', icon: 'roadmap' },
    ];
    acct = '<span class="who" id="who"></span><button type="button" class="quiet" id="signOutBtn">Sign out</button>';
  } else {
    // The course. The bridge (src/pages/course-bridge.js) fills in the account, or turns "Today"
    // into "Sign in" for visitors.
    nav = [
      { id: 'dkHome', href: '/dashboard', label: 'Today', icon: 'today' },
      { href: base, label: 'Course', icon: 'course', current: true },
      { href: '/overview', label: 'Roadmap', icon: 'roadmap' },
    ];
    ladder = ladderHtml({ current: level, cls: 'dk-levels' });
    acct = '<span class="sync" id="dkSync" role="status"></span><span class="who" id="dkWho"></span><button type="button" class="quiet" id="dkSignOut">Sign out</button>';
  }
  return `${brand}${ladder}<nav class="primary" aria-label="Site">${nav.map(navItem).join('')}</nav><div class="acct">${acct}</div>`;
}
