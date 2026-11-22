# Panduan Arsitektur & Konfigurasi Multi-Database (Hybrid Adapter)

**InkFrame Flipbook** mendukung arsitektur **Hybrid Database Adapter** yang memungkinkan developer server berpindah bebas antara **PostgreSQL**, **Cloudflare D1 (Edge SQLite)**, **Local SQLite / Persistent Vault**, **Prisma Accelerate**, dan **Firebase Cloud Firestore** tanpa mengubah kode antarmuka maupun format paket `.ifbk`.

---

## 1. Skema Relasional Lengkap (`src/db/schema.ts` & `drizzle/d1-schema.sql`)

Seluruh 18 entitas utama didefinisikan secara simetris untuk **PostgreSQL (`drizzle-orm/pg-core`)** dan **Cloudflare D1 / SQLite (`drizzle/d1-schema.sql`)**:

| Tabel | Fungsi Utama |
| :--- | :--- |
| `users` | Menyimpan `uid` Firebase Auth, email, nama tampilan, peran (`admin`, `developer`, `user`), bahasa (`id`/`en`), dan `backup_preference_mode` |
| `comics` | Metadata game komik flipbook, sampul, status moderasi (`draft`, `pending_review`, `published`, `rejected`, `archived`), `customizationJson` (warna sampul, font, backsound, click SFX, animasi transisi), izin *Story Fork*, dan variabel status awal |
| `pages` *(PG)* / `pages_json` *(D1)* | Halaman bernomor urut, tata letak (`single`, `split-2`, `grid-3`, `comic-4`, `grid-6`, `custom-dnd`), JSON panel, `textBoxesJson` (WYSIWYG), `eduBlocksJson` (Matematika, Kuis, Coding SD), `transitionStyle`, dan pilihan cabang |
| `user_story_forks` | Cabang alur cerita lanjutan yang ditulis oleh pembaca |
| `play_sessions` | Progres halaman aktif, riwayat halaman, dan nilai variabel cerita per pemain |
| `user_bookmarks` | Daftar buku yang disimpan (*bookmark*) per pengguna |
| `user_gamification` | XP, Level, streak harian, lencana (*badges*), grafik aktivitas mingguan JSON, dan statistik penyelesaian kuis/buku |
| `solved_edu_blocks` | Catatan blok Matematika/Kuis/Coding SD yang telah diselesaikan agar pemberian XP bersifat idempoten |
| `developer_requests` | Antrean permohonan pengajuan akses **Developer Studio** dari pembaca |
| `book_ratings` & `rating_replies` | Rating bintang 1–5 per buku beserta ulasan dan balasan publik bersarang lintas peran |
| `blog_posts` & `blog_comments` | Artikel Blog & Berita (HTML tersanitasi) serta komentar publik bersarang dengan status moderasi |
| `cdn_assets` | Registri aset media/audio yang didorong ke CDN (R2, S3/MinIO, GCS, Google Drive, atau Disk Lokal) beserta `proxyUrl` & `remoteKey` |
| `backup_targets` & `backup_snapshots` | Konfigurasi tujuan backup global/developer (Local, R2, S3, S3-Compatible, GCS, Google Drive) dan riwayat snapshot `.ifbk` |
| `google_drive_bindings` | Ikatan akun Google Drive terpisah yang terenkripsi **AES-256-GCM** |
| `system_settings` | Kebijakan platform (`aiMasterEnabled`, `aiDocSummaryEnabled`, `bookPublishPolicy`, `blogCreatePolicy`, `commentPolicy`) serta override runtime admin |
| `db_providers` & `audit_logs` | Profil koneksi multi-database dan jejak audit aktivitas admin/developer |

---

## 2. Pemilihan Adapter Melalui `DB_DRIVER`

