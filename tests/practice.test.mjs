// Unit tests for My practice's logic (src/lib/practice.js). Run with: npm run test:practice
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  weakSpots, studiedScope, buildSetPrompt, cleanSet, checkLocally, buildJudgePrompt, readJudgement,
  setScore, isFinished, KINDS,
} from '../src/lib/practice.js';

const DAY = 864e5, NOW = Date.UTC(2026, 11, 15, 10);
const TAGS = { 'word-order': { label: 'Word order (verb in position 2)', why: 'The verb is always in position 2.' }, sein: { label: 'sein (bin, bist, ist, sind, seid)', why: '' }, capitals: { label: 'Capital letters', why: '' } };
const mk = (tag, daysAgo, yours = 'x', correct = 'y', lesson = 'A1-W2-L7') => ({ at: NOW - daysAgo * DAY, lesson, where: 'Lesson 7', prompt: 'p', yours, correct, what: '', why: '', tag });
const mapPath = new URL('../src/generated/course-map.json', import.meta.url);
const MAP = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, 'utf8')) : {
  lessons: [
    { id: 'A1-W1-L1', week: 1, kind: 'lesson', label: 'Lesson 1', title: 'Hello', grammar: null },
    { id: 'A1-W1-L2', week: 1, kind: 'lesson', label: 'Lesson 2', title: 'How are you', grammar: null },
    { id: 'A1-W2-L7', week: 2, kind: 'lesson', label: 'Lesson 7', title: 'Seven', grammar: 'sein' },
    { id: 'A1-W3-L9', week: 3, kind: 'lesson', label: 'Lesson 9', title: 'Later', grammar: 'later' },
  ],
};

test('weak spots: recent and frequent first, with examples, ignoring empty tags', () => {
  const ws = weakSpots([mk('sein', 40), mk('sein', 39), mk('word-order', 2, 'Heute ich lerne', 'Heute lerne ich'), mk('word-order', 1, 'Dann ich gehe', 'Dann gehe ich'), mk('word-order', 1, 'Dann ich gehe', 'Dann gehe ich')], [], TAGS, NOW);
  assert.deepEqual(ws.map((s) => s.tag), ['word-order', 'sein']);
  assert.equal(ws[0].status, 'needs');
  assert.equal(ws[0].recent, 3);
  assert.equal(ws[0].examples.length, 2, 'duplicate examples are merged');
  assert.equal(ws[0].examples[0].yours, 'Dann ich gehe', 'newest example first');
  assert.equal(ws[1].status, 'older');
  assert.equal(ws[0].label, TAGS['word-order'].label);
});

test('weak spots: three right practice answers after the last mistake mark a topic as improving; wrong ones count', () => {
  const set = (oks, at) => ({ kind: 'drill', items: oks.map((_, i) => ({ id: 'q' + i, tag: 'word-order', q: 'Q' + i, accept: ['A'] })), answers: Object.fromEntries(oks.map((ok, i) => ['q' + i, { ok, score: ok ? 10 : 0, at: at + i, given: 'g' }])) });
  const base = [mk('word-order', 3)];
  assert.equal(weakSpots(base, [set([true, true, true], NOW - DAY)], TAGS, NOW)[0].status, 'improving');
  const w = weakSpots(base, [set([true, false], NOW - DAY)], TAGS, NOW)[0];
  assert.equal(w.status, 'needs');
  assert.equal(w.n, 2);
  // Flagged questions and earlier tries of a redone set.
  const flagged = set([true, true, true], NOW - DAY); flagged.answers.q0.flagged = true;
  assert.equal(weakSpots(base, [flagged], TAGS, NOW)[0].status, 'needs');
  const redone = { ...set([true], NOW - DAY), past: [{ q0: { ok: true, score: 10, at: NOW - DAY + 5 } }, { q0: { ok: true, score: 10, at: NOW - DAY + 6 } }] };
  assert.equal(weakSpots(base, [redone], TAGS, NOW)[0].status, 'improving');
});

test('studied scope stops at the furthest lesson reached', () => {
  const sc = studiedScope({ lessons: [{ id: 'A1-W1-L1', done: true }, { id: 'A1-W1-L2', started: true }] }, MAP, []);
  assert.equal(sc.lastId, 'A1-W1-L2');
  assert.ok(sc.lessons.every((l) => MAP.lessons.findIndex((x) => x.id === l.id) <= MAP.lessons.findIndex((x) => x.id === 'A1-W1-L2')));
  const sc2 = studiedScope(null, MAP, [mk('sein', 1, 'x', 'y', 'A1-W2-L7')]);
  assert.equal(sc2.lastId, 'A1-W2-L7');
  assert.equal(sc2.week, 2);
});

test('the prompt names the weak spots, the scope, the tags and earlier questions', () => {
  const spots = weakSpots([mk('word-order', 1, 'Heute ich lerne', 'Heute lerne ich')], [], TAGS, NOW);
  const scope = studiedScope({ lessons: [{ id: 'A1-W2-L7', done: true }] }, MAP, []);
  const p = buildSetPrompt({ kind: 'test', spots, scope, avoid: ['Old question?'] });
  assert.match(p, /Heute ich lerne/);
  assert.match(p, /Word order/);
  assert.match(p, /must be one of: word-order\./);
  assert.match(p, /Old question\?/);
  assert.match(p, /Write 10 NEW practice questions/);
  assert.doesNotMatch(buildSetPrompt({ kind: 'homework', spots, scope }), /"type":"choice"/);
  assert.match(buildSetPrompt({ kind: 'drill', spots, scope }), /All 6 questions practise tag "word-order"/);
});

