import { GoogleGenAI } from '@google/genai';
import JSZip from 'jszip';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  d1CreateComic,
  d1GetAdminOverview,
  d1GetCapabilities,
  d1GetComicDetail,
  d1GetOrCreateStats,
  d1GetRuntimeOverrides,
  d1ListBackupsOverview,
  d1ListCdnAssets,
  d1ListComics,
  d1ListLeaderboard,
  d1RecordAuditLog,
  d1SetCapabilities,
  d1SetRuntimeOverrides,
  d1UpdateComic,
  d1UpsertUser,
  ensureD1Seeded,
  type D1DatabaseLike,
  type R2BucketLike,
} from './d1EdgeStore';
import {
  normalizeDbDriver,
  normalizeRuntimeMode,
  normalizeStorageDriver,
  resolveRuntimeConfig,
} from './runtimeConfig';
import { sanitizeSafeHtml, stripHtmlToPlainText } from './sanitizeHtml';
import {
  DEFAULT_BOOK_CUSTOMIZATION,
  DEFAULT_SEED_BLOG_POSTS,
  DEFAULT_SEED_COMICS,
  DEFAULT_SEED_PROVIDERS,
} from './seedData';
import type {
  AuditLogEntry,
  BackupProviderType,
  BackupScopeMode,
  BackupSnapshotEntry,
  BackupTargetConfig,
  BlogCommentEntry,
  BlogCreatePolicy,
  BlogPostEntry,
  BookPublishPolicy,
  BookRatingEntry,
  CdnAssetEntry,
  ComicBookData,
  CommentPolicy,
  DbProviderProfile,
  DbUserProfile,
  DeveloperAccessRequest,
  LeaderboardEntry,
  RatingReplyEntry,
  SystemCapabilities,
  UserGamificationStats,
  UserRole,
  UserStoryForkData,
} from '../types/comic';

