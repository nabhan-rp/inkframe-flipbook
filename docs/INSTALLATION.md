# Panduan Instalasi & Konfigurasi Lokal

Dokumen ini menjelaskan langkah demi langkah menyiapkan **InkFrame Flipbook** di lingkungan pengembangan lokal maupun server Linux/Container.

## 1. Prasyarat Sistem

- **Node.js**: versi `20.x` atau `22.x` LTS
- **npm**: versi `10.x` ke atas (atau `bun`)
- **PostgreSQL**: versi `15+` (lokal, Docker, atau Google Cloud SQL) — *aplikasi juga memiliki fallback local snapshot JSON untuk pengembangan cepat tanpa DB*
- **Proyek Firebase**: dengan **Google Sign-In** aktif di menu Authentication
- **Gemini API Key**: dari Google AI Studio untuk mengakses model `gemma-3-4b-it`, `gemma-3-27b-it`, `gemini-3.1-flash-lite`, dan riset Google Search Grounding

## 2. Instalasi Dependensi

```bash
git clone <repository-url>
cd inkframe-flipbook
npm install
```

## 3. Konfigurasi Variabel Lingkungan

Salin `.env.example` menjadi `.env` di direktori root:

```bash
cp .env.example .env
```

Isi variabel server berikut di `.env` (jangan pernah memasukkan kredensial rahasia ke kode frontend atau prefix `VITE_`):

| Variabel | Keterangan | Wajib |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Kunci API server untuk asisten Gemma 3, ringkasan dokumen, & riset Blog | Ya (bila AI aktif) |
| `PORT` | Port HTTP server (`3000` untuk lokal / preview, `8080` untuk Cloud Run) | Ya |
| `SQL_HOST` | Hostname atau jalur socket Unix Cloud SQL Auth Proxy | Ya (produksi) |
| `SQL_DB_NAME` | Nama database PostgreSQL | Ya (produksi) |
| `SQL_USER` | Username aplikasi (hak baca/tulis tabel) | Ya (produksi) |
| `SQL_PASSWORD` | Kata sandi `SQL_USER` | Ya (produksi) |
| `SQL_ADMIN_USER` | Username admin migrasi skema Drizzle Kit | Migrasi |
| `SQL_ADMIN_PASSWORD` | Kata sandi `SQL_ADMIN_USER` | Migrasi |
| `BACKUP_ENCRYPTION_KEY` | Kunci enkripsi AES-256-GCM token Google Drive & rahasia S3/GCS | Opsional |
| `DISABLE_HMR` | Setel `true` di Cloud Run/iFrame untuk mematikan WebSocket HMR secara penuh | Otomatis di `server.ts` |

## 4. Penanganan Vite HMR / WebSocket di Cloud Run & Proxy Preview

Pada lingkungan kontainer **Google Cloud Run** atau reverse proxy iFrame yang tidak mendukung upgrade WebSocket Vite HMR, konsol browser dapat memunculkan galat `WebSocket closed without opened`.

Aplikasi telah menanganinya secara otomatis melalui dua lapis:
1. **`vite.config.ts`**: Mengatur `server.hmr = false` bila `process.env.DISABLE_HMR === 'true'` atau `process.env.NODE_ENV === 'production'`.
2. **`server.ts`**: Saat menjalankan Vite dalam mode middleware (`vite.middlewares`), selalu memaksakan `server: { middlewareMode: true, hmr: false, ws: false }` dan mengabaikan rute `/@vite/client` dari upgrade WebSocket liar.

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

- Di **Firebase Console -> Authentication -> Sign-in method**, aktifkan provider **Google**.
- Di **Authorized domains**, tambahkan `localhost` dan domain Cloud Run/hosting Anda.
- Untuk mengaktifkan fitur **Google Drive Backup & Google Drive CDN**, aktifkan **Google Drive API** di Google Cloud Project terkait dengan cakupan `drive.appdata` dan `drive.file`.

## 6. Sinkronisasi Skema Database

Dorong definisi tabel lengkap (`src/db/schema.ts`) ke database PostgreSQL:

```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

Data awal (komik *Misteri Menara Jam Batavia*, komik edukasi/petualangan *Kurir Cakrawala*, artikel Blog perdana, profil DB bawaan, dan statistik awal) akan terisi otomatis pada pemanggilan pertama `/api/comics`, `/api/blog`, atau `/api/health`.

## 7. Menjalankan Aplikasi

- **Mode Pengembangan (Express + Vite no-WS middleware)**:
  ```bash
  npm run dev
  ```
- **Pemeriksaan Tipe TypeScript & Linting**:
  ```bash
  npm run lint
  ```
- **Build Produksi & Menjalankan Server**:
  ```bash
  npm run build
  NODE_ENV=production npm start
  ```
