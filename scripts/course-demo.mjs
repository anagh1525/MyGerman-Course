// Builds the public demo of the course and the public course map, at build time.
//
// The course is one big script in which the engine (rendering, checking, saving) and the content
// (lessons, revisions, exams, question banks) are interleaved. To publish a demo without shipping
// the rest of the course, this module parses that script and keeps only what the sample lessons
// need:
//
//   1. LESSONS is cut down to the sample lessons (the first lessons of Week 1, in order).
//   2. Starting from the statements that run (the engine's boot code), it follows every
//      top-level name that is used and drops every declaration nothing uses: the other lessons,
//      revisions, exams, recall sets and question banks disappear from the file.
//   3. Statements that only patch or register later content (FBANKS[n] = …, R2.prepare = …)
//      are dropped. Where kept engine code still names a later lesson (for example the grammar
//      reference card for Week 2), that lesson becomes a small "locked" stub with only its id,
//      number and title, and unlocked() returns false for it.
//
// The full course is never written to public files: it is served by api/course-app.js to approved
// accounts only. See docs/ACCESS.md.
import vm from 'node:vm';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const LESSON_NAME = /^[LRE]\d+$/;

function parseCourse(script) {
  const ast = acorn.parse(script, { ecmaVersion: 'latest', sourceType: 'script' });
  const top = ast.body[0];
  const fn = top && top.type === 'ExpressionStatement' && top.expression.type === 'CallExpression' && top.expression.callee;
  if (!fn || !fn.body || fn.body.type !== 'BlockStatement') throw new Error('[course-demo] The course script is not one (() => { … })() block any more.');
  return fn.body.body;
}

const declNames = (st) => {
  if (st.type === 'VariableDeclaration') return st.declarations.flatMap((d) => (d.id.type === 'Identifier' ? [d.id.name] : []));
  if ((st.type === 'FunctionDeclaration' || st.type === 'ClassDeclaration') && st.id) return [st.id.name];
  return [];
};

// Runs the course's declarations (not its boot code) in a sandbox and returns its lesson objects.
// Used for the public course map and for the locked stubs. No DOM is needed up to that point.
function evaluateLessons(script, body) {
  const k = body.findIndex((st) => st.type === 'VariableDeclaration' && st.declarations.some((d) => d.id.name === 'SKILLS'));
  if (k < 0) throw new Error('[course-demo] Could not find "const SKILLS" in the course script.');
  const names = body.slice(0, k).flatMap(declNames).filter((n) => LESSON_NAME.test(n));
  const code = `'use strict';\n${body.slice(0, k).map((st) => script.slice(st.start, st.end)).join('\n')}\n;return {LESSONS, PARTS, WEEKS, TAG_LABEL, TAG_WHY, byName:{${names.join(',')}}};`;
  const any = new Proxy(function () {}, { get: (t, p) => (p === Symbol.toPrimitive ? () => '' : any), apply: () => any, construct: () => any });
  const sandbox = { window: any, document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem() {} }, console, setTimeout, clearTimeout, URLSearchParams };
  return vm.runInNewContext(`(function(){${code}})()`, sandbox, { timeout: 10000 });
}

const kindOf = (l) => (l.exam ? 'exam' : l.revision ? 'revision' : l.label ? 'review' : 'lesson');

/**
 * The mistake types the course tags answers with, and the one-line rule for each. These are part of
 * the public demo engine already; My practice (src/pages/practice.js) uses them to name weak spots.
 */
export function extractMistakeTags(script) {
  const { TAG_LABEL, TAG_WHY } = evaluateLessons(script, parseCourse(script));
  return Object.fromEntries(Object.entries(TAG_LABEL).map(([tag, label]) => [tag, { label: String(label), why: String((TAG_WHY && TAG_WHY[tag]) || '') }]));
}

/** The public course map: every week and lesson with its title, grammar topic and parts. No exercises or answers. */
export function extractCourseMap(script) {
  const body = parseCourse(script);
  const { LESSONS, PARTS, WEEKS } = evaluateLessons(script, body);
  const lineOf = Object.fromEntries(Object.values(WEEKS).flat().map((w) => [w.id, w.t]));
  return LESSONS.map((l) => ({
    id: l.id,
    week: l.week || 1,
    num: l.num || null,
    kind: kindOf(l),
    label: l.label || `Lesson ${l.num}`,
    title: l.title || '',
    grammar: (l.page && l.page.gt) || null,
    line: lineOf[l.id] || null,
    parts: (PARTS[l.id] || l.parts || []).map((p) => p[0]),
  }));
}

/**
 * Returns the demo script: the course engine plus only the sample lessons.
 * sampleIds must be the first lessons of the course, in order (each lesson builds on the previous).
 */
