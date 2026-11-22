import { GoogleGenAI } from '@google/genai';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_BOOK_CUSTOMIZATION,
  DEFAULT_SEED_BLOG_POSTS,
  DEFAULT_SEED_COMICS,
} from './seedData';
import type {
  BlogCommentEntry,
  BlogPostEntry,
  BookRatingEntry,
  ComicBookData,
  DbUserProfile,
  LeaderboardEntry,
  RatingReplyEntry,
  SystemCapabilities,
  UserGamificationStats,
  UserRole,
  UserStoryForkData,
} from '../types/comic';

export interface EdgeRuntimeEnv {
  GEMINI_API_KEY?: string;
  PRISMA_ACCELERATE_URL?: string;
  ORIGIN_API_BASE?: string;
  OWNER_ADMIN_EMAIL?: string;
}

const DEFAULT_OWNER_EMAIL = 'rohmanrudiyanto.1974@gmail.com';
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface JwkEntry extends JsonWebKey {
  kid?: string;
}

let cachedJwks: { keys: JwkEntry[]; fetchedAt: number } | null = null;

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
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

async function getFirebaseJwks(forceRefresh = false): Promise<JwkEntry[]> {
  if (!forceRefresh && cachedJwks && Date.now() - cachedJwks.fetchedAt < 3600_000) {
    return cachedJwks.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error('Gagal mengambil kunci publik Firebase JWKS.');
  }
  const data = (await res.json()) as { keys?: JwkEntry[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedJwks = { keys, fetchedAt: Date.now() };
  return keys;
}

export async function verifyFirebaseIdTokenEdge(
  token: string,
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

  let keys = await getFirebaseJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getFirebaseJwks(true);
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

// Ephemeral edge store seeded identically to PostgreSQL seedData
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
  capabilities: SystemCapabilities;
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
    capabilities: {
      aiMasterEnabled: true,
      aiDocSummaryEnabled: true,
      effectiveDocAiEnabled: true,
      bookPublishPolicy: 'moderation_first',
      blogCreatePolicy: 'admin_dev',
      commentPolicy: 'open_logged_in',
    },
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
    weeklyActivity: [
      { date: todayStr, label: todayStr.slice(5), pagesRead: 0, xpEarned: 20 },
    ],
    updatedAt: new Date().toISOString(),
  };
  store.gamification.set(user.uid, stats);
  return stats;
}

async function resolveOptionalUser(
  request: Request,
  store: EdgeStore,
  env: EdgeRuntimeEnv,
): Promise<{ user: DbUserProfile | null; authError?: string }> {
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { user: null };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return { user: null };
  try {
    const verified = await verifyFirebaseIdTokenEdge(token);
    return { user: getOrCreateEdgeUser(store, verified, env) };
  } catch (err: unknown) {
    return {
      user: null,
      authError: err instanceof Error ? err.message : 'Sesi login tidak valid.',
    };
  }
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

  // If an origin backend URL is configured, proxy all non-health API requests cleanly
  if (env.ORIGIN_API_BASE && path !== '/api/health') {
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

  const store = getEdgeStore();

  if (path === '/api/health') {
    return jsonResponse({
      ok: true,
      runtime: runtimeName,
      edgeDbMode: env.PRISMA_ACCELERATE_URL ? 'prisma-accelerate' : 'edge-seed-store',
      cdnEdgeCache: true,
    });
  }

  if (path === '/api/system/capabilities' && request.method === 'GET') {
    return jsonResponse({ capabilities: store.capabilities });
  }

  const { user, authError } = await resolveOptionalUser(request, store, env);

  if (path === '/api/auth/me') {
    if (!user) {
      return jsonResponse({ error: authError || 'Autentikasi diperlukan.' }, 401);
    }
    return jsonResponse({ user });
  }

  if (path === '/api/auth/preferences' && request.method === 'PATCH') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const body = (await request.json().catch(() => ({}))) as { preferredLang?: string };
    user.preferredLang = body.preferredLang === 'en' ? 'en' : 'id';
    return jsonResponse({ user });
  }

  if (path === '/api/auth/backup-preference' && request.method === 'PATCH') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const body = (await request.json().catch(() => ({}))) as { backupPreferenceMode?: string };
    user.backupPreferenceMode =
      body.backupPreferenceMode === 'custom_dev' ? 'custom_dev' : 'default_global';
    return jsonResponse({ user });
  }

  if (path === '/api/comics' && request.method === 'GET') {
    const items = store.comics.map((c) => {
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
    return jsonResponse({ comics: items });
  }

  const comicDetailMatch = path.match(/^\/api\/comics\/([^/]+)$/);
  if (comicDetailMatch && request.method === 'GET') {
    const slugOrId = decodeURIComponent(comicDetailMatch[1]);
    const comic =
      store.comics.find((c) => String(c.id) === slugOrId || c.slug === slugOrId) || null;
    if (!comic) {
      return jsonResponse({ error: 'Komik tidak ditemukan.' }, 404);
    }
    return jsonResponse({
      comic: {
        ...comic,
        forks: store.forks.get(comic.id) || [],
      },
    });
  }

  const comicForkMatch = path.match(/^\/api\/comics\/(\d+)\/fork$/);
  if (comicForkMatch && request.method === 'POST') {
    const comicId = Number(comicForkMatch[1]);
    const body = (await request.json().catch(() => ({}))) as {
      parentPageNumber?: number;
      branchTitle?: string;
      userPrompt?: string;
    };
    const newFork: UserStoryForkData = {
      id: Date.now(),
      comicId,
      parentPageNumber: Number(body.parentPageNumber || 1),
      authorUid: user?.uid || 'guest-reader',
      authorName: user?.displayName || 'Pembaca Tamu',
      playerPrompt: String(body.userPrompt || body.branchTitle || ''),
      branchTitle: String(body.branchTitle || 'Cabang Pembaca'),
      panels: [
        {
          id: `fork-${Date.now()}`,
          caption: body.branchTitle || 'Adegan Lanjutan',
          speaker: user?.displayName || 'Narator',
          dialogue: body.userPrompt || 'Petualangan berlanjut di halaman berikutnya.',
          imageUrl: '/src/assets/images/panel_secret_archive_1795317507268.jpg',
          aspectRatio: '3:4',
        },
      ],
      choices: [],
      createdAt: new Date().toISOString(),
    };
    const existing = store.forks.get(comicId) || [];
    store.forks.set(comicId, [newFork, ...existing]);
    return jsonResponse({ fork: newFork }, 201);
  }

  const comicRatingsMatch = path.match(/^\/api\/comics\/(\d+)\/ratings$/);
  if (comicRatingsMatch) {
    const comicId = Number(comicRatingsMatch[1]);
    if (request.method === 'GET') {
      return jsonResponse({ ratings: store.ratings.get(comicId) || [] });
    }
    if (request.method === 'POST') {
      if (!user) return jsonResponse({ error: 'Masuk dengan Google untuk memberi ulasan.' }, 401);
      const body = (await request.json().catch(() => ({}))) as {
        rating?: number;
        stars?: number;
        reviewText?: string;
      };
      const entry: BookRatingEntry = {
        id: Date.now(),
        comicId,
        userUid: user.uid,
        userName: user.displayName,
        userRole: user.role,
        rating: Math.max(1, Math.min(5, Number(body.rating || body.stars || 5))),
        reviewText: String(body.reviewText || '').trim(),
        status: 'approved',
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
      body: String(body.body || '').trim(),
      status: 'approved',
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

  if (path === '/api/blog' && request.method === 'GET') {
    return jsonResponse({ posts: store.blogPosts });
  }

  const blogDetailMatch = path.match(/^\/api\/blog\/([^/]+)$/);
  if (blogDetailMatch && request.method === 'GET') {
    const slugOrId = decodeURIComponent(blogDetailMatch[1]);
    const post = store.blogPosts.find(
      (p) => String(p.id) === slugOrId || p.slug === slugOrId,
    );
    if (!post) return jsonResponse({ error: 'Artikel tidak ditemukan.' }, 404);
    post.viewsCount += 1;
    return jsonResponse({
      post: {
        ...post,
        comments: store.blogComments.get(post.id) || [],
      },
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
    const comment: BlogCommentEntry = {
      id: Date.now(),
      postId,
      parentCommentId: body.parentCommentId ?? null,
      authorUid: user.uid,
      authorName: user.displayName,
      authorRole: user.role,
      body: String(body.body || '').trim(),
      status: 'approved',
      createdAt: new Date().toISOString(),
    };
    const existing = store.blogComments.get(postId) || [];
    store.blogComments.set(postId, [...existing, comment]);
    return jsonResponse({ comment }, 201);
  }

  if (path === '/api/leaderboard' && request.method === 'GET') {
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
    const stats = getOrCreateStats(store, user);
    return jsonResponse({
      stats,
      bookmarkIds: store.bookmarks.get(user.uid) || [],
      readProgress: [],
      solvedBlockIds: store.solvedBlocks.get(user.uid) || [],
      developerRequests: [],
    });
  }

  const bookmarkMatch = path.match(/^\/api\/reader\/bookmarks\/(\d+)$/);
  if (bookmarkMatch && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
    const comicId = Number(bookmarkMatch[1]);
    const current = store.bookmarks.get(user.uid) || [];
    const exists = current.includes(comicId);
    const next = exists ? current.filter((id) => id !== comicId) : [...current, comicId];
    store.bookmarks.set(user.uid, next);
    return jsonResponse({ bookmarked: !exists, bookmarkIds: next });
  }

  if (path === '/api/reader/progress' && request.method === 'POST') {
    if (!user) return jsonResponse({ error: 'Autentikasi diperlukan.' }, 401);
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
    const key = `${body.comicId || 0}:${body.blockId || ''}`;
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
    const sessionKey = `${user.uid}:${sessionMatch[1]}`;
    if (request.method === 'GET') {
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
      store.sessions.set(sessionKey, session);
      return jsonResponse({ session });
    }
  }

  if (path === '/api/ai/gemma-guide' && request.method === 'POST') {
    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: 'GEMINI_API_KEY belum diset di Worker/Functions.' }, 500);
    }
    const body = (await request.json().catch(() => ({}))) as {
      modelVariant?: string;
      message?: string;
    };
    const model =
      body.modelVariant === 'gemma-3-27b-it' ? 'gemma-3-27b-it' : 'gemma-3-4b-it';
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    const res = await ai.models.generateContent({
      model,
      contents: String(body.message || ''),
    });
    return jsonResponse({ reply: res.text || '', modelUsed: model });
  }

  return jsonResponse(
    {
      error: `Endpoint ${path} memerlukan server Node.js/PostgreSQL penuh (atau atur ORIGIN_API_BASE pada deployment edge).`,
    },
    501,
  );
}
