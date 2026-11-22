import type {
  AppLang,
  AspectRatioOption,
  BookCustomization,
  ComicPageData,
  ComicPanel,
} from '../types/comic';
import { stripHtmlToPlainText } from './sanitizeHtml';

const imageCache = new Map<string, HTMLImageElement>();

function loadCachedImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const existing = imageCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4,
): string[] {
  const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      } else {
        current = test;
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(current);
    }
    if (lines.length >= maxLines) break;
  }
  return lines;
}

function drawProceduralComicScene(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  panel: ComicPanel,
) {
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  if (panel.sceneTheme === 'sky-dock' || panel.sceneTheme === 'glider') {
    grad.addColorStop(0, '#D8E3EC');
    grad.addColorStop(0.6, '#F4EAD5');
    grad.addColorStop(1, '#E8D5B5');
  } else if (panel.sceneTheme === 'archive') {
    grad.addColorStop(0, '#2C231D');
    grad.addColorStop(1, '#5A4331');
  } else {
    grad.addColorStop(0, '#2A303C');
    grad.addColorStop(0.65, '#6B5C4D');
    grad.addColorStop(1, '#D8C7AE');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Subtle architectural ink skyline & halftone sun/moon
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = panel.moodColor || '#D9482B';
  ctx.globalAlpha = 0.25;
  ctx.beginPath();
  ctx.arc(x + w * 0.74, y + h * 0.3, Math.min(w, h) * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Horizon structures in crisp ink
  ctx.fillStyle = '#191B20';
  const baseY = y + h * 0.78;
  const cols = 7;
  for (let i = 0; i < cols; i++) {
    const bw = w / cols;
    const bh = ((i * 37) % 45 + 22) * (h / 300);
    ctx.fillRect(x + i * bw + 4, baseY - bh, bw - 8, bh + h * 0.3);
  }

  // Crosshatch lines
  ctx.strokeStyle = 'rgba(20, 22, 25, 0.16)';
  ctx.lineWidth = 1;
  for (let gx = x; gx < x + w; gx += 14) {
    ctx.beginPath();
    ctx.moveTo(gx, y + h * 0.78);
    ctx.lineTo(gx - 20, y + h);
    ctx.stroke();
  }
  ctx.restore();
}

function getFontFamilies(fontTheme?: BookCustomization['fontTheme']) {
  if (fontTheme === 'modern-sans') {
    return {
      heading: '"Plus Jakarta Sans", sans-serif',
      body: '"Plus Jakarta Sans", sans-serif',
    };
  }
  if (fontTheme === 'playful-edu') {
    return {
      heading: '"Trebuchet MS", "Plus Jakarta Sans", sans-serif',
      body: '"Plus Jakarta Sans", sans-serif',
    };
  }
  return {
    heading: 'Fraunces, Georgia, serif',
    body: '"Plus Jakarta Sans", sans-serif',
  };
}

export async function renderComicPageToCanvas(
  canvas: HTMLCanvasElement,
  page: ComicPageData | null,
  bookTitle: string,
  lang: AppLang,
  side: 'left' | 'right',
  customization?: BookCustomization,
) {
  const W = 1024;
  const H = 1365;
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const paperColor = customization?.paperColor || '#FAF6EE';
  const textColor = customization?.textColor || '#141619';
  const accentColor = customization?.accentColor || '#D9482B';
  const fonts = getFontFamilies(customization?.fontTheme);

  // Archival paper base
  ctx.fillStyle = paperColor;
  ctx.fillRect(0, 0, W, H);

  // Subtle paper fiber dots
  ctx.fillStyle = 'rgba(20, 22, 25, 0.03)';
  for (let py = 24; py < H; py += 28) {
    for (let px = 24; px < W; px += 28) {
      ctx.fillRect(px, py, 2, 2);
    }
  }

  // Spine shadow gradient
  const spineGrad =
    side === 'left'
      ? ctx.createLinearGradient(W - 70, 0, W, 0)
      : ctx.createLinearGradient(0, 0, 70, 0);
  if (side === 'left') {
    spineGrad.addColorStop(0, 'rgba(20,22,25,0)');
    spineGrad.addColorStop(1, 'rgba(20,22,25,0.16)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(W - 70, 0, 70, H);
  } else {
    spineGrad.addColorStop(0, 'rgba(20,22,25,0.16)');
    spineGrad.addColorStop(1, 'rgba(20,22,25,0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(0, 0, 70, H);
  }

  if (!page) {
    // Endpaper / Preface decorative ink plate
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(56, 56, W - 112, H - 112);
    ctx.fillStyle = textColor;
    ctx.font = `600 42px ${fonts.heading}`;
    ctx.textAlign = 'center';
    ctx.fillText(bookTitle, W / 2, H / 2 - 20);
    ctx.font = `500 22px ${fonts.body}`;
    ctx.fillStyle = '#575B63';
    ctx.fillText(
      lang === 'en' ? 'Interactive 3D Comic Edition' : 'Edisi Komik Interaktif 3D',
      W / 2,
      H / 2 + 28,
    );
    ctx.textAlign = 'left';
    return;
  }

  // Page header bar
  ctx.fillStyle = '#575B63';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText(bookTitle.toUpperCase().slice(0, 38), 58, 66);

  ctx.textAlign = 'right';
  ctx.fillStyle = accentColor;
  ctx.fillText(`HAL. ${String(page.pageNumber).padStart(2, '0')}`, W - 58, 66);
  ctx.textAlign = 'left';

  ctx.fillStyle = textColor;
  ctx.font = `700 34px ${fonts.heading}`;
  ctx.fillText(page.chapterTitle.slice(0, 42), 58, 114);

  ctx.strokeStyle = 'rgba(20, 22, 25, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(58, 134);
  ctx.lineTo(W - 58, 134);
  ctx.stroke();

  const hasEduBlocks = Array.isArray(page.eduBlocks) && page.eduBlocks.length > 0;
  const hasFooter = page.choices.length > 0 || page.isEnding;
  const maxPanels = page.layoutType === 'grid-6' || page.layoutType === 'custom-dnd' ? 6 : 6;
  const panels = page.panels.slice(0, maxPanels);
  const areaX = 58;
  const areaY = 156;
  const areaW = W - 116;
  const bottomReserve = (hasFooter ? 175 : 34) + (hasEduBlocks ? 64 : 0);
  const areaH = H - areaY - bottomReserve;
  const gap = 20;

  const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
  if (page.layoutType === 'custom-dnd') {
    panels.forEach((p, idx) => {
      const px = typeof p.x === 'number' ? p.x : (idx % 2) * 51;
      const py = typeof p.y === 'number' ? p.y : Math.floor(idx / 2) * 34;
      const pw = typeof p.w === 'number' ? p.w : 48;
      const ph = typeof p.h === 'number' ? p.h : 31;
      rects.push({
        x: areaX + (Math.max(0, Math.min(92, px)) / 100) * areaW,
        y: areaY + (Math.max(0, Math.min(92, py)) / 100) * areaH,
        w: Math.max(120, (Math.max(14, Math.min(100, pw)) / 100) * areaW),
        h: Math.max(120, (Math.max(14, Math.min(100, ph)) / 100) * areaH),
      });
    });
  } else if (page.layoutType === 'grid-6' || panels.length > 4) {
    const cols = 2;
    const rows = 3;
    const cellW = (areaW - gap) / cols;
    const cellH = (areaH - gap * (rows - 1)) / rows;
    for (let i = 0; i < panels.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      rects.push({
        x: areaX + col * (cellW + gap),
        y: areaY + row * (cellH + gap),
        w: cellW,
        h: cellH,
      });
    }
  } else if (panels.length <= 1 || page.layoutType === 'single') {
    rects.push({ x: areaX, y: areaY, w: areaW, h: areaH });
  } else if (panels.length === 2 || page.layoutType === 'split-2') {
    const ph = (areaH - gap) / 2;
    rects.push({ x: areaX, y: areaY, w: areaW, h: ph });
    rects.push({ x: areaX, y: areaY + ph + gap, w: areaW, h: ph });
  } else if (panels.length === 3 || page.layoutType === 'grid-3') {
    const topH = areaH * 0.52;
    const botH = areaH - topH - gap;
    const halfW = (areaW - gap) / 2;
    rects.push({ x: areaX, y: areaY, w: areaW, h: topH });
    rects.push({ x: areaX, y: areaY + topH + gap, w: halfW, h: botH });
    rects.push({ x: areaX + halfW + gap, y: areaY + topH + gap, w: halfW, h: botH });
  } else {
    const halfW = (areaW - gap) / 2;
    const halfH = (areaH - gap) / 2;
    rects.push({ x: areaX, y: areaY, w: halfW, h: halfH });
    rects.push({ x: areaX + halfW + gap, y: areaY, w: halfW, h: halfH });
    rects.push({ x: areaX, y: areaY + halfH + gap, w: halfW, h: halfH });
    rects.push({ x: areaX + halfW + gap, y: areaY + halfH + gap, w: halfW, h: halfH });
  }

  for (let i = 0; i < panels.length; i++) {
    const panel = panels[i];
    const r = rects[i] || rects[rects.length - 1];
    if (!r) continue;

    // Panel artwork
    const img = panel.imageUrl ? await loadCachedImage(panel.imageUrl) : null;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    if (img) {
      const scale = Math.max(r.w / img.width, r.h / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, r.x + (r.w - dw) / 2, r.y + (r.h - dh) / 2, dw, dh);
    } else {
      drawProceduralComicScene(ctx, r.x, r.y, r.w, r.h, panel);
    }
    ctx.restore();

    // Crisp comic ink frame border
    ctx.strokeStyle = textColor;
    ctx.lineWidth = 4.5;
    ctx.strokeRect(r.x, r.y, r.w, r.h);

    const compactPanel = r.h < 320 || r.w < 430;
    const fontSz = compactPanel ? 18 : 22;
    const lineStep = compactPanel ? 24 : 30;

    // Caption bar at top
    const captionText = (lang === 'en' && panel.captionEn ? panel.captionEn : panel.caption) || '';
    if (captionText) {
      ctx.font = `600 ${fontSz}px ${fonts.body}`;
      const lines = wrapLines(ctx, captionText, r.w - 36, 2);
      const boxH = lines.length * lineStep + 16;
      ctx.fillStyle = '#FAF8F4';
      ctx.fillRect(r.x + 10, r.y + 10, r.w - 20, boxH);
      ctx.strokeStyle = textColor;
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x + 10, r.y + 10, r.w - 20, boxH);
      ctx.fillStyle = textColor;
      lines.forEach((line, li) => {
        ctx.fillText(line, r.x + 20, r.y + 34 + li * lineStep);
      });
    }

    // Speech bubble at bottom
    const dialogueText = (lang === 'en' && panel.dialogueEn ? panel.dialogueEn : panel.dialogue) || '';
    if (dialogueText) {
      const speakerPrefix = panel.speaker ? `${panel.speaker}: ` : '';
      ctx.font = `500 ${fontSz}px ${fonts.body}`;
      const dLines = wrapLines(ctx, `${speakerPrefix}"${dialogueText}"`, r.w - 48, compactPanel ? 2 : 3);
      const bH = dLines.length * lineStep + 22;
      const bY = r.y + r.h - bH - 12;
      const bX = r.x + 14;
      const bW = r.w - 28;

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(bX, bY, bW, bH, 12);
      ctx.fill();
      ctx.strokeStyle = textColor;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = textColor;
      dLines.forEach((line, li) => {
        ctx.fillText(line, bX + 14, bY + 28 + li * lineStep);
      });
    }
  }

  // Render manual WYSIWYG Text Boxes (overlay notes / math formulas / teacher annotations)
  const textBoxes = Array.isArray(page.textBoxes) ? page.textBoxes : [];
  for (const tb of textBoxes) {
    const plain = stripHtmlToPlainText(tb.htmlContent || '');
    if (!plain) continue;
    const tbX = areaX + (Math.max(0, Math.min(85, tb.x)) / 100) * areaW;
    const tbY = areaY + (Math.max(0, Math.min(88, tb.y)) / 100) * areaH;
    const tbW = Math.max(180, (Math.max(18, Math.min(100, tb.width)) / 100) * areaW);

    ctx.font = `600 20px ${fonts.body}`;
    const tbLines = wrapLines(ctx, plain, tbW - 28, 6);
    const tbH = Math.max(52, tbLines.length * 26 + 22);

    ctx.save();
    ctx.fillStyle = tb.bgColor || 'rgba(255, 250, 235, 0.94)';
    ctx.beginPath();
    ctx.roundRect(tbX, tbY, tbW, tbH, 10);
    ctx.fill();

    if (tb.borderStyle !== 'none') {
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2.5;
      if (tb.borderStyle === 'dashed') ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = tb.textColor || textColor;
    ctx.textAlign = tb.align || 'left';
    const textDrawX =
      tb.align === 'center' ? tbX + tbW / 2 : tb.align === 'right' ? tbX + tbW - 14 : tbX + 14;
    tbLines.forEach((line, idx) => {
      ctx.fillText(line, textDrawX, tbY + 30 + idx * 26);
    });
    ctx.textAlign = 'left';
    ctx.restore();
  }

  let cursorY = areaY + areaH + 16;

  // Interactive Edu / STEM / Coding SD badge indicator
  if (hasEduBlocks) {
    const labels = page.eduBlocks!.map((b) =>
      b.type === 'math' ? 'MATEMATIKA' : b.type === 'coding_sd' ? 'CODING SD' : 'KUIS STEM',
    );
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.roundRect(areaX, cursorY, areaW, 48, 10);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText(
      lang === 'en'
        ? `INTERACTIVE MODULE (${page.eduBlocks!.length}): ${labels.join(' · ')} — OPEN BELOW`
        : `TANTANGAN INTERAKTIF (${page.eduBlocks!.length}): ${labels.join(' · ')} — KLIK TOMBOL DI BAWAH`,
      areaX + 18,
      cursorY + 30,
    );
    cursorY += 58;
  }

  // Footer choices or ending box
  const footerY = cursorY;
  if (page.isEnding) {
    ctx.fillStyle = textColor;
    ctx.fillRect(areaX, footerY, areaW, 130);
    ctx.fillStyle = accentColor;
    ctx.fillRect(areaX, footerY, 10, 130);
    ctx.fillStyle = '#FAF8F4';
    ctx.font = `700 26px ${fonts.heading}`;
    ctx.fillText(
      page.endingLabel || (lang === 'en' ? 'Chapter Ending' : 'Akhir Bab'),
      areaX + 32,
      footerY + 54,
    );
    ctx.font = `400 20px ${fonts.body}`;
    ctx.fillStyle = '#D1D5DB';
    ctx.fillText(
      lang === 'en'
        ? 'Use "Write Story Fork" below to author your own continuation.'
        : 'Gunakan tombol "Tulis Alur Cerita" di bawah untuk melanjutkan kisah versimu.',
      areaX + 32,
      footerY + 96,
    );
  } else if (page.choices.length > 0) {
    ctx.fillStyle = '#F2EFE9';
    ctx.fillRect(areaX, footerY, areaW, 140);
    ctx.strokeStyle = textColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(areaX, footerY, areaW, 140);

    ctx.fillStyle = accentColor;
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText(
      lang === 'en' ? 'BRANCHING CHOICES (SELECT ON DOCK):' : 'PILIHAN CABANG (KLIK DI PANEL BAWAH):',
      areaX + 20,
      footerY + 34,
    );

    ctx.fillStyle = textColor;
    ctx.font = `600 22px ${fonts.body}`;
    page.choices.slice(0, 2).forEach((c, idx) => {
      const label = lang === 'en' && c.labelEn ? c.labelEn : c.label;
      ctx.fillText(`${idx + 1}. ${label}`, areaX + 24, footerY + 74 + idx * 38);
    });
  }
}

export function getAspectDimensions(ratio: AspectRatioOption): { w: number; h: number } {
  switch (ratio) {
    case '1:1':
      return { w: 600, h: 600 };
    case '2:3':
      return { w: 480, h: 720 };
    case '3:2':
      return { w: 720, h: 480 };
    case '3:4':
      return { w: 540, h: 720 };
    case '4:3':
      return { w: 720, h: 540 };
    case '9:16':
      return { w: 450, h: 800 };
    case '16:9':
      return { w: 800, h: 450 };
    case '21:9':
      return { w: 840, h: 360 };
  }
}

export function renderProceduralAspectArtDataUrl(
  prompt: string,
  ratio: AspectRatioOption,
  blueprint?: {
    paperTone?: string;
    inkTone?: string;
    accentTone?: string;
    horizonHeight?: number;
    atmosphericCaption?: string;
    elements?: string[];
  },
): string {
  const { w, h } = getAspectDimensions(ratio);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const paper = blueprint?.paperTone || '#F4EFE4';
  const ink = blueprint?.inkTone || '#141619';
  const accent = blueprint?.accentTone || '#D9482B';

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#E8DFCF');
  grad.addColorStop(0.55, paper);
  grad.addColorStop(1, '#D5C7B2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Sun / celestial orb
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.arc(w * 0.72, h * 0.28, Math.min(w, h) * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Architectural silhouettes seeded by prompt hash
  let seed = 0;
  for (let i = 0; i < prompt.length; i++) seed = (seed * 31 + prompt.charCodeAt(i)) % 9973;

  const horizonY = h * (blueprint?.horizonHeight ? Math.min(0.8, Math.max(0.45, blueprint.horizonHeight)) : 0.7);
  ctx.fillStyle = ink;
  const count = 9;
  for (let i = 0; i < count; i++) {
    const bw = w / count;
    const heightMod = (((seed + i * 73) % 60) + 25) / 100;
    const bh = h * 0.38 * heightMod;
    ctx.fillRect(i * bw + 4, horizonY - bh, bw - 8, bh + h * 0.4);
  }

  // Ink border
  ctx.strokeStyle = ink;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  // Subtle aspect caption badge inside art
  ctx.fillStyle = paper;
  ctx.fillRect(20, h - 54, Math.min(w - 40, 380), 34);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(20, h - 54, Math.min(w - 40, 380), 34);
  ctx.fillStyle = ink;
  ctx.font = '600 13px "JetBrains Mono", monospace';
  const label = (blueprint?.atmosphericCaption || prompt || 'InkFrame Panel').slice(0, 42);
  ctx.fillText(`${ratio} · ${label}`, 30, h - 32);

  return canvas.toDataURL('image/jpeg', 0.9);
}
