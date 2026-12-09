import { NextResponse, type NextRequest } from "next/server";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { sha256Hex } from "@/lib/crypto";
import { apiKeyLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/data";
import { deleteObjects } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

/**
 * DELETE /api/v1/assets/[assetId] — delete via Bearer API key. The asset
 * must belong to the key's project, otherwise 404 (no cross-project leak).
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { assetId: string } },
): Promise<NextResponse> {
  try {
    const token = extractApiKeyToken(req);
    if (!token || !token.startsWith("fcdn_live_")) {
      throw new ApiError(
        401,
        "unauthorized",
        "Missing atau invalid API key (Bearer fcdn_live_...)",
      );
    }
    const store = await getStore();
    const keyDoc = await store.findApiKeyByHash(sha256Hex(token));
    if (!keyDoc) {
      throw new ApiError(401, "unauthorized", "API key tidak dikenal");
    }
    const limit = await apiKeyLimiter.check(
      `v1:delete:${keyDoc.id}`,
      60,
      60_000,
    );
    if (!limit.allowed) {
      return rateLimitResponse(limit.retryAfterSeconds);
    }
    const asset = await store.getAsset(params.assetId);
    if (!asset || asset.projectId !== keyDoc.projectId) {
      throw new ApiError(404, "asset_not_found", "Aset tidak ditemukan");
    }
    try {
      await deleteObjects([asset.storageKey]);
    } catch {
      // Ignore: object already gone / storage unavailable.
    }
    await store.deleteAsset(asset.id);
    return jsonOk({ deleted: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
