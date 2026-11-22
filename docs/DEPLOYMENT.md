# Panduan Deployment Multi-Platform & Edge CDN Caching

Basis kode **InkFrame Flipbook** dilengkapi konfigurasi siap produksi dan lapisan caching CDN lintas platform agar aset komik, audio backsound, serta proxy **Google Drive CDN** tetap cepat dan tahan terhadap limit kuota harian di berbagai penyedia hosting.

---

## 1. Google Cloud Run (Serverless Container — Direkomendasikan)

Cloud Run menjalankan container penuh (`Dockerfile`) beserta Express API, Drizzle PostgreSQL (`pg.Pool`), disk cache L2 sementara untuk CDN, serta proteksi tanpa WebSocket HMR pada port `8080` / `3000`.

```bash
# Build & deploy langsung dari source
gcloud run deploy inkframe-flipbook \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --set-env-vars NODE_ENV=production,DISABLE_HMR=true
```

Pastikan variabel `GEMINI_API_KEY`, `BACKUP_ENCRYPTION_KEY`, dan koneksi Cloud SQL (`--add-cloudsql-instances` beserta `SQL_*`) terpasang di konfigurasi revisi Cloud Run.

---

## 2. Vercel (Serverless Functions + Vercel Edge CDN)

Berkas `vercel.json` dan `api/index.ts` mengarahkan rute `/api/*` ke router Express (`createApiApp`), sekaligus menerapkan header Edge Caching (`Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800`) untuk rute `/api/cdn/*` sehingga respons proxy Google Drive di-cache di Vercel Edge Network.

```bash
npm i -g vercel
vercel env add GEMINI_API_KEY
vercel env add SQL_HOST
vercel --prod
```

---

## 3. Netlify (Netlify Functions + Edge Cache-Control)

Berkas `netlify.toml` mengarahkan `/api/*` ke `netlify/functions/api.ts`, menyajikan SPA melalui `/index.html`, dan menetapkan header `Cache-Control` + `Netlify-CDN-Cache-Control` pada rute `/api/cdn/*` untuk meminimalkan hit API Google Drive berulang.

```bash
npm i -g netlify-cli
npm run build
netlify deploy --prod
```

Tambahkan variabel `GEMINI_API_KEY` dan kredensial PostgreSQL eksternal (Neon/Supabase) di **Site Settings -> Environment Variables**.

---

## 4. Cloudflare Workers (V8 Isolate + Cloudflare Edge Cache API)

Berkas `wrangler.toml` (`run_worker_first = ["/api/*"]`) dan `workers/index.ts` mendukung dua mode sekaligus:
- **Mode Mandiri (*Standalone Edge*)**: Tanpa konfigurasi server terpisah, Worker otomatis melayani `/api/comics`, `/api/blog`, `/api/system/capabilities`, `/api/leaderboard`, `/api/reader/*`, serta verifikasi **Firebase ID Token (RS256 via WebCrypto & Google JWKS)** pada `/api/auth/me`.
- **Mode Proxy Backend Penuh**: Setel secret/var `ORIGIN_API_BASE` (mis. URL Cloud Run Anda) agar seluruh rute `/api/*` diteruskan ke backend PostgreSQL penuh, sementara `/api/cdn/*` tetap di-cache melalui **Cloudflare `caches.default` API** (`s-maxage=86400`, `stale-while-revalidate=604800`).

```bash
npx wrangler secret put GEMINI_API_KEY
# Opsional: teruskan API ke server Cloud Run / Node penuh
npx wrangler secret put ORIGIN_API_BASE
npm run build
npx wrangler deploy
```

---

## 5. Heroku / Railway / Fly.io

Repositori menyertakan `Procfile` (`web: npx tsx server.ts`).

```bash
heroku create inkframe-flipbook
heroku config:set NODE_ENV=production DISABLE_HMR=true GEMINI_API_KEY=your_key
git push heroku main
```

Untuk platform container lainnya (**Render**, **Railway**, **Fly.io**, **DigitalOcean App Platform**), gunakan `Dockerfile` yang telah tersedia dengan `DISABLE_HMR=true`.