export function buildDemoScript(script, sampleIds) {
  const body = parseCourse(script);
  const { LESSONS, byName } = evaluateLessons(script, body);
  const nameOfId = new Map(Object.entries(byName).map(([n, l]) => [l.id, n]));
  const firstIds = LESSONS.slice(0, sampleIds.length).map((l) => l.id);
  if (sampleIds.some((id, i) => id !== firstIds[i])) {
    throw new Error(`[course-demo] Sample lessons must be the first lessons in order (${firstIds.join(', ')}); got ${sampleIds.join(', ')}.`);
  }
  const sampleNames = new Set(sampleIds.map((id) => nameOfId.get(id)));
  const lockedNames = new Set(Object.keys(byName).filter((n) => !sampleNames.has(n)));

  const declAt = new Map();
  body.forEach((st, i) => declNames(st).forEach((n) => declAt.set(n, i)));
  // Every top-level name a statement mentions (an over-approximation: shadowed names count too,
  // which only ever keeps a little more than needed).
  const refs = body.map((st) => {
    const s = new Set();
    walk.full(st, (n) => { if (n.type === 'Identifier' && declAt.has(n.name)) s.add(n.name); });
    return s;
  });

  const iLessons = declAt.get('LESSONS');
  refs[iLessons] = new Set(sampleNames);
  // A statement that only changes one object (X.a = …, X[k] = …, X.forEach(…)) belongs to that
  // object: it is kept only if X itself is kept.
  const targetOf = (st) => {
    if (st.type !== 'ExpressionStatement') return null;
    let e = st.expression;
    if (e.type === 'AssignmentExpression') e = e.left;
    else if (e.type === 'CallExpression') e = e.callee;
    else return null;
    if (e.type !== 'MemberExpression') return null;
    while (e.type === 'MemberExpression') e = e.object;
    return e.type === 'Identifier' && declAt.has(e.name) ? e.name : null;
  };
  const attached = new Map(); // statement index -> target name
  const roots = [];
  body.forEach((st, i) => {
    if (declNames(st).length) return;
    const src = script.slice(st.start, st.end);
    if (/^FBANKS\s*\[/.test(src) || [...refs[i]].some((n) => lockedNames.has(n))) return; // registers later weeks' content
    const t = targetOf(st);
    if (t) attached.set(i, t); else roots.push(i);
  });

  const keep = new Set();
  const stubs = new Set();
  const visit = (start) => {
    const stack = [start];
    while (stack.length) {
      const i = stack.pop();
      if (keep.has(i)) continue;
      keep.add(i);
      for (const n of refs[i]) {
        if (lockedNames.has(n)) { stubs.add(n); continue; }
        const j = declAt.get(n);
        if (j != null && !keep.has(j)) stack.push(j);
      }
    }
  };
  roots.forEach(visit);
  for (let changed = true; changed;) {
    changed = false;
    for (const [i, t] of attached) {
      if (!keep.has(i) && keep.has(declAt.get(t))) { visit(i); changed = true; }
    }
  }

  const stubFor = (n) => {
    const l = byName[n];
    const o = { id: l.id, num: l.num || 0, week: l.week || 1, label: l.label || '', short: l.short || '', title: l.title || '', __locked: true, page: {}, parts: [] };
    if (l.revision) o.revision = true;
    if (l.exam) o.exam = true;
    return `const ${n} = ${JSON.stringify(o)};`;
  };

  const out = [];
  let keptBytes = 0, removedBytes = 0;
  body.forEach((st, i) => {
    const names = declNames(st);
    const src = script.slice(st.start, st.end);
    if (i === iLessons) { out.push(`const LESSONS = [${[...sampleNames].join(', ')}];`); return; }
    if (names.some((n) => stubs.has(n))) { out.push(names.filter((n) => stubs.has(n)).map(stubFor).join('\n')); removedBytes += src.length; return; }
    if (keep.has(i)) { out.push(src); keptBytes += src.length; } else removedBytes += src.length;
  });

  let code = `(() => {\n${out.join('\n')}\n})();\n`;
  const patch = (from, to, label) => {
    if (code.split(from).length !== 2) throw new Error(`[course-demo] Could not patch ${label}: marker not found exactly once.`);
    code = code.replace(from, to);
  };
  // Locked stubs are never open, and the demo keeps its progress apart from the full course.
  patch('const unlocked = ls => {', 'const unlocked = ls => { if (!ls || ls.__locked) return false;', 'unlocked()');
  patch("const LS_KEY = 'deutschkurs.state.v1'", "const LS_KEY = 'deutschkurs.demo.state.v1'", 'the local storage key');

  return { code, keptBytes, removedBytes, stubs: [...stubs], lessons: sampleIds };
}
