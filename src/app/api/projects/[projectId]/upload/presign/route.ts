import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { getEnv } from "@/lib/env";
import { generateId } from "@/lib/crypto";
import { sanitizeFilename, sanitizeStorageKey, buildCdnUrl } from "@/lib/formatters";
import { verifyIdToken, type VerifiedUser } from "@/lib/firebase-admin";
import { getStore, type DataStore } from "@/lib/data";
import type { ProjectDoc } from "@/types/firestore";
import { isStorageConfigured, presignPut } from "@/lib/storage";
import { validateUpload } from "@/lib/image-optimizer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRESIGN_EXPIRES_IN_SECONDS = 3600;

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

const presignBodySchema = z.object({
  filename: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(100),
  size: z.number().int().positive(),
  folderPath: folderPathSchema.optional(),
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

function buildProjectKey(
  slug: string,
  folderPath: string,
  filename: string,
): string {
  const folder = folderPath.replace(/^\/+|\/+$/g, "");
  const raw = folder
    ? `${slug}/${folder}/${generateId()}-${sanitizeFilename(filename)}`
    : `${slug}/${generateId()}-${sanitizeFilename(filename)}`;
  return sanitizeStorageKey(raw);
}

/**
 * POST /api/projects/[projectId]/upload/presign
 * Authenticated project upload, step 1 (limit 250 MB).
 * Key: `<projectSlug>/<folder>/<uuid>-<file>` (folder omitted at root).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } },
): Promise<NextResponse> {
  try {
    const { project } = await requireOwnedProject(req, params.projectId);
    const body = await readJsonBody(req, presignBodySchema);

    if (!isStorageConfigured()) {
      throw new ApiError(
        503,
        "storage_not_configured",
        "MODE DEMO: object storage (R2) belum dikonfigurasi — upload dinonaktifkan. Lengkapi env R2 untuk mengaktifkan upload.",
      );
    }

    // Throws ApiError 415 (MIME) / 413 (size > 250 MB) / 400 (empty).
    validateUpload({
      mimeType: body.mimeType,
      size: body.size,
      authenticated: true,
    });

    const key = buildProjectKey(
      project.slug,
      body.folderPath ?? "/",
      body.filename,
    );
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
