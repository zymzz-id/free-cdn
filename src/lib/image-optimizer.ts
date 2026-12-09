import sharp from "sharp";
import { ApiError } from "./api-error";

/**
 * Upload validation + on-the-fly image transformation.
 * MIME whitelist follows spec §5A exactly. Executable / script / server-side
 * types (.exe, .sh, .bat, .html, .php, ...) are rejected.
 */

export const ALLOWED_MIME_TYPES: readonly string[] = [
  // Images
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/svg+xml",
  "image/bmp",
  "image/tiff",
  "image/x-icon",
  // Video
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-msvideo",
  "video/x-matroska",
  // Audio
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
  "audio/aac",
  "audio/flac",
  // Web assets
  "text/css",
  "text/javascript",
  "application/javascript",
  "application/json",
  // Fonts
  "font/woff",
  "font/woff2",
  "font/ttf",
  "font/otf",
  // Documents
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/zip",
];

const ALLOWED_MIME_SET = new Set(ALLOWED_MIME_TYPES);

/** Public (anonymous) uploads: 50 MB. Authenticated project uploads: 250 MB. */
export const MAX_PUBLIC_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_PROJECT_FILE_BYTES = 250 * 1024 * 1024;

/** Raster formats sharp can transform. SVG / BMP / TIFF pass through. */
const RASTER_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export function isRasterImage(mimeType: string): boolean {
  return RASTER_MIMES.has(mimeType.toLowerCase());
}

export function isAllowedMimeType(mimeType: string): boolean {
  return ALLOWED_MIME_SET.has(mimeType.toLowerCase());
}

export interface ValidateUploadInput {
  mimeType: string;
  size: number;
  /** True for authenticated project uploads, false for anonymous public ones. */
  authenticated: boolean;
}

/**
 * Validate an upload. Returns `{ ok: true }` or throws ApiError:
 * - 415 `unsupported_media_type` for non-whitelisted MIME
 * - 413 `file_too_large` when over the applicable limit
 */
export function validateUpload(input: ValidateUploadInput): { ok: true } {
  const mime = input.mimeType.toLowerCase();
  if (!isAllowedMimeType(mime)) {
    throw new ApiError(415, "unsupported_media_type", `MIME type not allowed: ${mime}`);
  }
  const max = input.authenticated
    ? MAX_PROJECT_FILE_BYTES
    : MAX_PUBLIC_FILE_BYTES;
  if (input.size > max) {
    throw new ApiError(
      413,
      "file_too_large",
      `File exceeds the ${max / (1024 * 1024)} MB limit`,
    );
  }
  if (input.size <= 0) {
    throw new ApiError(400, "invalid_file", "File is empty");
  }
  return { ok: true };
}

export type TransformFit = "cover" | "contain" | "inside";
export type TransformFormat = "webp" | "avif" | "jpeg" | "png" | "auto";

export interface TransformParams {
  width?: number;
  height?: number;
  fit?: TransformFit;
  quality?: number;
  format?: TransformFormat;
}

const VALID_FITS: readonly string[] = ["cover", "contain", "inside"];
const VALID_FORMATS: readonly string[] = ["webp", "avif", "jpeg", "png", "auto"];

function parseDimension(value: string | null): number | undefined {
  if (value === null || value === "") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 4096) {
    throw new ApiError(400, "invalid_transform", "width/height must be integers between 1 and 4096");
  }
  return n;
}

/**
 * Parse `?w=&h=&fit=&q=&f=` (plus long aliases) from a request URL.
 * Throws ApiError 400 `invalid_transform` on any out-of-range value.
 * Defaults: fit "inside", quality 82, format "auto".
 */
