/**
 * Client-side API helper for Free & Open CDN.
 *
 * Satu-satunya file yang boleh dibuat Worker Frontend di `src/lib/`:
 * fetch wrapper + tipe response + demo store lokal. TIDAK ada kredensial
 * di sini; semua request terautentikasi memakai Bearer token Firebase
 * yang didapat dari AuthProvider (`getIdToken()`).
 *
 * MODE DEMO: bila token adalah `DEMO_TOKEN` (login "Masuk sebagai Demo")
 * atau endpoint publik dipanggil saat `/api/health` melaporkan demoMode,
 * operasi berjalan di localStorage (`fcdn_demo_db_v1`) supaya dashboard
 * tetap bisa dijelajahi. Semua data demo diberi label jelas di UI dan
 * TIDAK PERNAH diklaim sebagai data asli.
 */

import type {
  ApiKeyDoc,
  AssetDoc,
  ProjectDoc,
  UsageMetricDoc,
} from "@/types/firestore";
import { formatBytes } from "@/lib/formatters";

export { formatBytes };

/* ------------------------------------------------------------------ */
/* Tipe umum                                                          */
/* ------------------------------------------------------------------ */

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  /** String (kontrak awal) atau objek { code, message } (implementasi Worker B). */
  error?: string | { code: string; message: string };
  message?: string;
}

function errorMessageFromBody(
  json: ApiResponse<unknown> | null,
  status: number,
): string {
  if (json?.error) {
    if (typeof json.error === "string") return json.error;
    if (typeof json.error.message === "string") return json.error.message;
    if (typeof json.error.code === "string") return json.error.code;
  }
  if (json?.message) return json.message;
  return `Request gagal (HTTP ${status})`;
}

export interface HealthData {
  status: string;
  demoMode: boolean;
  firebase: boolean;
  storage: boolean;
  timestamp?: string;
}

export interface PresignData {
  uploadUrl: string;
  key: string;
  cdnUrl: string;
}

export interface ConfirmData {
  asset: AssetDoc;
  cdnUrl: string;
  /** Hanya dikembalikan upload publik; confirm project tidak menyertakannya. */
  deleteUrl?: string;
}

/** Project + data opsional yang mungkin disisipkan Worker B di detail. */
export type ProjectDetail = ProjectDoc & {
  assets?: AssetDoc[];
  metrics?: unknown;
};

export interface BandwidthPoint {
  date: string;
  bytes: number;
  requests?: number;
  cacheHits?: number;
}

export interface CachePoint {
  date: string;
  hits: number;
  misses: number;
}

export interface MetricsData {
  bandwidthDaily: BandwidthPoint[];
  cacheDaily: CachePoint[];
  totalBandwidthBytes: number;
  totalRequests: number;
  /** 0..1, atau null bila belum ada request sama sekali. */
  cacheHitRatio: number | null;
}

export interface CreateKeyResult {
  key: ApiKeyDoc;
  /** Secret lengkap — hanya tersedia sekali saat pembuatan. */
  rawKey: string;
}

export interface PurgeResult {
  purged: boolean;
  message?: string;
}

/** Satu entri riwayat upload publik di localStorage (`fcdn_history`). */
export interface PublicHistoryItem {
  cdnUrl: string;
  originalName: string;
  size: number;
  mimeType: string;
  deleteToken: string;
  createdAt: string;
}

export const HISTORY_KEY = "fcdn_history";

/** Token semu untuk user demo lokal — dikenali API client sebagai demo. */
export const DEMO_TOKEN = "demo-token";

export function isDemoToken(token: string | null | undefined): boolean {
  return token === DEMO_TOKEN;
}

/* ------------------------------------------------------------------ */
/* Helper kecil                                                       */
/* ------------------------------------------------------------------ */

