import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";
import { ApiError, apiErrorResponse } from "@/lib/api-error";
import { buildEtag } from "@/lib/cdn";
import { sanitizeStorageKey } from "@/lib/formatters";
import { getStore } from "@/lib/data";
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

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET/HEAD/OPTIONS /cdn/public/[...filePath]
 * Serves anonymous (public) assets stored under `public/...`.
 * ETag (cacheVersion 1), If-None-Match -> 304, on-the-fly image transform
 * (?w/?h/?q/?fmt), HTTP Range (206), streaming delivery, and non-blocking
 * usage telemetry. No hotlink rules here — public means public.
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
    // Suffix range: last N bytes.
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
    ...extra,
  };
}

function errorJson(err: unknown): NextResponse {
  return apiErrorResponse(err);
}

async function serve(
  req: NextRequest,
  filePath: string[],
  method: "GET" | "HEAD",
): Promise<NextResponse> {
  try {
    if (filePath.length === 0) {
      throw new ApiError(404, "asset_not_found", "Aset tidak ditemukan");
    }
    const key = sanitizeStorageKey(`public/${filePath.join("/")}`);

    if (!isStorageConfigured()) {
      throw new ApiError(
        503,
        "storage_not_configured",
        "MODE DEMO: object storage (R2) belum dikonfigurasi — CDN tidak dapat melayani file.",
      );
    }

    const searchParams = req.nextUrl.searchParams;
    const query = searchParams.toString();
    const etag = buildEtag(1, key, query);

    if (etagMatches(req.headers.get("if-none-match"), etag)) {
      recordUsageSoon(null, 0, true);
      return new NextResponse(null, {
        status: 304,
        headers: baseHeaders(etag),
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
        headers: baseHeaders(etag, {
          "Content-Type": mime,
          "Content-Length": String(total),
        }),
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
      recordUsageSoon(null, out.buffer.length, false);
      return new NextResponse(bodyFromBuffer(out.buffer), {
        status: 200,
        headers: baseHeaders(etag, {
          "Content-Type": out.mimeType,
          "Content-Length": String(out.buffer.length),
          Vary: "Accept",
        }),
      });
    }

    // 2) Range path (buffer slice -> 206 / 416).
    const range = parseRange(req.headers.get("range"), total);
    if (range.kind === "unsatisfiable") {
      return new NextResponse(null, {
        status: 416,
        headers: baseHeaders(etag, {
          "Content-Range": `bytes */${total}`,
        }),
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
      recordUsageSoon(null, slice.length, false);
      return new NextResponse(bodyFromBuffer(slice), {
        status: 206,
        headers: baseHeaders(etag, {
          "Content-Type": mime,
          "Content-Length": String(slice.length),
          "Content-Range": `bytes ${range.start}-${range.end}/${total}`,
        }),
      });
    }

    // 3) Streaming path; falls back to a buffered 200 when no stream.
    try {
      const streamed = await getObjectStream(key);
      const webStream = toWebStream(streamed.body);
      if (webStream) {
        recordUsageSoon(null, streamed.size ?? total, false);
        return new NextResponse(webStream, {
          status: 200,
          headers: baseHeaders(etag, {
            "Content-Type": streamed.mimeType ?? mime,
            "Content-Length": String(streamed.size ?? total),
          }),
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
    recordUsageSoon(null, buffer.length, false);
    return new NextResponse(bodyFromBuffer(buffer), {
      status: 200,
      headers: baseHeaders(etag, {
        "Content-Type": mime,
        "Content-Length": String(buffer.length),
      }),
    });
  } catch (err) {
    return errorJson(err);
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: { filePath: string[] } },
): Promise<NextResponse> {
  return serve(req, params.filePath ?? [], "GET");
}

export async function HEAD(
  req: NextRequest,
  { params }: { params: { filePath: string[] } },
): Promise<NextResponse> {
  return serve(req, params.filePath ?? [], "HEAD");
}

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, If-None-Match, If-Modified-Since",
      "Access-Control-Max-Age": "86400",
    },
  });
}
