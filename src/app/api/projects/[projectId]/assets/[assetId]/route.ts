import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { sanitizeFilename } from "@/lib/formatters";
import { verifyIdToken, type VerifiedUser } from "@/lib/firebase-admin";
import { getStore, type DataStore } from "@/lib/data";
import { deleteObjects } from "@/lib/storage";
import type { AssetDoc, ProjectDoc, UpdateAssetPatch } from "@/types/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

const patchAssetSchema = z
  .object({
    originalName: z.string().min(1).max(200).optional(),
    folderPath: folderPathSchema.optional(),
  })
  .refine(
    (v) => v.originalName !== undefined || v.folderPath !== undefined,
    {
      message:
        "Setidaknya satu field (originalName / folderPath) harus diisi",
    },
  );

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

async function requireOwnedAsset(
  req: NextRequest,
  projectId: string,
  assetId: string,
): Promise<{
  user: VerifiedUser;
  store: DataStore;
  project: ProjectDoc;
  asset: AssetDoc;
}> {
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
  const asset = await store.getAsset(assetId);
  if (!asset || asset.projectId !== project.id) {
    throw new ApiError(404, "asset_not_found", "Aset tidak ditemukan");
  }
  return { user, store, project, asset };
}

/**
 * PATCH /api/projects/[projectId]/assets/[assetId]
 * Rename / move an asset's metadata. NOTE: UpdateAssetPatch has no
 * `originalName` field, so a rename updates the stored `filename`
 * (sanitized new name); the storage key and cdnUrl are unchanged.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { projectId: string; assetId: string } },
): Promise<NextResponse> {
  try {
    const { store, asset } = await requireOwnedAsset(
      req,
      params.projectId,
      params.assetId,
    );
    const body = await readJsonBody(req, patchAssetSchema);
    const patch: UpdateAssetPatch = {};
    if (body.originalName !== undefined) {
      patch.filename = sanitizeFilename(body.originalName);
    }
    if (body.folderPath !== undefined) {
      patch.folderPath = body.folderPath;
    }
    const updated = await store.updateAsset(asset.id, patch);
    if (!updated) {
      throw new ApiError(404, "asset_not_found", "Aset tidak ditemukan");
    }
    return jsonOk({ asset: updated });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * DELETE /api/projects/[projectId]/assets/[assetId]
 * Remove from storage (best-effort) + document. The store decrements the
 * project's counters itself inside deleteAsset.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { projectId: string; assetId: string } },
): Promise<NextResponse> {
  try {
    const { store, asset } = await requireOwnedAsset(
      req,
      params.projectId,
      params.assetId,
    );
    try {
      await deleteObjects([asset.storageKey]);
    } catch {
      // Ignore: object already gone / storage unavailable.
    }
    await store.deleteAsset(asset.id);
    return jsonOk({ deleted: true });
  } catch (err) {
    return errorResponse(err);
  }
}
