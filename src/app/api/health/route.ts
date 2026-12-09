import { NextResponse } from "next/server";
import { getEnv, isDemoMode } from "@/lib/env";
import { getAdminDb } from "@/lib/firebase-admin";
import { isStorageConfigured } from "@/lib/storage";
import { jsonOk } from "@/lib/api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/health
 * Liveness/status probe. Never throws when env is empty: every check is
 * individually guarded and the endpoint always answers 200 in demo mode.
 */
export async function GET(): Promise<NextResponse> {
  let firebase = false;
  try {
    firebase = getAdminDb() !== null;
  } catch {
    firebase = false;
  }
  let storage = false;
  try {
    storage = isStorageConfigured();
  } catch {
    storage = false;
  }
  let demoMode = true;
  try {
    demoMode = isDemoMode(getEnv());
  } catch {
    demoMode = true;
  }
  return jsonOk({
    status: demoMode ? "demo" : "ok",
    demoMode,
    firebase,
    storage,
    timestamp: new Date().toISOString(),
  });
}
