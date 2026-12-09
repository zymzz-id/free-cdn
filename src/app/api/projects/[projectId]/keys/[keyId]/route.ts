import { NextResponse, type NextRequest } from "next/server";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { verifyIdToken } from "@/lib/firebase-admin";
import { getStore } from "@/lib/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(req: NextRequest): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

/**
 * DELETE /api/projects/[projectId]/keys/[keyId]
 * Revoke an API key (auth + project ownership; the key must belong to
 * this project, otherwise 404 so project membership is not leaked).
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { projectId: string; keyId: string } },
): Promise<NextResponse> {
  try {
    const user = await verifyIdToken(bearerToken(req));
    if (!user) {
      throw new ApiError(
        401,
        "unauthorized",
        "Missing atau invalid Firebase ID token",
      );
    }
    const store = await getStore();
    const project = await store.getProjectById(params.projectId);
    if (!project) {
      throw new ApiError(404, "project_not_found", "Project tidak ditemukan");
    }
    if (project.userId !== user.uid) {
      throw new ApiError(
        403,
        "forbidden",
        "Project ini bukan milik user tersebut",
      );
    }
    const keys = await store.listApiKeys(project.id);
    if (!keys.some((k) => k.id === params.keyId)) {
      throw new ApiError(404, "api_key_not_found", "API key tidak ditemukan");
    }
    await store.deleteApiKey(params.keyId);
    return jsonOk({ deleted: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
