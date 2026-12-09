import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { generateApiKey } from "@/lib/crypto";
import { verifyIdToken, type VerifiedUser } from "@/lib/firebase-admin";
import { getStore, type DataStore } from "@/lib/data";
import type { ProjectDoc } from "@/types/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createKeySchema = z.object({
  name: z.string().trim().min(1).max(100),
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

/**
 * GET /api/projects/[projectId]/keys
 * List API keys. Only safe-to-display fields are returned — never the
 * key hash or the raw secret.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { projectId: string } },
): Promise<NextResponse> {
  try {
    const { store, project } = await requireOwnedProject(req, params.projectId);
    const keys = await store.listApiKeys(project.id);
    return jsonOk({
      keys: keys.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        createdAt: k.createdAt,
        lastUsedAt: k.lastUsedAt,
      })),
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * POST /api/projects/[projectId]/keys
 * Create an API key. Only the sha256 hash + prefix are stored; the raw
 * key is returned ONCE in this response and can never be retrieved again.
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
    const body = await readJsonBody(req, createKeySchema);
    const generated = generateApiKey();
    const record = await store.createApiKeyRecord({
      name: body.name,
      keyHash: generated.keyHash,
      prefix: generated.prefix,
      projectId: project.id,
      userId: user.uid,
    });
    return jsonOk(
      {
        key: generated.key,
        keyId: record.id,
        prefix: generated.prefix,
        warning:
          "Simpan key ini sekarang — key lengkap hanya ditampilkan sekali dan tidak dapat dilihat lagi.",
      },
      201,
    );
  } catch (err) {
    return errorResponse(err);
  }
}