export function parseTransformParams(
  searchParams: URLSearchParams,
): TransformParams {
  const width = parseDimension(
    searchParams.get("w") ?? searchParams.get("width"),
  );
  const height = parseDimension(
    searchParams.get("h") ?? searchParams.get("height"),
  );

  const fitRaw = searchParams.get("fit");
  let fit: TransformFit | undefined;
  if (fitRaw !== null && fitRaw !== "") {
    if (!VALID_FITS.includes(fitRaw)) {
      throw new ApiError(400, "invalid_transform", "fit must be cover, contain, or inside");
    }
    fit = fitRaw as TransformFit;
  }

  let quality: number | undefined;
  const qRaw = searchParams.get("q") ?? searchParams.get("quality");
  if (qRaw !== null && qRaw !== "") {
    const q = Number(qRaw);
    if (!Number.isInteger(q) || q < 1 || q > 100) {
      throw new ApiError(400, "invalid_transform", "q must be an integer between 1 and 100");
    }
    quality = q;
  }

  const fmtRaw = searchParams.get("f") ?? searchParams.get("format");
  let format: TransformFormat | undefined;
  if (fmtRaw !== null && fmtRaw !== "") {
    const lower = fmtRaw.toLowerCase();
    if (!VALID_FORMATS.includes(lower)) {
      throw new ApiError(400, "invalid_transform", "f must be webp, avif, jpeg, png, or auto");
    }
    format = lower as TransformFormat;
  }

  return {
    width,
    height,
    fit: fit ?? "inside",
    quality: quality ?? 82,
    format: format ?? "auto",
  };
}

export interface TransformResult {
  buffer: Buffer;
  mimeType: string;
}

/** Resolve "auto" format from the Accept header (avif > webp > jpeg). */
export function resolveAutoFormat(
  accept: string | null,
  originalMime: string,
): "avif" | "webp" | "jpeg" | "png" {
  const a = (accept ?? "").toLowerCase();
  if (a.includes("image/avif")) return "avif";
  if (a.includes("image/webp")) return "webp";
  if (originalMime === "image/png") return "png";
  return "jpeg";
}

/**
 * Transform a raster image with sharp. Non-raster inputs are returned
 * unchanged. Guards: max 268M input pixels, never enlarges.
 */
export async function transformImage(
  buffer: Buffer,
  mimeType: string,
  params: TransformParams,
  acceptHeader?: string | null,
): Promise<TransformResult> {
  if (!isRasterImage(mimeType)) {
    return { buffer, mimeType };
  }
  const hasTransform =
    params.width !== undefined ||
    params.height !== undefined ||
    params.format !== undefined ||
    params.format === "auto";
  // `format` always defaults to "auto" in parseTransformParams, so only
  // run sharp when a real change is requested or auto-format may apply.
  const wantsResize = params.width !== undefined || params.height !== undefined;
  const wantsFormat =
    params.format !== undefined && params.format !== "auto";
  const wantsAuto = params.format === "auto" && (acceptHeader ?? "").length > 0;
  if (!wantsResize && !wantsFormat && !wantsAuto && !hasTransform) {
    return { buffer, mimeType };
  }
  if (!wantsResize && !wantsFormat && !wantsAuto) {
    return { buffer, mimeType };
  }

  let pipeline = sharp(buffer, { limitInputPixels: 268_402_689 });
  if (wantsResize) {
    pipeline = pipeline.resize(params.width, params.height, {
      fit: params.fit ?? "inside",
      withoutEnlargement: true,
    });
  }
  const quality = params.quality ?? 82;
  let outMime = mimeType;
  if (wantsFormat && params.format) {
    if (params.format === "webp") {
      pipeline = pipeline.webp({ quality });
      outMime = "image/webp";
    } else if (params.format === "avif") {
      pipeline = pipeline.avif({ quality });
      outMime = "image/avif";
    } else if (params.format === "jpeg") {
      pipeline = pipeline.jpeg({ quality });
      outMime = "image/jpeg";
    } else if (params.format === "png") {
      pipeline = pipeline.png();
      outMime = "image/png";
    }
  } else if (params.format === "auto") {
    const target = resolveAutoFormat(acceptHeader ?? null, mimeType);
    if (target === "avif") {
      pipeline = pipeline.avif({ quality });
      outMime = "image/avif";
    } else if (target === "webp") {
      pipeline = pipeline.webp({ quality });
      outMime = "image/webp";
    } else if (target === "jpeg") {
      pipeline = pipeline.jpeg({ quality });
      outMime = "image/jpeg";
    } else {
      pipeline = pipeline.png();
      outMime = "image/png";
    }
  }
  const out = await pipeline.toBuffer();
  return { buffer: out, mimeType: outMime };
}
