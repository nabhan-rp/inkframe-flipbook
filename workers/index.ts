import { GoogleGenAI } from '@google/genai';

interface WorkerEnv {
  GEMINI_API_KEY?: string;
  PRISMA_ACCELERATE_URL?: string;
  ORIGIN_API_BASE?: string;
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx?: { waitUntil: (p: Promise<unknown>) => void }): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return Response.json({
        ok: true,
        runtime: 'cloudflare-workers',
        edgeDbMode: env.PRISMA_ACCELERATE_URL ? 'prisma-accelerate' : 'stateless-edge',
        cdnEdgeCache: true,
      });
    }

    // Cloudflare Edge Cache for /api/cdn/drive/:fileId and /api/cdn/media/:assetKey
    if (url.pathname.startsWith('/api/cdn/') && request.method === 'GET') {
      const cache = (caches as unknown as { default?: Cache }).default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      if (cache) {
        const hit = await cache.match(cacheKey);
        if (hit) {
          const cloned = new Response(hit.body, hit);
          cloned.headers.set('X-InkFrame-Edge-Worker', 'HIT-CF');
          return cloned;
        }
      }

      let upstreamRes: Response;
      if (url.pathname.startsWith('/api/cdn/drive/')) {
        const fileId = decodeURIComponent(url.pathname.replace('/api/cdn/drive/', ''));
        const driveUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
        upstreamRes = await fetch(driveUrl, { redirect: 'follow' });
      } else if (env.ORIGIN_API_BASE) {
        upstreamRes = await fetch(`${env.ORIGIN_API_BASE.replace(/\/$/, '')}${url.pathname}${url.search}`);
      } else {
        return Response.json({ error: 'ORIGIN_API_BASE belum diset di Worker untuk media non-Drive.' }, { status: 404 });
      }

      if (!upstreamRes.ok) {
        return Response.json({ error: 'Upstream CDN tidak tersedia.' }, { status: upstreamRes.status });
      }

      const headers = new Headers(upstreamRes.headers);
      headers.set('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
      headers.set('CDN-Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('X-InkFrame-Edge-Worker', 'MISS-CF');

      const cachedResponse = new Response(upstreamRes.body, {
        status: 200,
        headers,
      });

      if (cache && ctx) {
        ctx.waitUntil(cache.put(cacheKey, cachedResponse.clone()));
      }
      return cachedResponse;
    }

    if (url.pathname === '/api/ai/gemma-guide' && request.method === 'POST') {
      if (!env.GEMINI_API_KEY) {
        return Response.json({ error: 'GEMINI_API_KEY secret missing in Worker.' }, { status: 500 });
      }
      const body = (await request.json()) as { modelVariant?: string; message?: string };
      const model =
        body.modelVariant === 'gemma-3-27b-it' ? 'gemma-3-27b-it' : 'gemma-3-4b-it';
      const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
      const res = await ai.models.generateContent({
        model,
        contents: String(body.message || ''),
      });
      return Response.json({ reply: res.text || '', modelUsed: model });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('InkFrame Flipbook Edge Worker Ready', { status: 200 });
  },
};