/** Slugify versi client (AMAN untuk browser — tanpa node:crypto). */
export function slugifyClient(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const RESERVED_SLUGS = [
  "public",
  "api",
  "admin",
  "dashboard",
  "cdn",
  "auth",
  "login",
  "settings",
  "www",
  "app",
  "static",
  "assets",
] as const;

/** Kembalikan pesan error, atau null bila slug valid. */
export function validateSlug(slug: string): string | null {
  if (slug.length < 3 || slug.length > 40) {
    return "Slug harus 3–40 karakter.";
  }
  if (!/^[a-z0-9-]+$/.test(slug)) {
    return "Slug hanya boleh huruf kecil, angka, dan strip (-).";
  }
  if ((RESERVED_SLUGS as readonly string[]).includes(slug)) {
    return `Slug "${slug}" tidak tersedia (reserved).`;
  }
  return null;
}

export interface ImageParams {
  w?: number;
  h?: number;
  q?: number;
  /** "webp" | "avif" | "" (original). */
  fmt?: string;
}

/**
 * Susun URL CDN dengan parameter optimasi `?w=&h=&q=&fmt=`.
 * URL `data:` dikembalikan apa adanya (bukan file CDN).
 */
export function withImageParams(cdnUrl: string, params: ImageParams): string {
  if (!cdnUrl || cdnUrl.startsWith("data:")) return cdnUrl;
  const isAbsolute = /^https?:\/\//i.test(cdnUrl);
  const url = new URL(cdnUrl, "http://localhost");
  if (params.w) url.searchParams.set("w", String(params.w));
  if (params.h) url.searchParams.set("h", String(params.h));
  if (params.q) url.searchParams.set("q", String(params.q));
  if (params.fmt) url.searchParams.set("fmt", params.fmt);
  return isAbsolute ? url.toString() : `${url.pathname}${url.search}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("Gagal membaca file."));
    reader.readAsDataURL(file);
  });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function loadHistory(): PublicHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as PublicHistoryItem[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(items: PublicHistoryItem[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    /* storage penuh / tidak tersedia — riwayat tidak tersimpan */
  }
}

/* ------------------------------------------------------------------ */
/* Fetch wrapper                                                      */
/* ------------------------------------------------------------------ */

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(init.headers ?? undefined);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (typeof init.body === "string") {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let json: ApiResponse<T> | null = null;
  if (text) {
    try {
      json = JSON.parse(text) as ApiResponse<T>;
    } catch {
      /* respons bukan JSON (mis. halaman 404) */
    }
  }
  if (!res.ok || (json && json.success === false)) {
    throw new Error(errorMessageFromBody(json, res.status));
  }
  if (!json) return undefined as T; // 204 / respons kosong
  return json.data;
}

/* ------------------------------------------------------------------ */
/* Demo store (localStorage) — hanya untuk mode demo                  */
/* ------------------------------------------------------------------ */

interface DemoDb {
  projects: ProjectDoc[];
  assets: Record<string, AssetDoc[]>;
  keys: Record<string, ApiKeyDoc[]>;
  publicAssets: AssetDoc[];
}

const DEMO_DB_KEY = "fcdn_demo_db_v1";

function demoId(prefix: string): string {
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(6)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function demoSvg(label: string, from: string, to: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>` +
    `</linearGradient></defs><rect width="800" height="500" fill="url(#g)"/>` +
    `<text x="400" y="260" font-family="sans-serif" font-size="42" fill="#ffffff" text-anchor="middle">${label}</text>` +
    `<text x="400" y="310" font-family="sans-serif" font-size="20" fill="#ffffff" opacity="0.8" text-anchor="middle">Aset contoh — Mode Demo</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function seedDemoDb(): DemoDb {
  const now = new Date().toISOString();
  const project: ProjectDoc = {
    id: "demo-project-1",
    userId: "demo-user",
    name: "Proyek Demo",
    slug: "demo-project",
    allowedOrigins: ["*"],
    cacheVersion: 1,
    totalAssets: 2,
    totalStorageBytes: 2400,
    createdAt: now,
  };
  const assets: AssetDoc[] = [
    {
      id: "demo-asset-1",
      filename: "hero-contoh.svg",
      originalName: "hero-contoh.svg",
      mimeType: "image/svg+xml",
      size: 1200,
      storageKey: "demo/hero-contoh.svg",
      cdnUrl: demoSvg("Hero Contoh", "#10b981", "#06b6d4"),
      deleteToken: demoId("demo"),
      folderPath: "/",
      projectId: project.id,
      userId: "demo-user",
      createdAt: now,
    },
    {
      id: "demo-asset-2",
      filename: "logo-contoh.svg",
      originalName: "logo-contoh.svg",
      mimeType: "image/svg+xml",
      size: 1200,
      storageKey: "demo/images/logo-contoh.svg",
      cdnUrl: demoSvg("Logo Contoh", "#7c3aed", "#06b6d4"),
      deleteToken: demoId("demo"),
      folderPath: "/images",
      projectId: project.id,
      userId: "demo-user",
      createdAt: now,
    },
  ];
  return { projects: [project], assets: { [project.id]: assets }, keys: {}, publicAssets: [] };
}

function loadDemoDb(): DemoDb | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(DEMO_DB_KEY);
    return raw ? (JSON.parse(raw) as DemoDb) : null;
  } catch {
    return null;
  }
}

function saveDemoDb(db: DemoDb): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(DEMO_DB_KEY, JSON.stringify(db));
  } catch {
    /* abaikan */
  }
}

export function getDemoDb(): DemoDb {
  const existing = loadDemoDb();
  if (existing) return existing;
  const seeded = seedDemoDb();
  saveDemoDb(seeded);
  return seeded;
}

function touchProjectTotals(db: DemoDb, projectId: string): void {
  const project = db.projects.find((p) => p.id === projectId);
  if (!project) return;
  const assets = db.assets[projectId] ?? [];
  project.totalAssets = assets.length;
  project.totalStorageBytes = assets.reduce((s, a) => s + a.size, 0);
}

/* ------------------------------------------------------------------ */
/* Health + upload publik                                             */
/* ------------------------------------------------------------------ */

export async function fetchHealth(): Promise<HealthData> {
  return apiFetch<HealthData>("/api/health");
}

export async function publicPresign(
  input: { filename: string; mimeType: string; size: number },
  demo: boolean,
): Promise<PresignData> {
  if (demo) {
    // Mode demo: tidak ada presigned URL — komponen memakai data URL lokal.
    return {
      uploadUrl: "",
      key: `demo/public/${Date.now()}-${input.filename}`,
      cdnUrl: "",
    };
  }
  return apiFetch<PresignData>("/api/public/upload/presign", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function publicConfirm(
  input: {
    key: string;
    originalName: string;
    mimeType: string;
    size: number;
    demoDataUrl?: string;
  },
  demo: boolean,
): Promise<ConfirmData> {
  if (demo) {
    const db = getDemoDb();
    const deleteToken = demoId("demo");
    const asset: AssetDoc = {
      id: demoId("demo-asset"),
      filename: input.originalName,
      originalName: input.originalName,
      mimeType: input.mimeType,
      size: input.size,
      storageKey: input.key,
      cdnUrl: input.demoDataUrl ?? `/cdn/public/${input.key}`,
      deleteToken,
      folderPath: "/",
      projectId: null,
      userId: null,
      createdAt: new Date().toISOString(),
    };
    db.publicAssets = [asset, ...db.publicAssets].slice(0, 50);
    saveDemoDb(db);
    return {
      asset,
      cdnUrl: asset.cdnUrl,
      deleteUrl: `/api/public/assets/${deleteToken}`,
    };
  }
  return apiFetch<ConfirmData>("/api/public/upload/confirm", {
    method: "POST",
    body: JSON.stringify({
      key: input.key,
      originalName: input.originalName,
      mimeType: input.mimeType,
      size: input.size,
    }),
  });
}

export async function deletePublicAsset(
  deleteToken: string,
  demo: boolean,
): Promise<void> {
  if (demo || deleteToken.startsWith("demo-")) {
    const db = getDemoDb();
    db.publicAssets = db.publicAssets.filter(
      (a) => a.deleteToken !== deleteToken,
    );
    saveDemoDb(db);
    return;
  }
  await apiFetch(`/api/public/assets/${encodeURIComponent(deleteToken)}`, {
    method: "DELETE",
  });
}

/* ------------------------------------------------------------------ */
/* Projects                                                           */
/* ------------------------------------------------------------------ */

function requireToken(token: string | null): string {
  if (!token) throw new Error("Harus login untuk mengakses project.");
  return token;
}

export async function listProjects(token: string | null): Promise<ProjectDoc[]> {
  const t = requireToken(token);
  if (isDemoToken(t)) return getDemoDb().projects;
  // GET /api/projects mengembalikan { projects, demoMode }.
  const data = await apiFetch<{ projects: ProjectDoc[] }>(
    "/api/projects",
    {},
    t,
  );
  return data.projects ?? [];
}

export async function createProject(
  token: string | null,
  input: { name: string; slug: string; allowedOrigins?: string[] },
): Promise<ProjectDoc> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    if (db.projects.some((p) => p.slug === input.slug)) {
      throw new Error(`Slug "${input.slug}" sudah dipakai project lain.`);
    }
    const project: ProjectDoc = {
      id: demoId("demo-project"),
      userId: "demo-user",
      name: input.name,
      slug: input.slug,
      allowedOrigins: input.allowedOrigins ?? ["*"],
      cacheVersion: 1,
      totalAssets: 0,
      totalStorageBytes: 0,
      createdAt: new Date().toISOString(),
    };
    db.projects = [project, ...db.projects];
    db.assets[project.id] = [];
    db.keys[project.id] = [];
    saveDemoDb(db);
    return project;
  }
  // POST /api/projects mengembalikan { project }.
  const data = await apiFetch<{ project: ProjectDoc }>(
    "/api/projects",
    { method: "POST", body: JSON.stringify(input) },
    t,
  );
  return data.project;
}

export async function getProject(
  token: string | null,
  projectId: string,
): Promise<ProjectDetail> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error("Project tidak ditemukan.");
    return { ...project, assets: db.assets[projectId] ?? [] };
  }
  // GET /api/projects/[id] mengembalikan { project } (tanpa assets/metrics
  // saat ini — field itu diteruskan apa adanya bila Worker B menambahkannya).
  const data = await apiFetch<
    { project: ProjectDoc } & { assets?: AssetDoc[]; metrics?: unknown }
  >(`/api/projects/${encodeURIComponent(projectId)}`, {}, t);
  return { ...data.project, assets: data.assets, metrics: data.metrics };
}

/**
 * Daftar aset project via GET /api/projects/[id]/assets.
 * Bila API belum menyediakan aset (respons tanpa array), kembalikan array
 * kosong dan biarkan UI menampilkan penjelasan jujur, bukan data palsu.
 */
export async function listProjectAssets(
  token: string | null,
  projectId: string,
): Promise<AssetDoc[]> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const detail = await getProject(t, projectId);
    return detail.assets ?? [];
  }
  const data = await apiFetch<{ assets?: AssetDoc[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/assets`,
    {},
    t,
  );
  return data.assets ?? [];
}

