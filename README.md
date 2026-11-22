# InkFrame Flipbook — Interactive 3D Comic, EdTech APE & Modular Studio

Platform buku komik & modul edukasi **3D interaktif** berbasis WebGL (**Three.js**) dengan fisika lengkung halaman nyata, **Visual Drag-and-Drop Studio** (Mode Sederhana & Mode Lanjutan), **Alat Permainan Edukatif (APE)** untuk Matematika, Kuis, & Pemrograman Dasar SD, **Arsitektur Hybrid Multi-Database & Multi-Storage**, gamifikasi pembaca, ulasan publik bersarang, **Blog & Berita**, **Asisten Gemma 3**, serta **Admin Governance Matrix** dan backup multi-destinasi.

---

## Fitur Utama

1. **Engine Flipbook 3D & Kustomisasi Penuh (Three.js + Web Audio)**
   - Halaman komik & APE dirender ke tekstur `CanvasTexture` dengan dukungan kustomisasi **warna sampul hardcover, warna kertas, teks, aksen, tema font**, serta 4 gaya animasi transisi (**Curl Classic**, **Cinematic Fade**, **Focus Zoom**, **Snap Slide**).
   - Mendukung **Backsound per buku** (4 preset Web Audio sintetis + unggah audio CDN kustom) dan **Efek Suara Klik/Balik Halaman** (`paper-crisp`, `wood-tap`, `chime-soft`, `arcade-pop`, `silent`).
   - Mode **Full Screen 3D Zoom** (`F` / `Esc`) menyorot langsung buku 3D dengan bilah kontrol mengambang minimalis.

2. **Visual Editor Drag-and-Drop (Mode Sederhana & Mode Lanjutan)**
   - **Tata Letak Grid Gambar**: `single` (1), `split-2` (2), `grid-3` (3), `comic-4` (4), `grid-6` (6 panel 2×3), dan `custom-dnd` (posisi & ukuran X/Y/W/H bebas).
   - **Drag-and-Drop Panel**: Tukar urutan atau geser panel langsung di kanvas visual, dilengkapi **WYSIWYG Rich Text Box** (`Bold`, `Italic`, `Underline`, `H3`, `List`, `Code`) yang disanitasi ketat tanpa eksekusi skrip.
   - **Blok APE Edukatif Interaktif**:
     - **Matematika Dasar & Lanjutan** (aritmetika, aljabar, geometri, kalkulus dasar beserta petunjuk bertahap).
     - **Kuis Interaktif** (pilihan ganda & isian numerik dengan pembahasan langsung).
     - **Pemrograman Dasar Anak SD (Robot Lumi)** berbasis blok logika visual (`MAJU`, `BELOK_KANAN`, `BELOK_KIRI`, `ULANGI_2X`, `LOMPAT`) dengan simulasi grid animasi 2D.

3. **Arsitektur Portabel & Fleksibel untuk Self-Host Maupun Edge (Zero Lock-In)**
   - **3 Lapis Kontrol Konfigurasi**: `Environment Variables` → berkas deklaratif `inkframe.config.json` → **Admin Server UI** (`RUNTIME_MODE`, `DB_DRIVER`, `STORAGE_DRIVER`).
   - **Hybrid Database Adapter**: Berjalan mulus di **Cloudflare D1** (`drizzle/d1-schema.sql`), **PostgreSQL** (`DATABASE_URL` untuk Docker/Neon/Supabase/RDS/Heroku maupun `SQL_*` Cloud SQL & `EXTERNAL_PG_*`), **Local SQLite / Persistent Vault**, serta **Prisma Accelerate / Firestore**.
   - **Multi-Driver Media CDN & Backup `.ifbk`**: **Cloudflare R2** (binding Worker native `MEDIA_BUCKET` maupun S3 API), **AWS S3 / MinIO / S3-Compatible**, **Google Cloud Storage**, **Google Drive (Auto-Public CDN + Hidden AppData/My Drive)**, dan **Disk Server Lokal**.
   - **Multi-Tier Edge Cache**: LRU Memory Cache → Persistent Vault/R2 → Edge CDN (`Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800`) + *stale-on-rate-limit*.

