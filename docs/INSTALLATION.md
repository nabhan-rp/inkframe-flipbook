# Panduan Instalasi & Konfigurasi Lokal / Self-Host

Dokumen ini menjelaskan langkah demi langkah menyiapkan **InkFrame Flipbook** di lingkungan pengembangan lokal, server VPS/Docker, maupun proyek **Cloudflare Workers + D1 + R2**.

---

## 1. Prasyarat Sistem

- **Node.js**: versi `20.x` atau `22.x` LTS (untuk Node/VPS/Cloud Run/Docker build)
- **npm**: versi `10.x` ke atas (atau `bun`)
- **Database** (pilih salah satu sesuai mode):
  - **PostgreSQL 15+** via `DATABASE_URL`, `SQL_*` (Cloud SQL), atau `EXTERNAL_PG_*` (Neon, Supabase, RDS, Docker Postgres)
  - **Cloudflare D1** (Edge SQLite via `wrangler d1`)
  - **Local Persistent Vault / SQLite** (otomatis aktif tanpa konfigurasi DB eksternal untuk uji coba cepat)
- **Proyek Firebase**: dengan **Google Sign-In** aktif di menu Authentication
- **Gemini API Key** *(opsional bila fitur AI dimatikan di Admin)*: untuk `gemma-3-4b-it`, `gemma-3-27b-it`, `gemini-3.1-flash-lite`, dan riset Google Search Grounding

---

## 2. Instalasi Dependensi

```bash
git clone <repository-url>
cd inkframe-flipbook
npm install
```

---

## 3. Konfigurasi Variabel Lingkungan & `inkframe.config.json`

Salin `.env.example` menjadi `.env` (dan opsional `inkframe.config.example.json` menjadi `inkframe.config.json`):

```bash
cp .env.example .env
cp inkframe.config.example.json inkframe.config.json
```

**Prioritas Resolusi Konfigurasi:**
`Environment Variables` → `inkframe.config.json` → `Admin Server UI Override` → `Auto-Detection`.

### A. Variabel Runtime, Adapter & Identitas Admin

| Variabel | Pilihan / Contoh | Keterangan |
| :--- | :--- | :--- |
| `RUNTIME_MODE` | `auto` \| `standalone` \| `proxy` | Kontrol apakah runtime berjalan mandiri atau meneruskan `/api/*` ke `ORIGIN_API_BASE`. |
| `DB_DRIVER` | `auto` \| `postgres` \| `d1` \| `sqlite` \| `local` | Adapter database aktif. `auto` memilih D1 (di Workers jika terikat), Postgres (jika env Postgres diisi), atau Local Vault. |
| `STORAGE_DRIVER` | `auto` \| `r2` \| `s3` \| `gcs` \| `gdrive` \| `local` | Driver default penyimpanan media CDN & snapshot backup. |
| `ORIGIN_API_BASE` | `https://api-origin.domain.com` | URL backend Node/Postgres penuh saat edge berjalan pada mode `proxy`. |
| `OWNER_ADMIN_EMAIL` | `admin@domainanda.com` | Email Google yang otomatis mendapat peran `admin` saat login. |

### B. Variabel Server, Database & Penyimpanan

| Variabel | Keterangan | Wajib |
| :--- | :--- | :--- |
| `PORT` | Port HTTP server (`3000` lokal/VPS, `8080` Docker/Cloud Run) | Ya (Node/Docker) |
| `DISABLE_HMR` | Setel `true` di Cloud Run/iFrame/Produksi untuk mematikan WebSocket HMR | Otomatis di `server.ts` |
| `GEMINI_API_KEY` | Kunci API server untuk Gemma 3 & Search Grounding | Jika AI aktif |
| `DATABASE_URL` | Connection string PostgreSQL tunggal (`postgres://user:pass@host:5432/db`) | Jika pakai Postgres URI |
| `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | Koneksi Google Cloud SQL / Auth Proxy | Jika pakai Cloud SQL |
| `EXTERNAL_PG_HOST`, `EXTERNAL_PG_USER`, `EXTERNAL_PG_PASSWORD`, `EXTERNAL_PG_DB_NAME` | Koneksi PostgreSQL eksternal terpisah | Jika pakai External PG |
| `PRISMA_ACCELERATE_URL` | Endpoint HTTP pooling Prisma Accelerate | Opsional (Edge) |
| `R2_ENDPOINT`, `R2_BUCKET`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION` | Konfigurasi object storage S3/R2/MinIO dari sisi server | Opsional |
| `BACKUP_ENCRYPTION_KEY` | Kunci enkripsi AES-256-GCM token Google Drive & kredensial S3/GCS | Direkomendasikan |

> **Keamanan**: Jangan pernah menaruh kredensial rahasia pada variabel berawalan `VITE_` atau di kode browser.

---

## 4. Penanganan Vite HMR / WebSocket di Cloud Run & Reverse Proxy

Pada container **Cloud Run**, Docker proxy, atau iFrame preview yang tidak mendukung upgrade WebSocket Vite HMR, aplikasi mematikannya otomatis di dua lapisan:
1. **`vite.config.ts`**: Mengatur `server.hmr = false` bila `DISABLE_HMR=true` atau `NODE_ENV=production`.
2. **`server.ts`**: Saat menjalankan `vite.middlewares`, selalu memakai `server: { middlewareMode: true, hmr: false, ws: false }` sehingga browser bersih dari galat *WebSocket closed without opened*.

---

## 5. Konfigurasi Firebase Client & Google Drive OAuth

Pastikan berkas `firebase-applet-config.json` berada di root proyek:

```json
{
  "projectId": "your-firebase-project-id",
  "appId": "...",
  "apiKey": "...",
  "authDomain": "your-firebase-project-id.firebaseapp.com"
}
```

- Di **Firebase Console → Authentication → Sign-in method**, aktifkan provider **Google**.
- Di **Authorized domains**, tambahkan `localhost` serta seluruh domain produksi/Workers/VPS Anda.
- Untuk mengaktifkan fitur **Google Drive Backup & Google Drive CDN**, aktifkan **Google Drive API** di Google Cloud Project terkait dengan cakupan `drive.appdata` dan `drive.file`.

---

## 6. Sinkronisasi Skema Database

### A. PostgreSQL (Lokal / Docker / Cloud SQL / Neon / Supabase)

```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

### B. Cloudflare D1 (Serverless Edge SQLite)

```bash
npx wrangler d1 create inkframe-db
npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql
```

*(Untuk pengembangan lokal dengan `wrangler dev`, tambahkan `--local` menggantikan `--remote`.)*

Data awal (komik *Misteri Menara Jam Batavia*, *Kurir Cakrawala*, artikel Blog perdana, profil DB bawaan, dan statistik awal) terisi otomatis pada pemanggilan pertama `/api/comics`, `/api/blog`, atau `/api/health`.

---

## 7. Menjalankan Aplikasi

- **Mode Pengembangan (Express + Vite no-WS middleware, port 3000)**:
  ```bash
  npm run dev
  ```
- **Docker Compose Self-Host (App + Postgres + Opsional MinIO)**:
  ```bash
  docker compose up -d --build
  ```
- **Pemeriksaan Tipe TypeScript & Linting**:
  ```bash
  npm run lint
  ```
- **Build Produksi & Menjalankan Server Node**:
  ```bash
  npm run build
  NODE_ENV=production DISABLE_HMR=true npm start
  ```
