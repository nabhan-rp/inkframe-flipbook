# Panduan Teknis Pengembang, Adapter Runtime, Storage & REST API

Panduan ini ditujukan bagi **Developer**, **Pengelola Server / Self-Hoster**, dan **Pendidik** yang membangun konten komik/APE maupun mengintegrasikan **InkFrame Flipbook** dengan runtime, database, dan driver penyimpanan kustom.

---

## 1. Peran & Matriks Kebijakan Tata Kelola

| Peran | Kemampuan Utama |
| :--- | :--- |
| **`user` (Pembaca)** | Membaca komik 3D, menyelesaikan tantangan Matematika/Kuis/Coding SD untuk meraih XP, menyimpan *bookmark*, melihat grafik & papan peringkat, menulis *Story Fork*, memberi rating & balasan ulasan publik, berkomentar di Blog, dan mengajukan peran Developer. |
| **`developer`** | Semua hak Pembaca + **Developer Studio** penuh (Mode Sederhana & Mode Lanjutan, Drag-and-Drop Grid, WYSIWYG Text Box, APE Builder, Kustomisasi Sampul/Audio/Transisi, CDN Push & Fetch, Multi-File Importer, ekspor/impor `.ifbk`, dan Backup Multi-Destinasi). Publikasi komik mengikuti `bookPublishPolicy` Admin (`moderation_first` atau `direct_publish`). |
| **`admin`** | Pengelola penuh: mengangkat peran user / menyetujui pengajuan Developer, mengatur **Matriks Kebijakan** (Publikasi Buku, Pembuatan Blog, Moderasi Komentar, 2 Saklar AI), mengganti **Runtime / DB / Storage Adapter**, mengelola Multi-DB, melakukan Backup/Restore, serta membersihkan **CDN Edge Cache**. |

---

## 2. Arsitektur Runtime Resolver & Portabilitas (`src/lib/runtimeConfig.ts`)

Modul `src/lib/runtimeConfig.ts` bersifat murni portabel (tanpa dependensi `node:*`) sehingga identik di **Node.js/Express** (`src/server/app.ts`) maupun **Cloudflare Workers / Netlify Functions** (`src/lib/edgeRuntimeApi.ts`).

### Urutan Prioritas Pengaturan
1. **Environment Variables** (`RUNTIME_MODE`, `DB_DRIVER`, `STORAGE_DRIVER`, `ORIGIN_API_BASE`, `OWNER_ADMIN_EMAIL`)
2. **Berkas Deklaratif `inkframe.config.json`** (dibaca oleh server Node; templat di `inkframe.config.example.json`)
3. **Admin Server UI Override** (`PATCH /api/admin/runtime-config`, tersimpan di `system_settings` pada D1 atau runtime Express)
4. **Auto-Detection Default** (`auto`)

### Paritas Edge Runtime (`src/lib/edgeRuntimeApi.ts` & `src/lib/d1EdgeStore.ts`)
- Saat `RUNTIME_MODE=proxy` (atau `auto` + `ORIGIN_API_BASE` terisi), edge worker meneruskan panggilan `/api/*` ke origin dengan tetap mempertahankan `caches.default` pada rute CDN.
- Saat `RUNTIME_MODE=standalone` (atau `env.DB` terikat tanpa `ORIGIN_API_BASE`), edge worker mengeksekusi **seluruh API termasuk Admin Console, Studio CRUD, `.ifbk` export/import via JSZip + WebCrypto, Media CDN R2, dan Backup R2** secara langsung di Edge.

---

## 3. Driver Storage & Edge CDN (`r2`, `s3`, `s3_compatible`, `gcs`, `google_drive`, `local`)

