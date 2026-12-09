import { NextResponse, type NextRequest } from "next/server";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { getStore } from "@/lib/data";
import { deleteObjects } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * DELETE /api/public/assets/[deleteToken]
 * Delete a public asset with its secret delete token (no auth needed).
 * Storage deletion is best-effort — an already-gone object must not fail
 * the request — then the document is removed.
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: { deleteToken: string } },
): Promise<NextResponse> {
  try {
    const store = await getStore();
    const asset = await store.getAssetByDeleteToken(params.deleteToken);
    if (!asset) {
      throw new ApiError(404, "asset_not_found", "Aset tidak ditemukan");
    }
    try {
      await deleteObjects([asset.storageKey]);
    } catch {
      // Ignore: object already gone, or storage unavailable in demo mode.
    }
    await store.deleteAsset(asset.id);
    return jsonOk({ deleted: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
