# Panduan Teknis Pengembang, APE Edukasi & API Platform

Panduan ini ditujukan bagi **Developer**, **Pendidik/Guru**, dan kontributor teknis yang merancang buku komik interaktif maupun modul **Alat Permainan Edukatif (APE)** di InkFrame Flipbook.

---

## 1. Peran & Matriks Kebijakan Tata Kelola

| Peran | Kemampuan Utama |
| :--- | :--- |
| **`user` (Pembaca)** | Membaca komik 3D, menyelesaikan tantangan Matematika/Kuis/Coding SD untuk meraih XP, menyimpan *bookmark*, melihat grafik & papan peringkat, menulis *Story Fork*, memberi rating & balasan ulasan publik, berkomentar di Blog, dan mengajukan peran Developer. |
| **`developer`** | Semua hak Pembaca + **Developer Studio** penuh (Mode Sederhana & Mode Lanjutan, Drag-and-Drop Grid, WYSIWYG Text Box, APE Builder, Kustomisasi Sampul/Audio/Transisi, CDN Push & Fetch, Multi-File Importer, ekspor/impor `.ifbk`, dan Backup Multi-Destinasi). Publikasi komik mengikuti `bookPublishPolicy` Admin (`moderation_first` atau `direct_publish`). |
| **`admin`** | Pengelola penuh: mengangkat peran user / menyetujui pengajuan Developer, mengatur **Matriks Kebijakan** (Publikasi Buku, Pembuatan Blog, Moderasi Komentar, 2 Saklar AI), memoderasi konten, mengelola Multi-DB, melakukan Backup/Restore, serta membersihkan **CDN Edge Cache**. |

---

## 2. Visual Editor: Mode Sederhana vs Mode Lanjutan

1. **Mode Sederhana (`simple`)**: Fokus cepat pada penulisan bab, unggah/tempel gambar panel, teks narasi & dialog, serta pilihan cabang dasar.
2. **Mode Lanjutan (`advanced`)**: Membuka kanvas visual **Drag-and-Drop** penuh:
   - **6 Mode Grid Gambar (`layoutType`)**:
     - `single` (1 panel penuh)
     - `split-2` (2 panel atas-bawah)
     - `grid-3` (1 panel atas lebar + 2 panel bawah)
     - `comic-4` (grid 2×2)
     - `grid-6` (grid padat 2×3)
     - `custom-dnd` (koordinat bebas `x`, `y`, `w`, `h` berbasis persentase)
   - **Manual WYSIWYG Text Box (`textBoxes`)**: Kotak teks independen yang bisa ditempatkan di atas/luar gambar dengan posisi bebas, warna latar, warna teks, dan teks berformat WYSIWYG.
   - **Blok APE Edukatif (`eduBlocks`)**:
     - `math`: Soal Matematika Dasar maupun Lanjutan (*Aritmetika, Aljabar, Geometri, Kalkulus*) dengan kunci jawaban & langkah petunjuk.
     - `quiz`: Kuis pilihan ganda atau isian cepat dengan penjelasan umpan balik.
     - `coding_sd`: Permainan grid **Robot Lumi** untuk anak SD menggunakan blok perintah `MAJU`, `BELOK_KANAN`, `BELOK_KIRI`, `ULANGI_2X`, dan `LOMPAT`.
   - **Kustomisasi Buku & Audio (`customization`)**:
     - Warna sampul hardcover, punggung buku, kertas halaman, teks, aksen, dan 3 tema tipografi (`serif-editorial`, `sans-modern`, `mono-stem`).
     - Animasi transisi halaman (`curl-classic`, `fade-cinematic`, `zoom-focus`, `slide-snap`).
     - Backsound per buku (4 preset Web Audio sintetis atau URL audio MP3/WAV/OGG dari CDN) dan suara klik/flip (`paper-crisp`, `wood-tap`, `chime-soft`, `arcade-pop`, `silent`).

---

## 3. Google Drive CDN (Auto-Public) & Edge Cache (`src/lib/cdnCache.ts`)