| Driver | Penggunaan di Node/Docker/Cloud Run | Penggunaan di Cloudflare Workers |
| :--- | :--- | :--- |
| **`r2`** | Menggunakan R2 S3-compatible HTTPS API + AWS SigV4 (`src/lib/backupDrivers.ts`) | Memakai **Native R2 Binding (`env.MEDIA_BUCKET`)** secara langsung tanpa biaya egress antar-layanan |
| **`s3` / `s3_compatible`** | AWS S3, MinIO (`docker-compose --profile s3`), DigitalOcean Spaces, Wasabi via native SigV4 | Via origin proxy atau S3 API |
| **`gcs`** | Google Cloud Storage JSON API + RS256 Service Account JWT | Via origin proxy |
| **`google_drive`** | Upload otomatis dengan `permissions` `anyone` (`reader`) + proxy `/api/cdn/drive/:fileId` ber-cache 3 lapis + *stale-on-rate-limit* | Cache edge `caches.default` pada `/api/cdn/drive/:fileId` |
| **`local`** | Menyimpan media di `backups/cdn_media` dan snapshot `.ifbk` di `backups/` (atau *DB mirror*) | Edge memory fallback bila `MEDIA_BUCKET` belum di-bind |

---

## 4. Visual Editor: Mode Sederhana vs Mode Lanjutan

1. **Mode Sederhana (`simple`)**: Fokus cepat pada penulisan bab, unggah/tempel gambar panel, teks narasi & dialog, serta pilihan cabang dasar.
2. **Mode Lanjutan (`advanced`)**: Membuka kanvas visual **Drag-and-Drop** penuh:
   - **6 Mode Grid Gambar (`layoutType`)**: `single`, `split-2`, `grid-3`, `comic-4`, `grid-6`, dan `custom-dnd` (koordinat bebas `x`, `y`, `w`, `h` dalam persentase).
   - **Manual WYSIWYG Text Box (`textBoxes`)**: Kotak teks independen yang bisa ditempatkan bebas di atas/luar gambar dengan sanitasi AST aman (`SafeHtmlView`).
   - **Blok APE Edukatif (`eduBlocks`)**: `math` (Aritmetika/Aljabar/Geometri/Kalkulus), `quiz`, dan `coding_sd` (**Robot Lumi** dengan blok `MAJU`, `BELOK_KANAN`, `BELOK_KIRI`, `ULANGI_2X`, `LOMPAT`).
   - **Kustomisasi Buku & Audio (`customization`)**: Warna sampul hardcover, punggung buku, kertas, aksen, 3 tema tipografi, 4 animasi transisi halaman, preset backsound + audio kustom CDN, serta SFX klik halaman.

---

## 5. Spesifikasi Arsip Portabel `.ifbk`

Format `.ifbk` (`application/vnd.inkframe.flipbook+zip`) adalah kontainer ZIP standar berisi:
- `IFBK_FORMAT`: penanda string `inkframe.ifbk.v1`
- `manifest.json`: metadata buku, seluruh halaman, `textBoxes`, `eduBlocks`, `customization`, dan variabel cerita awal
- Verifikasi integritas **SHA-256** (`crypto.subtle` di Edge / `node:crypto` di Node) saat backup maupun download snapshot.

---

## 6. Ringkasan Endpoint REST API Lengkap

