// Builds course.html from the untouched course export in course-source/deutschkurs.html.
//
// The course is kept exactly as it was exported from Claude. This script only adds:
//   1. a tiny inline "bridge stub" in <head> that gives the course the storage API it already
//      knows how to use (window.claude.use('db' | 'user')), backed by Firebase once you sign in;
//   2. the site's module script and a slim account bar above the course header;
//   3. one line at the end of the course script that exposes read-only helpers
//      (lesson list, scores, navigation) to the bridge, for the dashboard summary and "resume";
//   4. a few label changes so the answer checker is called "AI tutor" (Gemini) rather than Claude;
//   5. colour fallbacks for older browsers that don't support CSS color-mix().
// It then moves the course script (with the changes above) into public/course-assets/course-app.<hash>.js so
// browsers can cache it (the HTML page itself is re-checked on every visit).
//
// To update the course later: replace course-source/deutschkurs.html with a new export and run
// `npm run build`. If a marker below is missing, the script stops with a clear message.

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'course-source', 'deutschkurs.html');
const OUT = join(root, 'course.html');
// Generated, git-ignored. Vite copies public/ into dist/ as it is.
const ASSET_DIR = join(root, 'public', 'course-assets');

let html = readFileSync(SRC, 'utf8');

function replaceOnce(haystack, marker, replacement, label, { last = false } = {}) {
  const i = last ? haystack.lastIndexOf(marker) : haystack.indexOf(marker);
  if (i < 0) {
    console.error(`\n[build-course] Could not find the ${label} marker in course-source/deutschkurs.html.`);
    console.error(`  Expected to find: ${JSON.stringify(marker.slice(0, 80))}`);
    console.error('  The course export may have changed shape. See docs/ARCHITECTURE.md, "Updating the course".\n');
    process.exit(1);
  }
  return haystack.slice(0, i) + replacement + haystack.slice(i + marker.length);
}

// 1. Head: bridge stub (must run before the course script), icon, module entry.
const HEAD_INJECT = `<head>
<!-- deutschkurs-web: injected by scripts/build-course.mjs -->
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta name="theme-color" content="#2340B8">
<style>
html.dk-pending body{visibility:hidden}
.dk-acct{background:var(--blue-soft,#E8EDFC);border-bottom:1px solid var(--line,#DCE2EE);font:600 13.5px/1.2 var(--body,system-ui,sans-serif);color:var(--ink,#172033)}
.dk-acct .in{max-width:1180px;margin:0 auto;display:flex;align-items:center;gap:6px 14px;flex-wrap:wrap;padding-block:7px}
.dk-acct a,.dk-acct button{color:var(--blue-ink,#1C3396);text-decoration:none;background:none;border:0;font:inherit;cursor:pointer;padding:4px 2px}
.dk-acct a:hover,.dk-acct button:hover{text-decoration:underline}
.dk-acct .who{margin-left:auto;color:var(--muted,#566079);font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:46vw}
.dk-acct .sync{color:var(--muted,#566079);font-weight:400}
.dk-banner{background:var(--amber-soft,#FFF1D6);color:var(--ink,#172033);border-bottom:1px solid var(--line,#DCE2EE);font:400 14px/1.4 var(--body,system-ui,sans-serif)}
.dk-banner .in{max-width:1180px;margin:0 auto;padding-block:9px}
/* Older browsers (Safari before 16.2, Chrome before 111, Firefox before 113) drop the course's
   color-mix() borders and fills entirely. Give them the nearest theme colour instead. */
@supports not (color:color-mix(in srgb,red 50%,blue)){
.fb.good,.fb.mid,.fb.bad,.msg.me{border-color:var(--line,#DCE2EE)}
.tile{border:1.5px solid var(--line,#DCE2EE)}
.done-card{border:1px solid var(--line,#DCE2EE)}
.sc .meter.g1{background:var(--green,#16784C);opacity:.6}
}
</style>
<script>
/* Bridge stub: the course asks window.claude.use('db'|'user'|'sample') for storage.
   We answer once Firebase has resolved who is signed in (see src/pages/course-bridge.js). */
(function () {
  var root = document.documentElement, resolve;
  root.classList.add('dk-pending');
  var ready = new Promise(function (r) { resolve = r; });
  window.__dkResolveBridge = resolve;
  window.claude = { use: function (name) { return ready.then(function (b) { return b.use(name); }); } };
  setTimeout(function () { root.classList.remove('dk-pending'); }, 12000);
})();
</script>
<script type="module" src="/src/pages/course-bridge.js"></script>`;
html = replaceOnce(html, '<head>', HEAD_INJECT, '<head>');

