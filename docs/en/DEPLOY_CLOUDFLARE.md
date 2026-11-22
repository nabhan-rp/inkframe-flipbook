# InkFrame Flipbook — Cloudflare Edge Deployment Guide (English Edition)

> **Other Editions:** [Executive Summary & Bilingual Overview (`docs/DEPLOY_CLOUDFLARE.md`)](../DEPLOY_CLOUDFLARE.md) · [Edisi Bahasa Indonesia (`docs/id/DEPLOY_CLOUDFLARE.md`)](../id/DEPLOY_CLOUDFLARE.md)

This guide explains how to deploy **InkFrame Flipbook** entirely on **Cloudflare infrastructure** using **Workers**, **Workers Static Assets (`ASSETS`)**, **Cloudflare D1**, **Cloudflare R2**, and **Cloudflare Workers KV** in `'auto'` runtime mode—with zero external VPS, Docker, or PostgreSQL hosts required.

---

## 1. Architecture Overview

In 100% Cloudflare mode, every tier of InkFrame Flipbook runs inside Cloudflare's edge network:

1. **Frontend SPA (`ASSETS`)**: Built by Vite (`npm run build` → `dist/`) and served directly from Cloudflare's edge with `not_found_handling = "single-page-application"`. Requests matching `/api/*` are intercepted first by the Worker (`run_worker_first = ["/api/*"]`).
2. **Edge API Dispatcher (`workers/index.ts` → `src/lib/edgeRuntimeApi.ts`)**: Runs in V8 Isolates with Web Standards (`fetch`, `crypto.subtle` RS256 verification, `JSZip`), supporting full catalog CRUD, `.ifbk` export/import, Interactive 3D Reader play sessions, Blog & Comments, Gamification & Leaderboard, Admin Governance Matrix, Backup Management, and AI endpoints.
3. **Cloudflare D1 (`env.DB`)**: 18-table serverless SQLite database defined in `drizzle/d1-schema.sql`, automatically seeded on initial boot via `ensureD1Seeded(d1)`.
4. **Cloudflare R2 (`env.MEDIA_BUCKET`)**: Stores uploaded Studio images/audio (`cdn_media/<assetKey>`) and `.ifbk` backup archives (`backups/<uid>/<filename>.ifbk`) with zero egress fees.
5. **Cloudflare Workers KV (`env.INKFRAME_KV`)**: Accelerates reads and maintains edge state across three layers:
   - **Security & Configuration Cache**: Firebase JWKS public keys (`auth:firebase:jwks`), governance toggles (`cfg:capabilities`), runtime overrides (`cfg:runtime_overrides`), and CDN lookup descriptors (`cdn:meta:<assetKey>`, `cdn:drive:<fileId>`).
   - **Public Read-Through Feed Cache**: Public comic catalog (`cache:comics:public`) and published blog feed (`cache:blog:public`), automatically invalidated on Admin/Developer writes or CDN Purge.
   - **Play Session Fast Path**: Active reader bookmarks/story variables (`session:<uid>:<comicId>`) cached for 30 days in KV and persisted simultaneously to D1 `play_sessions`.

---

## 2. Understanding `'auto'` Runtime Mode

The unified config resolver (`src/lib/runtimeConfig.ts`) evaluates three layers in strict priority order:

```
Environment Variables / Worker Bindings  →  inkframe.config.json  →  Admin Console Override  →  'auto' defaults
```

When `wrangler.toml` keeps:

```toml
[vars]
RUNTIME_MODE = "auto"
DB_DRIVER = "auto"
STORAGE_DRIVER = "auto"
```

the Worker resolves behavior dynamically:

| Condition | Active Runtime | Active DB | Active Storage | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `DB` + `MEDIA_BUCKET` + `INKFRAME_KV` bound, `ORIGIN_API_BASE` unset | `standalone` | `d1` | `r2` | **Recommended 100% Cloudflare setup** |
| No D1/R2 bound yet, `ORIGIN_API_BASE` unset | `standalone` | `local` | `local` | In-memory seed fallback (non-persistent across cold starts) |
| `ORIGIN_API_BASE` secret set (with `RUNTIME_MODE="auto"` or `"proxy"`) | `proxy` | External Origin | External Origin | Forwards `/api/*` to Node.js/PostgreSQL origin while keeping edge asset caching |

---

## 3. Complete `wrangler.toml` Reference

```toml
name = "inkframe-flipbook"
main = "workers/index.ts"
compatibility_date = "2026-01-01"
compatibility_flags = ["nodejs_compat"]

[assets]
directory = "./dist"
binding = "ASSETS"
run_worker_first = ["/api/*"]
not_found_handling = "single-page-application"

[vars]
RUNTIME_MODE = "auto"
DB_DRIVER = "auto"
STORAGE_DRIVER = "auto"
OWNER_ADMIN_EMAIL = "rohmanrudiyanto.1974@gmail.com"

[[d1_databases]]
binding = "DB"
database_name = "inkframe-db"
database_id = "<REPLACE_WITH_D1_DATABASE_ID>"

[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "inkframe-media"

[[kv_namespaces]]
binding = "INKFRAME_KV"
id = "<REPLACE_WITH_KV_NAMESPACE_ID>"

# Optional Custom Domain Routing (domain DNS must be managed by Cloudflare)
[[routes]]
pattern = "flipbook.yourdomain.com"
custom_domain = true
```

