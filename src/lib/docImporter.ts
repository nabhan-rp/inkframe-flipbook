import JSZip from 'jszip';
import { extractText, getDocumentProxy } from 'unpdf';
import { summarizeDocumentToComicWithGemma } from './aiService.ts';
import type {
  AppLang,
  AspectRatioOption,
  ComicPageData,
  GemmaModelVariant,
  PageLayoutType,
} from '../types/comic.ts';

export interface ExtractedSection {
  heading: string;
  text: string;
}

export interface ImportedComicDraft {
  title: string;
  synopsis: string;
  genre: string;
  coverImageUrl?: string;
  sourceFormat: string;
  conversionMode: 'direct' | 'ai_summary';
  modelUsed?: GemmaModelVariant;
  pages: ComicPageData[];
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripHtmlToText(html: string): string {
  return decodeXmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|br)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseRtfToText(rtf: string): string {
  // Remove hidden metadata groups first
  let cleaned = rtf
    .replace(/\{\\fonttbl[\s\S]*?\}/g, '')
    .replace(/\{\\colortbl[\s\S]*?\}/g, '')
    .replace(/\{\\stylesheet[\s\S]*?\}/g, '')
    .replace(/\{\\info[\s\S]*?\}/g, '')
    .replace(/\{\\\*\\[\s\S]*?\}/g, '');

  // Decode \'hh hex chars and \uN unicode chars
  cleaned = cleaned
    .replace(/\\u(-?\d+)\??/g, (_m, code) => {
      const n = Number(code);
      return String.fromCharCode(n < 0 ? n + 65536 : n);
    })
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\par\b|\\line\b/g, '\n')
    .replace(/\\tab\b/g, ' ')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '');

  return cleaned.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function extractLegacyBinaryText(buffer: Buffer): string {
  // Extracts readable UTF-16LE and Latin/ASCII runs from legacy .doc/.ppt OLE2 containers safely
  const asciiMatches = buffer
    .toString('latin1')
    .match(/[A-Za-z0-9][A-Za-z0-9 ,.;:!?'"()\-/\n]{12,}/g) || [];
  const utf16 = buffer.toString('utf16le').match(/[A-Za-z0-9][A-Za-z0-9 ,.;:!?'"()\-/\n]{12,}/g) || [];
  const combined = [...utf16, ...asciiMatches]
    .filter((s) => !/Microsoft|Word\.Document|PowerPoint|Root Entry|Normal\.dotm|Times New Roman|Calibri/i.test(s))
    .slice(0, 120);
  return combined.join('\n\n').trim();
}

function chunkTextIntoSections(rawText: string, baseTitle: string, maxCharsPerSection = 700): ExtractedSection[] {
  const clean = rawText.replace(/\r/g, '').trim();
  if (!clean) {
    return [{ heading: baseTitle, text: baseTitle }];
  }

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const sections: ExtractedSection[] = [];
  let currentText = '';
  let currentHeading = '';

  for (const para of paragraphs) {
    const looksLikeHeading =
      para.length < 75 &&
      !para.endsWith('.') &&
      (/^#+\s+/.test(para) || /^(bab|chapter|bagian|slide|part)\s+\d+/i.test(para));

    if (looksLikeHeading && currentText.length > 80) {
      sections.push({
        heading: currentHeading || `${baseTitle} · Bagian ${sections.length + 1}`,
        text: currentText.trim(),
      });
      currentHeading = para.replace(/^#+\s+/, '');
      currentText = '';
      continue;
    }

    if ((currentText + '\n\n' + para).length > maxCharsPerSection && currentText.length > 0) {
      sections.push({
        heading: currentHeading || `${baseTitle} · Bagian ${sections.length + 1}`,
        text: currentText.trim(),
      });
      currentHeading = '';
      currentText = para;
    } else {
      currentText = currentText ? `${currentText}\n\n${para}` : para;
    }
  }

  if (currentText.trim()) {
    sections.push({
      heading: currentHeading || `${baseTitle} · Bagian ${sections.length + 1}`,
      text: currentText.trim(),
    });
  }

  return sections.slice(0, 24);
}

export async function extractDocumentSections(
  fileName: string,
  buffer: Buffer,
): Promise<{ format: string; title: string; sections: ExtractedSection[]; coverDataUrl?: string }> {
  if (buffer.length > 20 * 1024 * 1024) {
    throw new Error(`File "${fileName}" melebihi batas ukuran 20 MB.`);
  }

  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const baseTitle = fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Dokumen Komik';

  if (ext === 'pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    const pageTexts = Array.isArray(text) ? text : [String(text || '')];
    const sections = pageTexts
      .map((pg, idx) => ({
        heading: `${baseTitle} · Hal. ${idx + 1}`,
        text: String(pg || '').trim(),
      }))
      .filter((s) => s.text.length > 0)
      .slice(0, 24);
    return {
      format: 'PDF',
      title: baseTitle,
      sections: sections.length > 0 ? sections : [{ heading: baseTitle, text: baseTitle }],
    };
  }

  if (ext === 'epub') {
    const zip = await JSZip.loadAsync(buffer);
    const entries = Object.keys(zip.files);
    if (entries.length > 500) {
      throw new Error('Arsip EPUB melebihi batas jumlah entri aman.');
    }

    let docTitle = baseTitle;
    let coverDataUrl: string | undefined;
    const containerXml = await zip.file('META-INF/container.xml')?.async('string');
    const opfPathMatch = containerXml?.match(/full-path="([^"]+)"/i);
    const opfPath = opfPathMatch?.[1] || entries.find((e) => e.endsWith('.opf')) || '';
    const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const opfXml = opfPath ? await zip.file(opfPath)?.async('string') : undefined;

    const spineFiles: string[] = [];
    if (opfXml) {
      const titleMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
      if (titleMatch?.[1]) docTitle = decodeXmlEntities(titleMatch[1].trim());

      const manifestMap = new Map<string, { href: string; mediaType: string }>();
      const itemRegex = /<item\b([^>]+)\/?>/gi;
      let m: RegExpExecArray | null;
      while ((m = itemRegex.exec(opfXml)) !== null) {
        const attrs = m[1];
        const id = attrs.match(/id="([^"]+)"/i)?.[1];
        const href = attrs.match(/href="([^"]+)"/i)?.[1];
        const mediaType = attrs.match(/media-type="([^"]+)"/i)?.[1] || '';
        if (id && href) manifestMap.set(id, { href: decodeURIComponent(href), mediaType });
        if (!coverDataUrl && /cover/i.test(id || '') && mediaType.startsWith('image/')) {
          const imgFile = zip.file(opfDir + decodeURIComponent(href || ''));
          if (imgFile) {
            const b64 = await imgFile.async('base64');
            if (b64.length < 2_500_000) {
              coverDataUrl = `data:${mediaType};base64,${b64}`;
            }
          }
        }
      }

      const itemrefRegex = /<itemref\b[^>]*idref="([^"]+)"/gi;
      let refMatch: RegExpExecArray | null;
      while ((refMatch = itemrefRegex.exec(opfXml)) !== null) {
        const item = manifestMap.get(refMatch[1]);
        if (item && /html|xhtml/i.test(item.mediaType)) {
          spineFiles.push(opfDir + item.href);
        }
      }
    }

    const htmlPaths =
      spineFiles.length > 0
        ? spineFiles
        : entries.filter((e) => /\.(xhtml|html|htm)$/i.test(e)).sort();

    const sections: ExtractedSection[] = [];
    for (const p of htmlPaths.slice(0, 24)) {
      const rawHtml = await zip.file(p)?.async('string');
      if (!rawHtml) continue;
      const headingMatch = rawHtml.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
      const heading = headingMatch?.[1]
        ? stripHtmlToText(headingMatch[1]).slice(0, 80)
        : `Bab ${sections.length + 1}`;
      const text = stripHtmlToText(rawHtml);
      if (text.length > 20) {
        sections.push({ heading, text: text.slice(0, 1600) });
      }
    }

    return {
      format: 'EPUB',
      title: docTitle,
      coverDataUrl,
      sections: sections.length > 0 ? sections : [{ heading: docTitle, text: docTitle }],
    };
  }

  if (ext === 'docx') {
    const zip = await JSZip.loadAsync(buffer);
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (!docXml) {
      throw new Error('Berkas DOCX tidak berisi word/document.xml.');
    }
    const paragraphs = docXml
      .split(/<\/w:p>/i)
      .map((chunk) =>
        decodeXmlEntities(
          (chunk.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi) || [])
            .map((t) => t.replace(/<[^>]+>/g, ''))
            .join(''),
        ).trim(),
      )
      .filter(Boolean);

    return {
      format: 'DOCX',
      title: baseTitle,
      sections: chunkTextIntoSections(paragraphs.join('\n\n'), baseTitle),
    };
  }

  if (ext === 'pptx') {
    const zip = await JSZip.loadAsync(buffer);
    const slidePaths = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });

    const sections: ExtractedSection[] = [];
    for (const sp of slidePaths.slice(0, 24)) {
      const xml = await zip.file(sp)?.async('string');
      if (!xml) continue;
      const texts = (xml.match(/<a:t>([\s\S]*?)<\/a:t>/gi) || [])
        .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, '')).trim())
        .filter(Boolean);
      if (texts.length > 0) {
        sections.push({
          heading: texts[0].slice(0, 75),
          text: texts.join('\n'),
        });
      }
    }
    return {
      format: 'PPTX',
      title: baseTitle,
      sections: sections.length > 0 ? sections : [{ heading: baseTitle, text: baseTitle }],
    };
  }

  if (ext === 'rtf') {
    const text = parseRtfToText(buffer.toString('utf8'));
    return {
      format: 'RTF',
      title: baseTitle,
      sections: chunkTextIntoSections(text, baseTitle),
    };
  }

  if (ext === 'doc' || ext === 'ppt') {
    const text = extractLegacyBinaryText(buffer);
    if (!text) {
      throw new Error(`Dokumen biner .${ext} tidak mengandung teks terbaca atau terenkripsi.`);
    }
    return {
      format: ext.toUpperCase(),
      title: baseTitle,
      sections: chunkTextIntoSections(text, baseTitle),
    };
  }

  if (ext === 'html' || ext === 'htm') {
    const text = stripHtmlToText(buffer.toString('utf8'));
    return {
      format: 'HTML',
      title: baseTitle,
      sections: chunkTextIntoSections(text, baseTitle),
    };
  }

  // Fallback for .txt, .md, .csv, .json prose
  const plainText = buffer.toString('utf8');
  return {
    format: ext ? ext.toUpperCase() : 'TEXT',
    title: baseTitle,
    sections: chunkTextIntoSections(plainText, baseTitle),
  };
}

