// Opens the untouched course (with the natural-voice hooks) in headless Chromium and returns a
// page where window.__hEval(code) runs code inside the course script, so the audio scripts can
// read its lessons and call its renderers. Used by harvest.mjs only; never part of the site.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { COURSE_SOURCE_URL, applyAudioHooks } from '../course-lib.mjs';

const BOOT = 'Store.connect();\nAI.init();\n})();';

export async function openCourse(browser, root) {
  let html = applyAudioHooks(readFileSync(COURSE_SOURCE_URL, 'utf8'));
  const i = html.lastIndexOf(BOOT);
  if (i < 0) throw new Error('course boot marker not found');
  html = html.slice(0, i) + 'window.__hEval = (s) => eval(s);\n' + html.slice(i);
  const dir = join(root, '.scratch');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'harvest-course.html');
  writeFileSync(file, html);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + file);
  await page.waitForFunction(() => typeof window.__hEval === 'function', null, { timeout: 60000 });
  return { page, errors };
}
