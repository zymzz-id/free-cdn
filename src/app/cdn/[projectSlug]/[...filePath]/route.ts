import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";
import { ApiError, apiErrorResponse } from "@/lib/api-error";
import { buildEtag, matchesHotlink } from "@/lib/cdn";
import { sanitizeStorageKey } from "@/lib/formatters";
import { getStore } from "@/lib/data";
import { getAdminDb } from "@/lib/firebase-admin";
import {
  isStorageConfigured,
  headObject,
  getObjectBuffer,
  getObjectStream,
} from "@/lib/storage";
import {
  isRasterImage,
  parseTransformParams,
  transformImage,
} from "@/lib/image-optimizer";
import type { ProjectDoc } from "@/types/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET/HEAD/OPTIONS /cdn/[projectSlug]/[...filePath]
 * Serves project assets stored under `<projectSlug>/...`, plus:
 * - hotlink guard via the project's allowedOrigins (lib `matchesHotlink`:
 *   empty rules = public, "*" = public, "*.domain.com" = subdomains only,
 *   no Origin/Referer header on a guarded project = 403)
 * - dynamic CORS (reflects a matching Origin) + Vary: Origin
 * - ETag from the project's cacheVersion (purge bumps it)
 * - in-memory LRU project cache, TTL 60 s
 *
 * NOTE: DataStore.getProjectBySlug(userId, slug) needs a userId, which a
 * CDN request does not have — so slug-only resolution queries the
 * `projects` collection directly through getAdminDb() (same collection
 * and doc shape the FirestoreStore reads). In demo mode (no Admin DB)
 * project CDN paths resolve to 404.
 */

const CACHE_CONTROL = "public, max-age=31536000, immutable";
const TRANSFORM_KEYS = [
  "w",
  "width",
  "h",
  "height",
  "fit",
  "q",
  "quality",
  "f",
  "format",
];
const PROJECT_CACHE_TTL_MS = 60_000;
const PROJECT_CACHE_MAX_ENTRIES = 500;

const EXTENSION_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  ico: "image/x-icon",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  json: "application/json",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  zip: "application/zip",
};

/* ------------------------------------------------------------------ */
/* Project resolution (LRU, TTL 60 s)                                  */
/* ------------------------------------------------------------------ */

interface CachedProject {
  project: ProjectDoc;
  expiresAt: number;
}

const projectCache = new Map<string, CachedProject>();

function getCachedProject(slug: string): ProjectDoc | null {
  const entry = projectCache.get(slug);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    projectCache.delete(slug);
    return null;
  }
  return entry.project;
}

function setCachedProject(slug: string, project: ProjectDoc): void {
  if (projectCache.size >= PROJECT_CACHE_MAX_ENTRIES) {
    const oldest = projectCache.keys().next().value;
    if (oldest !== undefined) projectCache.delete(oldest);
  }
  projectCache.set(slug, {
    project,
    expiresAt: Date.now() + PROJECT_CACHE_TTL_MS,
  });
}

