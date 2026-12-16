// Builds the public parts of the course from the untouched export in course-source/deutschkurs.html.
//
// Writes (all generated, git-ignored):
//   course.html                               the course page: header, styles, views and the sample
//                                             lessons' sections, with the website's account bar and bridge;
//   public/course-assets/demo-app.<hash>.js   the demo: the course engine with the sample lessons only;
//   src/generated/course-map.json             the public course map for /overview.html (titles,
//                                             grammar topics, parts; no exercises or answers).
//
// The full course (every lesson, revision and exam) is NOT written to any public file. The API
// (api/course-app.js) builds it from the same source with scripts/course-lib.mjs and sends it only
// to accounts with approved: true. See docs/ACCESS.md.
//
// To update the course later: replace course-source/deutschkurs.html with a new export and run
// `npm run build`. If a marker is missing, the script stops with a clear message.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { COURSE_SOURCE_URL, COURSES, DEMO_LESSON_IDS, splitCourse, fullPayload, sha } from './course-lib.mjs';
import { buildDemoScript, extractCourseMap } from './course-demo.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'course.html');
const ASSET_DIR = join(root, 'public', 'course-assets');
const GEN_DIR = join(root, 'src', 'generated');

let parts;
try {
  parts = splitCourse(readFileSync(COURSE_SOURCE_URL, 'utf8'));
} catch (e) {
  console.error('\n' + e.message + '\n');
  process.exit(1);
}
parts.warnings.forEach((w) => console.warn('[build-course] ' + w));

// Demo script: engine + sample lessons only.
const demo = buildDemoScript(parts.script, DEMO_LESSON_IDS);
const demoName = `demo-app.${sha(demo.code)}.js`;
rmSync(ASSET_DIR, { recursive: true, force: true });
mkdirSync(ASSET_DIR, { recursive: true });
writeFileSync(join(ASSET_DIR, demoName), demo.code);

// Public course map.
const plan = [...parts.page.matchAll(/<tr data-wk="(\d+)"><td>.*?<\/td><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/g)]
  .map((m) => ({ week: Number(m[1]), theme: strip(m[2]), grammar: strip(m[3]), goal: strip(m[4]) }));
const map = { generatedFrom: sha(parts.script), sampleLessons: DEMO_LESSON_IDS, weeks: plan, lessons: extractCourseMap(parts.script) };
mkdirSync(GEN_DIR, { recursive: true });
writeFileSync(join(GEN_DIR, 'course-map.json'), JSON.stringify(map, null, 1));

// The page. The bridge loads the full course from the API for approved accounts, or this demo.
const html = applyTheme(parts.page.replace('<!--SCRIPT_SLOT-->', `<script>window.__dkDemoSrc = '/course-assets/${demoName}';</script>`));
writeFileSync(OUT, html);

const full = fullPayload(parts);
const mb = (n) => (n / 1048576).toFixed(2) + ' MB';
console.log(`[build-course] course.html ${(html.length / 1024).toFixed(0)} KB · demo ${demoName} ${mb(demo.code.length)} `
  + `(${DEMO_LESSON_IDS.length} sample lessons, ${demo.stubs.length} locked stubs) · course map ${map.lessons.length} lessons · `
  + `full course ${mb(full.length)} served by /api/course-app only`);