| Method & Path | Akses | Deskripsi |
| :--- | :--- | :--- |
| `GET /api/health` | Publik | Status server, profil DB aktif, `runtimeConfig` (platform, driver DB/storage aktif, binding D1/R2), & status Edge Cache |
| `GET /api/system/capabilities` | Publik | Membaca saklar AI (`aiMasterEnabled`, `aiDocSummaryEnabled`) dan kebijakan tata kelola (`bookPublishPolicy`, `blogCreatePolicy`, `commentPolicy`) |
| `GET /api/comics` & `GET /api/comics/:id` | Publik / Auth | Daftar & detail komik lengkap (beserta rating, kustomisasi, textBoxes, dan eduBlocks) |
| `POST /api/comics`, `PUT /api/comics/:id`, `DELETE /api/comics/:id` | Developer / Admin | Membuat/memperbarui/menghapus buku; status publikasi otomatis mengikuti `bookPublishPolicy` |
| `POST /api/comics/:id/fork` | Pembaca | Menambah cabang cerita buatan pembaca |
| `GET /api/reader/dashboard` | Auth | Statistik XP/Level/Streak, grafik 7 hari, bookmarks, progres baca, blok APE terselesaikan, & status permohonan Developer |
| `POST /api/reader/bookmarks/:comicId` | Auth | Toggle simpan buku (*bookmark*) |
| `POST /api/reader/progress` & `POST /api/reader/edu-solve` | Auth | Mencatat progres halaman dan memberi XP idempoten saat tantangan APE diselesaikan |
| `GET /api/leaderboard` | Publik | Papan peringkat pembaca global berdasarkan XP |
| `POST /api/reader/request-developer` | Auth | Mengajukan permohonan naik peran menjadi Developer |
| `GET/POST /api/comics/:id/ratings` & `POST /api/ratings/:ratingId/replies` | Publik / Auth | Melihat/mengirim rating 1–5 bintang beserta balasan publik bersarang |
| `GET/POST /api/blog` & `POST /api/blog/:id/comments` | Publik / Auth | Membaca, membuat artikel WYSIWYG (sesuai `blogCreatePolicy`), & komentar bersarang |
| `POST /api/ai/gemma-guide` & `POST /api/ai/search-grounding` | Publik / Auth | Asisten Gemma 3 (`4B`/`27B`) dan riset berita Google Search Grounding (tunduk pada `aiMasterEnabled`) |
| `GET /api/cdn/assets` & `POST /api/cdn/upload` | Dev / Admin | Daftar aset CDN & unggah otomatis ke R2 / Drive / S3 / GCS / Local |
| `GET /api/cdn/drive/:fileId` & `GET /api/cdn/media/:assetKey` | Publik (Edge Cached) | Pengambilan aset CDN lintas platform (R2 / Drive / Vault) dengan Edge Cache header |
| `POST /api/import/document` | Developer / Admin | Konversi multi-file (`.pdf`, `.epub`, `.docx`, `.pptx`, `.rtf`, dll.) ke draf komik |
| `GET /api/comics/:id/export-ifbk` & `POST /api/comics/import-ifbk` | Publik / Dev / Admin | Ekspor dan impor bundel komik kustom `.ifbk` berverifikasi SHA-256 |
| `GET /api/backups/overview`, `POST /api/backups/destinations`, `POST /api/backups/run`, `GET /api/backups/snapshots/:id/download`, `POST /api/backups/snapshots/:id/restore` | Developer / Admin | Backup multi-destinasi (`local`, `r2`, `s3`, `s3_compatible`, `gcs`, `google_drive` terisolasi) |
| `GET /api/admin/overview` & `GET/PATCH /api/admin/runtime-config` | Admin | Konsol admin: metrik, peran, matriks kebijakan, & pengalih `RUNTIME_MODE` / `DB_DRIVER` / `STORAGE_DRIVER` |
| `PATCH /api/admin/system/capabilities`, `PATCH /api/admin/users/:uid/role`, `PATCH /api/admin/comics/:id/status` | Admin | Pengaturan saklar AI, kebijakan tata kelola, peran RBAC, & kurasi komik |
| `POST /api/admin/databases`, `POST /api/admin/databases/:id/test`, `POST /api/admin/databases/:id/activate`, `DELETE /api/admin/databases/:id` | Admin | Pengelolaan profil koneksi multi-database (`cloudflare_d1`, `external_postgres`, `cloudsql_postgres`, `sqlite_local`, `firebase_firestore`, `prisma_accelerate`) |
| `POST /api/admin/developer-requests/:id`, `PATCH /api/admin/blog/:id/status`, `POST /api/admin/moderation/comments`, `POST /api/admin/cdn/purge` | Admin | Persetujuan Developer, moderasi blog/komentar, & pembersihan cache CDN |
