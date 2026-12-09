# Setup — Free & Open CDN

## 1. Prerequisites

- Node.js 20+ (Node 24 verified in this VM)
- npm
- A Firebase project, a Cloudflare account with R2, and a domain (all free tiers)

## 2. Local setup

```bash
cd free-cdn
cp .env.example .env.local
npm install
npm run dev        # http://localhost:3000
```

Without any credentials the app runs in **demo mode**: in-memory data,
demo project + 2 demo assets, uploads disabled with a clear 503.
This is intentional — nothing crashes on missing env.

## 3. Firebase

1. Create a project at <https://console.firebase.google.com/>.
2. **Build > Authentication > Sign-in method**: enable **Google** and
   **GitHub** (GitHub needs a GitHub OAuth App: client ID + secret from
   GitHub Settings > Developer settings > OAuth Apps; callback URL is
   `https://<project-id>.firebaseapp.com/__/auth/handler`).
3. **Project settings > Your apps > Web app**: copy the config values into
   `NEXT_PUBLIC_FIREBASE_*` in `.env.local`.
4. **Project settings > Service accounts > Generate new private key**:
   copy `project_id` → `FIREBASE_PROJECT_ID`, `client_email` →
   `FIREBASE_CLIENT_EMAIL`, `private_key` → `FIREBASE_PRIVATE_KEY`
   (keep the literal `\n` escapes — the code converts them).
5. **Build > Firestore Database**: create the database (production mode).
6. Deploy rules + indexes:
   ```bash
   npx firebase-tools deploy --only firestore:rules,firestore:indexes
   # or: firebase deploy --only firestore
   ```
   The files are `firestore.rules` and `firestore.indexes.json`.

## 4. Cloudflare R2

1. Cloudflare Dashboard > **R2 > Create bucket** (e.g. `free-cdn-assets`).
2. **R2 > Manage R2 API Tokens > Create API Token** with Object Read &
   Write on that bucket → `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
   Account ID is shown on the R2 overview page → `R2_ACCOUNT_ID`.
3. Public access — pick one and set it as `R2_PUBLIC_URL` (no trailing slash):
   - **Custom domain (recommended):** R2 bucket > Settings > Custom Domains,
     e.g. `https://cdn.example.com` (DNS is managed automatically).
   - Or the auto `https://<bucket>.<account-id>.r2.dev` public URL
     (enable it under bucket Settings > Public URL).
4. CORS on the bucket (needed for browser direct upload via presigned PUT):
   allow `PUT` from your app origin (`https://your-app.com`, plus
   `http://localhost:3000` for local dev).

## 5. Domain (app)

Point your domain at the hosting of your choice (Vercel / VPS) and set
`NEXT_PUBLIC_APP_URL=https://your-app.com`. For local dev leave it empty
(defaults to `http://localhost:3000`).

## 6. Optional: Upstash Redis (rate limiting)

Without it, rate limiting is in-memory per instance (fine for a single
instance). For multi-instance deployments create a free Upstash Redis
database and set `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`.

## 7. Verify

```bash
npm run check   # tsc --noEmit — must pass
npm test        # tsx --test tests/*.test.ts — all suites green
npm run build   # production build
```

Then smoke-test: sign in with Google, create a project, upload an image,
open its CDN URL with `?w=800&f=webp`, and confirm the transformed image
loads with an `ETag` header.

## 8. Going live checklist

- [ ] `.env.local` filled (never commit it; rotate any leaked key)
- [ ] Firestore rules + indexes deployed
- [ ] R2 bucket + token + public URL working (presigned PUT succeeds)
- [ ] OAuth providers (Google/GitHub) enabled and tested
- [ ] Public HTTPS webhooks/URLs reachable (no localhost in prod env)
- [ ] Rate limits sane for your traffic; Upstash configured if multi-instance
