import type { Firestore } from "firebase-admin/firestore";
import { getAdminDb } from "./firebase-admin";
import { generateId } from "./crypto";
import {
  PROJECT_SLUG_PATTERN,
  type ApiKeyDoc,
  type AssetDoc,
  type CreateApiKeyInput,
  type CreateAssetInput,
  type CreateProjectInput,
  type ProjectDoc,
  type UpdateAssetPatch,
  type UpdateProjectPatch,
  type UsageMetricDoc,
} from "@/types/firestore";

/**
 * Data layer contract (worker API contract).
 *
 * `getStore()` returns a FirestoreStore when Firebase Admin is configured,
 * otherwise an in-memory MockStore (demo mode). Both implement exactly the
 * same interface, so API routes and tests never branch on the backend.
 *
 * All timestamps in returned DTOs are ISO strings. FirestoreStore converts
 * Firestore Timestamps on read and writes ISO strings (stored as strings
 * for simplicity and consistent ordering); the one exception is `createdAt`
 * on writes, which uses `new Date().toISOString()`.
 */

export interface DataStore {
  // Projects
  listProjects(userId: string): Promise<ProjectDoc[]>;
  createProject(userId: string, input: CreateProjectInput): Promise<ProjectDoc>;
  getProjectById(id: string): Promise<ProjectDoc | null>;
  getProjectBySlug(userId: string, slug: string): Promise<ProjectDoc | null>;
  updateProject(id: string, patch: UpdateProjectPatch): Promise<ProjectDoc | null>;
  deleteProject(id: string): Promise<boolean>;
  // Assets
  listAssets(projectId: string | null, folderPath?: string): Promise<AssetDoc[]>;
  createAsset(asset: CreateAssetInput): Promise<AssetDoc>;
  getAsset(id: string): Promise<AssetDoc | null>;
  getAssetByDeleteToken(token: string): Promise<AssetDoc | null>;
  updateAsset(id: string, patch: UpdateAssetPatch): Promise<AssetDoc | null>;
  deleteAsset(id: string): Promise<boolean>;
  // API keys
  listApiKeys(projectId: string): Promise<ApiKeyDoc[]>;
  createApiKeyRecord(rec: CreateApiKeyInput): Promise<ApiKeyDoc>;
  deleteApiKey(id: string): Promise<boolean>;
  findApiKeyByHash(hash: string): Promise<ApiKeyDoc | null>;
  // Usage
  recordUsage(projectId: string | null, bytes: number, hit: boolean): Promise<void>;
  getMetrics(projectId: string, days: number): Promise<UsageMetricDoc[]>;
}

export function todayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

function assertValidSlug(slug: string): void {
  if (
    slug.length < 3 ||
    slug.length > 40 ||
    !PROJECT_SLUG_PATTERN.test(slug)
  ) {
    throw new Error(
      "Invalid project slug: 3-40 chars, lowercase letters, digits and hyphens only",
    );
  }
}

/* ------------------------------------------------------------------ */
/* MockStore — in-memory, complete and correct (demo mode + tests)     */
/* ------------------------------------------------------------------ */

export class MockStore implements DataStore {
  private projects = new Map<string, ProjectDoc>();
  private assets = new Map<string, AssetDoc>();
  private apiKeys = new Map<string, ApiKeyDoc>();
  private metrics = new Map<string, UsageMetricDoc>();

