import { randomBytes, randomUUID, createHash, timingSafeEqual as nodeTimingSafeEqual } from "node:crypto";

/** Random UUID v4 (asset / project / record ids). */
export function generateId(): string {
  return randomUUID();
}

/** 32 random bytes as 64 lowercase hex chars (asset delete token). */
export function generateDeleteToken(): string {
  return randomBytes(32).toString("hex");
}

/** sha256 hex digest of a string (UTF-8). */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export interface GeneratedApiKey {
  /** Full secret key — shown ONCE at creation, never stored. */
  key: string;
  /** First 12 chars, e.g. "fcdn_live_ab12cd34" — safe to display. */
  prefix: string;
  /** sha256 hex of the full key — the only thing stored in Firestore. */
  keyHash: string;
}

/**
 * Generate an API key: `fcdn_live_` + 32 hex chars.
 * The secret part is 16 random bytes; the prefix is the first 12 chars
 * of the full key (including the `fcdn_live_` marker).
 */
export function generateApiKey(): GeneratedApiKey {
  const secret = randomBytes(16).toString("hex"); // 32 hex chars
  const key = `fcdn_live_${secret}`;
  return {
    key,
    prefix: key.slice(0, 12),
    keyHash: sha256Hex(key),
  };
}

/**
 * Constant-time string comparison (prevents timing attacks on hashes).
 * Returns false when lengths differ instead of throwing.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return nodeTimingSafeEqual(bufA, bufB);
}

/** Slugs that may never be used as a project slug (route collisions). */
export const RESERVED_SLUGS = [
  "public",
  "api",
  "admin",
  "dashboard",
  "cdn",
  "auth",
  "login",
  "settings",
] as const;

export function isReservedSlug(slug: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(slug.toLowerCase());
}

/**
 * Turn a display name into a URL-safe slug: lowercase, spaces/underscores
 * to hyphens, strip anything not [a-z0-9-], collapse repeats, trim hyphens.
 * Returns "" when nothing usable remains (caller must validate length).
 */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}
