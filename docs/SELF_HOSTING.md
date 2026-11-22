# Panduan Self-Hosting & Arsitektur Portabel (Docker · VPS · Cloudflare · Hybrid)

**InkFrame Flipbook** dirancang agar developer server maupun pengelola instansi dapat melakukan **self-host** di infrastruktur pilihan sendiri tanpa terkunci pada satu vendor (*zero vendor lock-in*). Seluruh komponen **Runtime API**, **Adapter Database**, dan **Driver Penyimpanan Media/Backup** dapat ditukar melalui **Environment Variables**, berkas deklaratif **`inkframe.config.json`**, maupun **Panel Admin Server**.

---

## 1. Prioritas Resolusi Konfigurasi (3 Lapis)

Setiap node/worker menyelesaikan konfigurasi melalui `src/lib/runtimeConfig.ts` dengan urutan prioritas dari tertinggi ke terendah:

1. **Environment Variables** (`RUNTIME_MODE`, `DB_DRIVER`, `STORAGE_DRIVER`, `DATABASE_URL`, `ORIGIN_API_BASE`, `OWNER_ADMIN_EMAIL`)
2. **Berkas Deklaratif `inkframe.config.json`** di direktori root proyek (salin dari `inkframe.config.example.json`)
3. **Override Panel Admin Server** (`PATCH /api/admin/runtime-config` di tab **Multi-Database** atau **Serverless & Container**)
4. **Deteksi Otomatis (`auto`)**:
   - Di **Cloudflare Workers**: otomatis memakai `env.DB` (D1) & `env.MEDIA_BUCKET` (R2) jika terikat, atau meneruskan ke `ORIGIN_API_BASE` bila disetel.
   - Di **Node.js / Docker / VPS / Cloud Run**: otomatis memakai **PostgreSQL** bila `DATABASE_URL`, `SQL_HOST`, atau `EXTERNAL_PG_HOST` tersedia, dan jatuh ke *Persistent Local Vault* (`data/inkframe-vault.json`) bila DB belum terhubung.

### Contoh `inkframe.config.json`

```json
{
  "runtimeMode": "standalone",
  "dbDriver": "postgres",
  "storageDriver": "s3",
  "originApiBase": "",
  "ownerAdminEmail": "admin@domainanda.com"
}
```

| Kunci | Nilai yang Didukung | Penjelasan |
| :--- | :--- | :--- |
| `runtimeMode` | `auto` \| `standalone` \| `proxy` | `standalone` menjalankan seluruh API secara lokal/edge; `proxy` meneruskan `/api/*` ke `originApiBase`. |
| `dbDriver` | `auto` \| `postgres` \| `d1` \| `sqlite` \| `local` | Memilih adapter PostgreSQL (`DATABASE_URL`/`SQL_*`/`EXTERNAL_PG_*`), Cloudflare D1 (`env.DB`), Local SQLite, atau JSON Vault. |
| `storageDriver` | `auto` \| `r2` \| `s3` \| `gcs` \| `gdrive` \| `local` | Memilih driver default unggah media CDN & backup `.ifbk`. |
| `originApiBase` | URL HTTPS backend penuh (opsional) | Dipakai saat `runtimeMode=proxy` pada edge deployment. |
| `ownerAdminEmail` | Email akun Google pengelola | Otomatis diangkat menjadi peran `admin` saat pertama kali login via Google Sign-In. |

---

## 2. Opsi A — Self-Host dengan Docker Compose (App + PostgreSQL + MinIO S3)

Repositori menyertakan `docker-compose.yml` siap pakai yang menjalankan **InkFrame App**, **PostgreSQL 16 Alpine**, dan (opsional) **MinIO S3-Compatible Storage**.

```bash
# 1. Salin templat env & config
cp .env.example .env
cp inkframe.config.example.json inkframe.config.json

# 2. Sesuaikan .env (isi GEMINI_API_KEY, BACKUP_ENCRYPTION_KEY, OWNER_ADMIN_EMAIL)
# 3. Jalankan App + PostgreSQL (akses di http://localhost:3000)
docker compose up -d --build

# 4. Sinkronkan skema Drizzle ke container PostgreSQL
docker compose exec app npx drizzle-kit push --config=src/db/drizzle.config.ts
```

Jika ingin menyertakan **MinIO (S3-Compatible Object Storage lokal)** untuk media CDN & arsip backup `.ifbk`:

