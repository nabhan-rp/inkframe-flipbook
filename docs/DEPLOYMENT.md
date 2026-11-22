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

Berkas `wrangler.toml` dan `workers/index.ts` mengadaptasi handler Web Fetch API standar dengan dukungan:
- **Cloudflare `caches.default` API**: Mem-cache respons `GET /api/cdn/drive/*` dan `GET /api/cdn/media/*` langsung di PoP Cloudflare Edge terdekat dengan TTL CDN panjang (`s-maxage=86400`, `stale-while-revalidate=604800`).
- **Endpoint Gemma 3 & Proxy**: Menjalankan endpoint asisten di edge.

```bash
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put PRISMA_ACCELERATE_URL
npm run build
npx wrangler deploy
```

> **Catatan**: Karena Cloudflare Workers berjalan di V8 Isolate tanpa soket TCP langsung ke PostgreSQL, gunakan **Prisma Accelerate** (`PRISMA_ACCELERATE_URL`) atau HTTP SQL driver (seperti Neon Serverless Driver).

---

## 5. Heroku / Railway / Fly.io

Repositori menyertakan `Procfile` (`web: npx tsx server.ts`).

```bash
heroku create inkframe-flipbook
heroku config:set NODE_ENV=production DISABLE_HMR=true GEMINI_API_KEY=your_key
git push heroku main
```

Untuk platform container lainnya (**Render**, **Railway**, **Fly.io**, **DigitalOcean App Platform**), gunakan `Dockerfile` yang telah tersedia dengan `DISABLE_HMR=true`.