Saat aset gambar atau audio diunggah melalui `POST /api/cdn/upload` dengan target Google Drive:
1. Server otomatis memanggil Google Drive Permissions API (`role: 'reader', type: 'anyone'`) sehingga setiap tautan dapat dibaca secara publik tanpa galat izin *403 Forbidden*.
2. URL media dikembalikan dalam format proxy terpadu `/api/cdn/drive/:fileId` (atau `/api/cdn/media/:assetKey` untuk penyimpanan lokal/vault).
3. Permintaan baca (`GET /api/cdn/drive/:fileId`) dilayani oleh **3 lapis Edge Cache**:
   - **Lapis 1**: In-memory LRU Cache berkecepatan tinggi.
   - **Lapis 2**: Persistent Disk Cache (`data/cdn-cache`).
   - **Lapis 3**: Header CDN Edge (`Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800`) + *stale-on-rate-limit* jika Google Drive membalas HTTP 403/429.

---

## 4. Ringkasan Endpoint REST API Lengkap

| Method & Path | Akses | Deskripsi |
| :--- | :--- | :--- |
| `GET /api/health` | Publik | Status server, profil DB aktif, & status Edge Cache |
| `GET /api/system/capabilities` | Publik | Membaca saklar AI (`aiMasterEnabled`, `aiDocSummaryEnabled`) dan kebijakan tata kelola (`bookPublishPolicy`, `blogCreatePolicy`, `commentPolicy`) |
| `GET /api/comics` & `GET /api/comics/:id` | Publik / Auth | Daftar & detail komik lengkap (beserta rata-rata rating, kustomisasi, textBoxes, dan eduBlocks) |
| `POST /api/comics` & `PUT /api/comics/:id` | Developer / Admin | Membuat/memperbarui buku; status publikasi otomatis mengikuti `bookPublishPolicy` |
| `POST /api/comics/:id/fork` | Pembaca | Menambah cabang cerita buatan pembaca |
| `GET /api/reader/dashboard` | Auth | Statistik XP/Level/Streak, grafik 7 hari, bookmarks, progres baca, blok APE terselesaikan, & status permohonan Developer |
| `POST /api/reader/bookmarks/:comicId` | Auth | Toggle simpan buku (*bookmark*) |
| `POST /api/reader/progress` & `POST /api/reader/edu-solve` | Auth | Mencatat progres halaman dan memberi XP idempoten saat tantangan APE diselesaikan |
| `GET /api/leaderboard` | Publik | Papan peringkat pembaca global berdasarkan XP |
| `POST /api/reader/request-developer` | Auth | Mengajukan permohonan naik peran menjadi Developer |
| `GET/POST /api/comics/:id/ratings` & `POST /api/ratings/:ratingId/replies` | Publik / Auth | Melihat/mengirim rating 1–5 bintang beserta balasan publik bersarang |
| `GET/POST /api/blog` & `POST /api/blog/:id/comments` | Publik / Auth | Membaca, membuat artikel WYSIWYG (sesuai `blogCreatePolicy`), & komentar bersarang |
| `POST /api/ai/gemma-guide` & `POST /api/ai/search-grounding` | Publik / Auth | Asisten Gemma 3 (`4B`/`27B`) dan riset berita Google Search Grounding (tunduk pada `aiMasterEnabled`) |
| `GET /api/cdn/assets` & `POST /api/cdn/upload` | Auth | Daftar aset CDN & unggah otomatis ke Drive/Vault dengan izin publik |
| `GET /api/cdn/drive/:fileId` & `GET /api/cdn/media/:assetKey` | Publik (Edge Cached) | Pengambilan aset CDN lintas platform anti-kuota limit harian |
| `POST /api/import/document` | Developer / Admin | Konversi multi-file (`.pdf`, `.epub`, `.docx`, `.pptx`, `.rtf`, dll.) ke draf komik |
| `GET /api/comics/:id/export-ifbk` & `POST /api/comics/import-ifbk` | Publik / Dev / Admin | Ekspor dan impor bundel komik kustom `.ifbk` berverifikasi SHA-256 |
| `GET /api/backups/overview`, `POST /api/backups/run`, `POST /api/backups/google-drive/bind` | Developer / Admin | Backup multi-destinasi (Local, S3, S3-Compatible, GCS, Google Drive terisolasi) |
| `GET /api/admin/overview`, `PATCH /api/admin/system/capabilities` | Admin | Konsol admin: peran, matriks kebijakan, & saklar AI |
| `POST /api/admin/developer-requests/:id`, `PATCH /api/admin/blog/:id/status`, `POST /api/admin/moderation/comments`, `POST /api/admin/cdn/purge` | Admin | Persetujuan Developer, moderasi blog/komentar, & pembersihan cache CDN |
