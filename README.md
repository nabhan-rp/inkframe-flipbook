# InkFrame Flipbook — Interactive 3D Comic, EdTech APE & Story Studio

Platform buku komik & modul edukasi **3D interaktif** berbasis WebGL (**Three.js**) dengan fisika lengkung halaman nyata, **Visual Drag-and-Drop Studio** (Mode Sederhana & Mode Lanjutan), **Alat Permainan Edukatif (APE)** untuk Matematika, Kuis, & Pemrograman Dasar SD, **Google Drive CDN + Edge Cache**, gamifikasi pembaca, ulasan publik bersarang, **Blog & Berita**, **Asisten Gemma 3**, serta **Admin Governance Matrix** dan backup multi-destinasi.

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

3. **Google Drive CDN (Auto-Public) & Multi-Tier Edge Cache**
   - Setiap media (gambar komik, sampul blog, audio backsound) yang diunggah ke Google Drive otomatis disetel izinnya ke **`anyone` (`reader`)** agar bebas error akses lintas domain.
   - Proxy CDN terpadu (`/api/cdn/drive/:fileId` dan `/api/cdn/media/:assetKey`) menggunakan **3 lapis cache**: LRU Memory Cache → Persistent Disk Vault → Edge CDN HTTP Header (`Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800`) beserta mekanisme **stale-on-rate-limit** untuk mencegah limit kuota download harian Google Drive di Cloud Run, Vercel, Netlify, dan Cloudflare Workers.

4. **Gamifikasi Pembaca, Papan Peringkat, Ulasan & Blog/Berita**
   - **Portal Pembaca (`Peringkat & Profil`)**: XP, Level, Streak harian, Lencana (*Badges*), grafik batang aktivitas baca 7 hari (SVG), progres halaman per buku, daftar **Simpan Buku (Bookmarks)**, dan **Papan Peringkat Global**.
   - **Ulasan Bintang & Balasan Publik Bersarang**: Pembaca, Developer, dan Admin dapat memberi rating 1–5 bintang serta berdiskusi secara terbuka pada ulasan buku.
   - **Blog & Berita**: Artikel kategori berita/edukasi/rilis dengan editor WYSIWYG, komentar bersarang publik, serta asisten riset **Google Search Grounding** (saat fitur AI aktif).
   - **Alur Permohonan Developer & Bagikan Sosial**: Pengguna terlogin dapat mengajukan akses Developer dari halaman Profil, serta membagikan halaman komik aktif ke **X**, **WhatsApp**, atau salin tautan.

5. **Multi-File Importer, Arsip `.ifbk` & Backup Multi-Destinasi**
   - Konversi 1–10 dokumen sekaligus (`.pdf`, `.epub`, `.docx`, `.doc`, `.pptx`, `.ppt`, `.rtf`, `.txt`, `.md`, `.html`) secara langsung atau diringkas **Gemma 3**; ekspor/impor bundel kustom **`.ifbk`** berverifikasi SHA-256.
   - Backup multi-destinasi (*Global Config* & *Developer Custom Config*): Local Vault, AWS S3, S3-Compatible (R2/MinIO), Google Cloud Storage, dan Google Drive terisolasi (*Hidden AppData* / *My Drive*, terenkripsi AES-256-GCM di DB).

6. **Konsol Admin Server: Matriks Kebijakan & Keamanan Cloud Run**
   - **Matriks Kebijakan Dinamis**: Mengatur alur publikasi buku Developer (`moderation_first` / `direct_publish`), izin buat Blog (`admin_only` / `admin_dev` / `all_logged_in`), dan moderasi komentar (`open_logged_in` / `moderated`), ditambah **2 Saklar AI** (*Master AI* & *Rangkum Dokumen AI*).
   - **Antrean Moderasi & Pembersihan Cache CDN**: Persetujuan pengajuan peran Developer, kurasi status komik/blog/komentar, dan pembersihan Edge Cache CDN.
   - **Mobile-First & Cloud Run Hardened**: Navbar responsif dengan laci menu hamburger (≥44px target sentuh) serta Vite WebSocket/HMR dinonaktifkan bersih pada runtime proxy Cloud Run sehingga konsol bebas error *WebSocket closed without opened*.

---

## Dokumentasi Lengkap

| Dokumen | Fokus Bahasan |
| :--- | :--- |
| [`docs/INSTALLATION.md`](docs/INSTALLATION.md) | Instalasi lokal, `.env`, Firebase Auth, & penyetelan Cloud Run HMR/WebSocket |
| [`docs/DATABASE_GUIDE.md`](docs/DATABASE_GUIDE.md) | Skema PostgreSQL/Drizzle lengkap (komik, kustomisasi, APE, blog, gamifikasi, CDN) |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deployment & Edge Cache Header untuk Cloud Run, Vercel, Netlify, Cloudflare Workers, & Heroku |
| [`docs/DEVELOPER_GUIDE.md`](docs/DEVELOPER_GUIDE.md) | Panduan Visual Studio, skema JSON APE/TextBox, REST API lengkap, & CDN Proxy |

---

## Quick Start (Lokal)

```bash
# 1. Pasang dependensi
npm install

# 2. Salin templat variabel lingkungan dan isi kredensial server
cp .env.example .env

# 3. Dorong skema PostgreSQL menggunakan Drizzle Kit
npx drizzle-kit push --config=src/db/drizzle.config.ts

# 4. Jalankan server pengembangan (Express + Vite pada port 3000)
npm run dev
```

Buka `http://localhost:3000` di peramban. Login dengan Google untuk menyinkronkan bookmark, XP papan peringkat, ulasan, pengajuan Developer, dan Studio.
