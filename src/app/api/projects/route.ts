import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiErrorResponse, jsonOk } from "@/lib/api-error";
import { isDemoMode } from "@/lib/env";
import { slugify, isReservedSlug } from "@/lib/crypto";
import { verifyIdToken, type VerifiedUser } from "@/lib/firebase-admin";
import { getStore } from "@/lib/data";
import { DEMO_PROJECT } from "@/lib/mock";
import { PROJECT_SLUG_PATTERN } from "@/types/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: z.string().min(1).max(40).optional(),
  allowedOrigins: z.array(z.string().min(1).max(200)).max(50).optional(),
});

/**
 * An allowed origin entry is one of:
 * - "*" (public)
 * - "*.domain.com" (any subdomain; apex itself is NOT matched)
 * - "https://host[:port]" (exact origin; http only for localhost dev)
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

function validateSlug(rawSlug: string): string {
  const slug = slugify(rawSlug);
  if (slug.length < 3 || slug.length > 40 || !PROJECT_SLUG_PATTERN.test(slug)) {
    throw new ApiError(
      400,
      "invalid_slug",
      "Slug harus 3-40 karakter, huruf kecil, angka, dan strip (-) saja",
    );
  }
  if (isReservedSlug(slug)) {
    throw new ApiError(400, "invalid_slug", `Slug '${slug}' tidak boleh dipakai`);
  }
  return slug;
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

/**
 * GET /api/projects
 * List the caller's projects. In demo mode without a valid Firebase ID
 * token, returns the mock project owned by 'demo-user' (flagged demoMode).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const user: VerifiedUser | null = await verifyIdToken(bearerToken(req));
    const store = await getStore();
    if (user) {
      const projects = await store.listProjects(user.uid);
      return jsonOk({ projects, demoMode: isDemoMode() });
    }
    if (isDemoMode()) {
      return jsonOk({ projects: [DEMO_PROJECT], demoMode: true });
    }
    throw new ApiError(
      401,
      "unauthorized",
      "Missing atau invalid Firebase ID token",
    );
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * POST /api/projects
 * Create a project. Slug is derived from `slug` (or `name`), slugified,
 * then validated (3-40 chars, ^[a-z0-9-]+$, not reserved) and checked for
 * uniqueness per user (409 on conflict).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const user = await verifyIdToken(bearerToken(req));
    if (!user) {
      throw new ApiError(
        401,
        "unauthorized",
        "Missing atau invalid Firebase ID token",
      );
    }
    const body = await readJsonBody(req, createProjectSchema);
    const slug = validateSlug(body.slug ?? body.name);
    const allowedOrigins = body.allowedOrigins ?? [];
    if (!allowedOrigins.every(isValidOriginEntry)) {
      throw new ApiError(
        400,
        "invalid_origin",
        "allowedOrigins harus berisi '*' | 'https://domain' | '*.domain.com'",
      );
    }
    const store = await getStore();
    const existing = await store.getProjectBySlug(user.uid, slug);
    if (existing) {
      throw new ApiError(
        409,
        "slug_taken",
        `Slug '${slug}' sudah dipakai di project lain`,
      );
    }
    let project;
    try {
      project = await store.createProject(user.uid, {
        name: body.name,
        slug,
        allowedOrigins: [...new Set(allowedOrigins)],
      });
    } catch (err) {
      if (
        err instanceof Error &&
        err.message.includes("already exists")
      ) {
        throw new ApiError(
          409,
          "slug_taken",
          `Slug '${slug}' sudah dipakai di project lain`,
        );
      }
      throw err;
    }
    return jsonOk({ project }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
