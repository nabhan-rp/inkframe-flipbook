# InkFrame Flipbook — Panduan Deployment Edge Cloudflare (Edisi Indonesia)

> **Edisi Lainnya:** [Ringkasan Eksekutif & Referensi Dwibahasa (`docs/DEPLOY_CLOUDFLARE.md`)](../DEPLOY_CLOUDFLARE.md) · [English Edition (`docs/en/DEPLOY_CLOUDFLARE.md`)](../en/DEPLOY_CLOUDFLARE.md)

Panduan ini menjelaskan arsitektur teknis lengkap untuk menjalankan **InkFrame Flipbook 100% di infrastruktur Cloudflare** menggunakan **Cloudflare Workers**, **Workers Static Assets (`ASSETS`)**, **Cloudflare D1**, **Cloudflare R2**, dan **Cloudflare Workers KV** dengan mode runtime `'auto'`—tanpa memerlukan VPS, Docker, atau server PostgreSQL eksternal.

---

## 1. Gambaran Arsitektur & Alur Request

Dalam mode **100% Cloudflare**, seluruh lapisan aplikasi berjalan menyatu di jaringan Edge global Cloudflare:

1. **SPA Frontend (`ASSETS`)**: Berkas hasil `npm run build` (`dist/`) disajikan langsung dari edge Cloudflare dengan fallback Single-Page Application (`not_found_handling = "single-page-application"`). Seluruh rute `/api/*` dicegat terlebih dahulu oleh Worker (`run_worker_first = ["/api/*"]`).
2. **Edge API Dispatcher (`workers/index.ts` → `src/lib/edgeRuntimeApi.ts`)**: Berjalan di V8 Isolate berbasis Web Standards (`fetch`, WebCrypto RS256, `JSZip`) dengan paritas penuh untuk katalog komik, ekspor/impor `.ifbk`, sesi baca 3D interaktif, Blog & Komentar, Peringkat/Gamifikasi, Admin Console, Manajemen Backup, dan fitur AI Gemma 3.
3. **Cloudflare D1 (`env.DB`)**: Database relasional SQLite serverless berisi 18 tabel utama (`drizzle/d1-schema.sql`) yang otomatis mengisi data awal (*auto-seed*) saat boot pertama.
4. **Cloudflare R2 (`env.MEDIA_BUCKET`)**: Menyimpan aset gambar/audio unggahan Studio (`cdn_media/<assetKey>`) serta arsip snapshot backup `.ifbk` (`backups/<uid>/<filename>.ifbk`) tanpa biaya egres.
5. **Cloudflare Workers KV (`env.INKFRAME_KV`)**: Mengakselerasi baca data dan menyimpan status edge di tiga lapisan sekaligus:
   - **Cache Keamanan & Konfigurasi**: Kunci publik Firebase JWKS (`auth:firebase:jwks`), kebijakan sistem (`cfg:capabilities`), override runtime Admin (`cfg:runtime_overrides`), dan metadata lookup CDN (`cdn:meta:<assetKey>`, `cdn:drive:<fileId>`).
   - **Cache Katalog & Blog Publik**: Daftar komik terbit (`cache:comics:public`) dan artikel blog terbit (`cache:blog:public`) untuk pembaca umum, dengan invalidasi otomatis saat Admin/Developer menambah, mengubah, menghapus konten, atau menekan tombol **Purge Cache**.
   - **Sesi Baca Cepat (*Play Sessions*)**: Progres halaman dan variabel cerita pembaca (`session:<uid>:<comicId>`) disimpan di KV (TTL 30 hari) sekaligus disinkronkan ke tabel D1 `play_sessions`.

---

## 2. Cara Kerja Mode Runtime `'auto'`

Resolver konfigurasi (`src/lib/runtimeConfig.ts`) mengevaluasi prioritas bertingkat:

```
Environment Variables / Binding Worker  →  inkframe.config.json  →  Override Admin UI  →  Deteksi 'auto'
```

Saat `wrangler.toml` memakai konfigurasi default berikut:

```toml
[vars]
RUNTIME_MODE = "auto"
DB_DRIVER = "auto"
STORAGE_DRIVER = "auto"
```

Worker akan otomatis menentukan mode aktif di setiap request:

| Kondisi Binding & Secret | Runtime Aktif | DB Aktif | Storage Aktif | Keterangan |
| :--- | :--- | :--- | :--- | :--- |
| `DB`, `MEDIA_BUCKET`, & `INKFRAME_KV` terpasang; `ORIGIN_API_BASE` kosong | `standalone` | `d1` | `r2` | **Mode 100% Cloudflare penuh (disarankan)** |
| Binding D1/R2 belum diaktifkan; `ORIGIN_API_BASE` kosong | `standalone` | `local` | `local` | Fallback seed memori sementara (cocok untuk uji cepat) |
| Secret `ORIGIN_API_BASE` diisi (`RUNTIME_MODE="auto"` / `"proxy"`) | `proxy` | Server Origin | Server Origin | Meneruskan `/api/*` ke Node.js/PostgreSQL sambil tetap meng-cache aset di Edge |

---

## 3. Referensi Lengkap `wrangler.toml`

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
database_id = "<GANTI_DENGAN_D1_DATABASE_ID>"