  async listProjects(userId: string): Promise<ProjectDoc[]> {
    return [...this.projects.values()]
      .filter((p) => p.userId === userId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async createProject(
    userId: string,
    input: CreateProjectInput,
  ): Promise<ProjectDoc> {
    assertValidSlug(input.slug);
    const existing = await this.getProjectBySlug(userId, input.slug);
    if (existing) {
      throw new Error(`Project slug already exists: ${input.slug}`);
    }
    const now = new Date().toISOString();
    const project: ProjectDoc = {
      id: generateId(),
      userId,
      name: input.name,
      slug: input.slug,
      allowedOrigins: input.allowedOrigins ?? [],
      cacheVersion: 1,
      totalAssets: 0,
      totalStorageBytes: 0,
      createdAt: now,
    };
    this.projects.set(project.id, project);
    return { ...project };
  }

  async getProjectById(id: string): Promise<ProjectDoc | null> {
    const p = this.projects.get(id);
    return p ? { ...p } : null;
  }

  async getProjectBySlug(
    userId: string,
    slug: string,
  ): Promise<ProjectDoc | null> {
    for (const p of this.projects.values()) {
      if (p.userId === userId && p.slug === slug) return { ...p };
    }
    return null;
  }

  async updateProject(
    id: string,
    patch: UpdateProjectPatch,
  ): Promise<ProjectDoc | null> {
    const p = this.projects.get(id);
    if (!p) return null;
    const updated: ProjectDoc = { ...p, ...patch };
    this.projects.set(id, updated);
    return { ...updated };
  }

  async deleteProject(id: string): Promise<boolean> {
    const existed = this.projects.delete(id);
    // Cascade: assets + api keys of this project.
    for (const [assetId, asset] of this.assets) {
      if (asset.projectId === id) this.assets.delete(assetId);
    }
    for (const [keyId, key] of this.apiKeys) {
      if (key.projectId === id) this.apiKeys.delete(keyId);
    }
    return existed;
  }

  async listAssets(
    projectId: string | null,
    folderPath?: string,
  ): Promise<AssetDoc[]> {
    return [...this.assets.values()]
      .filter(
        (a) =>
          a.projectId === projectId &&
          (folderPath === undefined || a.folderPath === folderPath),
      )
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async createAsset(asset: CreateAssetInput): Promise<AssetDoc> {
    const now = new Date().toISOString();
    const doc: AssetDoc = {
      id: generateId(),
      filename: asset.filename,
      originalName: asset.originalName,
      mimeType: asset.mimeType,
      size: asset.size,
      storageKey: asset.storageKey,
      cdnUrl: asset.cdnUrl,
      deleteToken: asset.deleteToken,
      folderPath: asset.folderPath ?? "/",
      projectId: asset.projectId ?? null,
      userId: asset.userId ?? null,
      createdAt: now,
    };
    this.assets.set(doc.id, doc);
    if (doc.projectId) {
      const project = this.projects.get(doc.projectId);
      if (project) {
        project.totalAssets += 1;
        project.totalStorageBytes += doc.size;
      }
    }
    return { ...doc };
  }

  async getAsset(id: string): Promise<AssetDoc | null> {
    const a = this.assets.get(id);
    return a ? { ...a } : null;
  }

  async getAssetByDeleteToken(token: string): Promise<AssetDoc | null> {
    for (const a of this.assets.values()) {
      if (a.deleteToken === token) return { ...a };
    }
    return null;
  }

  async updateAsset(
    id: string,
    patch: UpdateAssetPatch,
  ): Promise<AssetDoc | null> {
    const a = this.assets.get(id);
    if (!a) return null;
    const updated: AssetDoc = { ...a, ...patch };
    this.assets.set(id, updated);
    return { ...updated };
  }

  async deleteAsset(id: string): Promise<boolean> {
    const a = this.assets.get(id);
    if (!a) return false;
    this.assets.delete(id);
    if (a.projectId) {
      const project = this.projects.get(a.projectId);
      if (project) {
        project.totalAssets = Math.max(0, project.totalAssets - 1);
        project.totalStorageBytes = Math.max(
          0,
          project.totalStorageBytes - a.size,
        );
      }
    }
    return true;
  }

  async listApiKeys(projectId: string): Promise<ApiKeyDoc[]> {
    return [...this.apiKeys.values()]
      .filter((k) => k.projectId === projectId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async createApiKeyRecord(rec: CreateApiKeyInput): Promise<ApiKeyDoc> {
    const now = new Date().toISOString();
    const doc: ApiKeyDoc = {
      id: generateId(),
      name: rec.name,
      keyHash: rec.keyHash,
      prefix: rec.prefix,
      lastUsedAt: null,
      projectId: rec.projectId,
      userId: rec.userId,
      createdAt: now,
    };
    this.apiKeys.set(doc.id, doc);
    return { ...doc };
  }

  async deleteApiKey(id: string): Promise<boolean> {
    return this.apiKeys.delete(id);
  }

  async findApiKeyByHash(hash: string): Promise<ApiKeyDoc | null> {
    for (const k of this.apiKeys.values()) {
      if (k.keyHash === hash) return { ...k };
    }
    return null;
  }

  async recordUsage(
    projectId: string | null,
    bytes: number,
    hit: boolean,
  ): Promise<void> {
    const date = todayKey();
    const id = `${projectId ?? "public"}:${date}`;
    const existing = this.metrics.get(id);
    if (existing) {
      existing.bandwidthBytes += bytes;
      existing.requestCount += 1;
      if (hit) existing.cacheHits += 1;
    } else {
      this.metrics.set(id, {
        id,
        projectId,
        date,
        bandwidthBytes: bytes,
        requestCount: 1,
        cacheHits: hit ? 1 : 0,
      });
    }
  }

  async getMetrics(projectId: string, days: number): Promise<UsageMetricDoc[]> {
    const cutoff = new Date();
    cutoff.setUTCDate(cutoff.getUTCDate() - Math.max(0, days - 1));
    const cutoffKey = todayKey(cutoff);
    return [...this.metrics.values()]
      .filter((m) => m.projectId === projectId && m.date >= cutoffKey)
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .map((m) => ({ ...m }));
  }
}

/* ------------------------------------------------------------------ */
/* FirestoreStore — live backend via Firebase Admin SDK                */
/* ------------------------------------------------------------------ */

type FirestoreDoc = Record<string, unknown>;

function toIso(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate: unknown }).toDate === "function"
  ) {
    return ((value as { toDate(): Date }).toDate()).toISOString();
  }
  return new Date().toISOString();
}

function docToProject(id: string, data: FirestoreDoc): ProjectDoc {
  return {
    id,
    userId: String(data.userId ?? ""),
    name: String(data.name ?? ""),
    slug: String(data.slug ?? ""),
    allowedOrigins: Array.isArray(data.allowedOrigins)
      ? (data.allowedOrigins as unknown[]).map(String)
      : [],
    cacheVersion: Number(data.cacheVersion ?? 1),
    totalAssets: Number(data.totalAssets ?? 0),
    totalStorageBytes: Number(data.totalStorageBytes ?? 0),
    createdAt: toIso(data.createdAt),
  };
}

function docToAsset(id: string, data: FirestoreDoc): AssetDoc {
  return {
    id,
    filename: String(data.filename ?? ""),
    originalName: String(data.originalName ?? ""),
    mimeType: String(data.mimeType ?? ""),
    size: Number(data.size ?? 0),
    storageKey: String(data.storageKey ?? ""),
    cdnUrl: String(data.cdnUrl ?? ""),
    deleteToken: String(data.deleteToken ?? ""),
    folderPath: String(data.folderPath ?? "/"),
    projectId:
      data.projectId === null || data.projectId === undefined
        ? null
        : String(data.projectId),
    userId:
      data.userId === null || data.userId === undefined
        ? null
        : String(data.userId),
    createdAt: toIso(data.createdAt),
  };
}

function docToApiKey(id: string, data: FirestoreDoc): ApiKeyDoc {
  return {
    id,
    name: String(data.name ?? ""),
    keyHash: String(data.keyHash ?? ""),
    prefix: String(data.prefix ?? ""),
    lastUsedAt:
      data.lastUsedAt === null || data.lastUsedAt === undefined
        ? null
        : toIso(data.lastUsedAt),
    projectId: String(data.projectId ?? ""),
    userId: String(data.userId ?? ""),
    createdAt: toIso(data.createdAt),
  };
}

function docToMetric(id: string, data: FirestoreDoc): UsageMetricDoc {
  return {
    id,
    projectId:
      data.projectId === null || data.projectId === undefined
        ? null
        : String(data.projectId),
    date: String(data.date ?? ""),
    bandwidthBytes: Number(data.bandwidthBytes ?? 0),
    requestCount: Number(data.requestCount ?? 0),
    cacheHits: Number(data.cacheHits ?? 0),
  };
}

export class FirestoreStore implements DataStore {
  constructor(private readonly db: Firestore) {}

  async listProjects(userId: string): Promise<ProjectDoc[]> {
    const snap = await this.db
      .collection("projects")
      .where("userId", "==", userId)
      .orderBy("createdAt", "desc")
      .get();
    return snap.docs.map((d) => docToProject(d.id, d.data()));
  }

  async createProject(
    userId: string,
    input: CreateProjectInput,
  ): Promise<ProjectDoc> {
    assertValidSlug(input.slug);
    const existing = await this.getProjectBySlug(userId, input.slug);
    if (existing) {
      throw new Error(`Project slug already exists: ${input.slug}`);
    }
    const now = new Date().toISOString();
    const ref = this.db.collection("projects").doc();
    const doc: ProjectDoc = {
      id: ref.id,
      userId,
      name: input.name,
      slug: input.slug,
      allowedOrigins: input.allowedOrigins ?? [],
      cacheVersion: 1,
      totalAssets: 0,
      totalStorageBytes: 0,
      createdAt: now,
    };
    await ref.set(doc);
    return doc;
  }

  async getProjectById(id: string): Promise<ProjectDoc | null> {
    const snap = await this.db.collection("projects").doc(id).get();
    if (!snap.exists) return null;
    return docToProject(snap.id, snap.data() as FirestoreDoc);
  }

  async getProjectBySlug(
    userId: string,
    slug: string,
  ): Promise<ProjectDoc | null> {
    const snap = await this.db
      .collection("projects")
      .where("userId", "==", userId)
      .where("slug", "==", slug)
      .limit(1)
      .get();
    const doc = snap.docs[0];
    if (!doc) return null;
    return docToProject(doc.id, doc.data());
  }

  async updateProject(
    id: string,
    patch: UpdateProjectPatch,
  ): Promise<ProjectDoc | null> {
    const ref = this.db.collection("projects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as FirestoreDoc);
    const updated = await ref.get();
    return docToProject(updated.id, updated.data() as FirestoreDoc);
  }

  async deleteProject(id: string): Promise<boolean> {
    const ref = this.db.collection("projects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return false;
    // Best-effort cascade: delete assets + keys of this project.
    const assets = await this.db
      .collection("assets")
      .where("projectId", "==", id)
      .get();
    const keys = await this.db
      .collection("apiKeys")
      .where("projectId", "==", id)
      .get();
    const batch = this.db.batch();
    for (const d of assets.docs) batch.delete(d.ref);
    for (const d of keys.docs) batch.delete(d.ref);
    batch.delete(ref);
    await batch.commit();
    return true;
  }

  async listAssets(
    projectId: string | null,
    folderPath?: string,
  ): Promise<AssetDoc[]> {
    let query = this.db
      .collection("assets")
      .where("projectId", "==", projectId)
      .orderBy("createdAt", "desc");
    if (folderPath !== undefined) {
      query = query.where("folderPath", "==", folderPath);
    }
    const snap = await query.get();
    return snap.docs.map((d) => docToAsset(d.id, d.data()));
  }

  async createAsset(asset: CreateAssetInput): Promise<AssetDoc> {
    const ref = this.db.collection("assets").doc();
    const now = new Date().toISOString();
    const doc: AssetDoc = {
      id: ref.id,
      filename: asset.filename,
      originalName: asset.originalName,
      mimeType: asset.mimeType,
      size: asset.size,
      storageKey: asset.storageKey,
      cdnUrl: asset.cdnUrl,
      deleteToken: asset.deleteToken,
      folderPath: asset.folderPath ?? "/",
      projectId: asset.projectId ?? null,
      userId: asset.userId ?? null,
      createdAt: now,
    };
    await ref.set(doc);
    if (doc.projectId) {
      const projectRef = this.db.collection("projects").doc(doc.projectId);
      await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(projectRef);
        if (!snap.exists) return;
        const data = snap.data() as FirestoreDoc;
        tx.update(projectRef, {
          totalAssets: Number(data.totalAssets ?? 0) + 1,
          totalStorageBytes: Number(data.totalStorageBytes ?? 0) + doc.size,
        });
      });
    }
    return doc;
  }

  async getAsset(id: string): Promise<AssetDoc | null> {
    const snap = await this.db.collection("assets").doc(id).get();
    if (!snap.exists) return null;
    return docToAsset(snap.id, snap.data() as FirestoreDoc);
  }

  async getAssetByDeleteToken(token: string): Promise<AssetDoc | null> {
    const snap = await this.db
      .collection("assets")
      .where("deleteToken", "==", token)
      .limit(1)
      .get();
    const doc = snap.docs[0];
    if (!doc) return null;
    return docToAsset(doc.id, doc.data());
  }

  async updateAsset(
    id: string,
    patch: UpdateAssetPatch,
  ): Promise<AssetDoc | null> {
    const ref = this.db.collection("assets").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as FirestoreDoc);
    const updated = await ref.get();
    return docToAsset(updated.id, updated.data() as FirestoreDoc);
  }

  async deleteAsset(id: string): Promise<boolean> {
    const ref = this.db.collection("assets").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return false;
    const asset = docToAsset(snap.id, snap.data() as FirestoreDoc);
    await ref.delete();
    if (asset.projectId) {
      const projectRef = this.db.collection("projects").doc(asset.projectId);
      await this.db.runTransaction(async (tx) => {
        const psnap = await tx.get(projectRef);
        if (!psnap.exists) return;
        const data = psnap.data() as FirestoreDoc;
        tx.update(projectRef, {
          totalAssets: Math.max(0, Number(data.totalAssets ?? 0) - 1),
          totalStorageBytes: Math.max(
            0,
            Number(data.totalStorageBytes ?? 0) - asset.size,
          ),
        });
      });
    }
    return true;
  }

  async listApiKeys(projectId: string): Promise<ApiKeyDoc[]> {
    const snap = await this.db
      .collection("apiKeys")
      .where("projectId", "==", projectId)
      .orderBy("createdAt", "desc")
      .get();
    return snap.docs.map((d) => docToApiKey(d.id, d.data()));
  }

  async createApiKeyRecord(rec: CreateApiKeyInput): Promise<ApiKeyDoc> {
    const ref = this.db.collection("apiKeys").doc();
    const doc: ApiKeyDoc = {
      id: ref.id,
      name: rec.name,
      keyHash: rec.keyHash,
      prefix: rec.prefix,
      lastUsedAt: null,
      projectId: rec.projectId,
      userId: rec.userId,
      createdAt: new Date().toISOString(),
    };
    await ref.set(doc);
    return doc;
  }

  async deleteApiKey(id: string): Promise<boolean> {
    const ref = this.db.collection("apiKeys").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return false;
    await ref.delete();
    return true;
  }

  async findApiKeyByHash(hash: string): Promise<ApiKeyDoc | null> {
    const snap = await this.db
      .collection("apiKeys")
      .where("keyHash", "==", hash)
      .limit(1)
      .get();
    const doc = snap.docs[0];
    if (!doc) return null;
    return docToApiKey(doc.id, doc.data());
  }

  async recordUsage(
    projectId: string | null,
    bytes: number,
    hit: boolean,
  ): Promise<void> {
    const date = todayKey();
    const id = `${projectId ?? "public"}:${date}`;
    const ref = this.db.collection("usageMetrics").doc(id);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) {
        const data = snap.data() as FirestoreDoc;
        tx.update(ref, {
          bandwidthBytes: Number(data.bandwidthBytes ?? 0) + bytes,
          requestCount: Number(data.requestCount ?? 0) + 1,
          cacheHits: Number(data.cacheHits ?? 0) + (hit ? 1 : 0),
        });
      } else {
        tx.set(ref, {
          id,
          projectId,
          date,
          bandwidthBytes: bytes,
          requestCount: 1,
          cacheHits: hit ? 1 : 0,
        });
      }
    });
  }

  async getMetrics(projectId: string, days: number): Promise<UsageMetricDoc[]> {
    const cutoff = new Date();
    cutoff.setUTCDate(cutoff.getUTCDate() - Math.max(0, days - 1));
    const snap = await this.db
      .collection("usageMetrics")
      .where("projectId", "==", projectId)
      .where("date", ">=", todayKey(cutoff))
      .orderBy("date", "desc")
      .get();
    return snap.docs.map((d) => docToMetric(d.id, d.data()));
  }
}

/* ------------------------------------------------------------------ */
/* Factory                                                             */
/* ------------------------------------------------------------------ */

let cachedStore: DataStore | null = null;

/**
 * Return the active store: FirestoreStore when Firebase Admin is
 * configured, otherwise a process-wide MockStore (demo mode).
 */
export async function getStore(): Promise<DataStore> {
  if (cachedStore) return cachedStore;
  const db = getAdminDb();
  if (db) {
    cachedStore = new FirestoreStore(db);
    return cachedStore;
  }
  cachedStore = new MockStore();
  return cachedStore;
}

/** Test helper: replace the cached store (tests only). */
export function __setStoreForTests(store: DataStore | null): void {
  cachedStore = store;
}