export async function findProjectBySlug(
  token: string | null,
  slug: string,
): Promise<ProjectDoc | null> {
  const projects = await listProjects(token);
  return projects.find((p) => p.slug === slug) ?? null;
}

export async function updateProject(
  token: string | null,
  projectId: string,
  patch: { name?: string; allowedOrigins?: string[] },
): Promise<ProjectDoc> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error("Project tidak ditemukan.");
    if (patch.name !== undefined) project.name = patch.name;
    if (patch.allowedOrigins !== undefined) {
      project.allowedOrigins = patch.allowedOrigins;
    }
    saveDemoDb(db);
    return project;
  }
  // PATCH /api/projects/[id] mengembalikan { project }.
  const data = await apiFetch<{ project: ProjectDoc }>(
    `/api/projects/${encodeURIComponent(projectId)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
    t,
  );
  return data.project;
}

export async function deleteProject(
  token: string | null,
  projectId: string,
): Promise<void> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    db.projects = db.projects.filter((p) => p.id !== projectId);
    delete db.assets[projectId];
    delete db.keys[projectId];
    saveDemoDb(db);
    return;
  }
  await apiFetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  }, t);
}

/* ------------------------------------------------------------------ */
/* Upload project + aset                                              */
/* ------------------------------------------------------------------ */

export async function projectPresign(
  token: string | null,
  projectId: string,
  input: { filename: string; mimeType: string; size: number; folderPath?: string },
): Promise<PresignData> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    return {
      uploadUrl: "",
      key: `demo/${projectId}/${Date.now()}-${input.filename}`,
      cdnUrl: "",
    };
  }
  return apiFetch<PresignData>(
    `/api/projects/${encodeURIComponent(projectId)}/upload/presign`,
    { method: "POST", body: JSON.stringify(input) },
    t,
  );
}

export async function projectConfirm(
  token: string | null,
  projectId: string,
  input: {
    key: string;
    originalName: string;
    mimeType: string;
    size: number;
    folderPath?: string;
    demoDataUrl?: string;
  },
): Promise<ConfirmData> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error("Project tidak ditemukan.");
    const asset: AssetDoc = {
      id: demoId("demo-asset"),
      filename: input.originalName,
      originalName: input.originalName,
      mimeType: input.mimeType,
      size: input.size,
      storageKey: input.key,
      cdnUrl:
        input.demoDataUrl ??
        `/cdn/${project.slug}/${input.key}`,
      deleteToken: demoId("demo"),
      folderPath: input.folderPath ?? "/",
      projectId,
      userId: "demo-user",
      createdAt: new Date().toISOString(),
    };
    db.assets[projectId] = [asset, ...(db.assets[projectId] ?? [])];
    touchProjectTotals(db, projectId);
    saveDemoDb(db);
    return {
      asset,
      cdnUrl: asset.cdnUrl,
      deleteUrl: `/api/public/assets/${asset.deleteToken}`,
    };
  }
  return apiFetch<ConfirmData>(
    `/api/projects/${encodeURIComponent(projectId)}/upload/confirm`,
    {
      method: "POST",
      body: JSON.stringify({
        key: input.key,
        originalName: input.originalName,
        mimeType: input.mimeType,
        size: input.size,
        folderPath: input.folderPath,
      }),
    },
    t,
  );
}

export async function updateAsset(
  token: string | null,
  projectId: string,
  assetId: string,
  patch: { folderPath?: string; filename?: string },
): Promise<AssetDoc> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    const assets = db.assets[projectId] ?? [];
    const asset = assets.find((a) => a.id === assetId);
    if (!asset) throw new Error("Aset tidak ditemukan.");
    if (patch.folderPath !== undefined) asset.folderPath = patch.folderPath;
    if (patch.filename !== undefined) asset.filename = patch.filename;
    saveDemoDb(db);
    return asset;
  }
  // PATCH /api/projects/[id]/assets/[assetId] mengembalikan { asset }.
  const data = await apiFetch<{ asset: AssetDoc }>(
    `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
    t,
  );
  return data.asset;
}

