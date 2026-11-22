# Panduan Deployment Multi-Platform, 100% Cloudflare & Self-Host

Basis kode **InkFrame Flipbook** mendukung arsitektur fleksibel lintas infrastruktur: **100% Cloudflare Edge (Workers + D1 + R2)**, **Cloudflare Hybrid Proxy**, **Docker Compose / VPS Self-Host**, **Google Cloud Run**, **Vercel**, **Netlify**, hingga **Heroku / Railway / Fly.io**.

---

## 1. 100% Cloudflare (Workers + D1 + R2 + KV — Tanpa Server Eksternal)

> **Panduan Arsitektur Khusus Cloudflare:** [`docs/DEPLOY_CLOUDFLARE.md`](DEPLOY_CLOUDFLARE.md) ([English](en/DEPLOY_CLOUDFLARE.md) · [Indonesia](id/DEPLOY_CLOUDFLARE.md))

Cocok bagi yang ingin seluruh frontend, API, database, object storage, edge caching, dan sesi baca berjalan **100% di infrastruktur Cloudflare** dalam satu deployment `wrangler`.

```bash
# 1. Buat database D1, bucket R2 & namespace KV
npx wrangler d1 create inkframe-db
npx wrangler r2 bucket create inkframe-media
npx wrangler kv namespace create INKFRAME_KV

# 2. Jalankan migrasi tabel D1
npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql

# 3. Edit wrangler.toml: uncomment [[d1_databases]], [[r2_buckets]], & [[kv_namespaces]] serta isi ID
# 4. Pasang secret API key (opsional jika AI diaktifkan) & deploy
npx wrangler secret put GEMINI_API_KEY
npm run build && npx wrangler deploy
```

**Yang Berjalan Otomatis di Mode 100% Cloudflare:**
- **API Penuh**: `/api/comics` (CRUD + `.ifbk`), `/api/blog`, `/api/reader/*`, `/api/leaderboard`, `/api/admin/*` (termasuk `GET/PATCH /api/admin/runtime-config`, moderasi, & Multi-DB), `/api/backups/*`, `/api/cdn/*`.
- **Database D1 (`env.DB`)**: Seluruh 18 tabel diinisialisasi & diisi seed awal otomatis bila kosong.
- **Storage R2 (`env.MEDIA_BUCKET`)**: Unggahan gambar/audio Studio & snapshot backup `.ifbk` tersimpan permanen di bucket R2 dan dilayani melalui `/api/cdn/media/:assetKey` dengan header cache Cloudflare.
- **Workers KV (`env.INKFRAME_KV`)**: Meng-cache Firebase JWKS, kapabilitas sistem, runtime overrides, katalog/blog publik, metadata CDN, serta menyimpan progres sesi baca (`play_sessions`) di edge.
- **Auth Verifier**: Verifikasi **Firebase ID Token (RS256 via WebCrypto & Google JWKS)** berjalan native di V8 Isolate tanpa `firebase-admin`.

---

## 2. Cloudflare Workers — Mode Hybrid Proxy (`RUNTIME_MODE=proxy`)

Jika ingin tetap memakai **PostgreSQL penuh (Cloud SQL / RDS / VPS)** sebagai database utama sambil memanfaatkan Cloudflare Edge di depan:

```bash
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put ORIGIN_API_BASE   # mis. https://origin-backend.domainanda.com
# Setel RUNTIME_MODE = "proxy" di wrangler.toml [vars]
npm run build && npx wrangler deploy
```

Seluruh `/api/*` diteruskan transparan ke `ORIGIN_API_BASE` sementara `/api/cdn/drive/*` dan aset statis SPA di-cache melalui **Cloudflare `caches.default` API**.

---

## 3. Self-Host: Docker Compose & Linux VPS

Lihat panduan rinci di [`docs/SELF_HOSTING.md`](SELF_HOSTING.md):

```bash
# Docker Compose (App + PostgreSQL 16 + opsional MinIO S3)
cp .env.example .env
docker compose up -d --build
# Atau dengan MinIO lokal:
docker compose --profile s3 up -d --build
```

Untuk VPS Linux non-Docker, gunakan `NODE_ENV=production DISABLE_HMR=true npm start` di balik reverse proxy TLS (**Caddy** / **Nginx**) dan process manager `systemd`.

---

## 4. Google Cloud Run (Serverless Container)

Cloud Run menjalankan container penuh (`Dockerfile`) beserta Express API, Drizzle PostgreSQL (`pg.Pool`), disk cache L2 sementara untuk CDN, serta proteksi tanpa WebSocket HMR pada port `8080` / `3000`.

```bash
gcloud run deploy inkframe-flipbook \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --set-env-vars NODE_ENV=production,DISABLE_HMR=true
```

Pastikan `GEMINI_API_KEY`, `BACKUP_ENCRYPTION_KEY`, dan koneksi Cloud SQL (`--add-cloudsql-instances` beserta `SQL_*`) atau `DATABASE_URL` terpasang pada revisi Cloud Run.

---

## 5. Vercel (Serverless Functions + Vercel Edge CDN)

Berkas `vercel.json` dan `api/index.ts` mengarahkan rute `/api/*` ke router Express (`createApiApp`), sekaligus menerapkan header Edge Caching (`Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800`) untuk rute `/api/cdn/*`.

```bash
npm i -g vercel
vercel env add GEMINI_API_KEY
vercel env add DATABASE_URL
vercel --prod
```

---

## 6. Netlify (Netlify Functions + Edge Cache-Control)

Berkas `netlify.toml` mengarahkan `/api/*` ke `netlify/functions/api.ts`, menyajikan SPA melalui `/index.html`, dan menetapkan header `Cache-Control` + `Netlify-CDN-Cache-Control` pada rute `/api/cdn/*`.

```bash
npm i -g netlify-cli
npm run build
netlify deploy --prod
```

Tambahkan `GEMINI_API_KEY` dan `DATABASE_URL` (atau `EXTERNAL_PG_*`) di **Site Settings → Environment Variables**.

---

## 7. Heroku / Railway / Render / Fly.io

Repositori menyertakan `Procfile` (`web: npx tsx server.ts`) dan `Dockerfile`.

```bash
heroku create inkframe-flipbook
heroku config:set NODE_ENV=production DISABLE_HMR=true GEMINI_API_KEY=your_key
git push heroku main
```

---

## 8. Checklist Pasca-Deploy: Firebase Authorized Domains & Google Sign-In

Jika pengguna menekan **Masuk dengan Google** lalu popup menutup tanpa menautkan akun di domain produksi baru:

1. Buka **Firebase Console** (proyek `bustling-wharf-sbpf3` atau proyek Anda sendiri) → **Authentication → Settings → Authorized domains**.
2. Tambahkan hostname domain produksi Anda (contoh: `flipbook.semangatliterasi.orgz.top` atau `inkframe-flipbook.<subdomain>.workers.dev`).
3. Di **Google Cloud Console → APIs & Services → Credentials**, pastikan OAuth Web Client ID mengizinkan origin HTTPS domain produksi dan redirect URI `https://<projectId>.firebaseapp.com/__/auth/handler`.
4. Untuk peran Admin awal tanpa akses DB langsung, pastikan `OWNER_ADMIN_EMAIL` di env/wrangler cocok dengan alamat Gmail pengelola.
