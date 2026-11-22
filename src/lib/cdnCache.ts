import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';

export interface CachedCdnItem {
  key: string;
  buffer: Buffer;
  mimeType: string;
  etag: string;
  cachedAt: number;
  sizeBytes: number;
}

const CDN_CACHE_DIR = path.resolve(process.cwd(), '.inkframe-data', 'cdn-cache');
const MAX_MEM_ITEMS = 250;
const MAX_MEM_BYTES = 64 * 1024 * 1024;
const SOFT_TTL_MS = 24 * 60 * 60 * 1000;

const memCache = new Map<string, CachedCdnItem>();
let currentMemBytes = 0;
const inFlight = new Map<string, Promise<CachedCdnItem>>();

function hashKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

function evictIfNeeded(incomingSize: number): void {
  while (
    (memCache.size >= MAX_MEM_ITEMS || currentMemBytes + incomingSize > MAX_MEM_BYTES) &&
    memCache.size > 0
  ) {
    const oldestKey = memCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = memCache.get(oldestKey);
    memCache.delete(oldestKey);
    if (evicted) currentMemBytes = Math.max(0, currentMemBytes - evicted.sizeBytes);
  }
}

function putMemCache(item: CachedCdnItem): void {
  const existing = memCache.get(item.key);
  if (existing) {
    memCache.delete(item.key);
    currentMemBytes = Math.max(0, currentMemBytes - existing.sizeBytes);
  }
  if (item.sizeBytes <= 12 * 1024 * 1024) {
    evictIfNeeded(item.sizeBytes);
    memCache.set(item.key, item);
    currentMemBytes += item.sizeBytes;
  }
}

async function readDiskCache(key: string): Promise<CachedCdnItem | null> {
  const hashed = hashKey(key);
  const binPath = path.join(CDN_CACHE_DIR, `${hashed}.bin`);
  const metaPath = path.join(CDN_CACHE_DIR, `${hashed}.meta.json`);
  try {
    const [metaRaw, buffer] = await Promise.all([
      fs.readFile(metaPath, 'utf8'),
      fs.readFile(binPath),
    ]);
    const meta = JSON.parse(metaRaw) as { mimeType: string; etag: string; cachedAt: number };
    return {
      key,
      buffer,
      mimeType: meta.mimeType || 'application/octet-stream',
      etag: meta.etag || `"${hashed.slice(0, 16)}"`,
      cachedAt: meta.cachedAt || Date.now(),
      sizeBytes: buffer.length,
    };
  } catch {
    return null;
  }
}

export async function writeCdnCacheItem(
  key: string,
  buffer: Buffer,
  mimeType: string,
): Promise<CachedCdnItem> {
  const hashed = hashKey(key);
  const etag = `"${crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20)}"`;
  const item: CachedCdnItem = {
    key,
    buffer,
    mimeType: mimeType || 'application/octet-stream',
    etag,
    cachedAt: Date.now(),
    sizeBytes: buffer.length,
  };
  putMemCache(item);

  try {
    await fs.mkdir(CDN_CACHE_DIR, { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(CDN_CACHE_DIR, `${hashed}.bin`), buffer),
      fs.writeFile(
        path.join(CDN_CACHE_DIR, `${hashed}.meta.json`),
        JSON.stringify({ key, mimeType: item.mimeType, etag, cachedAt: item.cachedAt }),
        'utf8',
      ),
    ]);
  } catch {
    // Non-fatal in read-only edge runtimes; LRU memory cache still holds item
  }
  return item;
}

export async function getOrFetchCdnAsset(
  key: string,
  fetcher: () => Promise<{ buffer: Buffer; mimeType: string }>,
): Promise<{ item: CachedCdnItem; cacheStatus: 'HIT-MEM' | 'HIT-DISK' | 'STALE-QUOTA-SHIELD' | 'MISS' }> {
  const mem = memCache.get(key);
  if (mem) {
    // Refresh LRU order
    memCache.delete(key);
    memCache.set(key, mem);
    return { item: mem, cacheStatus: 'HIT-MEM' };
  }

  const disk = await readDiskCache(key);
  if (disk && Date.now() - disk.cachedAt < SOFT_TTL_MS) {
    putMemCache(disk);
    return { item: disk, cacheStatus: 'HIT-DISK' };
  }

  const existingFlight = inFlight.get(key);
  if (existingFlight) {
    const item = await existingFlight;
    return { item, cacheStatus: 'HIT-MEM' };
  }

  const flight = (async () => {
    const fetched = await fetcher();
    return writeCdnCacheItem(key, fetched.buffer, fetched.mimeType);
  })();
  inFlight.set(key, flight);

  try {
    const item = await flight;
    return { item, cacheStatus: 'MISS' };
  } catch (err) {
    // Anti-quota-limit shield: serve stale disk item if upstream Google Drive returns 403/429
    if (disk) {
      putMemCache(disk);
      return { item: disk, cacheStatus: 'STALE-QUOTA-SHIELD' };
    }
    throw err;
  } finally {
    inFlight.delete(key);
  }
}

export function applyCdnEdgeHeaders(
  res: Response,
  item: CachedCdnItem,
  cacheStatus: string,
): void {
  res.setHeader('Content-Type', item.mimeType);
  res.setHeader('ETag', item.etag);
  // Multi-platform Edge CDN headers (Cloud Run CDN, Cloudflare Workers, Vercel Edge, Netlify Edge)
  res.setHeader(
    'Cache-Control',
    'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
  );
  res.setHeader('CDN-Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  res.setHeader('X-InkFrame-Cache', cacheStatus);
  res.setHeader('Access-Control-Allow-Origin', '*');
}

export async function getCdnCacheStats(): Promise<{
  memoryItems: number;
  memoryBytes: number;
  diskFiles: number;
  diskBytes: number;
}> {
  let diskFiles = 0;
  let diskBytes = 0;
  try {
    const entries = await fs.readdir(CDN_CACHE_DIR);
    for (const f of entries) {
      if (f.endsWith('.bin')) {
        diskFiles++;
        const st = await fs.stat(path.join(CDN_CACHE_DIR, f));
        diskBytes += st.size;
      }
    }
  } catch {
    // Directory not created yet
  }
  return {
    memoryItems: memCache.size,
    memoryBytes: currentMemBytes,
    diskFiles,
    diskBytes,
  };
}

export async function purgeCdnCache(): Promise<{ clearedMemItems: number; clearedDiskFiles: number }> {
  const clearedMemItems = memCache.size;
  memCache.clear();
  currentMemBytes = 0;
  let clearedDiskFiles = 0;
  try {
    const entries = await fs.readdir(CDN_CACHE_DIR);
    await Promise.all(
      entries.map(async (f) => {
        if (f.endsWith('.bin') || f.endsWith('.meta.json')) {
          await fs.unlink(path.join(CDN_CACHE_DIR, f));
          if (f.endsWith('.bin')) clearedDiskFiles++;
        }
      }),
    );
  } catch {
    // ignore
  }
  return { clearedMemItems, clearedDiskFiles };
}