function toIsoString(value: unknown): string {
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

async function resolveProjectBySlug(slug: string): Promise<ProjectDoc | null> {
  const cached = getCachedProject(slug);
  if (cached) return cached;
  const db = getAdminDb();
  if (!db) return null;
  const snap = await db
    .collection("projects")
    .where("slug", "==", slug)
    .limit(1)
    .get();
  const doc = snap.docs[0];
  if (!doc) return null;
  const data = doc.data() as Record<string, unknown>;
  const project: ProjectDoc = {
    id: doc.id,
    userId: String(data.userId ?? ""),
    name: String(data.name ?? ""),
    slug: String(data.slug ?? slug),
    allowedOrigins: Array.isArray(data.allowedOrigins)
      ? (data.allowedOrigins as unknown[]).map(String)
      : [],
    cacheVersion: Number(data.cacheVersion ?? 1),
    totalAssets: Number(data.totalAssets ?? 0),
    totalStorageBytes: Number(data.totalStorageBytes ?? 0),
    createdAt: toIsoString(data.createdAt),
  };
  setCachedProject(slug, project);
  return project;
}

/* ------------------------------------------------------------------ */
/* Serving helpers                                                     */
/* ------------------------------------------------------------------ */

function guessMimeFromExtension(key: string): string | undefined {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME[ext];
}

/** Fire-and-forget telemetry: never blocks or fails the response. */
function recordUsageSoon(
  projectId: string | null,
  bytes: number,
  hit: boolean,
): void {
  void getStore()
    .then((store) => store.recordUsage(projectId, bytes, hit))
    .catch(() => undefined);
}

function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((v) => v.trim().replace(/^W\//, ""))
    .includes(etag);
}

type RangeResult =
  | { kind: "ok"; start: number; end: number }
  | { kind: "unsatisfiable" }
  | { kind: "ignore" };

function parseRange(header: string | null, total: number): RangeResult {
  if (!header) return { kind: "ignore" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return { kind: "ignore" };
  const startRaw = m[1] ?? "";
  const endRaw = m[2] ?? "";
  if (startRaw === "" && endRaw === "") return { kind: "ignore" };
  if (startRaw === "") {
    const suffix = Number(endRaw);
    if (!Number.isInteger(suffix) || suffix <= 0) return { kind: "ignore" };
    return {
      kind: "ok",
      start: Math.max(0, total - suffix),
      end: total - 1,
    };
  }
  const start = Number(startRaw);
  if (!Number.isInteger(start) || start < 0) return { kind: "ignore" };
  if (start >= total) return { kind: "unsatisfiable" };
  const end =
    endRaw === "" ? total - 1 : Math.min(Number(endRaw), total - 1);
  if (!Number.isInteger(end) || end < start) return { kind: "ignore" };
  return { kind: "ok", start, end };
}

function toWebStream(body: unknown): ReadableStream<Uint8Array> | null {
  if (body instanceof ReadableStream) {
    return body as ReadableStream<Uint8Array>;
  }
  const maybe = body as { getReader?: unknown } | null;
  if (maybe && typeof maybe.getReader === "function") {
    return body as ReadableStream<Uint8Array>;
  }
  try {
    const nodeStream = body as AsyncIterable<Uint8Array>;
    if (
      nodeStream &&
      typeof nodeStream[Symbol.asyncIterator] === "function"
    ) {
      return Readable.toWeb(
        Readable.from(nodeStream),
      ) as unknown as ReadableStream<Uint8Array>;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Zero-copy view of a Buffer as a DOM BodyInit. (Buffer itself is not
 * assignable to BodyInit under this tsconfig's DOM lib.)
 */
function bodyFromBuffer(buf: Buffer): BodyInit {
  // View the exact bytes as Uint8Array<ArrayBuffer> (no copy) so the value
  // matches the DOM lib's BodyInit (BufferSource = ArrayBufferView<ArrayBuffer>).
  return new Uint8Array(
    buf.buffer as ArrayBuffer,
    buf.byteOffset,
    buf.byteLength,
  );
}

/** Map a raw S3 "key gone between HEAD and GET" error to a 404 ApiError. */
function mapStorageReadError(err: unknown): unknown {
  if (err instanceof ApiError) return err;
  const rec = err as { name?: unknown; $metadata?: unknown } | null;
  const name = typeof rec?.name === "string" ? rec.name : "";
  const meta = rec?.$metadata as { httpStatusCode?: unknown } | undefined;
  if (
    name === "NoSuchKey" ||
    name === "NotFound" ||
    meta?.httpStatusCode === 404
  ) {
    return new ApiError(404, "asset_not_found", "Aset tidak ditemukan");
  }
  return err;
}

function baseHeaders(
  etag: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  return {
    ETag: etag,
    "Cache-Control": CACHE_CONTROL,
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    Vary: "Origin",
    ...extra,
  };
}

function corsHeadersFor(
  origin: string | null,
  allowedOrigins: string[],
): Record<string, string> {
  if (!origin) return {};
  if (!matchesHotlink(origin, allowedOrigins)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, If-None-Match, If-Modified-Since",
    "Access-Control-Max-Age": "86400",
  };
}

async function serve(
  req: NextRequest,
  projectSlug: string,
  filePath: string[],
  method: "GET" | "HEAD",
): Promise<NextResponse> {
  try {
    if (!projectSlug || filePath.length === 0) {
      throw new ApiError(404, "asset_not_found", "Aset tidak ditemukan");
    }
    const project = await resolveProjectBySlug(projectSlug);
    if (!project) {
      throw new ApiError(404, "project_not_found", "Project tidak ditemukan");
    }

    const origin =
      req.headers.get("origin") ?? req.headers.get("referer") ?? null;
    if (!matchesHotlink(origin, project.allowedOrigins)) {
      throw new ApiError(
        403,
        "hotlink_forbidden",
        "Origin ini tidak diizinkan mengakses aset project ini",
      );
    }
    const cors = corsHeadersFor(origin, project.allowedOrigins);

    const key = sanitizeStorageKey(`${projectSlug}/${filePath.join("/")}`);

    if (!isStorageConfigured()) {
      throw new ApiError(
        503,
        "storage_not_configured",
        "MODE DEMO: object storage (R2) belum dikonfigurasi — CDN tidak dapat melayani file.",
      );
    }

    const searchParams = req.nextUrl.searchParams;
    const query = searchParams.toString();
    const etag = buildEtag(project.cacheVersion, key, query);

    if (etagMatches(req.headers.get("if-none-match"), etag)) {
      recordUsageSoon(project.id, 0, true);
      return new NextResponse(null, {
        status: 304,
        headers: { ...baseHeaders(etag), ...cors },
      });
    }

    const head = await headObject(key);
    if (!head) {
      throw new ApiError(404, "asset_not_found", "Aset tidak ditemukan");
    }
    const mime =
      head.mimeType ?? guessMimeFromExtension(key) ?? "application/octet-stream";
    const total = head.size;

    if (method === "HEAD") {
      return new NextResponse(null, {
        status: 200,
        headers: {
          ...baseHeaders(etag, {
            "Content-Type": mime,
            "Content-Length": String(total),
          }),
          ...cors,
        },
      });
    }

    const transformRequested = TRANSFORM_KEYS.some((k) =>
      searchParams.has(k),
    );

    // 1) Image transform path (needs the whole buffer).
    if (transformRequested && isRasterImage(mime)) {
      const params = parseTransformParams(searchParams);
      let buffer: Buffer;
      try {
        buffer = await getObjectBuffer(key);
      } catch (err) {
        throw mapStorageReadError(err);
      }
      const out = await transformImage(
        buffer,
        mime,
        params,
        req.headers.get("accept"),
      );
      recordUsageSoon(project.id, out.buffer.length, false);
      return new NextResponse(bodyFromBuffer(out.buffer), {
        status: 200,
        headers: {
          ...baseHeaders(etag, {
            "Content-Type": out.mimeType,
            "Content-Length": String(out.buffer.length),
            Vary: "Origin, Accept",
          }),
          ...cors,
        },
      });
    }

    // 2) Range path (buffer slice -> 206 / 416).
    const range = parseRange(req.headers.get("range"), total);
    if (range.kind === "unsatisfiable") {
      return new NextResponse(null, {
        status: 416,
        headers: {
          ...baseHeaders(etag, {
            "Content-Range": `bytes */${total}`,
          }),
          ...cors,
        },
      });
    }
    if (range.kind === "ok") {
      let buffer: Buffer;
      try {
        buffer = await getObjectBuffer(key);
      } catch (err) {
        throw mapStorageReadError(err);
      }
      const slice = buffer.subarray(range.start, range.end + 1);
      recordUsageSoon(project.id, slice.length, false);
      return new NextResponse(bodyFromBuffer(slice), {
        status: 206,
        headers: {
          ...baseHeaders(etag, {
            "Content-Type": mime,
            "Content-Length": String(slice.length),
            "Content-Range": `bytes ${range.start}-${range.end}/${total}`,
          }),
          ...cors,
        },
      });
    }

    // 3) Streaming path; falls back to a buffered 200 when no stream.
    try {
      const streamed = await getObjectStream(key);
      const webStream = toWebStream(streamed.body);
      if (webStream) {
        recordUsageSoon(project.id, streamed.size ?? total, false);
        return new NextResponse(webStream, {
          status: 200,
          headers: {
            ...baseHeaders(etag, {
              "Content-Type": streamed.mimeType ?? mime,
              "Content-Length": String(streamed.size ?? total),
            }),
            ...cors,
          },
        });
      }
    } catch (err) {
      throw mapStorageReadError(err);
    }
    let buffer: Buffer;
    try {
      buffer = await getObjectBuffer(key);
    } catch (err) {
      throw mapStorageReadError(err);
    }
    recordUsageSoon(project.id, buffer.length, false);
    return new NextResponse(bodyFromBuffer(buffer), {
      status: 200,
      headers: {
        ...baseHeaders(etag, {
          "Content-Type": mime,
          "Content-Length": String(buffer.length),
        }),
        ...cors,
      },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: { projectSlug: string; filePath: string[] } },
): Promise<NextResponse> {
  return serve(req, params.projectSlug, params.filePath ?? [], "GET");
}

export async function HEAD(
  req: NextRequest,
  { params }: { params: { projectSlug: string; filePath: string[] } },
): Promise<NextResponse> {
  return serve(req, params.projectSlug, params.filePath ?? [], "HEAD");
}

export async function OPTIONS(
  req: NextRequest,
  { params }: { params: { projectSlug: string } },
): Promise<NextResponse> {
  try {
    const project = await resolveProjectBySlug(params.projectSlug);
    if (!project) {
      throw new ApiError(404, "project_not_found", "Project tidak ditemukan");
    }
    const origin =
      req.headers.get("origin") ?? req.headers.get("referer") ?? null;
    if (!matchesHotlink(origin, project.allowedOrigins)) {
      throw new ApiError(
        403,
        "hotlink_forbidden",
        "Origin ini tidak diizinkan mengakses aset project ini",
      );
    }
    return new NextResponse(null, {
      status: 204,
      headers: {
        Allow: "GET, HEAD, OPTIONS",
        Vary: "Origin",
        ...corsHeadersFor(origin, project.allowedOrigins),
      },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
