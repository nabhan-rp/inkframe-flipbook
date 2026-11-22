import { handleEdgeApiRequest, type EdgeRuntimeEnv } from '../src/lib/edgeRuntimeApi';

interface WorkerEnv extends EdgeRuntimeEnv {
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: { waitUntil: (p: Promise<unknown>) => void },
  ): Promise<Response> {
    const url = new URL(request.url);

    // 1. Cloudflare Edge Cache + KV Metadata for Google Drive CDN Proxy
    if (url.pathname.startsWith('/api/cdn/drive/') && request.method === 'GET') {
      const fileId = decodeURIComponent(url.pathname.replace('/api/cdn/drive/', ''));
      const kvDriveKey = `cdn:drive:${fileId}`;
      const cache = (caches as unknown as { default?: Cache }).default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      if (cache) {
        const hit = await cache.match(cacheKey);
        if (hit) {
          const cloned = new Response(hit.body, hit);
          cloned.headers.set('X-InkFrame-Edge-Worker', 'HIT-CF');
          cloned.headers.set('X-InkFrame-KV', env.INKFRAME_KV ? 'BOUND' : 'NONE');
          return cloned;
        }
      }

      if (env.INKFRAME_KV) {
        try {
          const kvMetaRaw = await env.INKFRAME_KV.get(kvDriveKey);
          if (kvMetaRaw) {
            const kvMeta = JSON.parse(kvMetaRaw) as { contentType?: string; cachedAt?: string };
            if (kvMeta.cachedAt) {
              // Fast metadata hint confirmed; still fetch stream if Cache API missed POP
            }
          }
        } catch {
          // Ignore malformed KV metadata and proceed to upstream fetch
        }
      }

      const driveUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
      const upstreamRes = await fetch(driveUrl, { redirect: 'follow' });

      if (!upstreamRes.ok) {
        return Response.json(
          { error: 'Upstream Google Drive CDN tidak tersedia.' },
          { status: upstreamRes.status },
        );
      }

      const headers = new Headers(upstreamRes.headers);
      headers.set('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
      headers.set('CDN-Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('X-InkFrame-Edge-Worker', 'MISS-CF');
      headers.set('X-InkFrame-KV', env.INKFRAME_KV ? 'BOUND' : 'NONE');

      const cachedResponse = new Response(upstreamRes.body, {
        status: 200,
        headers,
      });

      if (cache && ctx) {
        ctx.waitUntil(cache.put(cacheKey, cachedResponse.clone()));
      }
      if (env.INKFRAME_KV && ctx) {
        ctx.waitUntil(
          env.INKFRAME_KV
            .put(
              kvDriveKey,
              JSON.stringify({
                fileId,
                contentType: upstreamRes.headers.get('content-type') || 'application/octet-stream',
                cachedAt: new Date().toISOString(),
              }),
              { expirationTtl: 3600 },
            )
            .catch(() => undefined),
        );
      }
      return cachedResponse;
    }

    // 2. Unified /api/* handler (100% Cloudflare D1+R2, Standalone Edge, or Origin Proxy)
    if (url.pathname.startsWith('/api/')) {
      const apiRes = await handleEdgeApiRequest(request, env, 'cloudflare-workers');
      if (apiRes) return apiRes;
    }

    // 3. Static SPA assets
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('InkFrame Flipbook Edge Worker Ready', { status: 200 });
  },
};
