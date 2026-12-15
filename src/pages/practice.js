// My practice (/practice): personal tests, drills and homework that the AI tutor writes from this
// learner's own mistakes. The shared course is never changed; each set is saved to the learner's
// account (users/{uid}/practice, see src/firebase/practice-store.js).
//
// Where the mistakes come from: the course's mistake log (state.mistakes in users/{uid}/state/core,
// or this browser's newer local copy), plus wrong answers in earlier practice sets. Right answers in
// practice mark a weak spot as improving. The logic lives in src/lib/practice.js.
import { doc, getDoc } from 'firebase/firestore';
import { firebaseReady } from '../firebase/config.js';
import { db } from '../firebase/db.js';
import { currentUser, signOut } from '../firebase/auth.js';
import { accessOf, ensureUserDoc } from '../firebase/access.js';
import { aiTutorEnabled, createTutor } from '../firebase/ai-tutor.js';
import { createPracticeStore, newSetId } from '../firebase/practice-store.js';
import { claimLocalCourseState, LS_STATE } from '../lib/local.js';
import { esc, toast } from '../lib/dom.js';
import {
  KINDS, weakSpots, studiedScope, buildSetPrompt, cleanSet, checkLocally, buildJudgePrompt,
  readJudgement, setScore, isFinished, dayKeyOf, tagLabel,
} from '../lib/practice.js';
import courseMap from '../generated/course-map.json';
import TAGS from '../generated/mistake-tags.json';

const $ = (id) => document.getElementById(id);
const env = import.meta.env;
const DAILY_SETS = Number(env.VITE_PRACTICE_DAILY_LIMIT) > 0 ? Number(env.VITE_PRACTICE_DAILY_LIMIT) : 10;
const GEN_OPTS = { temperature: 0.7, maxOutputTokens: 6144 };
const STATUS = { needs: ['Needs practice', 'warn'], older: ['Not seen lately', ''], improving: ['Improving', 'ok'] };
const scoreCls = (v) => (v >= 80 ? 'ok' : v >= 60 ? 'mid' : 'low');
const when = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const app = {
  user: null, store: null, tutor: null, summary: null,
  mistakes: [], sets: [], scope: null, busy: false,
};

async function main() {
  if (!firebaseReady) { location.replace('/'); return; }
  const user = await currentUser();
  if (!user) { location.replace('/?next=' + encodeURIComponent('/practice')); return; }
  claimLocalCourseState(user.uid);
  app.user = user;
  $('who').textContent = user.displayName || user.email || 'My practice';
  $('signOutBtn').onclick = signOut;
  app.store = createPracticeStore(user.uid);

  let userDoc = null;
  try {
    userDoc = await ensureUserDoc(user).catch(() => null);
    if (!userDoc) { const s = await getDoc(doc(db, 'users', user.uid)); userDoc = s.exists() ? s.data() : null; }
  } catch (e) { return fatal(`Couldn’t load your account (${esc(e.code || e.message)}). Check your connection and reload.`); }
  app.summary = userDoc;
  const access = accessOf(userDoc);
  if (access !== 'full') return show(accessCard(access));
  if (!aiTutorEnabled) return show(`<div class="msg info" style="margin-top:20px">The AI tutor is switched off on this site, so it can’t write practice for you right now. Your mistake log is still in the course: <a href="/course/progress">Detailed progress</a>.</div>`);

  app.tutor = createTutor(user.uid);
  try {
    const [core, sets] = await Promise.all([app.store.core(), app.store.list()]);
    app.mistakes = newestMistakes(core);
    app.sets = sets;
  } catch (e) { return fatal(`Couldn’t load your practice (${esc(e.code || e.message)}). Check your connection and reload.`); }
  app.scope = studiedScope(app.summary, courseMap, app.mistakes);
  window.addEventListener('hashchange', route);
  route();
}

/** The course's mistake log: the account copy, or this browser's copy when it is newer. */
function newestMistakes(core) {
  let state = core;
  try {
    const local = JSON.parse(localStorage.getItem(LS_STATE) || 'null');
    if (local && (local.updatedAt || 0) > ((core && core.updatedAt) || 0)) state = local;
  } catch { /* ignore */ }
  return (state && Array.isArray(state.mistakes)) ? state.mistakes : [];
}