export async function deleteAsset(
  token: string | null,
  projectId: string,
  assetId: string,
): Promise<void> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    db.assets[projectId] = (db.assets[projectId] ?? []).filter(
      (a) => a.id !== assetId,
    );
    touchProjectTotals(db, projectId);
    saveDemoDb(db);
    return;
  }
  await apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}`,
    { method: "DELETE" },
    t,
  );
}

/* ------------------------------------------------------------------ */
/* API keys                                                           */
/* ------------------------------------------------------------------ */

export async function listKeys(
  token: string | null,
  projectId: string,
): Promise<ApiKeyDoc[]> {
  const t = requireToken(token);
  if (isDemoToken(t)) return getDemoDb().keys[projectId] ?? [];
  // GET /api/projects/[id]/keys mengembalikan { keys }.
  const data = await apiFetch<{ keys: ApiKeyDoc[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/keys`,
    {},
    t,
  );
  return data.keys ?? [];
}

export async function createKey(
  token: string | null,
  projectId: string,
  name: string,
): Promise<CreateKeyResult> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    const rawKey = `fcdn_live_demo_${demoId("").replace("demo-", "")}`;
    const key: ApiKeyDoc = {
      id: demoId("demo-key"),
      name,
      keyHash: "",
      prefix: rawKey.slice(0, 12),
      lastUsedAt: null,
      projectId,
      userId: "demo-user",
      createdAt: new Date().toISOString(),
    };
    db.keys[projectId] = [key, ...(db.keys[projectId] ?? [])];
    saveDemoDb(db);
    return { key, rawKey };
  }
  // POST /api/projects/[id]/keys mengembalikan
  // { key: "<raw key lengkap>", keyId, prefix, warning }.
  // Bentuk lama { apiKey, rawKey } tetap didukung bila server berubah.
  const data = await apiFetch<Record<string, unknown>>(
    `/api/projects/${encodeURIComponent(projectId)}/keys`,
    { method: "POST", body: JSON.stringify({ name }) },
    t,
  );
  if (typeof data.key === "string" && typeof data.keyId === "string") {
    const key: ApiKeyDoc = {
      id: data.keyId,
      name,
      keyHash: "",
      prefix: typeof data.prefix === "string" ? data.prefix : data.key.slice(0, 12),
      lastUsedAt: null,
      projectId,
      userId: "",
      createdAt: new Date().toISOString(),
    };
    return { key, rawKey: data.key };
  }
  const keyObj = (data.apiKey ?? data.key) as unknown;
  if (!keyObj || typeof keyObj !== "object") {
    throw new Error("Respons pembuatan API key tidak dikenali.");
  }
  const rawKey =
    typeof data.rawKey === "string"
      ? data.rawKey
      : typeof data.key === "string"
        ? data.key
        : "";
  return { key: keyObj as ApiKeyDoc, rawKey };
}