export interface KVNamespaceLike {
  get: (key: string, options?: { type?: 'text' | 'json' | 'arrayBuffer' | 'stream' }) => Promise<string | null>;
  put: (key: string, value: string, options?: { expirationTtl?: number; metadata?: Record<string, unknown> }) => Promise<void>;
  delete: (key: string) => Promise<void>;
  list?: (options?: { prefix?: string; limit?: number; cursor?: string }) => Promise<{
    keys: Array<{ name: string }>;
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface EdgeRuntimeEnv {
  GEMINI_API_KEY?: string;
  PRISMA_ACCELERATE_URL?: string;
  ORIGIN_API_BASE?: string;
  OWNER_ADMIN_EMAIL?: string;
  RUNTIME_MODE?: string;
  DB_DRIVER?: string;
  STORAGE_DRIVER?: string;
  DB?: D1DatabaseLike;
  MEDIA_BUCKET?: R2BucketLike;
  INKFRAME_KV?: KVNamespaceLike;
}

const DEFAULT_OWNER_EMAIL = 'rohmanrudiyanto.1974@gmail.com';
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface JwkEntry extends JsonWebKey {
  kid?: string;
}

let cachedJwks: { keys: JwkEntry[]; fetchedAt: number } | null = null;

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function decodeBase64UrlJson<T>(input: string): T {
  const bytes = base64UrlToUint8Array(input);
  const str = new TextDecoder().decode(bytes);
  return JSON.parse(str) as T;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.replace(/^data:[^;]+;base64,/, '').trim();
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function sha256HexEdge(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function kvGetJson<T>(kv: KVNamespaceLike | undefined, key: string): Promise<T | null> {
  if (!kv) return null;
  try {
    const raw = await kv.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function kvPutJson(
  kv: KVNamespaceLike | undefined,
  key: string,
  value: unknown,
  expirationTtl?: number,
): Promise<void> {
  if (!kv) return;
  try {
    await kv.put(key, JSON.stringify(value), expirationTtl ? { expirationTtl } : undefined);
  } catch {
    // Graceful no-op if KV write quota or local preview limit is hit
  }
}

async function kvDeleteKeys(kv: KVNamespaceLike | undefined, keys: string[]): Promise<number> {
  if (!kv || keys.length === 0) return 0;
  let cleared = 0;
  await Promise.all(
    keys.map(async (key) => {
      try {
        await kv.delete(key);
        cleared += 1;
      } catch {
        // Ignore single-key delete errors
      }
    }),
  );
  return cleared;
}

async function kvDeleteByPrefix(kv: KVNamespaceLike | undefined, prefix: string): Promise<number> {
  if (!kv || !kv.list) return 0;
  let cleared = 0;
  try {
    const listed = await kv.list({ prefix, limit: 100 });
    if (listed.keys.length > 0) {
      cleared += await kvDeleteKeys(
        kv,
        listed.keys.map((k) => k.name),
      );
    }
  } catch {
    // Ignore list failures in constrained mock bindings
  }
  return cleared;
}

async function getFirebaseJwks(forceRefresh = false, kv?: KVNamespaceLike): Promise<JwkEntry[]> {
  if (!forceRefresh && cachedJwks && Date.now() - cachedJwks.fetchedAt < 3600_000) {
    return cachedJwks.keys;
  }
  if (!forceRefresh && kv) {
    const kvCached = await kvGetJson<{ keys?: JwkEntry[]; fetchedAt?: number }>(kv, 'auth:firebase:jwks');
    if (kvCached && Array.isArray(kvCached.keys) && kvCached.keys.length > 0) {
      cachedJwks = { keys: kvCached.keys, fetchedAt: kvCached.fetchedAt || Date.now() };
      return kvCached.keys;
    }
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error('Gagal mengambil kunci publik Firebase JWKS.');
  }
  const data = (await res.json()) as { keys?: JwkEntry[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  const fetchedAt = Date.now();
  cachedJwks = { keys, fetchedAt };
  await kvPutJson(kv, 'auth:firebase:jwks', { keys, fetchedAt }, 3600);
  return keys;
}

export async function verifyFirebaseIdTokenEdge(
  token: string,
  kv?: KVNamespaceLike,
): Promise<{ uid: string; email: string; displayName: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Format Firebase ID Token tidak valid.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    name?: string;
  }>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritma token tidak didukung.');
  }

  const projectId = firebaseConfig.projectId;
  if (payload.aud !== projectId) {
    throw new Error(`Token proyek tidak cocok (diharapkan ${projectId}).`);
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Penerbit token Firebase tidak sah.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Sesi login telah kedaluwarsa. Silakan masuk kembali.');
  }
  if (!payload.sub) {
    throw new Error('Subjek pengguna tidak ditemukan dalam token.');
  }

  let keys = await getFirebaseJwks(false, kv);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getFirebaseJwks(true, kv);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Kunci verifikasi Firebase tidak ditemukan.');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signatureBytes = base64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signatureBytes as unknown as BufferSource,
    signingInput as unknown as BufferSource,
  );
  if (!valid) {
    throw new Error('Tanda tangan token Firebase tidak valid.');
  }

  const email = payload.email || `${payload.sub}@inkframe.local`;
  const displayName =
    (typeof payload.name === 'string' && payload.name.trim()) ||
    email.split('@')[0] ||
    'Pembaca';

  return { uid: payload.sub, email, displayName };
}

interface EdgeStore {
  users: Map<string, DbUserProfile>;
  comics: ComicBookData[];
  forks: Map<number, UserStoryForkData[]>;
  blogPosts: BlogPostEntry[];
  blogComments: Map<number, BlogCommentEntry[]>;
  ratings: Map<number, BookRatingEntry[]>;
  bookmarks: Map<string, number[]>;
  solvedBlocks: Map<string, string[]>;
  sessions: Map<string, { currentPageNumber: number; variables: Record<string, number>; history: number[] }>;
  gamification: Map<string, UserGamificationStats>;
  devRequests: DeveloperAccessRequest[];
  providers: DbProviderProfile[];
  logs: AuditLogEntry[];
  cdnAssets: CdnAssetEntry[];
  mediaBytes: Map<string, { bytes: Uint8Array; mimeType: string }>;
  backupTargets: BackupTargetConfig[];
  backupSnapshots: BackupSnapshotEntry[];
  capabilities: SystemCapabilities;
  runtimeOverrides: Record<string, string>;
}

let edgeStore: EdgeStore | null = null;

function getEdgeStore(): EdgeStore {
  if (edgeStore) return edgeStore;
  const now = new Date().toISOString();

  const comics: ComicBookData[] = DEFAULT_SEED_COMICS.map((seed, idx) => ({
    id: idx + 1,
    slug: seed.slug,
    title: seed.title,
    titleEn: seed.titleEn,
    synopsis: seed.synopsis,
    synopsisEn: seed.synopsisEn,
    genre: seed.genre,
    coverImageUrl: seed.coverImageUrl,
    authorUid: seed.authorUid,
    authorName: seed.authorName,
    status: seed.status,
    allowUserStoryFork: seed.allowUserStoryFork,
    initialState: seed.initialState,
    customization: seed.customization || DEFAULT_BOOK_CUSTOMIZATION,
    pageCount: seed.pages.length,
    forkCount: 0,
    avgRating: 5,
    ratingCount: 1,
    createdAt: now,
    updatedAt: now,
    pages: seed.pages,
    forks: [],
  }));

  const blogPosts: BlogPostEntry[] = DEFAULT_SEED_BLOG_POSTS.map((p, idx) => ({
    id: idx + 1,
    slug: p.slug,
    title: p.title,
    category: p.category,
    coverImageUrl: p.coverImageUrl,
    excerpt: p.excerpt,
    contentHtml: p.contentHtml,
    authorUid: p.authorUid,
    authorName: p.authorName,
    authorRole: p.authorRole,
    status: 'published',
    viewsCount: 120 + idx * 45,
    commentCount: 0,
    createdAt: now,
    updatedAt: now,
  }));

  const ratings = new Map<number, BookRatingEntry[]>();
  comics.forEach((c, idx) => {
    ratings.set(c.id, [
      {
        id: idx + 1,
        comicId: c.id,
        userUid: 'studio-inkframe',
        userName: 'Kurator InkFrame',
        userRole: 'admin',
        rating: 5,
        reviewText: 'Edisi interaktif 3D siap dimainkan dan dieksplorasi!',
        status: 'approved',
        createdAt: now,
        updatedAt: now,
        replies: [],
      },
    ]);
  });

  const providers: DbProviderProfile[] = DEFAULT_SEED_PROVIDERS.map((p, idx) => ({
    id: idx + 1,
    name: p.name,
    providerType: p.providerType,
    connectionMode: p.connectionMode,
    hostMasked: p.hostMasked,
    envVarRef: p.envVarRef,
    isActive: p.providerType === 'sqlite_local',
    lastHealthStatus: p.providerType === 'sqlite_local' ? 'healthy' : 'configured',
    lastLatencyMs: p.providerType === 'sqlite_local' ? 1 : 0,
    configMeta: p.configMeta,
  }));

  edgeStore = {
    users: new Map(),
    comics,
    forks: new Map(),
    blogPosts,
    blogComments: new Map(),
    ratings,
    bookmarks: new Map(),
    solvedBlocks: new Map(),
    sessions: new Map(),
    gamification: new Map(),
    devRequests: [],
    providers,
    logs: [],
    cdnAssets: [],
    mediaBytes: new Map(),
    backupTargets: [
      {
        id: 1,
        ownerUid: '__global__',
        scope: 'global',
        provider: 'local',
        name: 'Edge Vault Default',
        configPublic: { localSubdir: 'edge_vault' },
        hasCredentials: true,
        credentialsHashPreview: 'edge-native',
        isDefault: true,
        lastStatus: 'healthy',
        createdAt: now,
      },
    ],
    backupSnapshots: [],
    capabilities: {
      aiMasterEnabled: true,
      aiDocSummaryEnabled: true,
      effectiveDocAiEnabled: true,
      bookPublishPolicy: 'moderation_first',
      blogCreatePolicy: 'admin_dev',
      commentPolicy: 'open_logged_in',
    },
    runtimeOverrides: {},
  };
  return edgeStore;
}

function getOrCreateEdgeUser(
  store: EdgeStore,
  authInfo: { uid: string; email: string; displayName: string },
  env: EdgeRuntimeEnv,
): DbUserProfile {
  const existing = store.users.get(authInfo.uid);
  const ownerEmail = (env.OWNER_ADMIN_EMAIL || DEFAULT_OWNER_EMAIL).toLowerCase();
  const isOwner = authInfo.email.toLowerCase() === ownerEmail;
  if (existing) {
    existing.email = authInfo.email;
    existing.displayName = authInfo.displayName;
    if (isOwner) existing.role = 'admin';
    return existing;
  }
  const created: DbUserProfile = {
    id: store.users.size + 1,
    uid: authInfo.uid,
    email: authInfo.email,
    displayName: authInfo.displayName,
    role: isOwner ? 'admin' : 'user',
    preferredLang: 'id',
    backupPreferenceMode: 'default_global',
    createdAt: new Date().toISOString(),
  };
  store.users.set(authInfo.uid, created);
  return created;
}

function getOrCreateStats(store: EdgeStore, user: DbUserProfile): UserGamificationStats {
  const existing = store.gamification.get(user.uid);
  if (existing) return existing;
  const todayStr = new Date().toISOString().slice(0, 10);
  const stats: UserGamificationStats = {
    userUid: user.uid,
    displayName: user.displayName,
    xp: 20,
    level: 1,
    pagesRead: 0,
    quizzesSolved: 0,
    forksCreated: 0,
    booksCompleted: 0,
    streakDays: 1,
    badges: ['Pembaca Perdana'],
    weeklyActivity: [{ date: todayStr, label: todayStr.slice(5), pagesRead: 0, xpEarned: 20 }],
    updatedAt: new Date().toISOString(),
  };
  store.gamification.set(user.uid, stats);
  return stats;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function handleEdgeApiRequest(
  request: Request,
  env: EdgeRuntimeEnv,
  runtimeName: 'cloudflare-workers' | 'netlify-functions',
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/\.netlify\/functions\/api/, '/api');

  if (!path.startsWith('/api/')) {
    return null;
  }

  const runtimeModeEnv = normalizeRuntimeMode(env.RUNTIME_MODE);
  const dbDriverEnv = normalizeDbDriver(env.DB_DRIVER);
  const storageDriverEnv = normalizeStorageDriver(env.STORAGE_DRIVER);

  // Proxy mode: forward all API routes (except /api/health) when ORIGIN_API_BASE is enabled
  if (
    env.ORIGIN_API_BASE &&
    path !== '/api/health' &&
    (runtimeModeEnv === 'proxy' || runtimeModeEnv === 'auto')
  ) {
    const targetUrl = `${env.ORIGIN_API_BASE.replace(/\/$/, '')}${path}${url.search}`;
    const proxyHeaders = new Headers(request.headers);
    proxyHeaders.delete('host');
    const init: RequestInit = {
      method: request.method,
      headers: proxyHeaders,
      redirect: 'follow',
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = await request.arrayBuffer();
    }
    return fetch(targetUrl, init);
  }

  const useD1 = Boolean(env.DB) && dbDriverEnv !== 'local';
  const d1 = useD1 ? env.DB! : null;
  if (d1) {
    await ensureD1Seeded(d1);
  }
  const store = getEdgeStore();

  const kv = env.INKFRAME_KV;
  let runtimeOverrides = await kvGetJson<Record<string, string>>(kv, 'cfg:runtime_overrides');
  if (!runtimeOverrides) {
    runtimeOverrides = d1 ? await d1GetRuntimeOverrides(d1) : store.runtimeOverrides;
    if (kv) {
      await kvPutJson(kv, 'cfg:runtime_overrides', runtimeOverrides, 300);
    }
  }
  const runtimeSnapshot = resolveRuntimeConfig({
    platform: runtimeName,
    envMap: {
      RUNTIME_MODE: env.RUNTIME_MODE,
      DB_DRIVER: env.DB_DRIVER,
      STORAGE_DRIVER: env.STORAGE_DRIVER,
      ORIGIN_API_BASE: env.ORIGIN_API_BASE,
      OWNER_ADMIN_EMAIL: env.OWNER_ADMIN_EMAIL,
    },
    adminOverrides: {
      runtimeMode: runtimeOverrides.runtimeMode as never,
      dbDriver: runtimeOverrides.dbDriver as never,
      storageDriver: runtimeOverrides.storageDriver as never,
    },
    d1Bound: Boolean(env.DB),
    r2Bound: Boolean(env.MEDIA_BUCKET),
    kvBound: Boolean(kv),
    usingLocalFallback: !d1,
  });

  if (path === '/api/health') {
    return jsonResponse({
      ok: true,
      runtime: runtimeName,
      edgeDbMode: d1 ? 'cloudflare-d1' : env.PRISMA_ACCELERATE_URL ? 'prisma-accelerate' : 'edge-seed-store',
      storageDriver: runtimeSnapshot.activeStorageDriver,
      cdnEdgeCache: true,
      kvEdgeCache: Boolean(kv),
      kvBound: Boolean(kv),
      runtimeConfig: runtimeSnapshot,
    });
  }

  if (path === '/api/system/capabilities' && request.method === 'GET') {
    const kvCaps = await kvGetJson<SystemCapabilities>(kv, 'cfg:capabilities');
    if (kvCaps) {
      return jsonResponse({ capabilities: kvCaps });
    }
    const caps = d1 ? await d1GetCapabilities(d1) : store.capabilities;
    await kvPutJson(kv, 'cfg:capabilities', caps, 300);
    return jsonResponse({ capabilities: caps });
  }

  // Public CDN Media Fetch (Cloudflare KV Metadata + R2 -> Edge Memory)
  if (path.startsWith('/api/cdn/media/') && request.method === 'GET') {
    const assetKey = decodeURIComponent(path.replace('/api/cdn/media/', '')).trim();
    if (!assetKey) return jsonResponse({ error: 'Asset key kosong.' }, 400);

    const cdnMeta = await kvGetJson<{ remoteKey?: string; mimeType?: string }>(kv, `cdn:meta:${assetKey}`);

    if (env.MEDIA_BUCKET) {
      const r2Key = cdnMeta?.remoteKey || `cdn_media/${assetKey}`;
      const obj = await env.MEDIA_BUCKET.get(r2Key);
      if (obj && (obj.body || obj.arrayBuffer)) {
        const payload = obj.body ?? (await obj.arrayBuffer());
        const contentType = obj.httpMetadata?.contentType || cdnMeta?.mimeType || 'application/octet-stream';
        if (!cdnMeta && kv) {
          await kvPutJson(kv, `cdn:meta:${assetKey}`, { remoteKey: r2Key, mimeType: contentType }, 1800);
        }
        return new Response(payload, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
            'CDN-Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
            'Access-Control-Allow-Origin': '*',
            'X-InkFrame-Storage': 'cloudflare-r2',
            'X-InkFrame-KV-Meta': cdnMeta ? 'HIT' : kv ? 'MISS-WARMED' : 'NONE',
          },
        });
      }
    }

    const memMedia = store.mediaBytes.get(assetKey);
    if (memMedia) {
      return new Response(memMedia.bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': memMedia.mimeType,
          'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
          'Access-Control-Allow-Origin': '*',
          'X-InkFrame-Storage': 'edge-memory',
        },
      });
    }

    return jsonResponse({ error: 'Media CDN tidak ditemukan di Edge/R2.' }, 404);
  }

  // Resolve Firebase Token Auth
  let user: DbUserProfile | null = null;
  let authError: string | undefined;
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const verified = await verifyFirebaseIdTokenEdge(token, kv);
        user = d1
          ? await d1UpsertUser(d1, verified, env.OWNER_ADMIN_EMAIL)
          : getOrCreateEdgeUser(store, verified, env);
      } catch (err: unknown) {
        authError = err instanceof Error ? err.message : 'Sesi login tidak valid.';
      }
    }
  }

  if (path === '/api/auth/me') {
    if (!user) return jsonResponse({ error: authError || 'Autentikasi diperlukan.' }, 401);
    return jsonResponse({ user });
  }

  if (path === '/api/auth/preferences' && request.method === 'PATCH') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const body = (await request.json().catch(() => ({}))) as { preferredLang?: string };
    const nextLang = body.preferredLang === 'en' ? 'en' : 'id';
    user.preferredLang = nextLang;
    if (d1) {
      await d1.prepare('UPDATE users SET preferred_lang = ? WHERE uid = ?').bind(nextLang, user.uid).run();
    }
    return jsonResponse({ user });
  }

  if (path === '/api/auth/backup-preference' && request.method === 'PATCH') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const body = (await request.json().catch(() => ({}))) as { backupPreferenceMode?: string };
    const mode = body.backupPreferenceMode === 'custom_dev' ? 'custom_dev' : 'default_global';
    user.backupPreferenceMode = mode;
    if (d1) {
      await d1
        .prepare('UPDATE users SET backup_preference_mode = ? WHERE uid = ?')
        .bind(mode, user.uid)
        .run();
    }
    return jsonResponse({ user });
  }

  // --- COMICS CATALOG & STUDIO CRUD ---
  if (path === '/api/comics' && request.method === 'GET') {
    const isPrivileged = user?.role === 'admin' || user?.role === 'developer';
    if (!isPrivileged && kv) {
      const cachedCatalog = await kvGetJson<{ comics?: ComicBookData[] }>(kv, 'cache:comics:public');
      if (cachedCatalog && Array.isArray(cachedCatalog.comics)) {
        return jsonResponse({ comics: cachedCatalog.comics });
      }
    }
    if (d1) {
      const items = await d1ListComics(
        d1,
        isPrivileged,
        user?.uid,
        user?.role,
      );
      if (!isPrivileged) {
        await kvPutJson(kv, 'cache:comics:public', { comics: items }, 120);
      }
      return jsonResponse({ comics: items });
    }
    const items = store.comics
      .filter((c) => {
        if (user?.role === 'admin') return true;
        if (user?.role === 'developer') return c.status === 'published' || c.authorUid === user.uid;
        return c.status === 'published';
      })
      .map((c) => {
        const cRatings = store.ratings.get(c.id) || [];
        const avg =
          cRatings.length > 0
            ? cRatings.reduce((acc, r) => acc + r.rating, 0) / cRatings.length
            : 5;
        return {
          ...c,
          forkCount: (store.forks.get(c.id) || []).length,
          avgRating: Number(avg.toFixed(1)),
          ratingCount: cRatings.length,
        };
      });
    if (!isPrivileged) {
      await kvPutJson(kv, 'cache:comics:public', { comics: items }, 120);
    }
    return jsonResponse({ comics: items });
  }

  if (path === '/api/comics' && request.method === 'POST') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Hanya Developer atau Admin yang dapat membuat buku.' }, 403);
    }
    const caps = d1 ? await d1GetCapabilities(d1) : store.capabilities;
    if (user.role !== 'admin' && caps.bookPublishPolicy === 'admin_only') {
      return jsonResponse({ error: 'Kebijakan Admin: hanya Admin yang dapat membuat buku.' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as Partial<ComicBookData>;
    const title = String(body.title || '').trim();
    if (!title) return jsonResponse({ error: 'Judul buku wajib diisi.' }, 400);

    const status: ComicBookData['status'] =
      user.role === 'admin'
        ? (body.status as ComicBookData['status']) || 'published'
        : caps.bookPublishPolicy === 'direct_publish'
          ? 'published'
          : 'pending_review';
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'komik'}-${Date.now().toString(36)}`;

    if (d1) {
      const created = await d1CreateComic(d1, {
        slug,
        title,
        titleEn: String(body.titleEn || title),
        synopsis: String(body.synopsis || ''),
        synopsisEn: String(body.synopsisEn || body.synopsis || ''),
        genre: String(body.genre || 'Misteri'),
        coverImageUrl: String(body.coverImageUrl || ''),
        authorUid: user.uid,
        authorName: user.displayName,
        status,
        allowUserStoryFork: body.allowUserStoryFork !== false,
        initialState: body.initialState || { skor: 0 },
        customization: body.customization || DEFAULT_BOOK_CUSTOMIZATION,
        pages: Array.isArray(body.pages) ? body.pages : [],
      });
      await d1RecordAuditLog(d1, {
        actorUid: user.uid,
        actorEmail: user.email,
        action: 'COMIC_CREATED',
        targetType: 'comic',
        targetId: String(created.id),
        detail: `${created.title} (${created.status})`,
      });
      await kvDeleteKeys(kv, ['cache:comics:public']);
      return jsonResponse({ comic: created }, 201);
    }

    const nextId = Math.max(0, ...store.comics.map((c) => c.id)) + 1;
    const now = new Date().toISOString();
    const created: ComicBookData = {
      id: nextId,
      slug,
      title,
      titleEn: String(body.titleEn || title),
      synopsis: String(body.synopsis || ''),
      synopsisEn: String(body.synopsisEn || body.synopsis || ''),
      genre: String(body.genre || 'Misteri'),
      coverImageUrl: String(body.coverImageUrl || ''),
      authorUid: user.uid,
      authorName: user.displayName,
      status,
      allowUserStoryFork: body.allowUserStoryFork !== false,
      initialState: body.initialState || { skor: 0 },
      customization: body.customization || DEFAULT_BOOK_CUSTOMIZATION,
      pages: Array.isArray(body.pages) ? body.pages : [],
      pageCount: Array.isArray(body.pages) ? body.pages.length : 0,
      forkCount: 0,
      avgRating: 5,
      ratingCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    store.comics.unshift(created);
    await kvDeleteKeys(kv, ['cache:comics:public']);
    return jsonResponse({ comic: created }, 201);
  }

  const comicExportMatch = path.match(/^\/api\/comics\/(\d+)\/export-ifbk$/);
  if (comicExportMatch && request.method === 'GET') {
    const comicId = Number(comicExportMatch[1]);
    const comic = d1
      ? await d1GetComicDetail(d1, String(comicId))
      : store.comics.find((c) => c.id === comicId) || null;
    if (!comic) return jsonResponse({ error: 'Komik tidak ditemukan.' }, 404);

    const zip = new JSZip();
    const payload = {
      format: 'inkframe.ifbk.v1',
      version: 1,
      bundleType: 'single',
      exportedAt: new Date().toISOString(),
      comics: [comic],
    };
    zip.file('IFBK_FORMAT', 'inkframe.ifbk.v1');
    zip.file('manifest.json', JSON.stringify(payload, null, 2));
    const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    return new Response(zipBytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.inkframe.flipbook+zip',
        'Content-Disposition': `attachment; filename="${comic.slug}.ifbk"`,
      },
    });
  }

  if (path === '/api/comics/import-ifbk' && request.method === 'POST') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Hanya Developer/Admin yang dapat mengimpor .ifbk.' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as { base64?: string; status?: ComicBookData['status'] };
    if (!body.base64) return jsonResponse({ error: 'Berkas .ifbk kosong.' }, 400);

    const bytes = base64ToUint8Array(body.base64);
    const zip = await JSZip.loadAsync(bytes);
    const manifestFile = zip.file('manifest.json');
    if (!manifestFile) return jsonResponse({ error: 'manifest.json tidak ditemukan dalam .ifbk.' }, 400);
    const manifest = parseJsonSafe<{ comics?: ComicBookData[] }>(await manifestFile.async('string'), {});
    const items = Array.isArray(manifest.comics) ? manifest.comics : [];
    const targetStatus: ComicBookData['status'] =
      user.role === 'admin' ? body.status || 'published' : 'pending_review';

    let importedCount = 0;
    for (const item of items) {
      const slug = `${(item.slug || 'import').slice(0, 35)}-${Date.now().toString(36)}`;
      if (d1) {
        await d1CreateComic(d1, {
          ...item,
          slug,
          authorUid: user.uid,
          authorName: user.displayName,
          status: targetStatus,
        });
      } else {
        const nextId = Math.max(0, ...store.comics.map((c) => c.id)) + 1;
        store.comics.unshift({ ...item, id: nextId, slug, authorUid: user.uid, authorName: user.displayName, status: targetStatus });
      }
      importedCount += 1;
    }
    await kvDeleteKeys(kv, ['cache:comics:public']);
    return jsonResponse({ importedCount }, 201);
  }

  const comicDetailMatch = path.match(/^\/api\/comics\/([^/]+)$/);
  if (comicDetailMatch) {
    const slugOrId = decodeURIComponent(comicDetailMatch[1]);
    if (request.method === 'GET') {
      const comic = d1
        ? await d1GetComicDetail(d1, slugOrId)
        : store.comics.find((c) => String(c.id) === slugOrId || c.slug === slugOrId) || null;
      if (!comic) return jsonResponse({ error: 'Komik tidak ditemukan.' }, 404);
      return jsonResponse({
        comic: d1 ? comic : { ...comic, forks: store.forks.get(comic.id) || [] },
      });
    }
    if (request.method === 'PUT' && /^\d+$/.test(slugOrId)) {
      if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
        return jsonResponse({ error: 'Akses ditolak.' }, 403);
      }
      const comicId = Number(slugOrId);
      const body = (await request.json().catch(() => ({}))) as Partial<ComicBookData>;
      if (d1) {
        const existing = await d1GetComicDetail(d1, String(comicId));
        if (!existing) return jsonResponse({ error: 'Komik tidak ditemukan.' }, 404);
        if (user.role !== 'admin' && existing.authorUid !== user.uid) {
          return jsonResponse({ error: 'Anda hanya dapat menyunting buku milik Anda sendiri.' }, 403);
        }
        const updated = await d1UpdateComic(d1, comicId, body);
        await kvDeleteKeys(kv, ['cache:comics:public']);
        return jsonResponse({ comic: updated });
      }
      const idx = store.comics.findIndex((c) => c.id === comicId);
      if (idx === -1) return jsonResponse({ error: 'Komik tidak ditemukan.' }, 404);
      if (user.role !== 'admin' && store.comics[idx].authorUid !== user.uid) {
        return jsonResponse({ error: 'Anda hanya dapat menyunting buku milik Anda sendiri.' }, 403);
      }
      store.comics[idx] = { ...store.comics[idx], ...body, id: comicId, updatedAt: new Date().toISOString() };
      await kvDeleteKeys(kv, ['cache:comics:public']);
      return jsonResponse({ comic: store.comics[idx] });
    }
    if (request.method === 'DELETE' && /^\d+$/.test(slugOrId)) {
      if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
        return jsonResponse({ error: 'Akses ditolak.' }, 403);
      }
      const comicId = Number(slugOrId);
      if (d1) {
        await d1.prepare('DELETE FROM comics WHERE id = ?').bind(comicId).run();
        await kvDeleteKeys(kv, ['cache:comics:public']);
        return jsonResponse({ deleted: true });
      }
      store.comics = store.comics.filter((c) => c.id !== comicId);
      await kvDeleteKeys(kv, ['cache:comics:public']);
      return jsonResponse({ deleted: true });
    }
  }

  const comicForkMatch = path.match(/^\/api\/comics\/(\d+)\/fork$/);
  if (comicForkMatch && request.method === 'POST') {
    const comicId = Number(comicForkMatch[1]);
    const body = (await request.json().catch(() => ({}))) as {
      parentPageNumber?: number;
      branchTitle?: string;
      userPrompt?: string;
    };
    const panels = [
      {
        id: `fork-${Date.now()}`,
        caption: body.branchTitle || 'Adegan Lanjutan',
        speaker: user?.displayName || 'Narator',
        dialogue: body.userPrompt || 'Petualangan berlanjut di halaman berikutnya.',
        imageUrl: '/src/assets/images/panel_secret_archive_1795317507268.jpg',
        aspectRatio: '3:4' as const,
      },
    ];
    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO user_story_forks (comic_id, parent_page_number, author_uid, author_name, player_prompt, branch_title, panels_json, choices_json) VALUES (?, ?, ?, ?, ?, ?, ?, '[]')`,
        )
        .bind(
          comicId,
          Number(body.parentPageNumber || 1),
          user?.uid || 'guest-reader',
          user?.displayName || 'Pembaca Tamu',
          String(body.userPrompt || body.branchTitle || ''),
          String(body.branchTitle || 'Cabang Pembaca'),
          JSON.stringify(panels),
        )
        .run();
      return jsonResponse(
        {
          fork: {
            id: Number(res.meta?.last_row_id || Date.now()),
            comicId,
            parentPageNumber: Number(body.parentPageNumber || 1),
            authorUid: user?.uid || 'guest-reader',
            authorName: user?.displayName || 'Pembaca Tamu',
            playerPrompt: String(body.userPrompt || body.branchTitle || ''),
            branchTitle: String(body.branchTitle || 'Cabang Pembaca'),
            panels,
            choices: [],
            createdAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    const newFork: UserStoryForkData = {
      id: Date.now(),
      comicId,
      parentPageNumber: Number(body.parentPageNumber || 1),
      authorUid: user?.uid || 'guest-reader',
      authorName: user?.displayName || 'Pembaca Tamu',
      playerPrompt: String(body.userPrompt || body.branchTitle || ''),
      branchTitle: String(body.branchTitle || 'Cabang Pembaca'),
      panels,
      choices: [],
      createdAt: new Date().toISOString(),
    };
    const existing = store.forks.get(comicId) || [];
    store.forks.set(comicId, [newFork, ...existing]);
    return jsonResponse({ fork: newFork }, 201);
  }

  // --- RATINGS & REPLIES ---
  const comicRatingsMatch = path.match(/^\/api\/comics\/(\d+)\/ratings$/);
  if (comicRatingsMatch) {
    const comicId = Number(comicRatingsMatch[1]);
    if (request.method === 'GET') {
      if (d1) {
        const rRes = await d1
          .prepare(`SELECT * FROM book_ratings WHERE comic_id = ? AND status = 'approved' ORDER BY id DESC`)
          .bind(comicId)
          .all<Record<string, unknown>>();
        const repRes = await d1
          .prepare(`SELECT * FROM rating_replies WHERE comic_id = ? AND status = 'approved' ORDER BY id ASC`)
          .bind(comicId)
          .all<Record<string, unknown>>();
        const repliesByRating = new Map<number, RatingReplyEntry[]>();
        for (const rep of repRes.results) {
          const rid = Number(rep.rating_id);
          const list = repliesByRating.get(rid) || [];
          list.push({
            id: Number(rep.id),
            ratingId: rid,
            comicId,
            parentReplyId: rep.parent_reply_id ? Number(rep.parent_reply_id) : null,
            authorUid: String(rep.author_uid),
            authorName: String(rep.author_name),
            authorRole: (rep.author_role as UserRole) || 'user',
            body: String(rep.body),
            status: 'approved',
            createdAt: String(rep.created_at || ''),
          });
          repliesByRating.set(rid, list);
        }
        const ratings: BookRatingEntry[] = rRes.results.map((r) => ({
          id: Number(r.id),
          comicId,
          userUid: String(r.user_uid),
          userName: String(r.user_name),
          userRole: (r.user_role as UserRole) || 'user',
          rating: Number(r.rating),
          reviewText: String(r.review_text),
          status: 'approved',
          replies: repliesByRating.get(Number(r.id)) || [],
          createdAt: String(r.created_at || ''),
          updatedAt: String(r.updated_at || ''),
        }));
        return jsonResponse({ ratings });
      }
      return jsonResponse({ ratings: store.ratings.get(comicId) || [] });
    }
    if (request.method === 'POST') {
      if (!user) return jsonResponse({ error: 'Masuk dengan Google untuk memberi ulasan.' }, 401);
      const body = (await request.json().catch(() => ({}))) as {
        rating?: number;
        stars?: number;
        reviewText?: string;
      };
      const stars = Math.max(1, Math.min(5, Number(body.rating || body.stars || 5)));
      const reviewText = stripHtmlToPlainText(String(body.reviewText || '')).trim();
      const caps = d1 ? await d1GetCapabilities(d1) : store.capabilities;
      const status =
        caps.commentPolicy === 'moderation_first' && user.role !== 'admin'
          ? 'pending_moderation'
          : 'approved';

      if (d1) {
        const res = await d1
          .prepare(
            `INSERT INTO book_ratings (comic_id, user_uid, user_name, user_role, rating, review_text, status) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(comicId, user.uid, user.displayName, user.role, stars, reviewText, status)
          .run();
        return jsonResponse(
          {
            rating: {
              id: Number(res.meta?.last_row_id || Date.now()),
              comicId,
              userUid: user.uid,
              userName: user.displayName,
              userRole: user.role,
              rating: stars,
              reviewText,
              status,
              replies: [],
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          },
          201,
        );
      }

      const entry: BookRatingEntry = {
        id: Date.now(),
        comicId,
        userUid: user.uid,
        userName: user.displayName,
        userRole: user.role,
        rating: stars,
        reviewText,
        status,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        replies: [],
      };
      const list = store.ratings.get(comicId) || [];
      store.ratings.set(comicId, [entry, ...list]);
      return jsonResponse({ rating: entry }, 201);
    }
  }

  const ratingReplyMatch = path.match(/^\/api\/ratings\/(\d+)\/replies$/);
  if (ratingReplyMatch && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Masuk dengan Google untuk membalas ulasan.' }, 401);
    const ratingId = Number(ratingReplyMatch[1]);
    const body = (await request.json().catch(() => ({}))) as {
      comicId?: number;
      body?: string;
      parentReplyId?: number | null;
    };
    const replyText = stripHtmlToPlainText(String(body.body || '')).trim();
    const caps = d1 ? await d1GetCapabilities(d1) : store.capabilities;
    const status =
      caps.commentPolicy === 'moderation_first' && user.role !== 'admin'
        ? 'pending_moderation'
        : 'approved';

    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO rating_replies (rating_id, comic_id, parent_reply_id, author_uid, author_name, author_role, body, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          ratingId,
          Number(body.comicId || 0),
          body.parentReplyId ?? null,
          user.uid,
          user.displayName,
          user.role,
          replyText,
          status,
        )
        .run();
      return jsonResponse(
        {
          reply: {
            id: Number(res.meta?.last_row_id || Date.now()),
            ratingId,
            comicId: Number(body.comicId || 0),
            parentReplyId: body.parentReplyId ?? null,
            authorUid: user.uid,
            authorName: user.displayName,
            authorRole: user.role,
            body: replyText,
            status,
            createdAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    let resolvedComicId = Number(body.comicId || 0);
    for (const [cId, list] of store.ratings.entries()) {
      const target = list.find((r) => r.id === ratingId);
      if (target) {
        resolvedComicId = cId;
        break;
      }
    }
    const reply: RatingReplyEntry = {
      id: Date.now(),
      ratingId,
      comicId: resolvedComicId,
      parentReplyId: body.parentReplyId ?? null,
      authorUid: user.uid,
      authorName: user.displayName,
      authorRole: user.role,
      body: replyText,
      status,
      createdAt: new Date().toISOString(),
    };
    for (const [, list] of store.ratings.entries()) {
      const target = list.find((r) => r.id === ratingId);
      if (target) {
        target.replies = [...(target.replies || []), reply];
        break;
      }
    }
    return jsonResponse({ reply }, 201);
  }

  // --- BLOG & NEWS ---
  if (path === '/api/blog' && request.method === 'GET') {
    const isAdmin = user?.role === 'admin';
    if (!isAdmin && kv) {
      const cachedBlog = await kvGetJson<{ posts?: BlogPostEntry[] }>(kv, 'cache:blog:public');
      if (cachedBlog && Array.isArray(cachedBlog.posts)) {
        return jsonResponse({ posts: cachedBlog.posts });
      }
    }
    if (d1) {
      const query = isAdmin
        ? 'SELECT * FROM blog_posts ORDER BY id DESC'
        : `SELECT * FROM blog_posts WHERE status = 'published' ORDER BY id DESC`;
      const { results } = await d1.prepare(query).all<Record<string, unknown>>();
      const posts: BlogPostEntry[] = results.map((p) => ({
        id: Number(p.id),
        slug: String(p.slug),
        title: String(p.title),
        category: String(p.category),
        coverImageUrl: String(p.cover_image_url),
        excerpt: String(p.excerpt),
        contentHtml: String(p.content_html),
        authorUid: String(p.author_uid),
        authorName: String(p.author_name),
        authorRole: (p.author_role as UserRole) || 'admin',
        status: (p.status as BlogPostEntry['status']) || 'published',
        viewsCount: Number(p.views_count || 0),
        createdAt: String(p.created_at || ''),
        updatedAt: String(p.updated_at || ''),
      }));
      if (!isAdmin) {
        await kvPutJson(kv, 'cache:blog:public', { posts }, 120);
      }
      return jsonResponse({ posts });
    }
    const posts = isAdmin
      ? store.blogPosts
      : store.blogPosts.filter((p) => p.status === 'published');
    if (!isAdmin) {
      await kvPutJson(kv, 'cache:blog:public', { posts }, 120);
    }
    return jsonResponse({ posts });
  }

  if (path === '/api/blog' && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const caps = d1 ? await d1GetCapabilities(d1) : store.capabilities;
    if (user.role !== 'admin') {
      if (caps.blogCreatePolicy === 'admin_only') {
        return jsonResponse({ error: 'Hanya Admin yang boleh membuat artikel Blog.' }, 403);
      }
      if (caps.blogCreatePolicy === 'admin_dev' && user.role !== 'developer') {
        return jsonResponse({ error: 'Hanya Admin atau Developer yang boleh menerbitkan artikel.' }, 403);
      }
    }
    const body = (await request.json().catch(() => ({}))) as Partial<BlogPostEntry>;
    const title = String(body.title || '').trim();
    const contentHtml = sanitizeSafeHtml(String(body.contentHtml || ''));
    if (!title || stripHtmlToPlainText(contentHtml).length < 15) {
      return jsonResponse({ error: 'Judul dan isi artikel minimal 15 karakter.' }, 400);
    }
    const status: BlogPostEntry['status'] =
      user.role === 'admin'
        ? 'published'
        : caps.blogCreatePolicy === 'moderation_first' || user.role === 'user'
          ? 'pending_review'
          : 'published';
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 45) || 'artikel'}-${Date.now().toString(36)}`;
    const excerpt = String(body.excerpt || stripHtmlToPlainText(contentHtml).slice(0, 220));
    const coverImageUrl = String(
      body.coverImageUrl || '/src/assets/images/panel_secret_archive_1795317507268.jpg',
    );

    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO blog_posts (slug, title, category, cover_image_url, excerpt, content_html, author_uid, author_name, author_role, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          slug,
          title,
          String(body.category || 'Berita'),
          coverImageUrl,
          excerpt,
          contentHtml,
          user.uid,
          user.displayName,
          user.role,
          status,
        )
        .run();
      await kvDeleteKeys(kv, ['cache:blog:public']);
      return jsonResponse(
        {
          post: {
            id: Number(res.meta?.last_row_id || Date.now()),
            slug,
            title,
            category: String(body.category || 'Berita'),
            coverImageUrl,
            excerpt,
            contentHtml,
            authorUid: user.uid,
            authorName: user.displayName,
            authorRole: user.role,
            status,
            viewsCount: 1,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    const post: BlogPostEntry = {
      id: Math.max(0, ...store.blogPosts.map((p) => p.id)) + 1,
      slug,
      title,
      category: String(body.category || 'Berita'),
      coverImageUrl,
      excerpt,
      contentHtml,
      authorUid: user.uid,
      authorName: user.displayName,
      authorRole: user.role,
      status,
      viewsCount: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.blogPosts.unshift(post);
    await kvDeleteKeys(kv, ['cache:blog:public']);
    return jsonResponse({ post }, 201);
  }

  const blogDetailMatch = path.match(/^\/api\/blog\/([^/]+)$/);
  if (blogDetailMatch && request.method === 'GET') {
    const slugOrId = decodeURIComponent(blogDetailMatch[1]);
    if (d1) {
      const row = /^\d+$/.test(slugOrId)
        ? await d1.prepare('SELECT * FROM blog_posts WHERE id = ?').bind(Number(slugOrId)).first<Record<string, unknown>>()
        : await d1.prepare('SELECT * FROM blog_posts WHERE slug = ?').bind(slugOrId).first<Record<string, unknown>>();
      if (!row) return jsonResponse({ error: 'Artikel tidak ditemukan.' }, 404);
      const postId = Number(row.id);
      await d1.prepare('UPDATE blog_posts SET views_count = views_count + 1 WHERE id = ?').bind(postId).run();
      const { results: cRows } = await d1
        .prepare(`SELECT * FROM blog_comments WHERE post_id = ? AND status = 'approved' ORDER BY id ASC`)
        .bind(postId)
        .all<Record<string, unknown>>();
      return jsonResponse({
        post: {
          id: postId,
          slug: String(row.slug),
          title: String(row.title),
          category: String(row.category),
          coverImageUrl: String(row.cover_image_url),
          excerpt: String(row.excerpt),
          contentHtml: String(row.content_html),
          authorUid: String(row.author_uid),
          authorName: String(row.author_name),
          authorRole: (row.author_role as UserRole) || 'admin',
          status: (row.status as BlogPostEntry['status']) || 'published',
          viewsCount: Number(row.views_count || 0) + 1,
          createdAt: String(row.created_at || ''),
          updatedAt: String(row.updated_at || ''),
          comments: cRows.map((c) => ({
            id: Number(c.id),
            postId,
            parentCommentId: c.parent_comment_id ? Number(c.parent_comment_id) : null,
            authorUid: String(c.author_uid),
            authorName: String(c.author_name),
            authorRole: (c.author_role as UserRole) || 'user',
            body: String(c.body),
            status: 'approved',
            createdAt: String(c.created_at || ''),
          })),
        },
      });
    }
    const post = store.blogPosts.find((p) => String(p.id) === slugOrId || p.slug === slugOrId);
    if (!post) return jsonResponse({ error: 'Artikel tidak ditemukan.' }, 404);
    post.viewsCount += 1;
    return jsonResponse({
      post: { ...post, comments: store.blogComments.get(post.id) || [] },
    });
  }

  const blogCommentsMatch = path.match(/^\/api\/blog\/(\d+)\/comments$/);
  if (blogCommentsMatch && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Masuk dengan Google untuk berkomentar.' }, 401);
    const postId = Number(blogCommentsMatch[1]);
    const body = (await request.json().catch(() => ({}))) as {
      body?: string;
      parentCommentId?: number | null;
    };
    const text = stripHtmlToPlainText(String(body.body || '')).trim();
    const caps = d1 ? await d1GetCapabilities(d1) : store.capabilities;
    const status =
      caps.commentPolicy === 'moderation_first' && user.role !== 'admin'
        ? 'pending_moderation'
        : 'approved';

    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO blog_comments (post_id, parent_comment_id, author_uid, author_name, author_role, body, status) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(postId, body.parentCommentId ?? null, user.uid, user.displayName, user.role, text, status)
        .run();
      return jsonResponse(
        {
          comment: {
            id: Number(res.meta?.last_row_id || Date.now()),
            postId,
            parentCommentId: body.parentCommentId ?? null,
            authorUid: user.uid,
            authorName: user.displayName,
            authorRole: user.role,
            body: text,
            status,
            createdAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    const comment: BlogCommentEntry = {
      id: Date.now(),
      postId,
      parentCommentId: body.parentCommentId ?? null,
      authorUid: user.uid,
      authorName: user.displayName,
      authorRole: user.role,
      body: text,
      status,
      createdAt: new Date().toISOString(),
    };
    const existing = store.blogComments.get(postId) || [];
    store.blogComments.set(postId, [...existing, comment]);
    return jsonResponse({ comment }, 201);
  }

  // --- LEADERBOARD, READER DASHBOARD & GAMIFICATION ---
  if (path === '/api/leaderboard' && request.method === 'GET') {
    if (d1) {
      return jsonResponse({ leaderboard: await d1ListLeaderboard(d1) });
    }
    const entries: LeaderboardEntry[] = Array.from(store.gamification.values())
      .sort((a, b) => b.xp - a.xp)
      .slice(0, 25)
      .map((g, idx) => ({
        rank: idx + 1,
        userUid: g.userUid,
        displayName: g.displayName,
        role: (store.users.get(g.userUid)?.role as UserRole) || 'user',
        xp: g.xp,
        level: g.level,
        pagesRead: g.pagesRead,
        quizzesSolved: g.quizzesSolved,
        booksCompleted: g.booksCompleted,
        streakDays: g.streakDays,
        badges: g.badges,
      }));
    return jsonResponse({ leaderboard: entries });
  }

  if (path === '/api/reader/dashboard' && request.method === 'GET') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    if (d1) {
      const stats = await d1GetOrCreateStats(d1, user.uid, user.displayName);
      const [bmRes, sbRes, drRes] = await Promise.all([
        d1.prepare('SELECT comic_id FROM user_bookmarks WHERE user_uid = ?').bind(user.uid).all<{ comic_id: number }>(),
        d1.prepare('SELECT comic_id, block_id FROM solved_edu_blocks WHERE user_uid = ?').bind(user.uid).all<{ comic_id: number; block_id: string }>(),
        d1.prepare('SELECT * FROM developer_requests WHERE user_uid = ? ORDER BY id DESC').bind(user.uid).all<Record<string, unknown>>(),
      ]);
      return jsonResponse({
        stats,
        bookmarkIds: bmRes.results.map((b) => Number(b.comic_id)),
        readProgress: [],
        solvedBlockIds: sbRes.results.map((s) => `${s.comic_id}:${s.block_id}`),
        developerRequests: drRes.results.map((r) => ({
          id: Number(r.id),
          userUid: String(r.user_uid),
          userEmail: String(r.user_email),
          userName: String(r.user_name),
          reason: String(r.reason),
          portfolioNote: String(r.portfolio_note || ''),
          status: (r.status as DeveloperAccessRequest['status']) || 'pending',
          createdAt: String(r.created_at || ''),
          updatedAt: String(r.updated_at || ''),
        })),
      });
    }
    const stats = getOrCreateStats(store, user);
    return jsonResponse({
      stats,
      bookmarkIds: store.bookmarks.get(user.uid) || [],
      readProgress: [],
      solvedBlockIds: store.solvedBlocks.get(user.uid) || [],
      developerRequests: store.devRequests.filter((r) => r.userUid === user!.uid),
    });
  }

  if (path === '/api/reader/request-developer' && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    if (user.role === 'developer' || user.role === 'admin') {
      return jsonResponse({ error: 'Akun Anda sudah memiliki akses kreator/admin.' }, 400);
    }
    const body = (await request.json().catch(() => ({}))) as { reason?: string; portfolioNote?: string };
    const reason = String(body.reason || '').trim();
    const portfolioNote = String(body.portfolioNote || '').trim();
    if (reason.length < 10) {
      return jsonResponse({ error: 'Jelaskan alasan permohonan minimal 10 karakter.' }, 400);
    }

    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO developer_requests (user_uid, user_email, user_name, reason, portfolio_note) VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(user.uid, user.email, user.displayName, reason.slice(0, 800), portfolioNote.slice(0, 600))
        .run();
      return jsonResponse(
        {
          request: {
            id: Number(res.meta?.last_row_id || Date.now()),
            userUid: user.uid,
            userEmail: user.email,
            userName: user.displayName,
            reason: reason.slice(0, 800),
            portfolioNote: portfolioNote.slice(0, 600),
            status: 'pending',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    const reqItem: DeveloperAccessRequest = {
      id: Date.now(),
      userUid: user.uid,
      userEmail: user.email,
      userName: user.displayName,
      reason: reason.slice(0, 800),
      portfolioNote: portfolioNote.slice(0, 600),
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.devRequests.unshift(reqItem);
    return jsonResponse({ request: reqItem }, 201);
  }

  const bookmarkMatch = path.match(/^\/api\/reader\/bookmarks\/(\d+)$/);
  if (bookmarkMatch && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const comicId = Number(bookmarkMatch[1]);
    if (d1) {
      const existing = await d1
        .prepare('SELECT id FROM user_bookmarks WHERE user_uid = ? AND comic_id = ?')
        .bind(user.uid, comicId)
        .first();
      if (existing) {
        await d1.prepare('DELETE FROM user_bookmarks WHERE user_uid = ? AND comic_id = ?').bind(user.uid, comicId).run();
      } else {
        await d1.prepare('INSERT INTO user_bookmarks (user_uid, comic_id) VALUES (?, ?)').bind(user.uid, comicId).run();
      }
      const { results } = await d1
        .prepare('SELECT comic_id FROM user_bookmarks WHERE user_uid = ?')
        .bind(user.uid)
        .all<{ comic_id: number }>();
      return jsonResponse({ bookmarked: !existing, bookmarkIds: results.map((r) => Number(r.comic_id)) });
    }
    const current = store.bookmarks.get(user.uid) || [];
    const exists = current.includes(comicId);
    const next = exists ? current.filter((id) => id !== comicId) : [...current, comicId];
    store.bookmarks.set(user.uid, next);
    return jsonResponse({ bookmarked: !exists, bookmarkIds: next });
  }

  if (path === '/api/reader/progress' && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    if (d1) {
      const stats = await d1GetOrCreateStats(d1, user.uid, user.displayName);
      stats.pagesRead += 1;
      stats.xp += 5;
      stats.level = Math.max(1, Math.floor(stats.xp / 100) + 1);
      await d1
        .prepare(`UPDATE user_gamification SET pages_read = ?, xp = ?, level = ?, updated_at = datetime('now') WHERE user_uid = ?`)
        .bind(stats.pagesRead, stats.xp, stats.level, user.uid)
        .run();
      return jsonResponse({ stats });
    }
    const stats = getOrCreateStats(store, user);
    stats.pagesRead += 1;
    stats.xp += 5;
    stats.level = Math.max(1, Math.floor(stats.xp / 100) + 1);
    return jsonResponse({ stats });
  }

  if (path === '/api/reader/edu-solve' && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const body = (await request.json().catch(() => ({}))) as {
      comicId?: number;
      blockId?: string;
      xpAwarded?: number;
    };
    const comicId = Number(body.comicId || 0);
    const blockId = String(body.blockId || '');
    if (d1) {
      const stats = await d1GetOrCreateStats(d1, user.uid, user.displayName);
      const exists = await d1
        .prepare('SELECT id FROM solved_edu_blocks WHERE user_uid = ? AND comic_id = ? AND block_id = ?')
        .bind(user.uid, comicId, blockId)
        .first();
      let alreadySolved = true;
      if (!exists) {
        alreadySolved = false;
        await d1
          .prepare('INSERT INTO solved_edu_blocks (user_uid, comic_id, block_id) VALUES (?, ?, ?)')
          .bind(user.uid, comicId, blockId)
          .run();
        stats.quizzesSolved += 1;
        stats.xp += Number(body.xpAwarded || 25);
        stats.level = Math.max(1, Math.floor(stats.xp / 100) + 1);
        await d1
          .prepare(
            `UPDATE user_gamification SET quizzes_solved = ?, xp = ?, level = ?, updated_at = datetime('now') WHERE user_uid = ?`,
          )
          .bind(stats.quizzesSolved, stats.xp, stats.level, user.uid)
          .run();
      }
      return jsonResponse({ alreadySolved, stats });
    }
    const key = `${comicId}:${blockId}`;
    const list = store.solvedBlocks.get(user.uid) || [];
    const stats = getOrCreateStats(store, user);
    let alreadySolved = true;
    if (!list.includes(key)) {
      alreadySolved = false;
      store.solvedBlocks.set(user.uid, [...list, key]);
      stats.quizzesSolved += 1;
      stats.xp += Number(body.xpAwarded || 25);
      stats.level = Math.max(1, Math.floor(stats.xp / 100) + 1);
    }
    return jsonResponse({ alreadySolved, stats });
  }

  const sessionMatch = path.match(/^\/api\/sessions\/(\d+)$/);
  if (sessionMatch) {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const comicId = Number(sessionMatch[1]);
    const kvSessionKey = `session:${user.uid}:${comicId}`;
    const sessionKey = `${user.uid}:${comicId}`;

    if (request.method === 'GET') {
      const kvSession = await kvGetJson<{
        currentPageNumber: number;
        variables: Record<string, number>;
        history: number[];
      }>(kv, kvSessionKey);
      if (kvSession) {
        return jsonResponse({ session: kvSession });
      }
      if (d1) {
        const row = await d1
          .prepare('SELECT * FROM play_sessions WHERE comic_id = ? AND user_uid = ?')
          .bind(comicId, user.uid)
          .first<Record<string, unknown>>();
        const session = row
          ? {
              currentPageNumber: Number(row.current_page_number || 1),
              variables: parseJsonSafe(row.variables_json, {}),
              history: parseJsonSafe(row.history_json, [1]),
            }
          : null;
        if (session) {
          await kvPutJson(kv, kvSessionKey, session, 2592000);
        }
        return jsonResponse({ session });
      }
      return jsonResponse({ session: store.sessions.get(sessionKey) || null });
    }

    if (request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        currentPageNumber?: number;
        variables?: Record<string, number>;
        history?: number[];
      };
      const session = {
        currentPageNumber: Number(body.currentPageNumber || 1),
        variables: body.variables || {},
        history: Array.isArray(body.history) ? body.history : [1],
      };
      await kvPutJson(kv, kvSessionKey, session, 2592000);
      if (d1) {
        await d1
          .prepare(
            `INSERT INTO play_sessions (comic_id, user_uid, current_page_number, variables_json, history_json, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(comic_id, user_uid) DO UPDATE SET current_page_number = excluded.current_page_number, variables_json = excluded.variables_json, history_json = excluded.history_json, updated_at = datetime('now')`,
          )
          .bind(comicId, user.uid, session.currentPageNumber, JSON.stringify(session.variables), JSON.stringify(session.history))
          .run();
      } else {
        store.sessions.set(sessionKey, session);
      }
      return jsonResponse({ session });
    }
  }

  // --- CDN ASSETS & UPLOAD (Cloudflare R2 -> Edge Memory) ---
  if (path === '/api/cdn/assets' && request.method === 'GET') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const assets = d1
      ? await d1ListCdnAssets(d1, user.uid, user.role === 'admin')
      : store.cdnAssets.filter((a) => user!.role === 'admin' || a.ownerUid === user!.uid);
    return jsonResponse({
      assets,
      cacheStats: {
        memItems: store.mediaBytes.size,
        memBytes: Array.from(store.mediaBytes.values()).reduce((s, x) => s + x.bytes.byteLength, 0),
        diskFiles: env.MEDIA_BUCKET ? assets.length : 0,
        diskBytes: assets.reduce((s, a) => s + a.sizeBytes, 0),
        hitCount: 0,
        missCount: 0,
        staleShieldCount: 0,
      },
    });
  }

  if (path === '/api/cdn/upload' && request.method === 'POST') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as {
      fileName?: string;
      mimeType?: string;
      base64?: string;
    };
    const fileName = String(body.fileName || `media_${Date.now()}.png`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const mimeType = String(body.mimeType || 'image/png');
    if (!body.base64) return jsonResponse({ error: 'Data media kosong.' }, 400);
    const bytes = base64ToUint8Array(body.base64);
    if (bytes.byteLength > 15 * 1024 * 1024) {
      return jsonResponse({ error: 'Ukuran media maksimum adalah 15 MB.' }, 400);
    }
    const assetKey = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}-${fileName}`;
    const proxyUrl = `/api/cdn/media/${encodeURIComponent(assetKey)}`;
    let provider: BackupProviderType = 'local';
    let remoteKey = `cdn_media/${assetKey}`;

    if (env.MEDIA_BUCKET && (storageDriverEnv === 'auto' || storageDriverEnv === 'r2')) {
      provider = 'r2';
      await env.MEDIA_BUCKET.put(remoteKey, bytes, { httpMetadata: { contentType: mimeType } });
    } else {
      store.mediaBytes.set(assetKey, { bytes, mimeType });
    }
    await kvPutJson(kv, `cdn:meta:${assetKey}`, { remoteKey, mimeType, provider }, 1800);

    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO cdn_assets (asset_key, owner_uid, provider, file_name, mime_type, size_bytes, remote_key, drive_file_id, public_url, proxy_url) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
        )
        .bind(assetKey, user.uid, provider, fileName, mimeType, bytes.byteLength, remoteKey, proxyUrl, proxyUrl)
        .run();
      return jsonResponse(
        {
          asset: {
            id: Number(res.meta?.last_row_id || Date.now()),
            assetKey,
            ownerUid: user.uid,
            provider,
            fileName,
            mimeType,
            sizeBytes: bytes.byteLength,
            remoteKey,
            driveFileId: '',
            publicUrl: proxyUrl,
            proxyUrl,
            createdAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    const asset: CdnAssetEntry = {
      id: Date.now(),
      assetKey,
      ownerUid: user.uid,
      provider,
      fileName,
      mimeType,
      sizeBytes: bytes.byteLength,
      remoteKey,
      driveFileId: '',
      publicUrl: proxyUrl,
      proxyUrl,
      createdAt: new Date().toISOString(),
    };
    store.cdnAssets.unshift(asset);
    return jsonResponse({ asset }, 201);
  }

  // --- BACKUPS (Edge R2 / D1 / Vault) ---
  if (path === '/api/backups/overview' && request.method === 'GET') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const { targets, snapshots } = d1
      ? await d1ListBackupsOverview(d1, user.uid, user.role === 'admin')
      : {
          targets: store.backupTargets.filter((t) => user!.role === 'admin' || t.scope === 'global' || t.ownerUid === user!.uid),
          snapshots: store.backupSnapshots.filter((s) => user!.role === 'admin' || s.ownerUid === user!.uid),
        };
    return jsonResponse({
      scope: request.method === 'GET' && url.searchParams.get('scope') === 'global' && user.role === 'admin' ? 'global' : 'developer_custom',
      globalTargets: targets.filter((t) => t.scope === 'global'),
      customTargets: targets.filter((t) => t.scope === 'developer_custom'),
      driveBinding: null,
      snapshots,
      backupPreferenceMode: user.backupPreferenceMode || 'default_global',
    });
  }

  if (path === '/api/backups/destinations' && request.method === 'POST') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as {
      scope?: BackupScopeMode;
      provider?: BackupProviderType;
      name?: string;
      configPublic?: Record<string, unknown>;
      isDefault?: boolean;
    };
    const scope: BackupScopeMode =
      body.scope === 'global' && user.role === 'admin' ? 'global' : 'developer_custom';
    const provider: BackupProviderType = body.provider || (env.MEDIA_BUCKET ? 'r2' : 'local');
    const name = String(body.name || `Target ${provider}`).trim();

    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO backup_targets (owner_uid, scope, provider, name, config_public_json, is_default, last_status) VALUES (?, ?, ?, ?, ?, ?, 'configured')`,
        )
        .bind(user.uid, scope, provider, name, JSON.stringify(body.configPublic || {}), body.isDefault ? 1 : 0)
        .run();
      return jsonResponse(
        {
          target: {
            id: Number(res.meta?.last_row_id || Date.now()),
            ownerUid: user.uid,
            scope,
            provider,
            name,
            configPublic: body.configPublic || {},
            hasCredentials: true,
            credentialsHashPreview: 'edge-binding',
            isDefault: Boolean(body.isDefault),
            lastStatus: 'configured',
            createdAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    const target: BackupTargetConfig = {
      id: Date.now(),
      ownerUid: user.uid,
      scope,
      provider,
      name,
      configPublic: (body.configPublic || {}) as BackupTargetConfig['configPublic'],
      hasCredentials: true,
      credentialsHashPreview: 'edge-vault',
      isDefault: Boolean(body.isDefault),
      lastStatus: 'configured',
      createdAt: new Date().toISOString(),
    };
    store.backupTargets.unshift(target);
    return jsonResponse({ target }, 201);
  }

  const backupDeleteMatch = path.match(/^\/api\/backups\/destinations\/(\d+)$/);
  if (backupDeleteMatch && request.method === 'DELETE') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const targetId = Number(backupDeleteMatch[1]);
    if (d1) {
      await d1.prepare('DELETE FROM backup_targets WHERE id = ?').bind(targetId).run();
      return jsonResponse({ deleted: true });
    }
    store.backupTargets = store.backupTargets.filter((t) => t.id !== targetId);
    return jsonResponse({ deleted: true });
  }

  const backupTestMatch = path.match(/^\/api\/backups\/destinations\/(\d+)\/test$/);
  if (backupTestMatch && request.method === 'POST') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const targetId = Number(backupTestMatch[1]);
    if (d1) {
      await d1
        .prepare(`UPDATE backup_targets SET last_status = 'healthy', last_tested_at = datetime('now') WHERE id = ?`)
        .bind(targetId)
        .run();
      const row = await d1.prepare('SELECT * FROM backup_targets WHERE id = ?').bind(targetId).first<Record<string, unknown>>();
      if (!row) return jsonResponse({ error: 'Destinasi tidak ditemukan.' }, 404);
      return jsonResponse({
        target: {
          id: Number(row.id),
          ownerUid: String(row.owner_uid),
          scope: row.scope as BackupScopeMode,
          provider: row.provider as BackupProviderType,
          name: String(row.name),
          configPublic: parseJsonSafe(row.config_public_json, {}),
          hasCredentials: true,
          credentialsHashPreview: 'edge-binding',
          isDefault: Number(row.is_default) === 1,
          lastStatus: 'healthy',
          lastTestedAt: String(row.last_tested_at || ''),
        },
      });
    }
    const target = store.backupTargets.find((t) => t.id === targetId);
    if (!target) return jsonResponse({ error: 'Destinasi tidak ditemukan.' }, 404);
    target.lastStatus = 'healthy';
    target.lastTestedAt = new Date().toISOString();
    return jsonResponse({ target });
  }

  if (path === '/api/backups/run' && request.method === 'POST') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as { targetId?: number; comicId?: number | null };
    const comicsList = d1 ? await d1ListComics(d1, true, user.uid, user.role) : store.comics;
    const selected = body.comicId ? comicsList.filter((c) => c.id === Number(body.comicId)) : comicsList;
    const zip = new JSZip();
    zip.file('IFBK_FORMAT', 'inkframe.ifbk.v1');
    zip.file('manifest.json', JSON.stringify({ format: 'inkframe.ifbk.v1', comics: selected }, null, 2));
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    const checksum = await sha256HexEdge(bytes);
    const fileName = `inkframe-backup-${Date.now()}.ifbk`;
    const objectKey = `backups/${user.uid}/${fileName}`;

    if (env.MEDIA_BUCKET) {
      await env.MEDIA_BUCKET.put(objectKey, bytes, {
        httpMetadata: { contentType: 'application/vnd.inkframe.flipbook+zip' },
      });
    } else {
      store.mediaBytes.set(objectKey, {
        bytes,
        mimeType: 'application/vnd.inkframe.flipbook+zip',
      });
    }

    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO backup_snapshots (target_id, owner_uid, comic_id, comic_title, file_name, remote_object_key, size_bytes, checksum_sha256, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed')`,
        )
        .bind(
          Number(body.targetId || 1),
          user.uid,
          body.comicId ? Number(body.comicId) : null,
          selected.length === 1 ? selected[0].title : `${selected.length} Buku`,
          fileName,
          objectKey,
          bytes.byteLength,
          checksum,
        )
        .run();
      return jsonResponse(
        {
          snapshot: {
            id: Number(res.meta?.last_row_id || Date.now()),
            targetId: Number(body.targetId || 1),
            ownerUid: user.uid,
            comicId: body.comicId ? Number(body.comicId) : null,
            fileName,
            remoteObjectKey: objectKey,
            sizeBytes: bytes.byteLength,
            checksumSha256: checksum,
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    const snap: BackupSnapshotEntry = {
      id: Date.now(),
      targetId: Number(body.targetId || 1),
      ownerUid: user.uid,
      comicId: body.comicId ? Number(body.comicId) : null,
      fileName,
      remoteObjectKey: objectKey,
      sizeBytes: bytes.byteLength,
      checksumSha256: checksum,
      status: 'completed',
      createdAt: new Date().toISOString(),
    };
    store.backupSnapshots.unshift(snap);
    return jsonResponse({ snapshot: snap }, 201);
  }

  const snapDownloadMatch = path.match(/^\/api\/backups\/snapshots\/(\d+)\/download$/);
  if (snapDownloadMatch && request.method === 'GET') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const snapId = Number(snapDownloadMatch[1]);
    const snapRow = d1
      ? await d1.prepare('SELECT * FROM backup_snapshots WHERE id = ?').bind(snapId).first<Record<string, unknown>>()
      : null;
    const snapMem = store.backupSnapshots.find((s) => s.id === snapId);
    const objectKey = snapRow ? String(snapRow.remote_object_key) : snapMem?.remoteObjectKey;
    const fileName = snapRow ? String(snapRow.file_name) : snapMem?.fileName || `backup-${snapId}.ifbk`;
    if (!objectKey) return jsonResponse({ error: 'Snapshot backup tidak ditemukan.' }, 404);

    if (env.MEDIA_BUCKET) {
      const obj = await env.MEDIA_BUCKET.get(objectKey);
      if (obj) {
        return new Response(await obj.arrayBuffer(), {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.inkframe.flipbook+zip',
            'Content-Disposition': `attachment; filename="${fileName}"`,
          },
        });
      }
    }
    const mem = store.mediaBytes.get(objectKey);
    if (mem) {
      return new Response(mem.bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.inkframe.flipbook+zip',
          'Content-Disposition': `attachment; filename="${fileName}"`,
        },
      });
    }
    return jsonResponse({ error: 'Berkas snapshot tidak ditemukan di penyimpanan Edge/R2.' }, 404);
  }

  // --- FULL ADMIN CONSOLE PARITY ---
  if (path === '/api/admin/overview' && request.method === 'GET') {
    if (!user) return jsonResponse({ error: authError || 'Autentikasi diperlukan.' }, 401);
    if (user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak. Peran yang dibutuhkan: admin.' }, 403);

    if (d1) {
      const overview = await d1GetAdminOverview(d1);
      const assets = await d1ListCdnAssets(d1, user.uid, true);
      return jsonResponse({
        ...overview,
        cdnStats: {
          memItems: store.mediaBytes.size,
          memBytes: Array.from(store.mediaBytes.values()).reduce((s, x) => s + x.bytes.byteLength, 0),
          diskFiles: env.MEDIA_BUCKET ? assets.length : 0,
          diskBytes: assets.reduce((s, a) => s + a.sizeBytes, 0),
          hitCount: 0,
          missCount: 0,
          staleShieldCount: 0,
        },
        runtimeConfig: runtimeSnapshot,
      });
    }

    const totalPages = store.comics.reduce((s, c) => s + (c.pages?.length || 0), 0);
    const totalForks = Array.from(store.forks.values()).reduce((s, l) => s + l.length, 0);
    const pendingRatings: BookRatingEntry[] = [];
    const pendingReplies: RatingReplyEntry[] = [];
    for (const list of store.ratings.values()) {
      for (const r of list) {
        if (r.status === 'pending_moderation') pendingRatings.push(r);
        for (const rep of r.replies || []) {
          if (rep.status === 'pending_moderation') pendingReplies.push(rep);
        }
      }
    }
    const pendingBlogComments: BlogCommentEntry[] = [];
    for (const list of store.blogComments.values()) {
      for (const bc of list) {
        if (bc.status === 'pending_moderation') pendingBlogComments.push(bc);
      }
    }

    return jsonResponse({
      stats: {
        totalUsers: store.users.size,
        totalComics: store.comics.length,
        totalPages,
        totalForks,
      },
      users: Array.from(store.users.values()),
      providers: store.providers,
      logs: store.logs.slice(0, 30),
      capabilities: store.capabilities,
      developerRequests: store.devRequests,
      moderationQueue: {
        pendingComics: store.comics.filter((c) => c.status === 'pending_review'),
        pendingPosts: store.blogPosts.filter((p) => p.status === 'pending_review'),
        pendingRatings,
        pendingReplies,
        pendingBlogComments,
      },
      cdnStats: {
        memItems: store.mediaBytes.size,
        memBytes: Array.from(store.mediaBytes.values()).reduce((s, x) => s + x.bytes.byteLength, 0),
        diskFiles: 0,
        diskBytes: 0,
        hitCount: 0,
        missCount: 0,
        staleShieldCount: 0,
      },
      runtimeConfig: runtimeSnapshot,
    });
  }

  if (path === '/api/admin/runtime-config') {
    if (!user) return jsonResponse({ error: authError || 'Autentikasi diperlukan.' }, 401);
    if (user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    if (request.method === 'GET') {
      return jsonResponse({ runtimeConfig: runtimeSnapshot });
    }
    if (request.method === 'PATCH') {
      const body = (await request.json().catch(() => ({}))) as {
        runtimeMode?: string;
        dbDriver?: string;
        storageDriver?: string;
      };
      const nextPatch: Record<string, string> = {};
      if (body.runtimeMode) nextPatch.runtimeMode = normalizeRuntimeMode(body.runtimeMode);
      if (body.dbDriver) nextPatch.dbDriver = normalizeDbDriver(body.dbDriver);
      if (body.storageDriver) nextPatch.storageDriver = normalizeStorageDriver(body.storageDriver);

      if (d1) {
        await d1SetRuntimeOverrides(d1, nextPatch);
        const latestOverrides = await d1GetRuntimeOverrides(d1);
        await kvPutJson(kv, 'cfg:runtime_overrides', latestOverrides, 300);
      } else {
        store.runtimeOverrides = { ...store.runtimeOverrides, ...nextPatch };
        await kvPutJson(kv, 'cfg:runtime_overrides', store.runtimeOverrides, 300);
      }
      const updated = resolveRuntimeConfig({
        platform: runtimeName,
        envMap: {
          RUNTIME_MODE: env.RUNTIME_MODE,
          DB_DRIVER: env.DB_DRIVER,
          STORAGE_DRIVER: env.STORAGE_DRIVER,
          ORIGIN_API_BASE: env.ORIGIN_API_BASE,
          OWNER_ADMIN_EMAIL: env.OWNER_ADMIN_EMAIL,
        },
        adminOverrides: {
          runtimeMode: nextPatch.runtimeMode as never,
          dbDriver: nextPatch.dbDriver as never,
          storageDriver: nextPatch.storageDriver as never,
        },
        d1Bound: Boolean(env.DB),
        r2Bound: Boolean(env.MEDIA_BUCKET),
        kvBound: Boolean(kv),
        usingLocalFallback: !d1,
      });
      return jsonResponse({ runtimeConfig: updated });
    }
  }

  if (path === '/api/admin/system/capabilities' && request.method === 'PATCH') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const body = (await request.json().catch(() => ({}))) as {
      aiMasterEnabled?: boolean;
      aiDocSummaryEnabled?: boolean;
      bookPublishPolicy?: BookPublishPolicy;
      blogCreatePolicy?: BlogCreatePolicy;
      commentPolicy?: CommentPolicy;
    };
    const updated = d1 ? await d1SetCapabilities(d1, body) : (() => {
      store.capabilities = {
        ...store.capabilities,
        ...body,
        effectiveDocAiEnabled:
          (body.aiMasterEnabled ?? store.capabilities.aiMasterEnabled) &&
          (body.aiDocSummaryEnabled ?? store.capabilities.aiDocSummaryEnabled),
      };
      return store.capabilities;
    })();
    await kvPutJson(kv, 'cfg:capabilities', updated, 300);
    return jsonResponse({ capabilities: updated });
  }

  const adminUserRoleMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
  if (adminUserRoleMatch && request.method === 'PATCH') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const uid = decodeURIComponent(adminUserRoleMatch[1]);
    const body = (await request.json().catch(() => ({}))) as { role?: UserRole };
    if (body.role !== 'admin' && body.role !== 'developer' && body.role !== 'user') {
      return jsonResponse({ error: 'Peran tidak valid.' }, 400);
    }
    if (d1) {
      await d1.prepare('UPDATE users SET role = ? WHERE uid = ?').bind(body.role, uid).run();
      const row = await d1.prepare('SELECT * FROM users WHERE uid = ?').bind(uid).first<Record<string, unknown>>();
      if (!row) return jsonResponse({ error: 'Pengguna tidak ditemukan.' }, 404);
      return jsonResponse({
        user: {
          id: Number(row.id),
          uid,
          email: String(row.email),
          displayName: String(row.display_name),
          role: body.role,
          preferredLang: row.preferred_lang === 'en' ? 'en' : 'id',
        },
      });
    }
    const target = store.users.get(uid);
    if (!target) return jsonResponse({ error: 'Pengguna tidak ditemukan.' }, 404);
    target.role = body.role;
    return jsonResponse({ user: target });
  }

  const adminComicStatusMatch = path.match(/^\/api\/admin\/comics\/(\d+)\/status$/);
  if (adminComicStatusMatch && request.method === 'PATCH') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const comicId = Number(adminComicStatusMatch[1]);
    const body = (await request.json().catch(() => ({}))) as { status?: ComicBookData['status'] };
    if (!body.status) return jsonResponse({ error: 'Status wajib diisi.' }, 400);
    if (d1) {
      await d1.prepare(`UPDATE comics SET status = ?, updated_at = datetime('now') WHERE id = ?`).bind(body.status, comicId).run();
      const updated = await d1GetComicDetail(d1, String(comicId));
      await kvDeleteKeys(kv, ['cache:comics:public']);
      return jsonResponse({ comic: updated });
    }
    const comic = store.comics.find((c) => c.id === comicId);
    if (!comic) return jsonResponse({ error: 'Komik tidak ditemukan.' }, 404);
    comic.status = body.status;
    await kvDeleteKeys(kv, ['cache:comics:public']);
    return jsonResponse({ comic });
  }

  const adminDevReqMatch = path.match(/^\/api\/admin\/developer-requests\/(\d+)$/);
  if (adminDevReqMatch && request.method === 'POST') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const reqId = Number(adminDevReqMatch[1]);
    const body = (await request.json().catch(() => ({}))) as { decision?: 'approved' | 'rejected'; reviewNote?: string };
    const decision = body.decision === 'approved' ? 'approved' : 'rejected';
    if (d1) {
      const existing = await d1.prepare('SELECT * FROM developer_requests WHERE id = ?').bind(reqId).first<Record<string, unknown>>();
      if (!existing) return jsonResponse({ error: 'Permohonan tidak ditemukan.' }, 404);
      await d1
        .prepare(`UPDATE developer_requests SET status = ?, reviewer_uid = ?, review_note = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(decision, user.uid, String(body.reviewNote || ''), reqId)
        .run();
      if (decision === 'approved') {
        await d1.prepare(`UPDATE users SET role = 'developer' WHERE uid = ?`).bind(String(existing.user_uid)).run();
      }
      return jsonResponse({ request: { id: reqId, status: decision } });
    }
    const reqItem = store.devRequests.find((r) => r.id === reqId);
    if (!reqItem) return jsonResponse({ error: 'Permohonan tidak ditemukan.' }, 404);
    reqItem.status = decision;
    if (decision === 'approved') {
      const u = store.users.get(reqItem.userUid);
      if (u) u.role = 'developer';
    }
    return jsonResponse({ request: reqItem });
  }

  const adminBlogStatusMatch = path.match(/^\/api\/admin\/blog\/(\d+)\/status$/);
  if (adminBlogStatusMatch && request.method === 'PATCH') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const postId = Number(adminBlogStatusMatch[1]);
    const body = (await request.json().catch(() => ({}))) as { status?: BlogPostEntry['status'] };
    if (d1) {
      await d1.prepare(`UPDATE blog_posts SET status = ? WHERE id = ?`).bind(body.status || 'published', postId).run();
      await kvDeleteKeys(kv, ['cache:blog:public']);
      return jsonResponse({ post: { id: postId, status: body.status || 'published' } });
    }
    const post = store.blogPosts.find((p) => p.id === postId);
    if (!post) return jsonResponse({ error: 'Artikel tidak ditemukan.' }, 404);
    post.status = body.status || 'published';
    await kvDeleteKeys(kv, ['cache:blog:public']);
    return jsonResponse({ post });
  }

  if (path === '/api/admin/moderation/comments' && request.method === 'POST') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const body = (await request.json().catch(() => ({}))) as {
      kind?: 'rating' | 'rating_reply' | 'blog_comment';
      id?: number;
      status?: 'approved' | 'hidden';
    };
    const status = body.status === 'approved' ? 'approved' : 'hidden';
    const id = Number(body.id || 0);
    if (d1) {
      const table =
        body.kind === 'rating'
          ? 'book_ratings'
          : body.kind === 'rating_reply'
            ? 'rating_replies'
            : 'blog_comments';
      await d1.prepare(`UPDATE ${table} SET status = ? WHERE id = ?`).bind(status, id).run();
      return jsonResponse({ ok: true });
    }
    return jsonResponse({ ok: true });
  }

  if (path === '/api/admin/cdn/purge' && request.method === 'POST') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const clearedMemItems = store.mediaBytes.size;
    store.mediaBytes.clear();
    const staticKvCleared = await kvDeleteKeys(kv, [
      'cfg:capabilities',
      'cfg:runtime_overrides',
      'cache:comics:public',
      'cache:blog:public',
    ]);
    const prefixKvCleared =
      (await kvDeleteByPrefix(kv, 'cdn:meta:')) + (await kvDeleteByPrefix(kv, 'cdn:drive:'));
    return jsonResponse({
      result: {
        clearedMemItems,
        clearedKvItems: staticKvCleared + prefixKvCleared,
        clearedDiskFiles: 0,
      },
    });
  }

  if (path === '/api/admin/databases' && request.method === 'POST') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const body = (await request.json().catch(() => ({}))) as {
      name?: string;
      providerType?: DbProviderProfile['providerType'];
      connectionMode?: string;
      hostDisplay?: string;
      envVarRef?: string;
    };
    const name = String(body.name || '').trim();
    const providerType = body.providerType || 'cloudflare_d1';
    const connectionMode = String(body.connectionMode || 'cloudflare_d1_binding');
    const hostMasked = String(body.hostDisplay || `${providerType}://managed`).trim();
    const envVarRef = String(body.envVarRef || 'DB_DRIVER').trim();
    if (!name) return jsonResponse({ error: 'Nama profil wajib diisi.' }, 400);

    if (d1) {
      const res = await d1
        .prepare(
          `INSERT INTO db_providers (name, provider_type, connection_mode, host_masked, env_var_ref, is_active, last_health_status, last_latency_ms) VALUES (?, ?, ?, ?, ?, 0, 'configured', 0)`,
        )
        .bind(name, providerType, connectionMode, hostMasked, envVarRef)
        .run();
      return jsonResponse(
        {
          provider: {
            id: Number(res.meta?.last_row_id || Date.now()),
            name,
            providerType,
            connectionMode,
            hostMasked,
            envVarRef,
            isActive: false,
            lastHealthStatus: 'configured',
            lastLatencyMs: 0,
            configMeta: {},
          },
        },
        201,
      );
    }

    const provider: DbProviderProfile = {
      id: Date.now(),
      name,
      providerType,
      connectionMode,
      hostMasked,
      envVarRef,
      isActive: false,
      lastHealthStatus: 'configured',
      lastLatencyMs: 0,
      configMeta: {},
    };
    store.providers.push(provider);
    return jsonResponse({ provider }, 201);
  }

  const dbTestMatch = path.match(/^\/api\/admin\/databases\/(\d+)\/test$/);
  if (dbTestMatch && request.method === 'POST') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const id = Number(dbTestMatch[1]);
    const start = Date.now();
    if (d1) {
      await d1.prepare('SELECT 1').first();
      const latency = Math.max(1, Date.now() - start);
      const row = await d1.prepare('SELECT * FROM db_providers WHERE id = ?').bind(id).first<Record<string, unknown>>();
      if (!row) return jsonResponse({ error: 'Profil DB tidak ditemukan.' }, 404);
      const pType = String(row.provider_type);
      const status =
        pType === 'cloudflare_d1'
          ? 'healthy'
          : pType === 'prisma_accelerate'
            ? env.PRISMA_ACCELERATE_URL
              ? 'healthy'
              : 'awaiting_env_secret'
            : pType === 'firebase_firestore'
              ? 'ready_client_sdk'
              : env.ORIGIN_API_BASE
                ? 'via_origin_proxy'
                : 'requires_origin_or_d1';
      await d1
        .prepare(`UPDATE db_providers SET last_health_status = ?, last_latency_ms = ?, last_checked_at = datetime('now') WHERE id = ?`)
        .bind(status, latency, id)
        .run();
      return jsonResponse({
        provider: {
          id,
          name: String(row.name),
          providerType: pType,
          connectionMode: String(row.connection_mode),
          hostMasked: String(row.host_masked),
          envVarRef: String(row.env_var_ref),
          isActive: Number(row.is_active) === 1,
          lastHealthStatus: status,
          lastLatencyMs: latency,
          configMeta: {},
        },
      });
    }
    const target = store.providers.find((p) => p.id === id);
    if (!target) return jsonResponse({ error: 'Profil DB tidak ditemukan.' }, 404);
    target.lastHealthStatus = target.providerType === 'sqlite_local' ? 'healthy' : 'edge_standby';
    target.lastLatencyMs = Math.max(1, Date.now() - start);
    return jsonResponse({ provider: target });
  }

  const dbActivateMatch = path.match(/^\/api\/admin\/databases\/(\d+)\/activate$/);
  if (dbActivateMatch && request.method === 'POST') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const id = Number(dbActivateMatch[1]);
    if (d1) {
      await d1.prepare('UPDATE db_providers SET is_active = 0').run();
      await d1.prepare('UPDATE db_providers SET is_active = 1 WHERE id = ?').bind(id).run();
      const overview = await d1GetAdminOverview(d1);
      return jsonResponse({ providers: overview.providers });
    }
    store.providers.forEach((p) => {
      p.isActive = p.id === id;
    });
    return jsonResponse({ providers: store.providers });
  }

  const dbDeleteMatch = path.match(/^\/api\/admin\/databases\/(\d+)$/);
  if (dbDeleteMatch && request.method === 'DELETE') {
    if (!user || user.role !== 'admin') return jsonResponse({ error: 'Akses ditolak.' }, 403);
    const id = Number(dbDeleteMatch[1]);
    if (d1) {
      await d1.prepare('DELETE FROM db_providers WHERE id = ? AND is_active = 0').bind(id).run();
      return jsonResponse({ deleted: true });
    }
    store.providers = store.providers.filter((p) => p.id !== id || p.isActive);
    return jsonResponse({ deleted: true });
  }

  // --- AI ENDPOINTS ---
  if (path === '/api/ai/gemma-guide' && request.method === 'POST') {
    const caps = d1 ? await d1GetCapabilities(d1) : store.capabilities;
    if (!caps.aiMasterEnabled) {
      return jsonResponse({ error: 'Fitur AI sedang dinonaktifkan oleh Admin Server.' }, 403);
    }
    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: 'GEMINI_API_KEY belum diset di Worker/Functions.' }, 500);
    }
    const body = (await request.json().catch(() => ({}))) as {
      modelVariant?: string;
      message?: string;
    };
    const model = body.modelVariant === 'gemma-3-27b-it' ? 'gemma-3-27b-it' : 'gemma-3-4b-it';
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    const res = await ai.models.generateContent({
      model,
      contents: String(body.message || ''),
    });
    return jsonResponse({ reply: res.text || '', modelUsed: model });
  }

  if (path === '/api/ai/search-grounding' && request.method === 'POST') {
    if (!user || (user.role !== 'developer' && user.role !== 'admin')) {
      return jsonResponse({ error: 'Akses ditolak.' }, 403);
    }
    const caps = d1 ? await d1GetCapabilities(d1) : store.capabilities;
    if (!caps.aiMasterEnabled) {
      return jsonResponse({ error: 'Fitur AI sedang dinonaktifkan oleh Admin Server.' }, 403);
    }
    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: 'GEMINI_API_KEY belum diset di Worker/Functions.' }, 500);
    }
    const body = (await request.json().catch(() => ({}))) as { query?: string; lang?: string };
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    const res = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-preview',
      contents: `Riset ringkas (${body.lang === 'en' ? 'English' : 'Bahasa Indonesia'}) untuk artikel edukasi/komik: ${String(body.query || '')}`,
      config: { tools: [{ googleSearch: {} }] },
    });
    return jsonResponse({ summary: res.text || '', sources: [] });
  }

  return jsonResponse(
    {
      error: `Endpoint ${path} tidak ditemukan pada runtime ${runtimeName}.`,
    },
    404,
  );
}