// A2: same engine and page, its own export (course-source/deutschkurs-a2.html) and address (/a2).
// No public demo: the whole course comes from /api/course-app?level=a2 for approved accounts.
const A2 = COURSES.a2;
let partsA2;
try {
  partsA2 = splitCourse(readFileSync(A2.source, 'utf8'), A2.sampleIds, 'a2');
} catch (e) {
  console.error('\n[A2] ' + e.message + '\n');
  process.exit(1);
}
// The Grammar tab is the same on every level: the shared glossary and track blocks must match word for word.
// Edit them in one level's artifact and copy the block into every other level's artifact (see docs/MAINTENANCE.md).
{
  const block = (src, start, end) => { const i = src.indexOf(start), j = src.indexOf(end, i); return i < 0 || j < 0 ? null : src.slice(i, j); };
  const SHARED = [
    ['script', '/* ===== SHARED GRAMMAR GLOSSARY', '/* ===== END SHARED GRAMMAR GLOSSARY ===== */'],
    ['script', '/* ===== SHARED GRAMMAR TRACK', '\n];\n'],
    ['page', '/* ===== SHARED GRAMMAR STYLES', '/* ===== END SHARED GRAMMAR STYLES ===== */'], // glossary visuals (CSS)
  ];
  for (const [where, start, end] of SHARED) {
    const a = block(parts[where], start, end), b = block(partsA2[where], start, end);
    if (!a || !b || a !== b) {
      console.error(`\n[build-course] The block starting "${start}" is ${!a || !b ? 'missing from' : 'different in'} the A1 and A2 course files. `
        + 'The Grammar tab must be identical on every level: copy the block from the newer course into the other one.\n');
      process.exit(1);
    }
  }
}
// The A1 "Start A2" labels don't exist in the A2 export; only report the others.
partsA2.warnings.filter((w) => !/Start A2/.test(w)).forEach((w) => console.warn('[build-course] A2: ' + w));
const htmlA2 = applyTheme(partsA2.page.replace('<!--SCRIPT_SLOT-->', '<script>window.__dkDemoSrc = null;</script>'));
writeFileSync(join(root, A2.page), htmlA2);
const fullA2 = fullPayload(partsA2);
if (fullA2.length > 4 * 1048576) console.warn(`[build-course] A2: full course is ${mb(fullA2.length)}; Vercel functions can send at most 4.5 MB`);
console.log(`[build-course] ${A2.page} ${(htmlA2.length / 1024).toFixed(0)} KB · A2 full course ${mb(fullA2.length)} served by /api/course-app?level=a2 only`);

function strip(s) {
  return s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// The site's design system (src/styles/course-theme.css) goes after the course's own styles, so it
// restyles the course by cascade without changing the course file; the course's font link is
// swapped for the site's fonts. Appearance only: if a later export changes these markers, the
// build warns and the course keeps its original look.
function applyTheme(page) {
  const FONTS_OLD = /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Atkinson[^"]*">/;
  const FONTS_NEW = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..100,600..800'
    + '&family=Archivo+Narrow:wght@500..700&family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400'
    + '&family=IBM+Plex+Sans+Condensed:wght@500&display=swap">';
  if (FONTS_OLD.test(page)) page = page.replace(FONTS_OLD, () => FONTS_NEW);
  else console.warn('[build-course] theme: course font link not found; fonts not swapped');
  page = page.replace('<meta name="theme-color" content="#2340B8">',
    '<meta name="theme-color" content="#F4F1EA" media="(prefers-color-scheme: light)">\n<meta name="theme-color" content="#0E1014" media="(prefers-color-scheme: dark)">');
  // After the course's last stylesheet (it sits at the top of <body>), inlined, so it wins the cascade.
  const bar = page.indexOf('<div class="dk-loading"');
  const at = bar < 0 ? -1 : page.lastIndexOf('</style>', bar);
  if (at < 0) { console.warn('[build-course] theme: course styles not found; course keeps its own look'); return page; }
  const css = themeCss().replace(/<\/style/gi, '<\\/style');
  return page.slice(0, at + 8) + `\n<style id="dk-theme">\n${css}</style>` + page.slice(at + 8);
}

/** course-theme.css with its @imports inlined (tokens.css ← system.css ← course-theme.css). */
function themeCss(file = 'course-theme.css', seen = new Set()) {
  if (seen.has(file)) return '';
  seen.add(file);
  const css = readFileSync(join(root, 'src', 'styles', file), 'utf8');
  return css.replace(/@import\s+"\.\/([\w.-]+)";\s*/g, (_, f) => themeCss(f, seen));
}
