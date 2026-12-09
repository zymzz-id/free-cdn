import { createHash } from "node:crypto";
import { ApiError } from "./api-error";

/**
 * CDN helpers shared by the /cdn/* route handlers (worker B/C contract).
 */

/**
 * Deterministic ETag for a served asset:
 * `v{cacheVersion}-{sha1(storageKey + query)}` (weak-tag format `"..."`).
 * Bumping a project's cacheVersion invalidates every cached copy at once;
 * the query string (transform params) makes each variant distinct.
 */
export function buildEtag(
  cacheVersion: number,
  storageKey: string,
  query = "",
): string {
  const hash = createHash("sha1")
    .update(`${storageKey}?${query}`)
    .digest("hex")
    .slice(0, 16);
  return `"v${cacheVersion}-${hash}"`;
}

/**
 * Hotlink check. Returns true when the request origin/referer is allowed.
 * - Empty `allowedOrigins` means "public" (allow all).
 * - `"*"` allows all.
 * - `"*.domain.com"` matches any subdomain of domain.com (not the apex).
 * - Exact origins match the full origin string (scheme + host + port).
 */
export function matchesHotlink(
  originOrReferer: string | null | undefined,
  allowedOrigins: string[],
): boolean {
  if (allowedOrigins.length === 0) return true;
  if (allowedOrigins.includes("*")) return true;
  if (!originOrReferer) return false;
  let originHost: string;
  try {
    originHost = new URL(originOrReferer).host.toLowerCase();
  } catch {
    originHost = originOrReferer.toLowerCase();
  }
  for (const allowed of allowedOrigins) {
    const rule = allowed.trim().toLowerCase();
    if (rule === "*") return true;
    if (rule.startsWith("*.")) {
      const suffix = rule.slice(1); // ".domain.com"
      if (originHost.endsWith(suffix) && originHost !== suffix.slice(1)) {
        return true;
      }
      continue;
    }
    // Exact origin (with scheme) or bare host.
    if (rule === originOrReferer.toLowerCase()) return true;
    try {
      if (new URL(rule).host.toLowerCase() === originHost) return true;
    } catch {
      if (rule === originHost) return true;
    }
  }
  return false;
}