export async function convertDocumentFilesToComic(input: {
  files: Array<{ fileName: string; buffer: Buffer }>;
  conversionMode: 'direct' | 'ai_summary';
  modelVariant?: GemmaModelVariant;
  lang: AppLang;
  aspectRatio: AspectRatioOption;
  layoutType: PageLayoutType;
}): Promise<ImportedComicDraft> {
  const allSections: ExtractedSection[] = [];
  const formats: string[] = [];
  let chosenTitle = '';
  let coverDataUrl: string | undefined;

  for (const f of input.files) {
    const extracted = await extractDocumentSections(f.fileName, f.buffer);
    if (!chosenTitle) chosenTitle = extracted.title;
    if (!coverDataUrl && extracted.coverDataUrl) coverDataUrl = extracted.coverDataUrl;
    formats.push(extracted.format);
    allSections.push(...extracted.sections);
  }

  const combinedTitle =
    input.files.length > 1
      ? `${chosenTitle} (+${input.files.length - 1} Dokumen)`
      : chosenTitle || 'Komik Dokumen Impor';

  if (input.conversionMode === 'ai_summary') {
    const aiResult = await summarizeDocumentToComicWithGemma({
      title: combinedTitle,
      sections: allSections,
      modelVariant: input.modelVariant,
      lang: input.lang,
      aspectRatio: input.aspectRatio,
      layoutType: input.layoutType,
    });
    return {
      title: aiResult.title,
      synopsis: aiResult.synopsis,
      genre: aiResult.genre,
      coverImageUrl: coverDataUrl || '/src/assets/images/panel_secret_archive_1795317507268.jpg',
      sourceFormat: Array.from(new Set(formats)).join(' + '),
      conversionMode: 'ai_summary',
      modelUsed: aiResult.modelUsed,
      pages: aiResult.pages,
    };
  }

  // Direct non-AI page-by-page conversion
  const presetArt = [
    '/src/assets/images/panel_secret_archive_1795317507268.jpg',
    '/src/assets/images/panel_clocktower_alley_1795317506634.jpg',
    '/src/assets/images/panel_orbital_dock_1795317507221.jpg',
    '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg',
  ];

  const usableSections = allSections.slice(0, 20);
  const total = usableSections.length;

  const pages: ComicPageData[] = usableSections.map((sec, idx) => {
    const pageNum = idx + 1;
    const isLast = idx === total - 1;
    const sentences = sec.text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const mid = Math.ceil(sentences.length / 2);
    const firstHalf = sentences.slice(0, Math.max(1, mid)).join(' ').slice(0, 240);
    const secondHalf = sentences.slice(Math.max(1, mid)).join(' ').slice(0, 220);

    const panels =
      secondHalf.length > 20
        ? [
            {
              id: `dir-${Date.now()}-${pageNum}-1`,
              caption: firstHalf,
              speaker: sec.heading.slice(0, 42),
              dialogue: sentences[0]?.slice(0, 140) || firstHalf.slice(0, 120),
              aspectRatio: input.aspectRatio,
              sceneTheme: 'archive' as const,
              imageUrl: presetArt[idx % presetArt.length],
            },
            {
              id: `dir-${Date.now()}-${pageNum}-2`,
              caption: secondHalf,
              speaker: input.lang === 'en' ? 'Excerpt' : 'Kutipan Naskah',
              dialogue: sentences[mid]?.slice(0, 140) || secondHalf.slice(0, 120),
              aspectRatio: input.aspectRatio,
              sceneTheme: 'clocktower' as const,
              imageUrl: presetArt[(idx + 1) % presetArt.length],
            },
          ]
        : [
            {
              id: `dir-${Date.now()}-${pageNum}-1`,
              caption: sec.text.slice(0, 260),
              speaker: sec.heading.slice(0, 42),
              dialogue: sentences[0]?.slice(0, 160) || sec.text.slice(0, 140),
              aspectRatio: input.aspectRatio,
              sceneTheme: 'archive' as const,
              imageUrl: presetArt[idx % presetArt.length],
            },
          ];

    return {
      pageNumber: pageNum,
      chapterTitle: sec.heading || `Halaman ${pageNum}`,
      layoutType: panels.length >= 2 ? input.layoutType : 'single',
      panels,
      choices: isLast
        ? []
        : [
            {
              id: `dir-c-${Date.now()}-${pageNum}`,
              label: input.lang === 'en' ? `Turn to Page ${pageNum + 1}` : `Lanjut ke Halaman ${pageNum + 1}`,
              targetPageNumber: pageNum + 1,
              effectVar: 'halaman_terbaca',
              effectDelta: 1,
            },
          ],
      isEnding: isLast,
      endingLabel: isLast
        ? input.lang === 'en'
          ? 'End of Imported Document'
          : 'Akhir Naskah Impor'
        : '',
    };
  });

  return {
    title: combinedTitle,
    synopsis: allSections[0]?.text.slice(0, 240) || combinedTitle,
    genre: 'Pustaka Digital',
    coverImageUrl: coverDataUrl || '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg',
    sourceFormat: Array.from(new Set(formats)).join(' + '),
    conversionMode: 'direct',
    pages,
  };
}
