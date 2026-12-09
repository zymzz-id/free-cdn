import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { getEnv } from "@/lib/env";
import { generateDeleteToken } from "@/lib/crypto";
import { sanitizeFilename, buildCdnUrl } from "@/lib/formatters";
import { verifyIdToken, type VerifiedUser } from "@/lib/firebase-admin";
import { getStore, type DataStore } from "@/lib/data";
import type { ProjectDoc } from "@/types/firestore";
import { isStorageConfigured, headObject } from "@/lib/storage";
import { MAX_PROJECT_FILE_BYTES, validateUpload } from "@/lib/image-optimizer";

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

const confirmBodySchema = z.object({
  key: z.string().min(1).max(500),
  originalName: z.string().min(1).max(200),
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

/**
 * POST /api/projects/[projectId]/upload/confirm
 * Authenticated project upload, step 2: verify the object in R2 (HEAD +
 * size match, max 250 MB), then index it. The store increments the
 * project's totalAssets / totalStorageBytes itself inside createAsset —
 * routes must NOT update the counters separately.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } },
): Promise<NextResponse> {
  try {
    const { user, store, project } = await requireOwnedProject(
      req,
      params.projectId,
    );
    const body = await readJsonBody(req, confirmBodySchema);

    if (!body.key.startsWith(`${project.slug}/`)) {
      throw new ApiError(
        400,
        "invalid_key",
        `Key harus diawali '${project.slug}/' (upload project ini)`,
      );
    }

    if (!isStorageConfigured()) {
      throw new ApiError(
        503,
        "storage_not_configured",
        "MODE DEMO: object storage (R2) belum dikonfigurasi — upload dinonaktifkan. Lengkapi env R2 untuk mengaktifkan upload.",
      );
    }

    const head = await headObject(body.key);
    if (!head) {
      throw new ApiError(
        400,
        "upload_not_found",
        "File upload tidak ditemukan di storage — pastikan PUT ke uploadUrl sudah selesai",
      );
    }
    if (head.size !== body.size || head.size > MAX_PROJECT_FILE_BYTES) {
      throw new ApiError(
        400,
        "size_mismatch",
        `Ukuran file di storage (${head.size} byte) tidak cocok dengan yang dilaporkan (${body.size} byte) atau melebihi batas 250 MB`,
      );
    }

    // Throws ApiError 415 (MIME) / 413 (size) on failure.
    validateUpload({
      mimeType: body.mimeType,
      size: head.size,
      authenticated: true,
    });

    const asset = await store.createAsset({
      filename: sanitizeFilename(body.originalName),
      originalName: body.originalName,
      mimeType: body.mimeType,
      size: head.size,
      storageKey: body.key,
      cdnUrl: buildCdnUrl(cdnBase(), null, body.key),
      deleteToken: generateDeleteToken(),
      folderPath: body.folderPath ?? "/",
      projectId: project.id,
      userId: user.uid,
    });

    return jsonOk({ asset, cdnUrl: asset.cdnUrl }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
