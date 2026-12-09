# Free & Open CDN

Production-grade **free** CDN & cloud asset platform: upload, optimize, and
serve assets globally — no billing, no credit card.

- **Stack:** Next.js 14.2.35 · React 18.3.1 · TypeScript (strict) · Tailwind CSS v3.4
- **Auth & data:** Firebase Auth (Google / GitHub) + Firestore
- **Storage & delivery:** Cloudflare R2 (S3-compatible) + presigned direct upload
- **Image pipeline:** sharp (on-the-fly resize / format / quality)
- **Observability:** usage metrics, API keys, hotlink protection, ETags

> **Assumptions (coordinator decisions, recorded here):**
> - Next.js **14.2.35, not 15** — chosen for a stable build in this VM.
> - **Config file note:** the task asked for `next.config.ts`, but Next.js 14
>   does **not** support a TypeScript config file (`next build` fails with
>   "Configuring Next.js via 'next.config.ts' is not supported" — TS config
>   arrived in Next 15). Only `next.config.mjs` exists now (canonical);
>   reintroduce `next.config.ts` when upgrading to Next 15.
> - **CORS note (koordinator):** `next.config.mjs` sengaja TIDAK menyetel
>   `Access-Control-Allow-Origin: *` untuk `/cdn/*` — CORS + hotlink guard
>   diatur dinamis oleh route CDN per project, dan header statis `*` akan
>   melemahkannya.
> - Tailwind CSS **v3.4** (`tailwind.config.js` + `postcss.config.js`), not v4.
> - Dark theme `#09090b`, accents emerald `#10b981` & cyan `#06b6d4`,
>   fonts Inter + JetBrains Mono.
> - **Demo mode by default:** with no credentials configured the app runs
>   entirely in-memory (MockStore) and serves demo data. No Firebase/R2
>   calls are attempted, and uploads return a clear `503 storage_not_configured`.

## Architecture

```
Browser (Firebase client SDK, Google/GitHub sign-in)
  │  presigned PUT (direct to R2, no server bandwidth)
  ▼
Cloudflare R2 ──► /cdn/* route ──► sharp transform (?w=&h=&fit=&q=&f=)
                    (ETag, cache headers, hotlink check, rate limit)
  │
  ▼ (metadata only)
Next.js API routes (/api/*) ──► Firestore (via Firebase Admin SDK)
  │    auth: Firebase ID token or `fcdn_live_…` API key (sha256 stored)
  ▼
Dashboard (projects, assets, API keys, analytics)
```

### Key modules (`src/lib/`)

| Module | Purpose |
| --- | --- |
| `env.ts` | zod-validated env; `isDemoMode()`, `demoModeReason()` |
| `data.ts` | `DataStore` contract, `MockStore` (in-memory) + `FirestoreStore`, `getStore()` |
| `storage.ts` | R2 S3 client, `presignPut`, `headObject`, `getObjectBuffer/Stream`, `deleteObjects` |
| `firebase.ts` / `firebase-admin.ts` | Lazy client/Admin SDK, `verifyIdToken()` |
| `image-optimizer.ts` | MIME whitelist (§5A), 50/250 MB limits, `parseTransformParams`, `transformImage` (sharp) |
| `cdn.ts` | `buildEtag` (`v{cacheVersion}-{sha1}`), `matchesHotlink` (wildcard `*.domain.com`) |
| `crypto.ts` | `generateApiKey` (`fcdn_live_…`), sha256, `slugify`, reserved slugs |
| `rate-limit.ts` | In-memory sliding-window limiter, `getClientIp` |
| `formatters.ts` | `formatBytes`, `sanitizeFilename`, `buildCdnUrl`, embed snippets |
| `api-error.ts` | `ApiError`, `apiErrorResponse`, `jsonOk` |

### Firestore rules

- Authenticated users may **read** their own `projects` / `assets` / `apiKeys` /
  `usageMetrics` in real time.
- **All client writes to `assets`, `apiKeys`, `usageMetrics` are blocked**
  (`allow write: if false`) — writes go through server API routes only.
- `projects` may be created/updated by their owner only; deletion is
  server-side (must purge R2 objects + keys).
- See `firestore.rules` and `firestore.indexes.json`.

## Quick start

```bash
cp .env.example .env.local   # fill in credentials (see docs/SETUP.md)
npm install
npm run dev                  # http://localhost:3000
npm run check                # tsc --noEmit
npm test                     # tsx --test tests/*.test.ts
npm run build                # production build
```

## Credentials still needed (nothing is hardcoded)

1. **Firebase project** + web app config + service-account key, with
   Google and GitHub OAuth providers enabled.
2. **Cloudflare R2 bucket** + API token (read/write on that bucket) +
   public/custom domain (`R2_PUBLIC_URL`).
3. **Domain** for the app itself (`NEXT_PUBLIC_APP_URL`).
4. *(Optional)* Upstash Redis for shared rate limiting across replicas.

Full steps: [`docs/SETUP.md`](docs/SETUP.md).

## Project structure

```
src/
  app/            # Next.js App Router (layout, globals.css; routes by other workers)
  types/          # Firestore DTOs (UserDoc, ProjectDoc, AssetDoc, ApiKeyDoc, UsageMetricDoc)
  lib/            # Core libs (this worker: scaffold + core libs)
tests/            # node:test suites (tsx --test, no Firebase/R2 needed)
firestore.rules / firestore.indexes.json
```

## License

Open — free to use, self-host, and modify.