test('cleanSet keeps good questions and drops broken ones', () => {
  const reply = {
    title: 'Verb second!',
    items: [
      { type: 'choice', tag: 'word-order', q: 'Heute ___ ich Deutsch.', options: ['lerne', 'lernst', 'lernt'], answer: 0, explain: 'ich → -e' },
      { type: 'choice', tag: 'word-order', q: 'bad index', options: ['a', 'b'], answer: 5 },
      { type: 'choice', tag: 'word-order', q: 'dupe options', options: ['a', 'A'], answer: 0 },
      { type: 'gap', tag: 'word-order', q: 'no gap here', accept: ['x'] },
      { type: 'gap', tag: 'nope', q: 'Morgen ___ ich nach Berlin. (fahren)', accept: ['fahre'] },
      { type: 'fix', tag: 'word-order', q: 'Heute ich arbeite.', accept: ['Heute arbeite ich.'] },
      { type: 'fix', tag: 'word-order', q: 'Heute ich arbeite.', accept: ['dupe question'] },
      { type: 'translate', tag: 'word-order', q: 'Today I am learning German.', accept: [] },
      { type: 'translate', tag: 'word-order', q: 'Today I work.', accept: ['Heute arbeite ich.', 'Ich arbeite heute.'] },
      { type: 'write', tag: 'word-order', q: 'not allowed in a test', model: 'x' },
      { type: 'choice', tag: 'word-order', q: 'Wo ___ du?', options: ['wohnst', 'wohnt', 'wohne'], answer: 0 },
    ],
  };
  const s = cleanSet(reply, { kind: 'test', tags: ['word-order'] });
  assert.equal(s.title, 'Verb second!');
  assert.deepEqual(s.items.map((i) => i.type), ['choice', 'gap', 'fix', 'translate', 'choice']);
  assert.equal(s.items[1].tag, 'word-order', 'unknown tags fall back to a focus tag');
  assert.deepEqual(s.items.map((i) => i.id), ['q1', 'q2', 'q3', 'q4', 'q5']);
  assert.throws(() => cleanSet({ items: reply.items.slice(0, 3) }, { kind: 'test', tags: ['word-order'] }), (e) => e.code === 'bad_reply');
  const hw = cleanSet({ items: [{ type: 'write', tag: 'sein', q: 'Write to Lena.', model: 'Hallo Lena, ich bin …' }, { type: 'write', tag: 'sein', q: 'No model' }] }, { kind: 'homework', tags: ['sein'] });
  assert.equal(hw.items.length, 1);
  assert.equal(hw.title, KINDS.homework.title);
});

test('local checking: choices, gaps, umlaut spellings, capitals, and AI for unmatched sentences', () => {
  const choice = { type: 'choice', tag: 'sein', q: 'Ich ___ müde.', options: ['bin', 'bist'], answer: 0 };
  assert.equal(checkLocally(choice, 0).ok, true);
  assert.equal(checkLocally(choice, 1).ok, false);
  const gap = { type: 'gap', tag: 'sein', q: 'Wir ___ aus Köln.', accept: ['sind'] };
  assert.equal(checkLocally(gap, ' Sind ').ok, true);
  assert.equal(checkLocally(gap, 'seid').ok, false);
  const tr = { type: 'translate', tag: 'word-order', q: 'I am called Anagh.', accept: ['Ich heiße Anagh.'] };
  assert.equal(checkLocally(tr, 'ich heisse anagh').ok, true);
  assert.equal(checkLocally(tr, 'Mein Name ist Anagh.'), null, 'a different sentence goes to the AI tutor');
  assert.equal(checkLocally(tr, '').ok, false);
  const cap = { type: 'fix', tag: 'capitals', q: 'ich wohne in hannover.', accept: ['Ich wohne in Hannover.'] };
  assert.equal(checkLocally(cap, 'Ich wohne in Hannover').ok, true);
  assert.equal(checkLocally(cap, 'ich wohne in hannover'), null, 'capitals matter for capitals questions');
  assert.equal(checkLocally({ type: 'write', tag: 'sein', q: 'x', model: 'y' }, 'Ich bin hier.'), null);
});

test('judge prompt and reply', () => {
  const p = buildJudgePrompt({ type: 'fix', tag: 'word-order', q: 'Heute ich arbeite.', accept: ['Heute arbeite ich.'] }, 'Heute arbeite ich', { scope: { week: 2 }, tags: TAGS });
  assert.match(p, /Correct the mistake in this sentence: "Heute ich arbeite\."/);
  assert.match(p, /"""Heute arbeite ich"""/);
  const r = readJudgement({ verdict: 'almost', score: 7.4, feedback: 'Nearly.', corrected: 'Heute arbeite ich.', mistakes: [{ what: 'w', why: 'y', tag: 'zzz' }] }, TAGS);
  assert.equal(r.score, 7); assert.equal(r.ok, false); assert.equal(r.mistakes[0].tag, 'other'); assert.equal(r.by, 'AI tutor');
  assert.equal(readJudgement({ score: 10 }, TAGS).ok, true);
  assert.equal(readJudgement(null, TAGS), null);
});

test('set score and finishing', () => {
  const set = { items: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }], answers: { q1: { score: 10 }, q2: { score: 5 } } };
  assert.equal(isFinished(set), false);
  assert.equal(setScore(set), 75);
  set.answers.q3 = { flagged: true };
  assert.equal(isFinished(set), true);
  assert.equal(setScore(set), 75, 'flagged questions do not count');
  set.answers.q2 = { pending: true, score: null };
  assert.equal(isFinished(set), false, 'an unchecked answer is not finished');
});