```bash
docker compose --profile s3 up -d --build
```

- **App UI & API**: `http://<ip-server>:3000` (port internal container `8080`)
- **MinIO S3 Endpoint**: `http://<ip-server>:9000` (Konsol Web MinIO pada port `9001`)
- **Volume Persisten**: `inkframe_pgdata` (PostgreSQL), `inkframe_data` (L2 CDN cache & vault), `inkframe_backups` (arsip `.ifbk`), dan `inkframe_minio`.

---

## 3. Opsi B — Self-Host di Linux VPS (Node.js + systemd + Caddy/Nginx)

Untuk server Ubuntu/Debian tanpa Docker:

### Langkah 1: Build & Migrasi

```bash
# Pastikan Node.js 20+ dan PostgreSQL 15+ terpasang
npm ci
cp .env.example .env
# Isi DATABASE_URL="postgres://inkframe:password@127.0.0.1:5432/inkframe" dan GEMINI_API_KEY
npx drizzle-kit push --config=src/db/drizzle.config.ts
npm run build
```

### Langkah 2: Unit Service `systemd` (`/etc/systemd/system/inkframe.service`)

```ini
[Unit]
Description=InkFrame Flipbook Server
After=network.target postgresql.service

[Service]
Type=simple
WorkingDirectory=/opt/inkframe-flipbook
Environment=NODE_ENV=production
Environment=DISABLE_HMR=true
Environment=PORT=3000
EnvironmentFile=/opt/inkframe-flipbook/.env
ExecStart=/usr/bin/npx tsx server.ts
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Aktifkan service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now inkframe
```

### Langkah 3: Reverse Proxy TLS (Caddy atau Nginx)

**Caddy (`/etc/caddy/Caddyfile` — SSL Let's Encrypt otomatis):**

```caddy
flipbook.domainanda.com {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3000
}
```

**Nginx (`/etc/nginx/sites-available/inkframe`):**

```nginx
server {
  listen 443 ssl http2;
  server_name flipbook.domainanda.com;

  client_max_body_size 35M;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

---

## 4. Opsi C — 100% Cloudflare Self-Managed (Workers + D1 + R2)

Jika ingin berjalan **100% di jaringan Cloudflare** tanpa menyewa VPS atau server Node.js terpisah:

```bash
# 1. Login Wrangler & buat D1 + R2
npx wrangler login
npx wrangler d1 create inkframe-db
npx wrangler r2 bucket create inkframe-media

# 2. Jalankan migrasi SQLite D1
npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql

# 3. Buka wrangler.toml, uncomment [[d1_databases]] & [[r2_buckets]], lalu isi database_id
# 4. Pasang secret Gemini API (jika fitur AI dipakai) dan deploy
npx wrangler secret put GEMINI_API_KEY
npm run build && npx wrangler deploy
```

Pada mode ini:
- Seluruh endpoint API (`/api/comics`, `/api/blog`, `/api/reader/*`, `/api/admin/*`, `/api/cdn/*`, `/api/backups/*`) dijalankan langsung oleh `src/lib/edgeRuntimeApi.ts` + `src/lib/d1EdgeStore.ts`.
- Unggahan media CDN dan arsip backup `.ifbk` disimpan langsung ke **Cloudflare R2** (`env.MEDIA_BUCKET`) dan di-cache di **Cloudflare `caches.default`**.

---

## 5. Checklist Wajib Firebase Auth untuk Domain Self-Host

Setiap kali memasang aplikasi di domain kustom baru (mis. `https://flipbook.domainanda.com`):

1. Buka **Firebase Console** proyek Anda (default applet: `bustling-wharf-sbpf3`).
2. Masuk ke **Authentication -> Settings -> Authorized domains** lalu klik **Add domain** dan masukkan hostname publik Anda (tanpa `https://`).
3. Di **Google Cloud Console -> APIs & Services -> Credentials**, pastikan **OAuth 2.0 Client ID** menyertakan:
   - **Authorized JavaScript origins**: `https://flipbook.domainanda.com`
   - **Authorized redirect URIs**: `https://<project-id>.firebaseapp.com/__/auth/handler` (dan `https://flipbook.domainanda.com/__/auth/handler` bila memakai custom auth handler).
4. Setel `OWNER_ADMIN_EMAIL` pada server ke email Google Anda agar login pertama langsung memperoleh hak `admin`.
