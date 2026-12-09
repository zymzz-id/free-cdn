import { NextResponse, type NextRequest } from "next/server";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { verifyIdToken, type VerifiedUser } from "@/lib/firebase-admin";
import { getStore, type DataStore } from "@/lib/data";
import { isDemoMode } from "@/lib/env";
import { DEMO_PROJECT } from "@/lib/mock";
import type { ProjectDoc } from "@/types/firestore";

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
  // Lihat catatan di route assets: project demo hanya konstanta DEMO_PROJECT.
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
 * GET /api/projects/[projectId]/metrics?days=30
 * Metrik penggunaan harian project (bandwidth, request, cache hit).
 * Di mode demo, kembalikan array kosong yang jujur (bukan data palsu).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { projectId: string } },
): Promise<NextResponse> {
  try {
    const { store, project } = await requireOwnedProject(
      req,
      params.projectId,
    );
    const url = new URL(req.url);
    const rawDays = Number(url.searchParams.get("days") ?? "30");
    const days = Number.isFinite(rawDays)
      ? Math.min(90, Math.max(1, Math.floor(rawDays)))
      : 30;
    const metrics = await store.getMetrics(project.id, days);
    const totals = metrics.reduce(
      (acc, m) => ({
        bandwidthBytes: acc.bandwidthBytes + m.bandwidthBytes,
        requestCount: acc.requestCount + m.requestCount,
        cacheHits: acc.cacheHits + m.cacheHits,
      }),
      { bandwidthBytes: 0, requestCount: 0, cacheHits: 0 },
    );
    return jsonOk({ metrics, totals, days, demoMode: isDemoMode() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
