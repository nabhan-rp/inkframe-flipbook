# InkFrame Flipbook — Cloudflare Edge Deployment Architecture (Workers, D1, R2 & KV)

> **Language Editions / Edisi Bahasa:**
> - **Summary + Bilingual Reference (This File):** [`docs/DEPLOY_CLOUDFLARE.md`](DEPLOY_CLOUDFLARE.md)
> - **Full English Edition:** [`docs/en/DEPLOY_CLOUDFLARE.md`](en/DEPLOY_CLOUDFLARE.md)
> - **Edisi Bahasa Indonesia Lengkap:** [`docs/id/DEPLOY_CLOUDFLARE.md`](id/DEPLOY_CLOUDFLARE.md)

---

## English Executive Summary

**InkFrame Flipbook** can run **100% natively on Cloudflare's global edge network** with zero external Node.js or PostgreSQL servers required. A single `wrangler deploy` packages the Vite/Three.js SPA, the unified Edge API dispatcher (`workers/index.ts` → `src/lib/edgeRuntimeApi.ts`), relational SQLite storage (**D1**), binary object & `.ifbk` archive storage (**R2**), and sub-millisecond global caching + player session persistence (**Workers KV**).

### Why This Architecture Works in `'auto'` Mode

When `RUNTIME_MODE = "auto"`, `DB_DRIVER = "auto"`, and `STORAGE_DRIVER = "auto"` are configured in `wrangler.toml [vars]`, `resolveRuntimeConfig` inspects attached Worker bindings and secrets on every request:

1. **Origin Proxy Override (`ORIGIN_API_BASE` set):** If the `ORIGIN_API_BASE` secret is defined, `/api/*` requests transparently proxy to your external Node.js/PostgreSQL origin while Cloudflare `caches.default` + KV metadata continue accelerating `/api/cdn/drive/*` and static SPA assets.
2. **100% Cloudflare Edge (`ORIGIN_API_BASE` unset):**
   - **D1 (`env.DB`)** activates automatically as the 18-table relational database (`drizzle/d1-schema.sql`), running auto-seeding on first boot.
   - **R2 (`env.MEDIA_BUCKET`)** activates automatically for Studio media uploads (`/api/cdn/upload`, `/api/cdn/media/:assetKey`) and `.ifbk` backup snapshots (`/api/backups/*`).
   - **Workers KV (`env.INKFRAME_KV`)** activates automatically across all three acceleration tiers:
     1. *Security & Config Cache*: Firebase RS256 JWKS public keys (`auth:firebase:jwks`), governance capabilities (`cfg:capabilities`), runtime overrides (`cfg:runtime_overrides`), and CDN object descriptors (`cdn:meta:*`, `cdn:drive:*`).
     2. *Public Response Cache*: Non-privileged catalog (`cache:comics:public`) and blog feeds (`cache:blog:public`) with bounded TTLs and immediate write-through invalidation on mutations or Admin CDN purge.
     3. *Play Session State*: Authenticated reader progress (`session:<uid>:<comicId>`) synchronized with D1 `play_sessions`.

---