| Nilai `DB_DRIVER` | Perilaku Sistem |
| :--- | :--- |
| `auto` *(default)* | Memilih `d1` jika binding `env.DB` tersedia di Cloudflare Workers; memilih `postgres` jika `DATABASE_URL`, `SQL_HOST`, atau `EXTERNAL_PG_HOST` tersedia di Node/Docker; atau fallback ke `local` vault bila DB tidak dapat dijangkau. |
| `d1` | Menggunakan binding **Cloudflare D1** (`env.DB`) dengan DDL otomatis idempoten (`drizzle/d1-schema.sql`). |
| `postgres` | Memakai **Drizzle PostgreSQL (`pg.Pool`)**. Urutan prioritas koneksi di `src/db/index.ts`: `DATABASE_URL` → `SQL_*` (Cloud SQL) → `EXTERNAL_PG_*`. |
| `sqlite` / `local` | Memakai *Persistent Local Vault* di disk (`data/inkframe-vault.json`) atau memori edge untuk uji coba tanpa server DB terpisah. |

---

## 3. Penyedia Database yang Didukung di Panel Admin

### A. PostgreSQL via `DATABASE_URL` (Docker Compose, Neon, Supabase, Railway, VPS, Heroku)
- Cukup setel `DATABASE_URL="postgres://user:password@host:5432/inkframe"` pada `.env` atau platform hosting Anda.
- Jalankan `npx drizzle-kit push --config=src/db/drizzle.config.ts`.
- SSL diaktifkan otomatis untuk host non-lokal (dan dinonaktifkan otomatis untuk `localhost`/`postgres` internal Docker agar kompatibel di container).

### B. Cloud SQL PostgreSQL (`SQL_*`)
- Menggunakan parameter terstruktur (`SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) melalui Cloud SQL Auth Proxy maupun TCP TLS.

### C. External PostgreSQL (`EXTERNAL_PG_*`)
- Tetapkan `EXTERNAL_PG_HOST`, `EXTERNAL_PG_USER`, `EXTERNAL_PG_PASSWORD`, `EXTERNAL_PG_DB_NAME`, dan `EXTERNAL_PG_PORT` di server Anda.
- Daftarkan di **Admin Server → Multi-Database → Tambah Profil Database Baru** dan klik **Uji** untuk memverifikasi latensi serta kesiapan variabel server.

### D. Cloudflare D1 (Serverless Edge SQLite)
- Jalankan `npx wrangler d1 create inkframe-db` dan terapkan `npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql`.
- Daftarkan binding `binding = "DB"` di `wrangler.toml`. Seluruh kueri menggunakan *prepared statements* terparameterisasi (`src/lib/d1EdgeStore.ts`).

### E. Local SQLite / Persistent Vault (`sqlite_local`)
- Cocok untuk self-host ringan 1-node atau pratinjau cepat tanpa mengelola service PostgreSQL terpisah.

### F. Firebase Cloud Firestore & Prisma Accelerate
- **Firestore**: sinkronisasi proyek pada `firebase-applet-config.json`.
- **Prisma Accelerate**: gunakan `PRISMA_ACCELERATE_URL` untuk HTTP connection pooling pada lingkungan serverless edge.

---

## 4. Prinsip Keamanan & Sanitasi

- **Zero Browser Exposure**: Kata sandi database, `DATABASE_URL`, token OAuth Drive, dan kunci R2/S3/GCS tidak pernah dikirim ke browser.
- **Enkripsi Token Backup**: Access token Google Drive dan secret R2/S3/GCS dienkripsi dengan **AES-256-GCM** di server sebelum disimpan ke database.
- **Proteksi SSRF**: Host loopback (`127.0.0.1`, `localhost`), alamat privat (`10.x`, `192.168.x`, `172.16-31.x`), dan metadata cloud (`169.254.169.254`) ditolak pada pendaftaran profil DB eksternal dan endpoint CDN eksternal.
- **Kueri Terparameterisasi**: Seluruh kueri PostgreSQL (Drizzle ORM) maupun Cloudflare D1 (`stmt.bind(...)`) terparameterisasi penuh untuk mencegah SQL injection.
- **Sanitasi WYSIWYG**: Seluruh konten HTML dari Rich Text Editor dibersihkan di server & klien menggunakan *allowlist* (`src/lib/sanitizeHtml.ts`) dan dirender via AST React (`SafeHtmlView`) tanpa `dangerouslySetInnerHTML`.
