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
 * POST /api/projects/[projectId]/purge
 * Bump the project's cacheVersion by 1, which invalidates every cached
 * copy at once (the version is part of each asset's ETag).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } },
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
    const nextVersion = project.cacheVersion + 1;
    const updated = await store.updateProject(project.id, {
      cacheVersion: nextVersion,
    });
    return jsonOk({ cacheVersion: updated?.cacheVersion ?? nextVersion });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