function show(html) {
  $('loading').hidden = true;
  $('app').hidden = false;
  $('app').innerHTML = html;
}
const fatal = (msg) => show(`<div class="msg bad" style="margin-top:20px">${msg}</div>`);

function accessCard(access) {
  const off = access === 'disabled';
  return `<section class="access ${off ? 'disabled' : 'pending'}"><h2>${off ? 'Full access is turned off for this account' : 'My practice comes with full access'}</h2>
    <p>${off ? 'The course owner has turned off full access, so the AI tutor can’t write new practice. Any practice sets you saved are kept in your account.' : 'Once the course owner approves your account, the AI tutor writes personal tests, drills and homework here from the mistakes you make in the course.'}</p>
    <div class="row"><a class="btn" href="/dashboard">Back to my dashboard</a><a class="btn" href="/course">Open the sample lessons</a></div></section>`;
}

function route() {
  const m = location.hash.match(/^#set=([a-z0-9-]+)/);
  const set = m && app.sets.find((s) => s.id === m[1]);
  if (set) renderSet(set); else renderHome();
  window.scrollTo(0, 0);
}

const spots = () => weakSpots(app.mistakes, app.sets, TAGS);
const setsToday = () => app.sets.filter((s) => dayKeyOf(s.createdAt || 0) === dayKeyOf(Date.now())).length;

/* ---------------- home: weak spots, new practice, history ---------------- */

function renderHome() {
  const ws = spots();
  const left = Math.max(0, DAILY_SETS - setsToday());
  const top = ws.slice(0, 6);
  const focusNames = ws.slice(0, 3).map((s) => esc(s.label)).join(', ');
  show(`
    <section class="pr-hero">
      <p class="eyebrow">Personal practice</p>
      <h1>My practice</h1>
      <p class="lede">Your AI tutor writes new tests, drills and homework from the mistakes you make in the course. They stay within the lessons you have studied and are saved to your account. The course itself stays the same for everyone.</p>
    </section>

    <section class="card pr-make" aria-labelledby="makeH">
      <div class="pr-make-h"><h2 id="makeH">Make new practice</h2><span class="small muted" data-left>${left} of ${DAILY_SETS} new sets left today</span></div>
      ${ws.length ? `<p class="small muted">Focus: ${focusNames}.</p>` : '<p class="small muted">No mistakes logged yet, so practice reviews your most recent lessons. Do a lesson in the course and your weak spots appear here.</p>'}
      <div class="pr-kinds">
        ${kindCard('test', `${KINDS.test.count} questions on your top weak spots: multiple choice, gaps, fix-the-sentence and translation.`, left)}
        ${kindCard('homework', `${KINDS.homework.count} short writing tasks from real situations, checked by the AI tutor.`, left)}
        ${kindCard('drill', `${KINDS.drill.count} quick questions on one weak spot. ${ws[0] ? `Start with “${esc(ws[0].label)}”, or pick one below.` : ''}`, left, ws[0] && ws[0].tag)}
      </div>
      <div class="pr-status" data-status role="status" aria-live="polite"></div>
    </section>

    <div class="cols">
      <section class="card" aria-labelledby="spotsH">
        <h2 id="spotsH">Where you need it most</h2>
        ${top.length ? `<div class="pr-spots">${top.map(spotCard).join('')}</div>
          <p class="small muted" style="margin:12px 0 0">Ranked by how often and how recently you made each mistake, in the course and in practice. Three right answers in a row in practice mark a topic as improving.</p>`
    : '<p class="muted">No mistakes logged yet. Your weak spots will appear here after your first lessons.</p>'}
      </section>
      <section class="card" aria-labelledby="histH">
        <h2 id="histH">Your practice sets</h2>
        ${app.sets.length ? `<ul class="pr-hist">${app.sets.map(histRow).join('')}</ul>` : '<p class="muted">None yet. Make your first set above.</p>'}
      </section>
    </div>`);
  wireHome();
}

const makeLabel = (kind) => (kind === 'homework' ? 'Make homework' : `Make a ${KINDS[kind].title.toLowerCase()}`);

function kindCard(kind, text, left, tag) {
  return `<div class="pr-kind"><b>${esc(KINDS[kind].title)}</b><p class="small">${text}</p>
    <button class="btn ${kind === 'test' ? 'primary' : ''}" type="button" data-make="${kind}" ${tag ? `data-tag="${esc(tag)}"` : ''} ${left ? '' : 'disabled'}>${makeLabel(kind)}</button></div>`;
}

function spotCard(s) {
  const [st, cls] = STATUS[s.status];
  const ex = s.examples[0];
  return `<div class="pr-spot">
    <div class="pr-spot-h"><b>${esc(s.label)}</b><span class="chip ${cls}">${esc(st)}</span></div>
    <p class="small muted">${s.n}× in total${s.recent ? ` · ${s.recent}× in the last 2 weeks` : ''} · last ${esc(when(s.last))}</p>
    ${s.why ? `<p class="small">${esc(s.why)}</p>` : ''}
    ${ex && ex.yours ? `<p class="small pr-ex"><span class="lbl">You wrote</span> <s>${esc(ex.yours)}</s>${ex.correct ? ` <span class="lbl">Correct</span> <span class="de">${esc(ex.correct)}</span>` : ''}</p>` : ''}
    <button class="btn link" type="button" data-make="drill" data-tag="${esc(s.tag)}">Drill this</button>
  </div>`;
}

function histRow(s) {
  const done = isFinished(s), sc = setScore(s);
  const n = (s.items || []).length, answered = (s.items || []).filter((it) => s.answers && s.answers[it.id]).length;
  return `<li><span class="t"><b>${esc(s.title || KINDS[s.kind].title)}</b><span>${esc(KINDS[s.kind] ? KINDS[s.kind].title : s.kind)} · ${esc(when(s.createdAt || s.updatedAt))}${done ? '' : ` · ${answered}/${n} answered`}</span></span>
    <span class="sc">${sc != null && done ? `<span class="${scoreCls(sc)}">${sc}</span>` : ''}</span>
    <span class="row"><a class="go" href="#set=${esc(s.id)}">${done ? 'Review' : answered ? 'Continue' : 'Start'}</a><button class="btn link small" type="button" data-del="${esc(s.id)}" aria-label="Delete ${esc(s.title || 'set')}">Delete</button></span></li>`;
}

function wireHome() {
  const host = $('app');
  host.querySelectorAll('[data-make]').forEach((b) => { b.onclick = () => makeSet(b.dataset.make, b.dataset.tag); });
  host.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Delete this practice set? Its answers will no longer count towards your weak spots.')) return;
      try { await app.store.remove(b.dataset.del); app.sets = app.sets.filter((s) => s.id !== b.dataset.del); renderHome(); } catch (e) { toast('Delete failed: ' + (e.code || e.message)); }
    };
  });
}

