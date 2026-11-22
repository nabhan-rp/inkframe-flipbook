import { GoogleGenAI } from '@google/genai';

interface NetlifyEvent {
  httpMethod: string;
  path: string;
  headers: Record<string, string | undefined>;
  body: string | null;
}

export async function handler(event: NetlifyEvent) {
  const cleanPath = event.path.replace(/^\/\.netlify\/functions\/api/, '/api');

  if (cleanPath === '/api/health') {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true, runtime: 'netlify-functions' }),
    };
  }

  if (cleanPath === '/api/ai/gemma-guide' && event.httpMethod === 'POST') {
    const payload = event.body ? JSON.parse(event.body) : {};
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return {
        statusCode: 500,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'GEMINI_API_KEY not configured on Netlify.' }),
      };
    }
    const ai = new GoogleGenAI({ apiKey });
    const model =
      payload.modelVariant === 'gemma-3-27b-it' ? 'gemma-3-27b-it' : 'gemma-3-4b-it';
    const result = await ai.models.generateContent({
      model,
      contents: String(payload.message || ''),
    });
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reply: result.text || '', modelUsed: model }),
    };
  }

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ok: true,
      runtime: 'netlify-functions',
      path: cleanPath,
      note: 'Deploy full Node container (Cloud Run / Heroku) or attach external PostgreSQL/Prisma Accelerate pooler for full SQL routes.',
    }),
  };
}
