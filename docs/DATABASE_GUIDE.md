# Panduan Arsitektur & Konfigurasi Multi-Database

InkFrame Flipbook menggunakan **Cloud SQL PostgreSQL (Drizzle ORM)** sebagai penyimpanan relasional utama (dilengkapi *resilient local vault fallback* untuk keandalan di preview/pengembangan tanpa DB), serta antarmuka **Database & Governance Manager** di **Panel Admin Server**.

---

## 1. Skema Relasional Utama (`src/db/schema.ts`)

| Tabel | Fungsi Utama |
| :--- | :--- |
| `users` | Menyimpan `uid` Firebase Auth, email, nama tampilan, peran (`admin`, `developer`, `user`), dan bahasa (`id`/`en`) |
| `comics` | Metadata game komik flipbook, sampul, status moderasi (`draft`, `pending_review`, `published`, `rejected`), `customizationJson` (warna sampul, font, backsound, click SFX, animasi transisi), izin *Story Fork*, dan variabel status awal |
| `pages` | Halaman bernomor urut, tata letak (`single`, `split-2`, `grid-3`, `comic-4`, `grid-6`, `custom-dnd`), JSON panel, `textBoxesJson` (WYSIWYG), `eduBlocksJson` (Matematika, Kuis, Coding SD), `transitionStyle`, dan pilihan cabang |
| `user_story_forks` | Cabang alur cerita lanjutan yang ditulis oleh pembaca |
| `play_sessions` | Progres halaman aktif, riwayat halaman, dan nilai variabel cerita per pemain |
| `user_bookmarks` | Daftar buku yang disimpan (*bookmark*) per pengguna |
| `user_gamification` | XP, Level, streak harian, lencana (*badges*), grafik aktivitas mingguan JSON, dan statistik penyelesaian kuis/buku |
| `solved_edu_blocks` | Catatan blok Matematika/Kuis/Coding SD yang telah diselesaikan agar pemberian XP bersifat idempoten |
| `developer_requests` | Antrean permohonan pengajuan akses **Developer Studio** dari pembaca |
| `book_ratings` & `rating_replies` | Rating bintang 1–5 per buku beserta ulasan dan balasan publik bersarang lintas peran |
| `blog_posts` & `blog_comments` | Artikel Blog & Berita (HTML tersanitasi) serta komentar publik bersarang dengan status moderasi |
| `cdn_assets` | Registri aset media/audio yang didorong ke CDN & Google Drive (beserta `driveFileId`, URL CDN proxy, dan metadata MIME) |
| `backup_destinations` & `backup_snapshots` | Konfigurasi tujuan backup global/developer (S3, S3-Compatible, GCS, Local, Google Drive) dan riwayat snapshot `.ifbk` |
| `google_drive_bindings` | Ikatan akun Google Drive terpisah yang terenkripsi **AES-256-GCM** |
| `system_settings` | Menyimpan kebijakan platform: `aiMasterEnabled`, `aiDocSummaryEnabled`, `bookPublishPolicy`, `blogCreatePolicy`, `commentPolicy` |
| `db_provider_configs` & `audit_logs` | Profil koneksi multi-database dan jejak audit aktivitas admin/developer |

---

## 2. Penyedia Database yang Didukung di Panel Admin

### A. Cloud SQL PostgreSQL (Internal Runtime — Default Aktif)
- **Driver**: `drizzle-orm/node-postgres` + `pg.Pool` menggunakan metode konfigurasi objek (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`).
- **Kapan digunakan**: Deployment di Google AI Studio, Google Cloud Run (melalui Cloud SQL Auth Proxy), dan server Docker.

### B. External PostgreSQL (Supabase, Neon, AWS RDS, Railway)
- Tetapkan variabel lingkungan `EXTERNAL_PG_HOST`, `EXTERNAL_PG_USER`, `EXTERNAL_PG_PASSWORD`, dan `EXTERNAL_PG_DB_NAME` di server Anda.
- Daftarkan di **Admin Server -> Multi-Database -> Tambah Profil Database Baru** dan klik **Uji** untuk memverifikasi latensi serta kesiapan variabel server.

### C. Firebase Cloud Firestore (NoSQL Sync)
- Terintegrasi dengan konfigurasi proyek di `firebase-applet-config.json` untuk sinkronisasi dokumen real-time.

### D. Prisma DB / Prisma Accelerate (Edge Pooling)
- Gunakan URL connection pool (`PRISMA_ACCELERATE_URL`) pada lingkungan Edge seperti Cloudflare Workers yang berjalan di V8 Isolate.

---

## 3. Prinsip Keamanan & Sanitasi

- **Zero Browser Exposure**: Kata sandi database, URL koneksi rahasia, token OAuth Drive, dan kunci S3/GCS tidak pernah dikirim ke browser.
- **Enkripsi Token Backup**: Refresh/access token Google Drive dan secret S3/GCS dienkripsi dengan **AES-256-GCM** di server sebelum disimpan ke database.
- **Proteksi SSRF**: Host loopback (`127.0.0.1`, `localhost`), alamat privat (`10.x`, `192.168.x`), dan metadata cloud (`169.254.169.254`) ditolak pada pendaftaran profil DB eksternal dan endpoint CDN eksternal.
- **Sanitasi WYSIWYG**: Seluruh konten HTML dari Rich Text Editor dibersihkan di server & klien menggunakan *allowlist* (`src/lib/sanitizeHtml.ts`) dan dirender via AST React (`SafeHtmlView`) tanpa `dangerouslySetInnerHTML`.
