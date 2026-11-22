import { GoogleGenAI, Type } from '@google/genai';
import type {
  AppLang,
  AspectRatioOption,
  ComicPageData,
  GemmaModelVariant,
  PageLayoutType,
} from '../types/comic.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada server (Settings > Secrets).');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export interface GemmaGuideInput {
  modelVariant: GemmaModelVariant;
  lang: AppLang;
  comicTitle: string;
  chapterTitle: string;
  pageNumber: number;
  pageSummary: string;
  choicesText: string;
  variables: Record<string, number>;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  message: string;
}

export async function askGemmaGameGuide(input: GemmaGuideInput): Promise<{
  reply: string;
  modelUsed: GemmaModelVariant;
}> {
  const ai = getAiClient();
  const allowedModel: GemmaModelVariant =
    input.modelVariant === 'gemma-3-27b-it' ? 'gemma-3-27b-it' : 'gemma-3-4b-it';

  const systemGuide =
    input.lang === 'en'
      ? `You are the InkFrame Flipbook Game Guide powered by ${allowedModel}. Be concise, spoiler-safe, and practical. Help the player understand choices, variables, or brainstorm custom story forks for the active comic "${input.comicTitle}" (Page ${input.pageNumber}: ${input.chapterTitle}). Active variables: ${JSON.stringify(input.variables)}. Available choices: ${input.choicesText || 'Ending / Story Fork'}.`
      : `Anda adalah Asisten Pemandu Game InkFrame Flipbook yang berjalan di model ${allowedModel}. Jawab singkat, ramah, bebas spoiler berat, dan membantu pemain memahami pilihan cabang, efek variabel cerita, atau memberi ide penulisan alur cerita sendiri pada komik "${input.comicTitle}" (Halaman ${input.pageNumber}: ${input.chapterTitle}). Variabel aktif: ${JSON.stringify(input.variables)}. Pilihan tersedia: ${input.choicesText || 'Akhir Cerita / Input Alur'}.`;

  const conversationLines = input.history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'Player' : 'Guide'}: ${m.text}`)
    .join('\n');

  const combinedPrompt = [
    `[INSTRUKSI PEMANDU]\n${systemGuide}`,
    `[RINGKASAN HALAMAN AKTIF]\n${input.pageSummary}`,
    conversationLines ? `[RIWAYAT PERCAKAPAN]\n${conversationLines}` : '',
    `[PERTANYAAN PEMAIN]\n${input.message}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: allowedModel,
    contents: combinedPrompt,
  });

  const replyText = (response.text ?? '').trim();
  if (!replyText) {
    throw new Error('Model Gemma tidak mengembalikan jawaban.');
  }

  return {
    reply: replyText,
    modelUsed: allowedModel,
  };
}