> **Important Security Note:** Never place `GEMINI_API_KEY`, `BACKUP_ENCRYPTION_KEY`, or `ORIGIN_API_BASE` inside `[vars]`. Always configure secrets via `npx wrangler secret put`.

---

## 4. Provisioning & Deployment Commands

### Step 1: Login and Create Cloud Resources

```bash
npm install
npx wrangler login

# Provision D1 SQLite, R2 Bucket, and Workers KV Namespace
npx wrangler d1 create inkframe-db
npx wrangler r2 bucket create inkframe-media
npx wrangler kv namespace create INKFRAME_KV
```

Update `wrangler.toml` with the returned `database_id` (for `[[d1_databases]]`) and `id` (for `[[kv_namespaces]]`). Ensure `bucket_name` matches `inkframe-media`.

### Step 2: Migrate the D1 Schema

```bash
npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql
```

This creates all 18 tables (`users`, `comics`, `comic_pages`, `user_story_forks`, `play_sessions`, `db_providers`, `audit_logs`, `system_settings`, `backup_targets`, `google_drive_bindings`, `backup_snapshots`, `book_ratings`, `rating_replies`, `blog_posts`, `blog_comments`, `developer_requests`, `user_bookmarks`, `user_gamification`, `solved_edu_blocks`, and `cdn_assets`).

### Step 3: Set Encrypted Secrets

```bash
# Enable Gemma 3 & Google Search Grounding (optional)
npx wrangler secret put GEMINI_API_KEY

# Key used when encrypting external S3/GCS backup credentials
npx wrangler secret put BACKUP_ENCRYPTION_KEY
```

### Step 4: Build & Deploy

```bash
npm run build
npx wrangler deploy
```

---

## 5. Custom Domain Routing & TLS

1. In the **Cloudflare Dashboard**, ensure your domain zone is active and proxied (orange cloud).
2. Navigate to **Workers & Pages → `inkframe-flipbook` → Settings → Domains & Routes → + Add → Custom Domain**.
3. Enter your subdomain (e.g., `flipbook.yourdomain.com`). Cloudflare automatically issues an Edge TLS certificate and binds DNS directly to your Worker.
4. Confirm **SSL/TLS → Overview** is set to **Full (strict)** to avoid mixed-content or OAuth popup redirect failures.

---

## 6. Firebase Authentication & Google Sign-In Checklist

InkFrame Flipbook authenticates users via Firebase Web SDK (`firebase-applet-config.json`, project `bustling-wharf-sbpf3`) and verifies ID tokens cryptographically at the edge using WebCrypto RS256 + Google JWKS cached in `INKFRAME_KV` (`auth:firebase:jwks`).

Before testing Google Sign-In on a new Workers URL or custom domain:

1. **Firebase Authorized Domains:**
   - Go to **Firebase Console → `bustling-wharf-sbpf3` → Authentication → Settings → Authorized domains**.
   - Add both:
     - `inkframe-flipbook.<your-account>.workers.dev`
     - `flipbook.yourdomain.com` (your custom production hostname)
2. **Google Cloud OAuth 2.0 Web Client:**
   - Open **Google Cloud Console → APIs & Services → Credentials**.
   - Edit the Web Client ID used by Firebase Auth and add your HTTPS custom domain under **Authorized JavaScript origins**.
   - Ensure `https://bustling-wharf-sbpf3.firebaseapp.com/__/auth/handler` is present under **Authorized redirect URIs**.
3. **Consent Screen Scopes:**
   - Ensure `userinfo.email`, `userinfo.profile`, and `openid` are enabled on the OAuth consent screen.
4. **Admin Bootstrap:**
   - Set `OWNER_ADMIN_EMAIL` in `wrangler.toml [vars]` to your Google account email. Upon first login, `d1UpsertUser` automatically elevates that user to `admin`.

---

## 7. Operational Verification & Cache Purging

1. **Health Endpoint Check:**
   ```bash
   curl -s https://flipbook.yourdomain.com/api/health
   ```
   Confirm `"ok": true`, `"edgeDbMode": "cloudflare-d1"`, `"storageDriver": "r2"`, `"kvBound": true`, and `"runtimeConfig.activeRuntimeMode": "standalone"`.
2. **Admin Diagnostics Strip:**
   Sign in as Admin → **Admin Server → Multi-Database** and confirm:
   `D1 Binding: TERDETEKSI · R2 Binding: TERDETEKSI · KV Binding: TERDETEKSI`.
3. **One-Click Edge Cache Purge:**
   Use **Purge CDN / Edge Cache** in the Admin Console (or `POST /api/admin/cdn/purge`) to flush isolate memory along with KV keys (`cfg:*`, `cache:comics:public`, `cache:blog:public`, `cdn:meta:*`, and `cdn:drive:*`).
