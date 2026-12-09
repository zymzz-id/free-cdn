import { z } from "zod";

/**
 * Environment validation. Every variable is optional: the app must boot
 * and run in DEMO MODE when Firebase and/or R2 are not configured.
 * `getEnv()` never throws; missing values come back as `undefined`/"".
 */

const envSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().email().optional().or(z.literal("")),
  FIREBASE_PRIVATE_KEY: z.string().optional(),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  R2_PUBLIC_URL: z.string().url().optional().or(z.literal("")),
  UPSTASH_REDIS_REST_URL: z.string().url().optional().or(z.literal("")),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

/** Parse (and cache) process.env. Never throws — invalid values are dropped. */
export function getEnv(): Env {
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse(process.env);
  cachedEnv = parsed.success ? parsed.data : {};
  return cachedEnv;
}

/** True when the Firebase *client* config is complete. */
export function isFirebaseClientConfigured(env: Env = getEnv()): boolean {
  return Boolean(
    env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
      env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET &&
      env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID &&
      env.NEXT_PUBLIC_FIREBASE_APP_ID,
  );
}

/** True when the Firebase *Admin* (server) config is complete. */
export function isFirebaseAdminConfigured(env: Env = getEnv()): boolean {
  return Boolean(
    env.FIREBASE_PROJECT_ID &&
      env.FIREBASE_CLIENT_EMAIL &&
      env.FIREBASE_PRIVATE_KEY,
  );
}

/** True when the Cloudflare R2 config is complete. */
export function isR2Configured(env: Env = getEnv()): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID &&
      env.R2_ACCESS_KEY_ID &&
      env.R2_SECRET_ACCESS_KEY &&
      env.R2_BUCKET &&
      env.R2_PUBLIC_URL,
  );
}

/**
 * Demo mode is on when Firebase (client) OR R2 is not fully configured.
 * In demo mode the app uses the in-memory MockStore and rejects real
 * uploads with a clear 503 instead of failing obscurely.
 */
export function isDemoMode(env: Env = getEnv()): boolean {
  return !isFirebaseClientConfigured(env) || !isR2Configured(env);
}

/** Human-readable list of what is missing; empty array when fully live. */
export function demoModeReason(env: Env = getEnv()): string[] {
  const reasons: string[] = [];
  if (!isFirebaseClientConfigured(env)) {
    reasons.push(
      "Firebase client config incomplete (NEXT_PUBLIC_FIREBASE_API_KEY, NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, NEXT_PUBLIC_FIREBASE_PROJECT_ID, NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET, NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID, NEXT_PUBLIC_FIREBASE_APP_ID)",
    );
  }
  if (!isFirebaseAdminConfigured(env)) {
    reasons.push(
      "Firebase Admin config incomplete (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) — server persistence disabled, using in-memory store",
    );
  }
  if (!isR2Configured(env)) {
    reasons.push(
      "Cloudflare R2 config incomplete (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL) — uploads disabled",
    );
  }
  return reasons;
}