const AI_ERRORS = {
  rate_limited: 'The AI tutor is busy, or you have used today’s AI checks. Try again later.',
  capability_disabled: 'The AI tutor isn’t available on this site right now.',
  bad_reply: 'The AI tutor’s reply wasn’t usable. Please try again.',
};

async function makeSet(kind, tag) {
  if (app.busy) return;
  if (setsToday() >= DAILY_SETS) { toast(`You have made ${DAILY_SETS} sets today. New ones tomorrow.`); return; }
  if (app.tutor.left() <= 0) { toast(AI_ERRORS.rate_limited); return; }
  const status = document.querySelector('[data-status]');
  const all = spots();
  const focus = kind === 'drill' ? all.filter((s) => s.tag === tag).slice(0, 1) : all.slice(0, 5);
  const avoid = app.sets.filter((s) => s.kind === kind || (focus[0] && (s.tags || []).includes(focus[0].tag))).slice(0, 4).flatMap((s) => (s.items || []).map((it) => it.q));
  const label = kind === 'drill' && focus[0] ? `${KINDS.drill.title.toLowerCase()} on “${focus[0].label}”` : KINDS[kind].title.toLowerCase();
  app.busy = true;
  document.querySelectorAll('[data-make]').forEach((b) => { b.disabled = true; });
  if (status) status.innerHTML = `<span class="spinner">Your AI tutor is writing a ${esc(label)}… (about 10–20 seconds)</span>`;
  try {
    const prompt = buildSetPrompt({ kind, spots: focus, scope: app.scope, avoid, name: app.user.displayName || '' });
    const tags = focus.length ? focus.map((s) => s.tag) : ['other'];
    let clean = null, lastErr = null;
    for (let attempt = 0; attempt < 2 && !clean; attempt++) {
      try { clean = cleanSet(await app.tutor.json(prompt, GEN_OPTS), { kind, tags }); } catch (e) { lastErr = e; if (e.code !== 'bad_reply') break; }
    }
    if (!clean) throw lastErr || new Error('no reply');
    const now = Date.now();
    const set = await app.store.save({ id: newSetId(), kind, title: clean.title, tags, items: clean.items, answers: {}, createdAt: now, week: app.scope.week, by: 'AI tutor' });
    app.sets.unshift(set);
    location.hash = 'set=' + set.id;
  } catch (e) {
    console.warn('[deutschkurs] practice', e);
    const msg = AI_ERRORS[e && e.code] || (e && e.code === 'permission-denied' ? 'Your account can’t save practice sets right now.' : 'Something went wrong. Check your connection and try again.');
    if (status) status.innerHTML = `<div class="msg bad">${esc(msg)}</div>`; else toast(msg, 6000);
    document.querySelectorAll('[data-make]').forEach((b) => { b.disabled = setsToday() >= DAILY_SETS; });
  } finally { app.busy = false; }
}

