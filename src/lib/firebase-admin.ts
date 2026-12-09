import {
  initializeApp,
  getApps,
  cert,
  type App,
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getEnv, isFirebaseAdminConfigured } from "./env";

/**
 * Firebase ADMIN SDK (server only). Lazy: returns null when the Admin
 * service-account env is incomplete (demo mode). The private key may be
 * stored with literal `\n` escapes — they are converted to real newlines.
 */

let cachedApp: App | null | undefined;

export function getAdminApp(): App | null {
  if (cachedApp !== undefined) return cachedApp;
  const env = getEnv();
  if (!isFirebaseAdminConfigured(env)) {
    cachedApp = null;
    return null;
  }
  try {
    const existing = getApps();
    cachedApp =
      existing.length > 0
        ? existing[0]!
        : initializeApp({
            credential: cert({
              projectId: env.FIREBASE_PROJECT_ID,
              clientEmail: env.FIREBASE_CLIENT_EMAIL,
              privateKey: (env.FIREBASE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n"),
            }),
          });
    return cachedApp;
  } catch {
    cachedApp = null;
    return null;
  }
}

export function getAdminDb(): Firestore | null {
  const app = getAdminApp();
  if (!app) return null;
  try {
    return getFirestore(app);
  } catch {
    return null;
  }
}

export interface VerifiedUser {
  uid: string;
  email: string | undefined;
  name?: string;
  photoURL?: string;
}

/**
 * Verify a Firebase ID token. Returns the decoded identity, or null when
 * the token is missing, invalid, expired, or Admin is not configured.
 */
export async function verifyIdToken(
  token: string | null | undefined,
): Promise<VerifiedUser | null> {
  if (!token) return null;
  const app = getAdminApp();
  if (!app) return null;
  try {
    const decoded = await getAuth(app).verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded.name === "string" ? decoded.name : undefined,
      photoURL:
        typeof decoded.picture === "string" ? decoded.picture : undefined,
    };
  } catch {
    return null;
  }
}
