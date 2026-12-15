// Security-rules tests. Run with: npm run test:rules  (starts the Firestore emulator, needs Java).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, deleteField, collection, getDocs, serverTimestamp } from 'firebase/firestore';

let env;
const shard = (json = '{}') => ({ json, updatedAt: Date.now() });

before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  env = await initializeTestEnvironment({
    projectId: 'demo-deutschkurs',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host, port: Number(port) },
  });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

test('owner can write and read their lesson and core state', async () => {
  const db = as('alice');
  await assertSucceeds(setDoc(doc(db, 'users/alice/lessons/A1-W1-L1'), shard('{"part":3}')));
  await assertSucceeds(setDoc(doc(db, 'users/alice/state/core'), { ...shard(), schema: 1 }));
  const snap = await assertSucceeds(getDoc(doc(db, 'users/alice/lessons/A1-W1-L1')));
  assert.equal(snap.data().json, '{"part":3}');
  await assertSucceeds(getDocs(collection(db, 'users/alice/lessons')));
  await assertSucceeds(deleteDoc(doc(db, 'users/alice/lessons/A1-W1-L1')));
});

test('owner can write a valid summary with a server timestamp', async () => {
  const db = as('alice');
  await assertSucceeds(setDoc(doc(db, 'users/alice'), {
    profile: { name: 'A', email: 'a@example.com', provider: 'password' }, current: null, stats: {}, lessons: [], activeDays: ['2026-12-14'],
    needsRefresh: false, updatedAt: Date.now(), lastActiveAt: serverTimestamp(), schema: 1,
  }));
  await assertSucceeds(getDoc(doc(db, 'users/alice')));
});

test('other users and signed-out visitors cannot read or write', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users/alice/lessons/A1-W1-L1'), shard());
    await setDoc(doc(ctx.firestore(), 'users/alice'), { stats: {} });
  });
  for (const db of [as('mallory'), anon()]) {
    await assertFails(getDoc(doc(db, 'users/alice/lessons/A1-W1-L1')));
    await assertFails(getDoc(doc(db, 'users/alice')));
    await assertFails(getDocs(collection(db, 'users/alice/lessons')));
    await assertFails(setDoc(doc(db, 'users/alice/lessons/A1-W1-L2'), shard()));
    await assertFails(deleteDoc(doc(db, 'users/alice')));
  }
});

test('nobody can list all users', async () => {
  await assertFails(getDocs(collection(as('alice'), 'users')));
});

test('bad shapes and oversized documents are rejected', async () => {
  const db = as('alice');
  await assertFails(setDoc(doc(db, 'users/alice/lessons/A1-W1-L1'), { json: '{}', updatedAt: Date.now(), admin: true }));
  await assertFails(setDoc(doc(db, 'users/alice/lessons/A1-W1-L1'), { json: { not: 'a string' }, updatedAt: Date.now() }));
  await assertFails(setDoc(doc(db, 'users/alice/lessons/A1-W1-L1'), { json: '{}', updatedAt: 'yesterday' }));
  await assertFails(setDoc(doc(db, 'users/alice/lessons/A1-W1-L1'), shard('x'.repeat(300001))));
  await assertFails(setDoc(doc(db, 'users/alice/lessons/bad id!'), shard()));
  await assertFails(setDoc(doc(db, 'users/alice/state/other'), shard()));
  await assertFails(setDoc(doc(db, 'users/alice'), { role: 'admin' }));
  await assertFails(setDoc(doc(db, 'users/alice'), { consent: { version: 1, acceptedAt: serverTimestamp(), extra: 1 } }));
  await assertFails(setDoc(doc(db, 'users/alice'), { lessons: 'not a list' }));
});

test('unknown top-level collections are denied', async () => {
  await assertFails(setDoc(doc(as('alice'), 'public/notes'), { a: 1 }));
  await assertFails(getDoc(doc(as('alice'), 'public/notes')));
});

// ---------- access control: approved / disabled belong to the course owner ----------
const admin = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));

test('a new account can create its document only with approved: false', async () => {
  const db = as('newbie');
  await assertFails(setDoc(doc(db, 'users/newbie'), { approved: true }));
  await assertFails(setDoc(doc(db, 'users/newbie'), { approved: false, disabled: false }));
  await assertFails(setDoc(doc(db, 'users/newbie'), { approved: 'yes' }));
  await assertSucceeds(setDoc(doc(db, 'users/newbie'), {
    approved: false, createdAt: serverTimestamp(), profile: { name: 'N', email: 'n@example.com', provider: 'password' },
    consent: { version: 1, acceptedAt: serverTimestamp() },
  }));
  const snap = await getDoc(doc(db, 'users/newbie'));
  assert.equal(snap.data().approved, false);
});