/* ---------------- one set ---------------- */

const TYPE_HINT = {
  choice: 'Choose the right answer.',
  gap: 'Fill the gap.',
  fix: 'This sentence has one mistake. Write it correctly.',
  translate: 'Write this in German.',
  write: 'Write 2–4 short sentences in German.',
};

function renderSet(set) {
  const done = isFinished(set);
  const names = [...new Set((set.items || []).map((it) => tagLabel(it.tag, TAGS)))];
  show(`
    <p style="margin:18px 0 0"><a href="#" data-back>&larr; My practice</a></p>
    <section class="pr-hero">
      <p class="eyebrow">${esc(KINDS[set.kind].title)} · ${esc(when(set.createdAt || set.updatedAt))}</p>
      <h1>${esc(set.title || KINDS[set.kind].title)}</h1>
      <p class="lede">Written by your AI tutor from your mistakes on: ${names.map(esc).join(', ')}. If a question looks wrong, mark it and it won’t count.</p>
    </section>
    <ol class="pr-items">${set.items.map((it, i) => itemCard(set, it, i)).join('')}</ol>
    <div data-result>${done ? resultCard(set) : ''}</div>`);
  const host = $('app');
  host.querySelector('[data-back]').onclick = (e) => { e.preventDefault(); location.hash = ''; };
  set.items.forEach((it) => wireItem(set, it));
  wireResult(set);
}

function itemCard(set, it, i) {
  const a = set.answers && set.answers[it.id];
  const locked = !!a;
  let input = '';
  if (it.type === 'choice') {
    input = `<div class="pr-opts" role="radiogroup">${it.options.map((o, k) => `<label class="pr-opt"><input type="radio" name="${it.id}" value="${k}" ${a && Number(a.given) === k ? 'checked' : ''} ${locked ? 'disabled' : ''}> <span class="de-plain">${esc(o)}</span></label>`).join('')}</div>`;
  } else if (it.type === 'write') {
    input = `<textarea rows="4" lang="de" spellcheck="false" autocomplete="off" ${locked ? 'disabled' : ''} aria-label="Your answer">${esc(a ? a.given : '')}</textarea>`;
  } else {
    const start = a ? a.given : it.type === 'fix' ? it.q : '';
    input = `<input type="text" lang="de" spellcheck="false" autocomplete="off" autocapitalize="off" value="${esc(start)}" ${locked ? 'disabled' : ''} aria-label="Your answer">`;
  }
  return `<li class="card pr-item" data-item="${it.id}">
    <div class="pr-item-h"><span class="pr-n">${i + 1}</span><span class="chip">${esc(tagLabel(it.tag, TAGS))}</span></div>
    <p class="small muted">${esc(TYPE_HINT[it.type])}</p>
    <p class="pr-q ${it.type === 'translate' || it.type === 'write' ? '' : 'de-plain'}">${esc(it.q)}</p>
    ${input}
    <div class="row pr-actions" ${locked ? 'hidden' : ''}><button class="btn primary" type="button" data-check>Check</button></div>
    <div data-fb>${a ? feedback(it, a) : ''}</div>
  </li>`;
}

