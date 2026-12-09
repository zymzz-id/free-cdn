import { NextResponse, type NextRequest } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { getEnv } from "@/lib/env";
import { generateId, generateDeleteToken, sha256Hex } from "@/lib/crypto";
import {
  sanitizeFilename,
  sanitizeStorageKey,
  buildCdnUrl,
} from "@/lib/formatters";
import { apiKeyLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/data";
import { getS3Client, isStorageConfigured } from "@/lib/storage";
import {
  MAX_PROJECT_FILE_BYTES,
  validateUpload,
} from "@/lib/image-optimizer";
import type { ApiKeyDoc } from "@/types/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * v1 API-key auth. This is the ONLY route that imports PutObjectCommand
 * directly (direct multipart upload — the storage lib exposes no putObject).
 * The S3 client itself comes from the storage lib (getS3Client).
 */

const UPLOAD_LIMIT_PER_MINUTE = 60;
const LIST_LIMIT_PER_MINUTE = 300;

const folderPathSchema = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (v) =>
      v === "/" ||
      (/^\//.test(v) &&
        !v.endsWith("/") &&
        !v.includes("//") &&
        !v.split("/").includes("..")),
    {
      message:
        "folderPath harus diawali '/' dan tanpa trailing slash (kecuali root '/')",
    },
  );

function cdnBase(): string {
  const appUrl = getEnv().NEXT_PUBLIC_APP_URL ?? "";
  return appUrl ? `${appUrl.replace(/\/+$/, "")}/cdn` : "/cdn";
}

function errorResponse(err: unknown): NextResponse {
  if (err instanceof z.ZodError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "validation_error",
          message: err.issues
            .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
            .join("; "),
        },
      },
      { status: 400 },
    );
  }
  return apiErrorResponse(err);
}

function rateLimitResponse(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "rate_limited",
        message: `Terlalu banyak permintaan — coba lagi dalam ${retryAfterSeconds} detik`,
        retryAfter: retryAfterSeconds,
      },
    },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSeconds) },
    },
  );
}

function extractApiKeyToken(req: NextRequest): string {
  const auth = req.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim())?.[1]?.trim();
  if (bearer) return bearer;
  return req.headers.get("x-api-key")?.trim() ?? "";
}

async function requireApiKey(req: NextRequest): Promise<ApiKeyDoc> {
  const token = extractApiKeyToken(req);
  if (!token || !token.startsWith("fcdn_live_")) {
    throw new ApiError(
      401,
      "unauthorized",
      "Missing atau invalid API key (Bearer fcdn_live_...)",
    );
  }
  const store = await getStore();
  const record = await store.findApiKeyByHash(sha256Hex(token));
  if (!record) {
    throw new ApiError(401, "unauthorized", "API key tidak dikenal");
  }
  return record;
}

function buildProjectKey(
  slug: string,
  folderPath: string,
  filename: string,
): string {
  const folder = folderPath.replace(/^\/+|\/+$/g, "");
  const raw = folder
    ? `${slug}/${folder}/${generateId()}-${sanitizeFilename(filename)}`
    : `${slug}/${generateId()}-${sanitizeFilename(filename)}`;
  return sanitizeStorageKey(raw);
}

/**
 * POST /api/v1/assets — direct multipart upload (field `file`, optional
 * `folderPath`). The bytes are read into memory (rejected > 250 MB with
 * 413) and PUT to R2 with PutObjectCommand. Demo mode answers 503.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const keyDoc = await requireApiKey(req);
    const limit = await apiKeyLimiter.check(
      `v1:upload:${keyDoc.id}`,
      UPLOAD_LIMIT_PER_MINUTE,
      60_000,
    );
    if (!limit.allowed) {
      return rateLimitResponse(limit.retryAfterSeconds);
    }

    if (!isStorageConfigured()) {
      throw new ApiError(
        503,
        "storage_not_configured",
        "MODE DEMO: object storage (R2) belum dikonfigurasi — upload dinonaktifkan. Lengkapi env R2 untuk mengaktifkan upload.",
      );
    }

    const store = await getStore();
    const project = await store.getProjectById(keyDoc.projectId);
    if (!project) {
      throw new ApiError(
        404,
        "project_not_found",
        "Project untuk API key ini tidak ditemukan",
      );
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new ApiError(
        400,
        "invalid_form",
        "Body harus berupa multipart/form-data dengan field 'file'",
      );
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new ApiError(
        400,
        "missing_file",
        "Field 'file' wajib diisi (multipart/form-data)",
      );
    }
    let folderPath = "/";
    const folderRaw = form.get("folderPath");
    if (typeof folderRaw === "string" && folderRaw !== "") {
      folderPath = folderPathSchema.parse(folderRaw);
    }

    const mimeType = file.type || "application/octet-stream";
    if (file.size > MAX_PROJECT_FILE_BYTES) {
      throw new ApiError(
        413,
        "file_too_large",
        "File melebihi batas 250 MB",
      );
    }
    // Throws ApiError 415 (MIME) / 413 (size) / 400 (empty) on failure.
    validateUpload({ mimeType, size: file.size, authenticated: true });

    const buffer = Buffer.from(await file.arrayBuffer());
    const key = buildProjectKey(project.slug, folderPath, file.name);
    const client = getS3Client();
    const bucket = getEnv().R2_BUCKET;
    if (!client || !bucket) {
      throw new ApiError(
        503,
        "storage_not_configured",
        "MODE DEMO: object storage (R2) belum dikonfigurasi — upload dinonaktifkan. Lengkapi env R2 untuk mengaktifkan upload.",
      );
    }
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
        ContentLength: buffer.length,
      }),
    );

    const asset = await store.createAsset({
      filename: sanitizeFilename(file.name),
      originalName: file.name,
      mimeType,
      size: buffer.length,
      storageKey: key,
      cdnUrl: buildCdnUrl(cdnBase(), null, key),
      deleteToken: generateDeleteToken(),
      folderPath,
      projectId: project.id,
      userId: keyDoc.userId,
    });

    return jsonOk({ asset }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * GET /api/v1/assets — list assets of the project the API key belongs to.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const keyDoc = await requireApiKey(req);
    const limit = await apiKeyLimiter.check(
      `v1:list:${keyDoc.id}`,
      LIST_LIMIT_PER_MINUTE,
      60_000,
    );
    if (!limit.allowed) {
      return rateLimitResponse(limit.retryAfterSeconds);
    }
    const store = await getStore();
    const assets = await store.listAssets(keyDoc.projectId);
    return jsonOk({ assets, projectId: keyDoc.projectId });
  } catch (err) {
    return errorResponse(err);
  }
}
