// Cloud Firestore, used by the dashboard and the course (not by the sign-in page, which stays
// small because it doesn't import this module).
import { initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { app, useEmulators, emulatorHost } from './config.js';

export let db = null;

if (app) {
  // Offline cache: progress keeps working on a train and syncs when you're back online.
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  if (useEmulators) connectFirestoreEmulator(db, emulatorHost, 8080);
}
