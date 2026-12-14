// Firebase initialisation. All values come from Vite env variables (see .env.example).
// These are public client identifiers, not secrets: access is enforced by Firestore rules
// and by the authorised-domains list in Firebase Authentication.
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';

const env = import.meta.env;
const useEmulators = env.VITE_USE_EMULATORS === 'true';

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const missing = Object.entries(config).filter(([, v]) => !v).map(([k]) => k);
// With emulators, any placeholder values work (the demo- project id never touches the cloud).
if (useEmulators) {
  config.apiKey ||= 'demo-key';
  config.authDomain ||= 'localhost';
  config.projectId ||= 'demo-deutschkurs';
  config.appId ||= 'demo-app';
}

export const firebaseReady = useEmulators || missing.length === 0;
export const missingConfig = useEmulators ? [] : missing;

export let app = null, auth = null, db = null;

if (firebaseReady) {
  app = initializeApp(config);
  auth = getAuth(app);
  // Offline cache: progress keeps working on a train and syncs when you're back online.
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  if (useEmulators) {
    connectAuthEmulator(auth, `http://${env.VITE_EMULATOR_HOST || '127.0.0.1'}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, env.VITE_EMULATOR_HOST || '127.0.0.1', 8080);
  }
}