export async function revokeKey(
  token: string | null,
  projectId: string,
  keyId: string,
): Promise<void> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    const db = getDemoDb();
    db.keys[projectId] = (db.keys[projectId] ?? []).filter(
      (k) => k.id !== keyId,
    );
    saveDemoDb(db);
    return;
  }
  await apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/keys/${encodeURIComponent(keyId)}`,
    { method: "DELETE" },
    t,
  );
}

/* ------------------------------------------------------------------ */
/* Purge + metrik                                                     */
/* ------------------------------------------------------------------ */

export async function purgeCache(
  token: string | null,
  projectId: string,
): Promise<PurgeResult> {
  const t = requireToken(token);
  if (isDemoToken(t)) return { purged: true, message: "Cache demo dibersihkan (lokal)." };
  // POST /api/projects/[id]/purge mengembalikan { cacheVersion }.
  const data = await apiFetch<{ cacheVersion?: number }>(
    `/api/projects/${encodeURIComponent(projectId)}/purge`,
    { method: "POST", body: JSON.stringify({}) },
    t,
  );
  return {
    purged: true,
    message:
      data.cacheVersion !== undefined
        ? `Cache project di-purge (cacheVersion ${data.cacheVersion}).`
        : "Cache project di-purge.",
  };
}

function normalizeMetrics(raw: unknown): MetricsData {
  const empty: MetricsData = {
    bandwidthDaily: [],
    cacheDaily: [],
    totalBandwidthBytes: 0,
    totalRequests: 0,
    cacheHitRatio: null,
  };
  if (Array.isArray(raw)) {
    const rows = raw as UsageMetricDoc[];
    const bandwidthDaily: BandwidthPoint[] = rows.map((r) => ({
      date: r.date,
      bytes: r.bandwidthBytes,
      requests: r.requestCount,
      cacheHits: r.cacheHits,
    }));
    const cacheDaily: CachePoint[] = rows.map((r) => ({
      date: r.date,
      hits: r.cacheHits,
      misses: Math.max(0, r.requestCount - r.cacheHits),
    }));
    const totalBandwidthBytes = rows.reduce(
      (s, r) => s + r.bandwidthBytes,
      0,
    );
    const totalRequests = rows.reduce((s, r) => s + r.requestCount, 0);
    const totalHits = rows.reduce((s, r) => s + r.cacheHits, 0);
    return {
      bandwidthDaily,
      cacheDaily,
      totalBandwidthBytes,
      totalRequests,
      cacheHitRatio: totalRequests > 0 ? totalHits / totalRequests : null,
    };
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const bandwidthDaily = Array.isArray(obj.bandwidthDaily)
      ? (obj.bandwidthDaily as BandwidthPoint[])
      : empty.bandwidthDaily;
    const cacheDaily = Array.isArray(obj.cacheDaily)
      ? (obj.cacheDaily as CachePoint[])
      : empty.cacheDaily;
    const totalBandwidthBytes =
      typeof obj.totalBandwidthBytes === "number"
        ? obj.totalBandwidthBytes
        : bandwidthDaily.reduce((s, p) => s + p.bytes, 0);
    const totalRequests =
      typeof obj.totalRequests === "number"
        ? obj.totalRequests
        : bandwidthDaily.reduce((s, p) => s + (p.requests ?? 0), 0);
    const cacheHitRatio =
      typeof obj.cacheHitRatio === "number" ? obj.cacheHitRatio : null;
    return {
      bandwidthDaily,
      cacheDaily,
      totalBandwidthBytes,
      totalRequests,
      cacheHitRatio,
    };
  }
  return empty;
}

export async function getMetrics(
  token: string | null,
  projectId: string,
): Promise<MetricsData> {
  const t = requireToken(token);
  if (isDemoToken(t)) {
    return {
      bandwidthDaily: [],
      cacheDaily: [],
      totalBandwidthBytes: 0,
      totalRequests: 0,
      cacheHitRatio: null,
    };
  }
  const data = await apiFetch<{ metrics?: unknown }>(
    `/api/projects/${encodeURIComponent(projectId)}/metrics?days=30`,
    {},
    t,
  );
  return normalizeMetrics(data.metrics);
}
