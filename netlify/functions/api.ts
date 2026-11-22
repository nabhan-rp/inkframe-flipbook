import { handleEdgeApiRequest } from '../../src/lib/edgeRuntimeApi';

interface NetlifyEvent {
  httpMethod: string;
  path: string;
  rawUrl?: string;
  headers: Record<string, string | undefined>;
  body: string | null;
}

export async function handler(event: NetlifyEvent) {
  const cleanPath = event.path.replace(/^\/\.netlify\/functions\/api/, '/api');
  const origin = event.headers.host
    ? `https://${event.headers.host}`
    : 'https://inkframe.netlify.app';
  const reqUrl = event.rawUrl || `${origin}${cleanPath}`;
  const reqHeaders = new Headers();
  for (const [k, v] of Object.entries(event.headers || {})) {
    if (v !== undefined) reqHeaders.set(k, v);
  }

  const req = new Request(reqUrl, {
    method: event.httpMethod || 'GET',
    headers: reqHeaders,
    body:
      event.httpMethod !== 'GET' && event.httpMethod !== 'HEAD' && event.body
        ? event.body
        : undefined,
  });

  const res = await handleEdgeApiRequest(req, {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    PRISMA_ACCELERATE_URL: process.env.PRISMA_ACCELERATE_URL,
    ORIGIN_API_BASE: process.env.ORIGIN_API_BASE,
    OWNER_ADMIN_EMAIL: process.env.OWNER_ADMIN_EMAIL,
  }, 'netlify-functions');

  if (!res) {
    return {
      statusCode: 404,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Not found' }),
    };
  }

  const headersObj: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    headersObj[k] = v;
  });

  return {
    statusCode: res.status,
    headers: headersObj,
    body: await res.text(),
  };
}
