import { NextResponse, type NextRequest } from "next/server";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { verifyIdToken, type VerifiedUser } from "@/lib/firebase-admin";
import { getStore, type DataStore } from "@/lib/data";
import { isDemoMode } from "@/lib/env";
import { DEMO_ASSETS, DEMO_PROJECT } from "@/lib/mock";
import type { AssetDoc, ProjectDoc } from "@/types/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(req: NextRequest): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

async function requireOwnedProject(
  req: NextRequest,
  projectId: string,
): Promise<{ store: DataStore; project: ProjectDoc; isDemoSeed: boolean }> {
  const user: VerifiedUser | null = await verifyIdToken(bearerToken(req));
  const store = await getStore();
  let project = await store.getProjectById(projectId);
  // Project demo tidak tersimpan di MockStore (hanya konstanta DEMO_PROJECT
  // di mock.ts, sama seperti yang dikembalikan GET /api/projects di mode demo).
  if (!project && isDemoMode() && projectId === DEMO_PROJECT.id) {
    return { store, project: DEMO_PROJECT, isDemoSeed: true };
  }
  if (!project) {
    throw new ApiError(404, "project_not_found", "Project tidak ditemukan");
  }
  if (user) {
    if (project.userId !== user.uid) {
      throw new ApiError(
        403,
        "forbidden",
        "Project ini bukan milik user tersebut",
      );
    }
    return { store, project, isDemoSeed: false };
  }
  // Mode demo: tanpa token Firebase yang valid, izinkan bila project demo milik 'demo-user'.
  if (isDemoMode() && project.userId === "demo-user") {
    return { store, project, isDemoSeed: false };
  }
  throw new ApiError(
    401,
    "unauthorized",
    "Missing atau invalid Firebase ID token",
  );
}

/**
 * GET /api/projects/[projectId]/assets
 * Daftar aset project milik user. Query opsional:
 * - folderPath (default: semua folder; bila diisi, hanya folder itu)
 * - q (cari di originalName / filename, case-insensitive)
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { projectId: string } },
): Promise<NextResponse> {
  try {
    const { store, project, isDemoSeed } = await requireOwnedProject(
      req,
      params.projectId,
    );
    const url = new URL(req.url);
    const folderPath = url.searchParams.get("folderPath") ?? undefined;
    const q = url.searchParams.get("q")?.trim().toLowerCase() || undefined;
    let assets: AssetDoc[] = isDemoSeed
      ? DEMO_ASSETS.filter(
          (a) => folderPath === undefined || a.folderPath === folderPath,
        )
      : await store.listAssets(project.id, folderPath);
    if (q) {
      assets = assets.filter(
        (a) =>
          a.originalName.toLowerCase().includes(q) ||
          a.filename.toLowerCase().includes(q),
      );
    }
    return jsonOk({ assets, total: assets.length, demoMode: isDemoMode() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
