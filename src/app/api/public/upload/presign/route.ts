import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { getEnv } from "@/lib/env";
import { generateId } from "@/lib/crypto";
import { sanitizeFilename, buildCdnUrl } from "@/lib/formatters";
import { getClientIp, ipLimiter } from "@/lib/rate-limit";
import { isStorageConfigured, presignPut } from "@/lib/storage";
import { validateUpload } from "@/lib/image-optimizer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRESIGN_EXPIRES_IN_SECONDS = 3600;
const PUBLIC_PRESIGN_LIMIT = 25;
const PUBLIC_PRESIGN_WINDOW_MS = 15 * 60 * 1000;

const presignBodySchema = z.object({
  filename: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(100),
  size: z.number().int().positive(),
});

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

/**
 * POST /api/public/upload/presign
 * Anonymous (public) upload, step 1: validate + return a presigned PUT URL.
 * Demo mode (R2 not configured) answers 503 — it never fakes a presign.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      throw new ApiError(400, "invalid_json", "Body harus berupa JSON yang valid");
    }
    const body = presignBodySchema.parse(raw);

    if (!isStorageConfigured()) {
      throw new ApiError(
        503,
        "storage_not_configured",
        "MODE DEMO: object storage (R2) belum dikonfigurasi — upload dinonaktifkan. Lengkapi env R2 untuk mengaktifkan upload.",
      );
    }

    const ip = getClientIp(req);
    const limit = await ipLimiter.check(
      `public-presign:${ip}`,
      PUBLIC_PRESIGN_LIMIT,
      PUBLIC_PRESIGN_WINDOW_MS,
    );
    if (!limit.allowed) {
      return rateLimitResponse(limit.retryAfterSeconds);
    }

    // Throws ApiError 415 (MIME) / 413 (size) / 400 (empty) on failure.
    validateUpload({ mimeType: body.mimeType, size: body.size, authenticated: false });

    const key = `public/${generateId()}-${sanitizeFilename(body.filename)}`;
    const presigned = await presignPut({
      key,
      mimeType: body.mimeType,
      size: body.size,
      expiresIn: PRESIGN_EXPIRES_IN_SECONDS,
    });

    return jsonOk({
      uploadUrl: presigned.url,
      key: presigned.key,
      cdnUrl: buildCdnUrl(cdnBase(), null, presigned.key),
      expiresIn: PRESIGN_EXPIRES_IN_SECONDS,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
