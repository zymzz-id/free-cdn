import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getEnv, isFirebaseClientConfigured } from "./env";

/**
 * Firebase CLIENT SDK (browser). Lazy: returns null when the public
 * Firebase config is incomplete (demo mode). Importing this module on the
 * server never throws.
 */

let cachedApp: FirebaseApp | null | undefined;

export function getFirebaseApp(): FirebaseApp | null {
  if (cachedApp !== undefined) return cachedApp;
  const env = getEnv();
  if (!isFirebaseClientConfigured(env)) {
    cachedApp = null;
    return null;
  }
  try {
    const existing = getApps();
    cachedApp =
      existing.length > 0
        ? existing[0]!
        : initializeApp({
            apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
            authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
            projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
            storageBucket: env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
            messagingSenderId: env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
            appId: env.NEXT_PUBLIC_FIREBASE_APP_ID,
          });
    return cachedApp;
  } catch {
    cachedApp = null;
    return null;
  }
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  try {
    return getAuth(app);
  } catch {
    return null;
  }
}