[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "inkframe-media"

[[kv_namespaces]]
binding = "INKFRAME_KV"
id = "<GANTI_DENGAN_KV_NAMESPACE_ID>"

# Opsional: Routing Custom Domain langsung lewat wrangler.toml
[[routes]]
pattern = "flipbook.domainanda.com"
custom_domain = true
```

> **Peringatan Keamanan:** Jangan pernah menaruh `GEMINI_API_KEY`, `BACKUP_ENCRYPTION_KEY`, atau `ORIGIN_API_BASE` ke dalam `[vars]`. Selalu gunakan `npx wrangler secret put` agar tersimpan terenkripsi.

---

## 4. Langkah Provisioning & Deploy dengan Wrangler CLI

### Langkah 1: Login dan Buat Resource D1, R2, dan KV

```bash
npm install
npx wrangler login

# Buat database D1, bucket R2, dan namespace KV
npx wrangler d1 create inkframe-db
npx wrangler r2 bucket create inkframe-media
npx wrangler kv namespace create INKFRAME_KV
```

Salin `database_id` (D1) dan `id` (KV) hasil output perintah di atas ke `wrangler.toml`, lalu uncomment blok `[[d1_databases]]`, `[[r2_buckets]]`, dan `[[kv_namespaces]]`.

### Langkah 2: Terapkan Skema 18 Tabel ke D1

```bash
npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql
```

### Langkah 3: Pasang Secret Terenkripsi

```bash
# Opsional — diperlukan jika mengaktifkan Gemma 3 & Search Grounding
npx wrangler secret put GEMINI_API_KEY

# Opsional — kunci enkripsi kredensial target backup S3/GCS eksternal
npx wrangler secret put BACKUP_ENCRYPTION_KEY
```

### Langkah 4: Build Aplikasi & Deploy ke Edge

```bash
npm run build
npx wrangler deploy
```

---

## 5. Pengaturan Custom Domain Routing & SSL

1. Pastikan domain Anda sudah dikelola di **Cloudflare DNS** dengan status Proxy aktif (*awan oranye*).
2. Buka **Cloudflare Dashboard → Workers & Pages → `inkframe-flipbook` → Settings → Domains & Routes → + Add → Custom Domain**.
3. Masukkan subdomain produksi (contoh: `flipbook.semangatliterasi.orgz.top`). Cloudflare otomatis membuat DNS record dan menerbitkan sertifikat SSL Edge.
4. Pada menu **SSL/TLS → Overview**, pastikan mode diatur ke **Full (strict)** agar autentikasi HTTPS dan popup Google Sign-In berjalan mulus tanpa error origin.

---

## 6. Checklist Firebase Authentication & Google Sign-In (`bustling-wharf-sbpf3`)

Verifikasi login dilakukan langsung di Edge Worker menggunakan WebCrypto RS256 terhadap Firebase ID Token dan kunci publik Google JWKS yang di-cache di `INKFRAME_KV` (`auth:firebase:jwks`).

Jika popup **Masuk dengan Google** tertutup otomatis tanpa menautkan akun di domain baru, periksa 4 poin berikut:

1. **Firebase Authorized Domains:**
   - Buka **Firebase Console → `bustling-wharf-sbpf3` → Authentication → Settings → Authorized domains**.
   - Tambahkan domain `*.workers.dev` sekaligus custom domain produksi Anda (mis. `flipbook.semangatliterasi.orgz.top`).
2. **Google Cloud Console OAuth 2.0 Credentials:**
   - Buka **APIs & Services → Credentials → OAuth 2.0 Client IDs (Web Client)**.
   - Pastikan **Authorized JavaScript origins** mencantumkan `https://flipbook.semangatliterasi.orgz.top` dan URL `workers.dev`.
   - Pastikan **Authorized redirect URIs** mencantumkan `https://bustling-wharf-sbpf3.firebaseapp.com/__/auth/handler`.
3. **OAuth Consent Screen:**
   - Pastikan scope `openid`, `email`, dan `profile` tersedia dan status publikasi **In production** (atau email penguji sudah terdaftar di **Test users**).
4. **Bootstrap Akun Admin:**
   - Pastikan `OWNER_ADMIN_EMAIL` di `wrangler.toml [vars]` cocok dengan email Google pemilik aplikasi agar login pertama otomatis berstatus `admin`.

---

## 7. Verifikasi Operasional & Bersihkan Cache Edge

1. **Cek Endpoint Kesehatan:**
   ```bash
   curl -s https://flipbook.domainanda.com/api/health
   ```
   Pastikan respon menunjukkan `"ok": true`, `"edgeDbMode": "cloudflare-d1"`, `"storageDriver": "r2"`, dan `"kvBound": true`.
2. **Diagnostik Admin Console:**
   Masuk sebagai Admin → **Admin Server → Multi-Database**, lalu pastikan strip diagnostik menampilkan:
   `D1 Binding: TERDETEKSI · R2 Binding: TERDETEKSI · KV Binding: TERDETEKSI`.
3. **Purge Cache Manual:**
   Klik **Bersihkan Cache CDN** pada Admin Console (memanggil `POST /api/admin/cdn/purge`) kapan saja Anda ingin membersihkan cache katalog, blog, kapabilitas, serta metadata KV (`cdn:meta:*`, `cdn:drive:*`) secara instan.