function feedback(it, a) {
  if (a.flagged) return '<div class="fb mid"><p>Marked as a wrong question. It doesn’t count towards your score.</p></div>';
  if (a.pending) {
    return `<div class="fb mid"><p>The AI tutor couldn’t check this one. Compare with the model answer:</p><p><span class="lbl">Model</span> <span class="de">${esc(it.model || (it.accept || [])[0] || '')}</span></p>
      <div class="row"><button class="btn" type="button" data-self="1">Mine was right</button><button class="btn" type="button" data-self="0">Mine was wrong</button></div></div>`;
  }
  const cls = a.ok ? 'good' : a.verdict === 'almost' ? 'mid' : 'bad';
  const head = a.ok ? 'Correct' : a.verdict === 'almost' ? 'Almost' : 'Not yet';
  const right = it.type === 'choice' ? it.options[it.answer] : a.corrected || (it.accept || [])[0] || '';
  const model = it.type === 'write' ? it.model : '';
  return `<div class="fb ${cls}">
    <div class="fb-h"><b>${head}${a.score != null && it.type === 'write' ? ` · ${a.score}/10` : ''}</b><span class="small muted">checked by ${esc(a.by === 'AI tutor' ? 'AI tutor' : a.by === 'self' ? 'you' : 'answer key')}</span></div>
    ${a.feedback ? `<p>${esc(a.feedback)}</p>` : ''}
    ${!a.ok && right ? `<p><span class="lbl">${it.type === 'write' ? 'Better' : 'Correct'}</span> <span class="de">${esc(right)}</span></p>` : ''}
    ${model && !a.ok ? `<p><span class="lbl">Model</span> <span class="de">${esc(model)}</span></p>` : ''}
    ${it.explain ? `<p class="small">${esc(it.explain)}</p>` : ''}
    ${a.by !== 'self' ? '<button class="btn link small" type="button" data-flag>This question looks wrong</button>' : ''}
  </div>`;
}

function readGiven(li, it) {
  if (it.type === 'choice') { const r = li.querySelector('input[type=radio]:checked'); return r ? Number(r.value) : null; }
  const el = li.querySelector('textarea, input[type=text]');
  return el ? el.value.trim() : '';
}

function wireItem(set, it) {
  const li = document.querySelector(`[data-item="${it.id}"]`);
  if (!li) return;
  const btn = li.querySelector('[data-check]');
  const field = li.querySelector('input[type=text]');
  if (field) field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && btn) { e.preventDefault(); btn.click(); } });
  if (btn) btn.onclick = () => check(set, it, li, btn);
  const flag = li.querySelector('[data-flag]');
  if (flag) flag.onclick = () => saveAnswer(set, it, { ...set.answers[it.id], flagged: true });
  li.querySelectorAll('[data-self]').forEach((b) => {
    b.onclick = () => { const ok = b.dataset.self === '1'; saveAnswer(set, it, { ...set.answers[it.id], pending: false, ok, score: ok ? 10 : 0, by: 'self', selfChecked: true }); };
  });
}

async function check(set, it, li, btn) {
  const given = readGiven(li, it);
  if (given === null || given === '' || (it.type === 'fix' && given === it.q)) { toast(it.type === 'choice' ? 'Choose an answer first.' : it.type === 'fix' ? 'Correct the sentence first.' : 'Write your answer first.'); return; }
  btn.disabled = true;
  const prev = btn.textContent;
  let a = checkLocally(it, given);
  if (!a) {
    btn.textContent = 'Checking…';
    try {
      a = readJudgement(await app.tutor.json(buildJudgePrompt(it, given, { scope: app.scope, tags: TAGS })), TAGS);
    } catch (e) {
      if (e && e.code === 'rate_limited') toast(AI_ERRORS.rate_limited);
      a = null;
    }
    // No AI mark: open sentences that don't match a listed answer are compared by the learner.
    if (!a) a = { pending: true, ok: null, score: null, by: 'self' };
  }
  btn.textContent = prev;
  await saveAnswer(set, it, { ...a, given, at: Date.now() });
}