// 2. Account bar above the course's own header.
const BAR = `<div class="dk-acct" id="dkAcct"><div class="in gut"><a href="/dashboard.html">&larr; My dashboard</a><span class="sync" id="dkSync"></span><span class="who" id="dkWho"></span><button type="button" id="dkSignOut">Sign out</button></div></div>
<div class="dk-banner" id="dkBanner" hidden><div class="in gut" id="dkBannerText"></div></div>
<header class="band">`;
html = replaceOnce(html, '<header class="band">', BAR, 'course header');

// 3. Expose read-only helpers + a state setter, just before the course boots its storage.
const BOOT = 'Store.connect();\nAI.init();\n})();';
const HOOK = `window.__dk = { LESSONS, PARTS, S, byId, wkOf, LBL, officialOf, unlocked, startedL, pickLesson, openLesson, showView, summaryText,
  getState: () => state, setState: (s) => { state = migrate(s); Store.saveLocal(); renderAll(); } };
${BOOT}`;
html = replaceOnce(html, BOOT, HOOK, 'course boot', { last: true });

// 4. Wording: on the website the free answers are checked by Gemini (src/firebase/ai-tutor.js),
//    not by Claude, so the few labels that name the checker say "AI tutor" instead. Internal
//    values (by:'Claude') stay as they are, so saved feedback keeps working. These are cosmetic:
//    if a later course export words them differently, the build only warns.
const LABELS = [
  ['Free-text answers are checked by Claude when you allow it (it asks the first time and uses your Claude usage). Otherwise, built-in rules check them.',
   'Free-text answers are checked by the AI tutor (Google Gemini). If it is unavailable or busy, built-in rules check them.'],
  [", because Claude checks the writing and speaking answers'", ", because the AI tutor checks the writing and speaking answers'"],
  ["toast('Claude is busy right now, so the built-in check was used.')", "toast('The AI tutor is busy or has reached today\\'s limit, so the built-in check was used.')"],
  ["'Your free answers are checked by Claude. It asks your permission the first time.'", "'Your free answers are checked by the AI tutor (Google Gemini).'"],
  ['checked by ${esc(r.by || \'built-in check\')}', 'checked by ${esc(r.by === \'Claude\' ? \'AI tutor\' : (r.by || \'built-in check\'))}'],
  ["'Claude is checking…'", "'The AI tutor is checking…'", 2],
  ["f.by === 'Claude' ? 'checked by Claude' : ", "f.by === 'Claude' ? 'checked by AI tutor' : "],
];
for (const [from, to, times = 1] of LABELS) {
  const n = html.split(from).length - 1;
  if (n !== times) { console.warn(`[build-course] label not updated (found ${n}×, expected ${times}×): ${from.slice(0, 70)}`); continue; }
  html = html.split(from).join(to);
}

// 5. Speed: move the course's one big inline script (about 2.4 MB) into its own file, named by a
//    hash of its content. Browsers then keep it in their cache for a year (see vercel.json), so a
//    return visit downloads only the small HTML page, and the page can render while the script
//    loads. The script's content is not changed by this step, and it still runs at the same point of the page,
//    after the bridge stub and before anything else, because it stays a classic script tag.
const OPEN = '\n<script>\n', CLOSE = '</script>';
const s0 = html.lastIndexOf(OPEN), s1 = html.lastIndexOf(CLOSE);
if (s0 < 0 || s1 < s0 || !/^\s*<\/body>/.test(html.slice(s1 + CLOSE.length))) {
  console.error('\n[build-course] Could not find the course script at the end of the page. See docs/ARCHITECTURE.md, "Updating the course".\n');
  process.exit(1);
}
const script = html.slice(s0 + OPEN.length, s1);
const hash = createHash('sha256').update(script).digest('hex').slice(0, 10);
const assetName = `course-app.${hash}.js`;
rmSync(ASSET_DIR, { recursive: true, force: true });
mkdirSync(ASSET_DIR, { recursive: true });
writeFileSync(join(ASSET_DIR, assetName), script);
html = html.slice(0, s0) + `\n<script src="/course-assets/${assetName}"></script>` + html.slice(s1 + CLOSE.length);

writeFileSync(OUT, html);
console.log(`[build-course] course.html written (${(html.length / 1024).toFixed(0)} KB) + public/course-assets/${assetName} (${(script.length / 1048576).toFixed(2)} MB)`);