4. **Gamifikasi Pembaca, Papan Peringkat, Ulasan & Blog/Berita**
   - **Portal Pembaca (`Peringkat & Profil`)**: XP, Level, Streak harian, Lencana (*Badges*), grafik batang aktivitas baca 7 hari (SVG), progres halaman per buku, daftar **Simpan Buku (Bookmarks)**, dan **Papan Peringkat Global**.
   - **Ulasan Bintang & Balasan Publik Bersarang** serta **Blog & Berita** dengan editor WYSIWYG dan riset **Google Search Grounding** (saat fitur AI aktif).

5. **Multi-File Importer, Arsip `.ifbk` & Konsol Admin Server**
   - Konversi 1–10 dokumen sekaligus (`.pdf`, `.epub`, `.docx`, `.doc`, `.pptx`, `.ppt`, `.rtf`, `.txt`, `.md`, `.html`) langsung atau diringkas **Gemma 3**; ekspor/impor bundel kustom **`.ifbk`** berverifikasi SHA-256.
   - **Admin Console & Config Generator**: Matriks Kebijakan (*Book Publish*, *Blog Create*, *Comment Policy*, *2 Saklar AI*), pengalih adapter runtime/DB/storage, dan generator `inkframe.config.json` / `.env` langsung di UI.

---

## Dokumentasi Lengkap

| Dokumen | Fokus Bahasan |
| :--- | :--- |
| [`docs/DEPLOY_CLOUDFLARE.md`](docs/DEPLOY_CLOUDFLARE.md) | **Arsitektur 100% Cloudflare (Workers + D1 + R2 + KV)**: ringkasan eksekutif EN, panduan `wrangler.toml`, mode `'auto'`, custom domain, & Firebase OAuth ([EN](docs/en/DEPLOY_CLOUDFLARE.md) · [ID](docs/id/DEPLOY_CLOUDFLARE.md)) |
| [`docs/SELF_HOSTING.md`](docs/SELF_HOSTING.md) | **Panduan Self-Hosting lengkap**: prioritas 3-lapis config, Docker Compose (App + Postgres + MinIO), Linux VPS + systemd + Caddy/Nginx, 100% Cloudflare, & checklist domain Firebase |
| [`docs/INSTALLATION.md`](docs/INSTALLATION.md) | Instalasi lokal, semua variabel `.env`, `inkframe.config.json`, Firebase Auth, & penyetelan HMR/WebSocket |
| [`docs/DATABASE_GUIDE.md`](docs/DATABASE_GUIDE.md) | Arsitektur Hybrid Adapter: **Cloudflare D1** (`drizzle/d1-schema.sql`), **PostgreSQL** (`DATABASE_URL`/`SQL_*`), **Local SQLite/Vault**, Prisma Accelerate, & Firestore |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deployment **100% Cloudflare (Workers + D1 + R2 + KV)** vs Hybrid Proxy, Docker Compose, VPS, Cloud Run, Vercel, Netlify, & Heroku |
| [`docs/DEVELOPER_GUIDE.md`](docs/DEVELOPER_GUIDE.md) | Panduan Visual Studio, Runtime Config Resolver, Driver Storage/CDN (`r2`, `s3`, `gcs`, `gdrive`, `local`), & REST API lengkap |

---

## Quick Start

### 1. Lokal / Node.js Development

```bash
npm install
cp .env.example .env
# Opsional untuk Postgres lokal:
npx drizzle-kit push --config=src/db/drizzle.config.ts
npm run dev
```

### 2. Self-Host Cepat dengan Docker Compose (App + Postgres + Opsional MinIO)

```bash
cp .env.example .env
docker compose up -d --build
# Tambah --profile s3 jika ingin menyalakan MinIO S3-Compatible lokal:
docker compose --profile s3 up -d --build
```

### 3. 100% Cloudflare Edge (Workers + D1 + R2 + KV)

```bash
npx wrangler d1 create inkframe-db
npx wrangler r2 bucket create inkframe-media
npx wrangler kv namespace create INKFRAME_KV
npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql
# Uncomment [[d1_databases]], [[r2_buckets]], & [[kv_namespaces]] di wrangler.toml, lalu:
npm run build && npx wrangler deploy
```