async function saveAnswer(set, it, answer) {
  const wasDone = isFinished(set);
  set.answers = { ...(set.answers || {}), [it.id]: answer };
  if (!wasDone && isFinished(set)) { set.finishedAt = Date.now(); set.score = setScore(set); if (set.firstScore == null) set.firstScore = set.score; }
  else if (isFinished(set)) set.score = setScore(set);
  const li = document.querySelector(`[data-item="${it.id}"]`);
  if (li) {
    const idx = set.items.indexOf(it);
    const tmp = document.createElement('div');
    tmp.innerHTML = itemCard(set, it, idx);
    li.replaceWith(tmp.firstElementChild);
    wireItem(set, it);
  }
  const res = document.querySelector('[data-result]');
  if (res) { res.innerHTML = isFinished(set) ? resultCard(set) : ''; wireResult(set); }
  try {
    const saved = await app.store.save(set);
    set.updatedAt = saved.updatedAt;
  } catch (e) { toast('Couldn’t save this answer: ' + (e.code || e.message)); }
}

function resultCard(set) {
  const sc = setScore(set);
  const byTag = {};
  set.items.forEach((it) => {
    const a = set.answers[it.id]; if (!a || a.flagged || a.score == null) return;
    const t = byTag[it.tag] || (byTag[it.tag] = { got: 0, max: 0 }); t.got += a.score; t.max += 10;
  });
  const rows = Object.entries(byTag).map(([tag, v]) => [tagLabel(tag, TAGS), Math.round(v.got / v.max * 100)]).sort((a, b) => a[1] - b[1]);
  const weakest = rows.find((r) => r[1] < 80);
  return `<section class="card pr-result" aria-labelledby="resH">
    <h2 id="resH">Result: ${sc == null ? '—' : sc}<small> / 100</small></h2>
    ${set.firstScore != null && set.firstScore !== sc ? `<p class="small muted">First try: ${set.firstScore} / 100</p>` : ''}
    <div class="scores">${rows.map(([l, v]) => `<div class="srow"><span class="lbl" title="${esc(l)}">${esc(l)}</span><span class="bar"><span class="${scoreCls(v)}" style="width:${v}%"></span></span><span class="val">${v}</span></div>`).join('')}</div>
    <p style="margin-top:12px">${weakest ? `Still shaky: <b>${esc(weakest[0])}</b>. A quick drill on it is a good next step.` : 'Well done. Your weak spots from this set are getting secure.'}</p>
    <div class="row"><button class="btn primary" type="button" data-again>${set.kind === 'homework' ? 'Make new homework' : `Make a new ${esc(KINDS[set.kind].title.toLowerCase())}`}</button><button class="btn" type="button" data-redo>Redo this set</button><a class="btn" href="/course">Back to the course</a></div>
  </section>`;
}

function wireResult(set) {
  const again = document.querySelector('[data-again]');
  if (again) {
    again.onclick = async () => {
      again.disabled = true; again.textContent = 'Your AI tutor is writing…';
      await makeSet(set.kind, set.kind === 'drill' ? set.tags[0] : undefined);
      again.disabled = false; again.textContent = set.kind === 'homework' ? 'Make new homework' : `Make a new ${KINDS[set.kind].title.toLowerCase()}`;
    };
  }
  const redo = document.querySelector('[data-redo]');
  if (redo) {
    redo.onclick = async () => {
      set.past = [...(set.past || []), set.answers].slice(-5); set.answers = {}; set.finishedAt = null; set.score = null;
      try { await app.store.save(set); } catch { /* the next answer saves again */ }
      renderSet(set); window.scrollTo(0, 0);
    };
  }
}

main();