export async function draftComicBranchWithFlashLite(input: {
  prompt: string;
  comicTitle: string;
  lang: AppLang;
  aspectRatio?: AspectRatioOption;
}) {
  const ai = getAiClient();
  const targetLang = input.lang === 'en' ? 'English' : 'Bahasa Indonesia';

  const response = await ai.models.generateContent({
    model: 'gemini-3.1-flash-lite',
    contents: `Create a dramatic interactive comic flipbook scene continuation for "${input.comicTitle}" based on this idea: "${input.prompt}". Output strictly in ${targetLang}. Include 2 vivid comic panels with captions, speaker names, short punchy comic dialogue, a sceneTheme from [clocktower, archive, alley, sky-dock, glider], and 2 follow-up story choices.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          branchTitle: { type: Type.STRING },
          panels: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                caption: { type: Type.STRING },
                speaker: { type: Type.STRING },
                dialogue: { type: Type.STRING },
                sceneTheme: { type: Type.STRING },
                moodColor: { type: Type.STRING },
              },
              required: ['caption', 'speaker', 'dialogue', 'sceneTheme'],
            },
          },
          choices: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                effectVar: { type: Type.STRING },
                effectDelta: { type: Type.INTEGER },
              },
              required: ['label'],
            },
          },
        },
        required: ['branchTitle', 'panels', 'choices'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw) as {
    branchTitle: string;
    panels: Array<{
      caption: string;
      speaker: string;
      dialogue: string;
      sceneTheme: string;
      moodColor?: string;
    }>;
    choices: Array<{
      label: string;
      effectVar?: string;
      effectDelta?: number;
    }>;
  };
}

export async function composePanelVisualBlueprint(input: {
  prompt: string;
  aspectRatio: AspectRatioOption;
  lang: AppLang;
}) {
  const ai = getAiClient();

  const response = await ai.models.generateContent({
    model: 'gemini-3.1-flash-lite',
    contents: `Convert this comic panel art prompt into a structured Ink-and-Paper graphic novel composition blueprint for aspect ratio ${input.aspectRatio}: "${input.prompt}". Pick palette colors (ink, paper, accent), silhouette elements (skyline, clocktower, airship, figure, lamp, archive), and atmospheric caption in ${input.lang === 'en' ? 'English' : 'Bahasa Indonesia'}.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          motif: { type: Type.STRING },
          paperTone: { type: Type.STRING },
          inkTone: { type: Type.STRING },
          accentTone: { type: Type.STRING },
          horizonHeight: { type: Type.NUMBER },
          atmosphericCaption: { type: Type.STRING },
          elements: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['motif', 'paperTone', 'inkTone', 'accentTone', 'atmosphericCaption', 'elements'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw);
}

export async function summarizeDocumentToComicWithGemma(input: {
  title: string;
  sections: Array<{ heading: string; text: string }>;
  modelVariant?: GemmaModelVariant;
  lang: AppLang;
  aspectRatio: AspectRatioOption;
  layoutType: PageLayoutType;
}): Promise<{
  title: string;
  synopsis: string;
  genre: string;
  pages: ComicPageData[];
  modelUsed: GemmaModelVariant;
}> {
  const ai = getAiClient();
  const modelUsed: GemmaModelVariant =
    input.modelVariant === 'gemma-3-27b-it' ? 'gemma-3-27b-it' : 'gemma-3-4b-it';
  const targetLang = input.lang === 'en' ? 'English' : 'Bahasa Indonesia';

  const condensedSource = input.sections
    .slice(0, 14)
    .map((s, idx) => `[Section ${idx + 1}: ${s.heading}]\n${s.text.slice(0, 1200)}`)
    .join('\n\n')
    .slice(0, 14000);

  const prompt = `You are a graphic novel adapter running on ${modelUsed}.
Summarize and adapt the following imported document "${input.title}" into an interactive 3D comic flipbook script in ${targetLang}.
Create 3 to 6 sequential comic pages. Each page should have 2 comic panels (caption + speaker + concise comic dialogue + sceneTheme from [clocktower, archive, alley, sky-dock, glider, custom]) and interactive branching choices linking between pages (the final page must have isEnding: true and empty choices).
Return ONLY valid JSON matching this exact structure (no extra markdown outside JSON):
{
  "title": "string",
  "synopsis": "string (2 sentences)",
  "genre": "string (1-2 words)",
  "pages": [
    {
      "pageNumber": 1,
      "chapterTitle": "string",
      "isEnding": false,
      "endingLabel": "",
      "panels": [
        { "caption": "string", "speaker": "string", "dialogue": "string", "sceneTheme": "archive" }
      ],
      "choices": [
        { "label": "string", "targetPageNumber": 2, "effectVar": "pemahaman", "effectDelta": 1 }
      ]
    }
  ]
}

SOURCE DOCUMENT:
${condensedSource}`;

  const response = await ai.models.generateContent({
    model: modelUsed,
    contents: prompt,
  });

  const rawText = (response.text ?? '').trim();
  const parsed = JSON.parse(extractJsonObject(rawText)) as {
    title?: string;
    synopsis?: string;
    genre?: string;
    pages?: Array<{
      pageNumber?: number;
      chapterTitle?: string;
      isEnding?: boolean;
      endingLabel?: string;
      panels?: Array<{
        caption?: string;
        speaker?: string;
        dialogue?: string;
        sceneTheme?: string;
      }>;
      choices?: Array<{
        label?: string;
        targetPageNumber?: number;
        effectVar?: string;
        effectDelta?: number;
      }>;
    }>;
  };

  const presetImages = [
    '/src/assets/images/panel_secret_archive_1795317507268.jpg',
    '/src/assets/images/panel_clocktower_alley_1795317506634.jpg',
    '/src/assets/images/panel_orbital_dock_1795317507221.jpg',
    '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg',
  ];

  const rawPages = Array.isArray(parsed.pages) && parsed.pages.length > 0 ? parsed.pages : [];
  const totalPages = Math.max(1, rawPages.length);

  const normalizedPages: ComicPageData[] = rawPages.map((pg, idx) => {
    const pageNum = idx + 1;
    const isLast = idx === rawPages.length - 1 || Boolean(pg.isEnding);
    const panels = (Array.isArray(pg.panels) && pg.panels.length > 0
      ? pg.panels
      : [{ caption: input.sections[idx]?.text?.slice(0, 180) || input.title, speaker: 'Narator', dialogue: '...' }]
    ).map((pan, pIdx) => ({
      id: `imp-ai-${Date.now()}-${pageNum}-${pIdx}`,
      caption: String(pan.caption || '').slice(0, 280),
      speaker: String(pan.speaker || 'Narator').slice(0, 60),
      dialogue: String(pan.dialogue || '').slice(0, 240),
      aspectRatio: input.aspectRatio,
      sceneTheme: (
        ['clocktower', 'archive', 'alley', 'sky-dock', 'glider', 'custom'].includes(String(pan.sceneTheme))
          ? pan.sceneTheme
          : 'archive'
      ) as ComicPageData['panels'][number]['sceneTheme'],
      imageUrl: presetImages[(idx + pIdx) % presetImages.length],
    }));

    const choices = isLast
      ? []
      : (Array.isArray(pg.choices) && pg.choices.length > 0
          ? pg.choices
          : [
              {
                label: input.lang === 'en' ? `Continue to Page ${pageNum + 1}` : `Lanjut ke Halaman ${pageNum + 1}`,
                targetPageNumber: Math.min(totalPages, pageNum + 1),
                effectVar: 'pemahaman',
                effectDelta: 1,
              },
            ]
        ).map((ch, cIdx) => ({
          id: `imp-c-${Date.now()}-${pageNum}-${cIdx}`,
          label: String(ch.label || `Halaman ${Math.min(totalPages, pageNum + 1)}`),
          targetPageNumber: Math.max(1, Math.min(totalPages, Number(ch.targetPageNumber) || pageNum + 1)),
          effectVar: ch.effectVar || 'pemahaman',
          effectDelta: typeof ch.effectDelta === 'number' ? ch.effectDelta : 1,
        }));

    return {
      pageNumber: pageNum,
      chapterTitle: String(pg.chapterTitle || `Bab ${pageNum}`),
      layoutType: panels.length >= 2 ? input.layoutType : 'single',
      panels,
      choices,
      isEnding: isLast,
      endingLabel: isLast
        ? String(pg.endingLabel || (input.lang === 'en' ? 'Document Adaptation Complete' : 'Adaptasi Dokumen Selesai'))
        : '',
    };
  });

  return {
    title: String(parsed.title || input.title),
    synopsis: String(parsed.synopsis || input.sections[0]?.text.slice(0, 220) || input.title),
    genre: String(parsed.genre || 'Adaptasi Pustaka'),
    pages: normalizedPages,
    modelUsed,
  };
}

export async function researchTopicWithSearchGrounding(input: {
  query: string;
  lang: AppLang;
}): Promise<{
  summary: string;
  sources: Array<{ title: string; uri: string }>;
}> {
  const ai = getAiClient();
  const prompt =
    input.lang === 'en'
      ? `Provide a clear, accurate, concise educational brief or article research note in English for this topic: "${input.query}". Include verifiable facts suitable for educators, students, or comic authors.`
      : `Susun ringkasan riset edukatif yang akurat, ringkas, dan mudah dipahami dalam Bahasa Indonesia untuk topik: "${input.query}". Cocok untuk materi APE guru, siswa SD/SMP, atau penulisan artikel & komik.`;

  const response = await ai.models.generateContent({
    model: 'gemini-3.1-flash-lite',
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const groundingMetadata = (
    response as unknown as {
      candidates?: Array<{
        groundingMetadata?: {
          groundingChunks?: Array<{ web?: { title?: string; uri?: string } }>;
        };
      }>;
    }
  ).candidates?.[0]?.groundingMetadata;

  const sources = (groundingMetadata?.groundingChunks || [])
    .map((chunk) => ({
      title: chunk.web?.title || 'Sumber Web',
      uri: chunk.web?.uri || '',
    }))
    .filter((s) => Boolean(s.uri))
    .slice(0, 6);

  return {
    summary: (response.text ?? '').trim() || 'Tidak ada hasil riset yang dikembalikan.',
    sources,
  };
}
