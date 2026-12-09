/**
 * Firestore document types (DTOs).
 *
 * `createdAt` is a `string` (ISO 8601) in DTOs used by the mock store, API
 * responses and tests. When a document is stored in real Firestore it is
 * written as a Firestore `Timestamp`; readers must normalise it with
 * `toIsoString()` (see src/lib/data.ts FirestoreStore) before returning it.
 */

/** A registered user (Firebase Auth UID is the document id). */
export interface UserDoc {
  userId: string;
  email: string;
  name?: string | null;
  photoURL?: string | null;
  /** e.g. "google.com" | "github.com" | "password" */
  provider?: string | null;
  createdAt: string;
}

/**
 * Project slug: 3–40 chars, lowercase letters, digits and hyphens only.
 * Enforced by PROJECT_SLUG_PATTERN and by validation in the API layer.
 */
export const PROJECT_SLUG_PATTERN = /^[a-z0-9-]+$/;

export interface ProjectDoc {
  id: string;
  userId: string;
  name: string;
  /** URL-safe identifier, 3–40 chars, ^[a-z0-9-]+$ */
  slug: string;
  /** Origins allowed to hotlink this project's assets ("*" = public). */
  allowedOrigins: string[];
  /** Bumped on purge / settings change; part of the asset ETag. */
  cacheVersion: number;
  totalAssets: number;
  totalStorageBytes: number;
  createdAt: string;
}

export interface CreateProjectInput {
  name: string;
  slug: string;
  allowedOrigins?: string[];
}

export type UpdateProjectPatch = Partial<
  Pick<ProjectDoc, "name" | "allowedOrigins" | "cacheVersion">
>;

/** A single uploaded file stored in R2, indexed in Firestore. */
export interface AssetDoc {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  /** Size in bytes. */
  size: number;
  /** R2 object key, e.g. "u/<uid>/<project-slug>/<uuid>-name.png". */
  storageKey: string;
  /** Full public CDN URL of this asset. */
  cdnUrl: string;
  /** Secret token that authorises deletion without auth (64 hex chars). */
  deleteToken: string;
  /** Folder inside the project, e.g. "/" or "/images/avatars". */
  folderPath: string;
  /** Null for public (unauthenticated / anonymous) uploads. */
  projectId: string | null;
  /** Null for public uploads. */
  userId: string | null;
  createdAt: string;
}

export interface CreateAssetInput {
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  storageKey: string;
  cdnUrl: string;
  deleteToken: string;
  folderPath?: string;
  projectId?: string | null;
  userId?: string | null;
}

export type UpdateAssetPatch = Partial<
  Pick<AssetDoc, "filename" | "folderPath" | "cdnUrl">
>;

/** An API key record. Only the sha256 hash is ever stored. */
export interface ApiKeyDoc {
  id: string;
  name: string;
  /** sha256 hex of the full key (`fcdn_live_...`). Never store the key. */
  keyHash: string;
  /** First 12 chars of the key, e.g. "fcdn_live_ab12" — shown in the UI. */
  prefix: string;
  lastUsedAt: string | null;
  projectId: string;
  userId: string;
  createdAt: string;
}

export interface CreateApiKeyInput {
  name: string;
  keyHash: string;
  prefix: string;
  projectId: string;
  userId: string;
}

/** Daily aggregated usage for one project (or null project = public). */
export interface UsageMetricDoc {
  id: string;
  projectId: string | null;
  /** UTC date, YYYY-MM-DD. */
  date: string;
  bandwidthBytes: number;
  requestCount: number;
  cacheHits: number;
}
