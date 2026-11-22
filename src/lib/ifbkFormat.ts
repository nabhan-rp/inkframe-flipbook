import JSZip from 'jszip';
import fs from 'node:fs';
import path from 'node:path';
import { sha256Buffer } from './cryptoVault.ts';
import type { ComicBookData, ComicPageData, UserStoryForkData } from '../types/comic.ts';

export const IFBK_MAGIC = 'inkframe.ifbk.v1';
export const IFBK_MIME = 'application/vnd.inkframe.flipbook+zip';

export interface IfbkManifest {
  format: typeof IFBK_MAGIC;
  version: 1;
  bundleType: 'single' | 'vault';
  exportedAt: string;
  sha256: string;
  comics: Array<{
    slug?: string;
    title: string;
    titleEn?: string;
    synopsis: string;
    synopsisEn?: string;
    genre: string;
    coverImageUrl: string;
    allowUserStoryFork: boolean;
    initialState: Record<string, number>;
    customization?: ComicBookData['customization'];
    pages: ComicPageData[];
    forks?: UserStoryForkData[];
  }>;
}

function isSafeImageRef(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/api/cdn/')) return true;
  if (trimmed.startsWith('data:image/png;base64,') || trimmed.startsWith('data:image/jpeg;base64,') || trimmed.startsWith('data:image/webp;base64,')) {
    return true;
  }
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function buildIfbkArchive(
  comicsList: ComicBookData[],
  bundleType: 'single' | 'vault' = comicsList.length > 1 ? 'vault' : 'single',
): Promise<{ buffer: Buffer; sha256: string; manifest: IfbkManifest }> {
  const zip = new JSZip();
  zip.file('IFBK_FORMAT', IFBK_MAGIC);

  const assetsFolder = zip.folder('assets');
  const embeddedMap = new Map<string, string>();
  let assetCounter = 0;

  const tryEmbedAsset = (rawUrl: string): string => {
    const clean = (rawUrl || '').trim();
    if (!clean) return '';
    if (embeddedMap.has(clean)) return clean;

    if (clean.startsWith('data:image/')) {
      const m = clean.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (m && assetsFolder) {
        const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
        const assetName = `asset_${++assetCounter}.${ext}`;
        assetsFolder.file(assetName, Buffer.from(m[2], 'base64'));
        embeddedMap.set(clean, `assets/${assetName}`);
      }
      return clean;
    }

    if (clean.startsWith('/src/assets/images/')) {
      const baseDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
      const fileName = path.basename(clean);
      const resolved = path.resolve(baseDir, fileName);
      if (resolved.startsWith(baseDir + path.sep) && fs.existsSync(resolved) && assetsFolder) {
        const buf = fs.readFileSync(resolved);
        assetsFolder.file(fileName, buf);
        embeddedMap.set(clean, `assets/${fileName}`);
      }
    }
    return clean;
  };

  const sanitizedComics = comicsList.map((c) => {
    tryEmbedAsset(c.coverImageUrl);
    const pages = (c.pages || []).map((p) => ({
      ...p,
      panels: (p.panels || []).map((pan) => ({
        ...pan,
        imageUrl: tryEmbedAsset(pan.imageUrl || ''),
      })),
    }));
    return {
      slug: c.slug,
      title: c.title,
      titleEn: c.titleEn || c.title,
      synopsis: c.synopsis,
      synopsisEn: c.synopsisEn || c.synopsis,
      genre: c.genre,
      coverImageUrl: c.coverImageUrl,
      allowUserStoryFork: c.allowUserStoryFork,
      initialState: c.initialState || {},
      customization: c.customization,
      pages,
      forks: c.forks || [],
    };
  });

  const payloadWithoutHash = JSON.stringify(sanitizedComics);
  const contentSha = sha256Buffer(Buffer.from(payloadWithoutHash, 'utf8'));

  const manifest: IfbkManifest = {
    format: IFBK_MAGIC,
    version: 1,
    bundleType,
    exportedAt: new Date().toISOString(),
    sha256: contentSha,
    comics: sanitizedComics,
  };

  zip.file('manifest.ifbk.json', JSON.stringify(manifest, null, 2));
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    buffer,
    sha256: sha256Buffer(buffer),
    manifest,
  };
}

export async function parseIfbkArchive(buffer: Buffer): Promise<IfbkManifest> {
  if (buffer.length > 25 * 1024 * 1024) {
    throw new Error('Ukuran file .ifbk melebihi batas 25 MB.');
  }

  const zip = await JSZip.loadAsync(buffer);
  const magicFile = zip.file('IFBK_FORMAT');
  const manifestFile = zip.file('manifest.ifbk.json');

  if (!magicFile || !manifestFile) {
    throw new Error('File bukan arsip .ifbk InkFrame yang valid (IFBK_FORMAT / manifest tidak ditemukan).');
  }

  const magicText = (await magicFile.async('string')).trim();
  if (magicText !== IFBK_MAGIC) {
    throw new Error(`Versi format .ifbk tidak dikenali: ${magicText}`);
  }

  const manifestRaw = await manifestFile.async('string');
  if (manifestRaw.length > 20 * 1024 * 1024) {
    throw new Error('Manifest .ifbk terlalu besar.');
  }

  const parsed = JSON.parse(manifestRaw) as IfbkManifest;
  if (parsed.format !== IFBK_MAGIC || !Array.isArray(parsed.comics) || parsed.comics.length === 0) {
    throw new Error('Struktur komik di dalam manifest .ifbk tidak valid atau kosong.');
  }

  // Restore embedded images safely if referenced asset exists inside ZIP
  const assetDataUriCache = new Map<string, string>();
  const restoreAssetIfNeeded = async (url?: string): Promise<string> => {
    const clean = (url || '').trim();
    if (!clean) return '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg';
    if (clean.startsWith('/src/assets/images/')) {
      const localCheck = path.resolve(process.cwd(), clean.slice(1));
      if (fs.existsSync(localCheck)) return clean;
      const zipAsset = zip.file(`assets/${path.basename(clean)}`);
      if (zipAsset) {
        const key = `assets/${path.basename(clean)}`;
        if (!assetDataUriCache.has(key)) {
          const b64 = await zipAsset.async('base64');
          const ext = path.extname(clean).toLowerCase() === '.png' ? 'png' : 'jpeg';
          assetDataUriCache.set(key, `data:image/${ext};base64,${b64}`);
        }
        return assetDataUriCache.get(key)!;
      }
    }
    return isSafeImageRef(clean)
      ? clean
      : '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg';
  };

  for (const comic of parsed.comics) {
    comic.title = String(comic.title || 'Komik Impor .ifbk').slice(0, 140);
    comic.synopsis = String(comic.synopsis || 'Diimpor dari paket flipbook .ifbk.').slice(0, 2000);
    comic.genre = String(comic.genre || 'Petualangan').slice(0, 48);
    comic.coverImageUrl = await restoreAssetIfNeeded(comic.coverImageUrl);
    comic.pages = Array.isArray(comic.pages) ? comic.pages : [];
    for (const page of comic.pages) {
      page.panels = Array.isArray(page.panels) ? page.panels : [];
      for (const panel of page.panels) {
        if (panel.imageUrl) {
          panel.imageUrl = await restoreAssetIfNeeded(panel.imageUrl);
        }
      }
    }
  }

  return parsed;
}
