// Security-rules tests. Run with: npm run test:rules  (starts the Firestore emulator, needs Java).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';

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
  await assertFails(setDoc(doc(db, 'users/alice'), { lessons: 'not a list' }));
});

test('unknown top-level collections are denied', async () => {
  await assertFails(setDoc(doc(as('alice'), 'public/notes'), { a: 1 }));
  await assertFails(getDoc(doc(as('alice'), 'public/notes')));
});
