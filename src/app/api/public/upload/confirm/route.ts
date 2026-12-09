import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { getEnv } from "@/lib/env";
import { generateDeleteToken } from "@/lib/crypto";
import { sanitizeFilename, buildCdnUrl } from "@/lib/formatters";
import { getStore } from "@/lib/data";
import { isStorageConfigured, headObject } from "@/lib/storage";
import { MAX_PUBLIC_FILE_BYTES, validateUpload } from "@/lib/image-optimizer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const confirmBodySchema = z.object({
  key: z.string().min(1).max(500),
  originalName: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(100),
  size: z.number().int().positive(),
});

function cdnBase(): string {
  const appUrl = getEnv().NEXT_PUBLIC_APP_URL ?? "";
  return appUrl ? `${appUrl.replace(/\/+$/, "")}/cdn` : "/cdn";
}

function appBaseUrl(): string {
  const appUrl = getEnv().NEXT_PUBLIC_APP_URL ?? "";
  return appUrl.replace(/\/+$/, "");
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

/**
 * POST /api/public/upload/confirm
 * Anonymous (public) upload, step 2: verify the object really landed in R2
 * (HEAD + size match, max 50 MB), then index it as a public AssetDoc.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      throw new ApiError(400, "invalid_json", "Body harus berupa JSON yang valid");
    }
    const body = confirmBodySchema.parse(raw);

    if (!body.key.startsWith("public/")) {
      throw new ApiError(
        400,
        "invalid_key",
        "Key harus diawali 'public/' (upload publik)",
      );
    }

    if (!isStorageConfigured()) {
      throw new ApiError(
        503,
        "storage_not_configured",
        "MODE DEMO: object storage (R2) belum dikonfigurasi — upload dinonaktifkan. Lengkapi env R2 untuk mengaktifkan upload.",
      );
    }

    const head = await headObject(body.key);
    if (!head) {
      throw new ApiError(
        400,
        "upload_not_found",
        "File upload tidak ditemukan di storage — pastikan PUT ke uploadUrl sudah selesai",
      );
    }
    if (head.size !== body.size || head.size > MAX_PUBLIC_FILE_BYTES) {
      throw new ApiError(
        400,
        "size_mismatch",
        `Ukuran file di storage (${head.size} byte) tidak cocok dengan yang dilaporkan (${body.size} byte) atau melebihi batas 50 MB`,
      );
    }

    // Throws ApiError 415 (MIME) / 413 (size) on failure.
    validateUpload({
      mimeType: body.mimeType,
      size: head.size,
      authenticated: false,
    });

    const store = await getStore();
    const asset = await store.createAsset({
      filename: sanitizeFilename(body.originalName),
      originalName: body.originalName,
      mimeType: body.mimeType,
      size: head.size,
      storageKey: body.key,
      cdnUrl: buildCdnUrl(cdnBase(), null, body.key),
      deleteToken: generateDeleteToken(),
      folderPath: "/",
      projectId: null,
      userId: null,
    });

    const base = appBaseUrl();
    const deleteUrl = base
      ? `${base}/api/public/assets/${asset.deleteToken}`
      : `/api/public/assets/${asset.deleteToken}`;

    return jsonOk({ asset, cdnUrl: asset.cdnUrl, deleteUrl }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