test('learners cannot approve, un-disable or delete themselves', async () => {
  await admin((db) => setDoc(doc(db, 'users/alice'), { approved: false, stats: {} }));
  const db = as('alice');
  await assertFails(setDoc(doc(db, 'users/alice'), { approved: true }, { merge: true }));
  await assertFails(updateDoc(doc(db, 'users/alice'), { approved: true }));
  await assertFails(updateDoc(doc(db, 'users/alice'), { approved: deleteField() }));
  await assertFails(setDoc(doc(db, 'users/alice'), { stats: {} })); // a full overwrite would drop approved
  await assertFails(setDoc(doc(db, 'users/alice'), { disabled: false }, { merge: true }));
  await assertFails(deleteDoc(doc(db, 'users/alice')));
  // The summary itself still saves.
  await assertSucceeds(setDoc(doc(db, 'users/alice'), { stats: { completed: 3 }, updatedAt: Date.now(), lastActiveAt: serverTimestamp() }, { merge: true }));

  await admin((a) => setDoc(doc(a, 'users/alice'), { approved: true, disabled: true, approvedNote: 'set in console' }, { merge: true }));
  await assertFails(updateDoc(doc(db, 'users/alice'), { disabled: deleteField() }));
  await assertFails(updateDoc(doc(db, 'users/alice'), { disabled: false }));
  await assertFails(updateDoc(doc(db, 'users/alice'), { approved: false }));
  await assertFails(updateDoc(doc(db, 'users/alice'), { approvedNote: 'changed' }));
  await assertSucceeds(setDoc(doc(db, 'users/alice'), { current: null, lessons: [], updatedAt: Date.now() }, { merge: true }));
});

test('an older document without approved may only gain approved: false', async () => {
  await admin((db) => setDoc(doc(db, 'users/owner'), { stats: { completed: 12 }, lessons: [] }));
  const db = as('owner');
  await assertFails(setDoc(doc(db, 'users/owner'), { approved: true }, { merge: true }));
  await assertSucceeds(setDoc(doc(db, 'users/owner'), { approved: false }, { merge: true }));
  await assertFails(setDoc(doc(db, 'users/owner'), { approved: true }, { merge: true }));
});

test('"delete all my progress" can clear the summary but keeps the access fields', async () => {
  await admin((db) => setDoc(doc(db, 'users/alice'), { approved: true, stats: { completed: 3 }, lessons: [], activeDays: ['2026-12-14'] }));
  const db = as('alice');
  await assertSucceeds(setDoc(doc(db, 'users/alice'), { stats: deleteField(), lessons: deleteField(), activeDays: deleteField() }, { merge: true }));
  const snap = await getDoc(doc(db, 'users/alice'));
  assert.deepEqual(snap.data(), { approved: true });
});

test('My practice: only approved accounts save sets; owners read and delete their own', async () => {
  const set = (kind = 'test') => ({ json: '{"items":[]}', kind, updatedAt: Date.now(), schema: 1 });
  const db = as('alice');
  // No user document, or approved: false → no new sets.
  await assertFails(setDoc(doc(db, 'users/alice/practice/abc-1'), set()));
  await admin((a) => setDoc(doc(a, 'users/alice'), { approved: false }));
  await assertFails(setDoc(doc(db, 'users/alice/practice/abc-1'), set()));
  // Approved: saves, reads, lists, updates.
  await admin((a) => setDoc(doc(a, 'users/alice'), { approved: true }));
  await assertSucceeds(setDoc(doc(db, 'users/alice/practice/abc-1'), set()));
  await assertSucceeds(setDoc(doc(db, 'users/alice/practice/abc-1'), set('test')));
  await assertSucceeds(getDocs(collection(db, 'users/alice/practice')));
  // Shape checks.
  await assertFails(setDoc(doc(db, 'users/alice/practice/abc-2'), set('exam')));
  await assertFails(setDoc(doc(db, 'users/alice/practice/abc-2'), { ...set(), extra: true }));
  await assertFails(setDoc(doc(db, 'users/alice/practice/abc-2'), { ...set(), json: 'x'.repeat(200001) }));
  await assertFails(setDoc(doc(db, 'users/alice/practice/ABC_2'), set()));
  // Nobody else can read or write them.
  await assertFails(getDoc(doc(as('bob'), 'users/alice/practice/abc-1')));
  await assertFails(setDoc(doc(as('bob'), 'users/alice/practice/abc-3'), set()));
  await assertFails(getDoc(doc(anon(), 'users/alice/practice/abc-1')));
  // Access turned off: no new sets, but the learner can still read and delete theirs.
  await admin((a) => setDoc(doc(a, 'users/alice'), { approved: true, disabled: true }));
  await assertFails(setDoc(doc(db, 'users/alice/practice/abc-4'), set('drill')));
  await assertSucceeds(getDoc(doc(db, 'users/alice/practice/abc-1')));
  await assertSucceeds(deleteDoc(doc(db, 'users/alice/practice/abc-1')));
});
