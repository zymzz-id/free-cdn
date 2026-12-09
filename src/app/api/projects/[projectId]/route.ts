import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { verifyIdToken, type VerifiedUser } from "@/lib/firebase-admin";
import { getStore, type DataStore } from "@/lib/data";
import { deleteObjects } from "@/lib/storage";
import type { ProjectDoc } from "@/types/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * An allowed origin entry is one of:
 * - "*" (public)
 * - "*.domain.com" (any subdomain; apex itself is NOT matched)
 * - "https://host[:port]" (exact origin; http only for localhost dev)
 * (Local copy — route files stay self-contained; same rule as ../route.)
 */
function isValidOriginEntry(value: string): boolean {
  const v = value.trim();
  if (v === "*") return true;
  if (/^\*\.[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v)) return true;
  try {
    const url = new URL(v);
    if (url.search || url.hash || url.pathname !== "/") return false;
    if (url.protocol === "https:") return url.hostname.length > 0;
    if (url.protocol === "http:") {
      return (
        url.hostname === "localhost" ||
        url.hostname === "127.0.0.1" ||
        url.hostname === "[::1]"
      );
    }
    return false;
  } catch {
    return false;
  }
}

const patchProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    allowedOrigins: z.array(z.string().min(1).max(200)).max(50).optional(),
  })
  .refine((v) => v.name !== undefined || v.allowedOrigins !== undefined, {
    message: "Setidaknya satu field (name / allowedOrigins) harus diisi",
  });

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

async function readJsonBody<T>(
  req: NextRequest,
  schema: z.ZodType<T>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "Body harus berupa JSON yang valid");
  }
  return schema.parse(raw);
}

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
): Promise<{ user: VerifiedUser; store: DataStore; project: ProjectDoc }> {
  const user = await verifyIdToken(bearerToken(req));
  if (!user) {
    throw new ApiError(
      401,
      "unauthorized",
      "Missing atau invalid Firebase ID token",
    );
  }
  const store = await getStore();
  const project = await store.getProjectById(projectId);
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
  return { user, store, project };
}

/** GET /api/projects/[projectId] — auth + ownership. */
export async function GET(
  req: NextRequest,
  { params }: { params: { projectId: string } },
): Promise<NextResponse> {
  try {
    const { project } = await requireOwnedProject(req, params.projectId);
    return jsonOk({ project });
  } catch (err) {
    return errorResponse(err);
  }
}

/** PATCH /api/projects/[projectId] — rename / change allowedOrigins. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { projectId: string } },
): Promise<NextResponse> {
  try {
    const { store, project } = await requireOwnedProject(req, params.projectId);
    const body = await readJsonBody(req, patchProjectSchema);
    if (
      body.allowedOrigins !== undefined &&
      !body.allowedOrigins.every(isValidOriginEntry)
    ) {
      throw new ApiError(
        400,
        "invalid_origin",
        "allowedOrigins harus berisi '*' | 'https://domain' | '*.domain.com'",
      );
    }
    const patch: { name?: string; allowedOrigins?: string[] } = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.allowedOrigins !== undefined) {
      patch.allowedOrigins = [...new Set(body.allowedOrigins)];
    }
    const updated = await store.updateProject(project.id, patch);
    if (!updated) {
      throw new ApiError(404, "project_not_found", "Project tidak ditemukan");
    }
    return jsonOk({ project: updated });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * DELETE /api/projects/[projectId] — delete every asset (storage + docs)
 * then the project itself.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { projectId: string } },
): Promise<NextResponse> {
  try {
    const { store, project } = await requireOwnedProject(req, params.projectId);
    const assets = await store.listAssets(project.id);
    const keys = assets.map((a) => a.storageKey);
    if (keys.length > 0) {
      try {
        await deleteObjects(keys);
      } catch {
        // Ignore: storage already gone / unavailable; docs are still removed.
      }
    }
    for (const asset of assets) {
      await store.deleteAsset(asset.id);
    }
    await store.deleteProject(project.id);
    return jsonOk({ deleted: true });
  } catch (err) {
    return errorResponse(err);
  }
}