## 1. End-to-End Request & Storage Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       Cloudflare Global Edge Network                        │
│                                                                             │
│  Browser / 3D Reader / Studio                                               │
│         │                                                                   │
│         ├──► Static SPA Assets (dist/) ────► [ ASSETS Binding ]             │
│         │                                                                   │
│         └──► /api/* Requests ──────────────► [ workers/index.ts ]           │
│                                                       │                     │
│                                    ┌──────────────────┴──────────────────┐  │
│                                    ▼ (RUNTIME_MODE=auto)                 ▼  │
│                       ORIGIN_API_BASE set?                   No Origin Set  │
│                         │             │                      (100% Edge)    │
│                        YES            NO ───────────────────────┐           │
│                         ▼                                       ▼           │
│               [ Proxy to Origin ]                 [ handleEdgeApiRequest ]  │
│               (+ CF caches.default)                 │         │         │   │
│                                                     ▼         ▼         ▼   │
│                                              ┌──────────┐ ┌────────┐ ┌────┐ │
│                                              │KV Cache  │ │D1 SQL  │ │R2  │ │
│                                              │INKFRAME_ │ │DB      │ │MED-│ │
│                                              │KV        │ │(18 tbl)│ │IA_ │ │
│                                              └──────────┘ └────────┘ │BCK │ │
│                                              • JWKS (1h)  • Source   └────┘ │
│                                              • Caps/Cfg     of Truth • Media│
│                                              • Catalog/   • Audit    • .ifbk│
│                                                Blog/CDN   • Forks/     Zips │
│                                              • Sessions     Ratings         │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Storage Responsibility Split / Pembagian Peran Penyimpanan

| Primitive | Binding Name | Responsibility (EN) | Tanggung Jawab (ID) |
| :--- | :--- | :--- | :--- |
| **Workers Assets** | `ASSETS` | Serves compiled SPA (`dist/`) with `run_worker_first = ["/api/*"]` and SPA fallback. | Menyajikan SPA terkompilasi (`dist/`) dengan prioritas rute `/api/*` ke Worker. |
| **Cloudflare D1** | `DB` | Authoritative relational SQLite storage for all 18 tables (users, comics, pages, forks, ratings, blog, audit logs, backups, gamification). | Sumber kebenaran relasional 18 tabel (pengguna, komik, halaman, fork, ulasan, blog, audit log, backup, gamifikasi). |
| **Cloudflare R2** | `MEDIA_BUCKET` | Zero-egress binary storage for Studio uploads (`cdn_media/*`) and encrypted/compressed `.ifbk` archives (`backups/*`). | Penyimpanan objek biner tanpa biaya egress untuk unggahan Studio (`cdn_media/*`) dan arsip `.ifbk` (`backups/*`). |
| **Workers KV** | `INKFRAME_KV` | Low-latency edge cache for JWKS, capabilities, runtime overrides, public catalog/blog feeds, CDN metadata, and play sessions. | Cache edge berlatensi rendah untuk JWKS, kapabilitas, runtime overrides, katalog/blog publik, metadata CDN, dan sesi baca. |
| **Cache API** | `caches.default` | HTTP edge caching for Google Drive CDN proxy (`/api/cdn/drive/*`) with `stale-while-revalidate`. | Cache HTTP POP edge untuk proxy Google Drive (`/api/cdn/drive/*`) dengan `stale-while-revalidate`. |

---

## 2. Workers KV Key Namespace & Invalidation Contract

| KV Key Pattern | TTL | Read / Write Trigger | Invalidation Trigger |
| :--- | :--- | :--- | :--- |
| `auth:firebase:jwks` | `3600s` (1h) | Read on every `Bearer <idToken>` RS256 verification; written when fetched from Google JWKS. | Automatic refresh if JWT `kid` is absent or TTL expires. |
| `cfg:capabilities` | `300s` (5m) | Read on `GET /api/system/capabilities` and policy checks. | Write-through update on `PATCH /api/admin/system/capabilities`; cleared by `POST /api/admin/cdn/purge`. |
| `cfg:runtime_overrides` | `300s` (5m) | Read on every API request before D1 fallback. | Write-through update on `PATCH /api/admin/runtime-config`; cleared by `POST /api/admin/cdn/purge`. |
| `cache:comics:public` | `120s` (2m) | Read on `GET /api/comics` for anonymous or `user` role only (excludes drafts/pending review). | Deleted on `POST/PUT/DELETE /api/comics`, `POST /api/comics/import-ifbk`, `PATCH /api/admin/comics/:id/status`, `POST /api/admin/cdn/purge`. |
| `cache:blog:public` | `120s` (2m) | Read on `GET /api/blog` for non-admin visitors (`status = 'published'`). | Deleted on `POST /api/blog`, `PATCH /api/admin/blog/:id/status`, `POST /api/admin/cdn/purge`. |
| `cdn:meta:<assetKey>` | `1800s` (30m) | Written on `POST /api/cdn/upload` and warmed on `GET /api/cdn/media/:assetKey`. | Prefix-deleted (`cdn:meta:*`) by `POST /api/admin/cdn/purge`. |
| `cdn:drive:<fileId>` | `3600s` (1h) | Written asynchronously in `workers/index.ts` on `/api/cdn/drive/*` fetches. | Prefix-deleted (`cdn:drive:*`) by `POST /api/admin/cdn/purge`. |
| `session:<uid>:<comicId>` | `2592000s` (30d) | Checked first on `GET /api/sessions/:comicId`; synced to both KV & D1 `play_sessions` on `POST`. | Updated on every page turn; falls back to D1 if evicted. |

> **Security Guarantee:** Public KV entries (`cache:comics:public`, `cache:blog:public`, `cdn:meta:*`, `cdn:drive:*`) never store drafts, moderation queues, user emails, `GEMINI_API_KEY`, `BACKUP_ENCRYPTION_KEY`, or `ORIGIN_API_BASE`. Session keys require a cryptographically verified Firebase RS256 ID Token matching `payload.sub === uid`.

---

## 3. `'auto'` Runtime Mode & Environment Variables

### `wrangler.toml` `[vars]` Reference

| Variable | Value in `'auto'` Mode | Purpose (EN / ID) |
| :--- | :--- | :--- |
| `RUNTIME_MODE` | `"auto"` | **EN:** Automatically selects `standalone` (Edge D1+R2+KV) or `proxy` if `ORIGIN_API_BASE` is set.<br>**ID:** Otomatis memilih `standalone` (Edge D1+R2+KV) atau `proxy` bila secret `ORIGIN_API_BASE` diisi. |
| `DB_DRIVER` | `"auto"` | **EN:** Automatically binds `env.DB` (Cloudflare D1); degrades gracefully to in-memory seed store if unbound.<br>**ID:** Otomatis memakai `env.DB` (Cloudflare D1); fallback ke seed memori bila binding belum dipasang. |
| `STORAGE_DRIVER` | `"auto"` | **EN:** Automatically selects `env.MEDIA_BUCKET` (R2) for media & `.ifbk` backups.<br>**ID:** Otomatis memakai `env.MEDIA_BUCKET` (R2) untuk media & backup `.ifbk`. |
| `OWNER_ADMIN_EMAIL` | `"your-email@gmail.com"` | **EN:** Bootstraps the initial `admin` role upon Google Sign-In.<br>**ID:** Menetapkan akun pemilik awal menjadi role `admin` otomatis saat login Google. |

### Encrypted Worker Secrets (Never Put in `[vars]`)

```bash
# Optional — required only when AI features (Gemma 3 / Search Grounding) are enabled
npx wrangler secret put GEMINI_API_KEY

# Optional — recommended when storing third-party backup credentials (S3/GCS) in D1
npx wrangler secret put BACKUP_ENCRYPTION_KEY

# Optional — leave UNSET for 100% Cloudflare mode; set ONLY for Hybrid Origin Proxy mode
# npx wrangler secret put ORIGIN_API_BASE
```

---

## 4. Production `wrangler.toml` Configuration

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
database_id = "<YOUR_D1_DATABASE_ID>"

[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "inkframe-media"

[[kv_namespaces]]
binding = "INKFRAME_KV"
id = "<YOUR_KV_NAMESPACE_ID>"

# Optional Custom Domain Routing (ensure domain is active on Cloudflare DNS)
[[routes]]
pattern = "flipbook.yourdomain.com"
custom_domain = true
```

---

## 5. Step-by-Step Deployment / Langkah Deploy (EN & ID)

1. **Authenticate Wrangler / Autentikasi Wrangler**
   ```bash
   npx wrangler login
   ```
2. **Create D1, R2, and KV Resources / Buat Resource D1, R2, dan KV**
   ```bash
   npx wrangler d1 create inkframe-db
   npx wrangler r2 bucket create inkframe-media
   npx wrangler kv namespace create INKFRAME_KV
   ```
   Copy `database_id` (from D1) and `id` (from KV) into `wrangler.toml`, and uncomment `[[d1_databases]]`, `[[r2_buckets]]`, and `[[kv_namespaces]]`.
3. **Apply the 18-Table D1 Schema / Jalankan Skema 18 Tabel D1**
   ```bash
   npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql
   ```
4. **Configure Worker Secrets / Pasang Secret**
   ```bash
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put BACKUP_ENCRYPTION_KEY
   ```
5. **Build Frontend & Deploy Worker / Build & Deploy**
   ```bash
   npm run build && npx wrangler deploy
   ```
6. **Verify Edge Bindings / Verifikasi Binding**
   - `GET https://<your-domain>/api/health` → confirm `"edgeDbMode": "cloudflare-d1"`, `"storageDriver": "r2"`, `"kvBound": true`, and `"runtimeConfig.activeRuntimeMode": "standalone"`.
   - Open **Admin Server → Multi-Database** in the web UI and verify:
     `D1 Binding: TERDETEKSI · R2 Binding: TERDETEKSI · KV Binding: TERDETEKSI`.

---

## 6. Custom Domain Routing & Firebase Google Sign-In Checklist

### A. Cloudflare Custom Domain Routing
- **Option 1 (Recommended Dashboard Flow):** Cloudflare Dashboard → **Workers & Pages** → `inkframe-flipbook` → **Settings → Domains & Routes → + Add → Custom Domain** (e.g., `flipbook.semangatliterasi.orgz.top`). Cloudflare automatically provisions edge DNS & Universal SSL certificates.
- **Option 2 (Declarative `wrangler.toml`):** Uncomment `[[routes]]` with `pattern = "flipbook.yourdomain.com"` and `custom_domain = true` (requires the root domain zone to live on your Cloudflare account).
- Ensure **SSL/TLS → Overview** is set to **Full (strict)** so OAuth HTTPS cookies and popup origins stay valid.

### B. Firebase Authorized Domains & Google Sign-In (`bustling-wharf-sbpf3`)
If clicking **Masuk dengan Google / Sign in with Google** closes the popup without linking the account on a new domain:
1. Open **Firebase Console** (`bustling-wharf-sbpf3`) → **Authentication → Settings → Authorized domains** → Add both your `*.workers.dev` preview hostname and your production Custom Domain (e.g., `flipbook.semangatliterasi.orgz.top`).
2. Open **Google Cloud Console → APIs & Services → Credentials** → Select your OAuth 2.0 Web Client:
   - **Authorized JavaScript origins:** `https://flipbook.semangatliterasi.orgz.top` and `https://inkframe-flipbook.<subdomain>.workers.dev`.
   - **Authorized redirect URIs:** `https://bustling-wharf-sbpf3.firebaseapp.com/__/auth/handler` (plus `https://<custom-domain>/__/auth/handler` if using a custom authDomain).
3. Verify **OAuth consent screen** includes `email`, `profile`, and `openid` scopes and is either **Published** or lists your account under **Test users**.
4. Confirm `OWNER_ADMIN_EMAIL` in `wrangler.toml [vars]` matches your primary Gmail address so your first login automatically receives the `admin` role in D1.

---

> **Need deeper language-specific walkthroughs?**
> Read the full **[English Guide (`docs/en/DEPLOY_CLOUDFLARE.md`)](en/DEPLOY_CLOUDFLARE.md)** or **[Panduan Indonesia Lengkap (`docs/id/DEPLOY_CLOUDFLARE.md`)](id/DEPLOY_CLOUDFLARE.md)**.
