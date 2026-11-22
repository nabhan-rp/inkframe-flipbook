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
  BookCustomization,
  BookPublishPolicy,
  BookRatingEntry,
  CdnAssetEntry,
  ComicBookData,
  ComicPageData,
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

export interface D1PreparedStatementLike {
  bind: (...values: unknown[]) => D1PreparedStatementLike;
  first: <T = Record<string, unknown>>(colName?: string) => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>;
  run: () => Promise<{ success: boolean; meta?: { last_row_id?: number; changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare: (query: string) => D1PreparedStatementLike;
  batch?: <T = unknown>(statements: D1PreparedStatementLike[]) => Promise<T[]>;
}

export interface R2BucketLike {
  put: (
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } },
  ) => Promise<unknown>;
  get: (key: string) => Promise<{
    arrayBuffer: () => Promise<ArrayBuffer>;
    body: ReadableStream | null;
    httpMetadata?: { contentType?: string };
    size?: number;
    etag?: string;
  } | null>;
  delete?: (key: string) => Promise<void>;
}

const DEFAULT_OWNER_EMAIL = 'rohmanrudiyanto.1974@gmail.com';
const d1SeededCache = new WeakSet<object>();

function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const D1_DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, email TEXT NOT NULL, display_name TEXT NOT NULL DEFAULT 'Reader', role TEXT NOT NULL DEFAULT 'user', preferred_lang TEXT NOT NULL DEFAULT 'id', backup_preference_mode TEXT NOT NULL DEFAULT 'default_global', created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS comics (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, title_en TEXT NOT NULL DEFAULT '', synopsis TEXT NOT NULL, synopsis_en TEXT NOT NULL DEFAULT '', genre TEXT NOT NULL DEFAULT 'Misteri', cover_image_url TEXT NOT NULL DEFAULT '', author_uid TEXT NOT NULL, author_name TEXT NOT NULL DEFAULT 'Studio InkFrame', status TEXT NOT NULL DEFAULT 'published', allow_user_story_fork INTEGER NOT NULL DEFAULT 1, initial_state_json TEXT NOT NULL DEFAULT '{}', customization_json TEXT NOT NULL DEFAULT '{}', pages_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS user_story_forks (id INTEGER PRIMARY KEY AUTOINCREMENT, comic_id INTEGER NOT NULL, parent_page_number INTEGER NOT NULL, author_uid TEXT NOT NULL, author_name TEXT NOT NULL DEFAULT 'Pemain', player_prompt TEXT NOT NULL, branch_title TEXT NOT NULL, panels_json TEXT NOT NULL DEFAULT '[]', choices_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS play_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, comic_id INTEGER NOT NULL, user_uid TEXT NOT NULL, current_page_number INTEGER NOT NULL DEFAULT 1, variables_json TEXT NOT NULL DEFAULT '{}', history_json TEXT NOT NULL DEFAULT '[1]', updated_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(comic_id, user_uid))`,
  `CREATE TABLE IF NOT EXISTS user_bookmarks (id INTEGER PRIMARY KEY AUTOINCREMENT, user_uid TEXT NOT NULL, comic_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(user_uid, comic_id))`,
  `CREATE TABLE IF NOT EXISTS user_gamification (user_uid TEXT PRIMARY KEY, display_name TEXT NOT NULL DEFAULT 'Pembaca', xp INTEGER NOT NULL DEFAULT 20, level INTEGER NOT NULL DEFAULT 1, pages_read INTEGER NOT NULL DEFAULT 0, quizzes_solved INTEGER NOT NULL DEFAULT 0, forks_created INTEGER NOT NULL DEFAULT 0, books_completed INTEGER NOT NULL DEFAULT 0, streak_days INTEGER NOT NULL DEFAULT 1, badges_json TEXT NOT NULL DEFAULT '["Pembaca Perdana"]', weekly_activity_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS solved_edu_blocks (id INTEGER PRIMARY KEY AUTOINCREMENT, user_uid TEXT NOT NULL, comic_id INTEGER NOT NULL, block_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(user_uid, comic_id, block_id))`,
  `CREATE TABLE IF NOT EXISTS developer_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, user_uid TEXT NOT NULL, user_email TEXT NOT NULL, user_name TEXT NOT NULL, reason TEXT NOT NULL, portfolio_note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', reviewer_uid TEXT, review_note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS book_ratings (id INTEGER PRIMARY KEY AUTOINCREMENT, comic_id INTEGER NOT NULL, user_uid TEXT NOT NULL, user_name TEXT NOT NULL, user_role TEXT NOT NULL DEFAULT 'user', rating INTEGER NOT NULL DEFAULT 5, review_text TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'approved', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS rating_replies (id INTEGER PRIMARY KEY AUTOINCREMENT, rating_id INTEGER NOT NULL, comic_id INTEGER NOT NULL, parent_reply_id INTEGER, author_uid TEXT NOT NULL, author_name TEXT NOT NULL, author_role TEXT NOT NULL DEFAULT 'user', body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'approved', created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS blog_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Berita', cover_image_url TEXT NOT NULL DEFAULT '', excerpt TEXT NOT NULL DEFAULT '', content_html TEXT NOT NULL, author_uid TEXT NOT NULL, author_name TEXT NOT NULL, author_role TEXT NOT NULL DEFAULT 'admin', status TEXT NOT NULL DEFAULT 'published', views_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS blog_comments (id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, parent_comment_id INTEGER, author_uid TEXT NOT NULL, author_name TEXT NOT NULL, author_role TEXT NOT NULL DEFAULT 'user', body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'approved', created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS cdn_assets (id INTEGER PRIMARY KEY AUTOINCREMENT, asset_key TEXT NOT NULL UNIQUE, owner_uid TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'r2', file_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, remote_key TEXT NOT NULL, drive_file_id TEXT NOT NULL DEFAULT '', public_url TEXT NOT NULL DEFAULT '', proxy_url TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS backup_targets (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_uid TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'global', provider TEXT NOT NULL DEFAULT 'r2', name TEXT NOT NULL, config_public_json TEXT NOT NULL DEFAULT '{}', is_default INTEGER NOT NULL DEFAULT 0, last_status TEXT NOT NULL DEFAULT 'configured', last_tested_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS backup_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, target_id INTEGER NOT NULL, owner_uid TEXT NOT NULL, comic_id INTEGER, comic_title TEXT, file_name TEXT NOT NULL, remote_object_key TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, checksum_sha256 TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'completed', payload_text TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS system_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS db_providers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, provider_type TEXT NOT NULL, connection_mode TEXT NOT NULL, host_masked TEXT NOT NULL, env_var_ref TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 0, last_health_status TEXT NOT NULL DEFAULT 'configured', last_latency_ms INTEGER NOT NULL DEFAULT 0, config_meta_json TEXT NOT NULL DEFAULT '{}', last_checked_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_uid TEXT NOT NULL, actor_email TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
];

export async function ensureD1Seeded(db: D1DatabaseLike): Promise<void> {
  if (d1SeededCache.has(db)) return;

  for (const ddl of D1_DDL_STATEMENTS) {
    await db.prepare(ddl).run();
  }

  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM comics').first<{ cnt: number }>();
  if (!countRow || Number(countRow.cnt || 0) === 0) {
    for (const seed of DEFAULT_SEED_COMICS) {
      await db
        .prepare(
          `INSERT INTO comics (slug, title, title_en, synopsis, synopsis_en, genre, cover_image_url, author_uid, author_name, status, allow_user_story_fork, initial_state_json, customization_json, pages_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          seed.slug,
          seed.title,
          seed.titleEn,
          seed.synopsis,
          seed.synopsisEn,
          seed.genre,
          seed.coverImageUrl,
          seed.authorUid,
          seed.authorName,
          seed.status,
          seed.allowUserStoryFork ? 1 : 0,
          JSON.stringify(seed.initialState || {}),
          JSON.stringify(seed.customization || DEFAULT_BOOK_CUSTOMIZATION),
          JSON.stringify(seed.pages || []),
        )
        .run();
    }
  }

  const blogCount = await db.prepare('SELECT COUNT(*) AS cnt FROM blog_posts').first<{ cnt: number }>();
  if (!blogCount || Number(blogCount.cnt || 0) === 0) {
    for (const post of DEFAULT_SEED_BLOG_POSTS) {
      await db
        .prepare(
          `INSERT INTO blog_posts (slug, title, category, cover_image_url, excerpt, content_html, author_uid, author_name, author_role, status, views_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', 120)`,
        )
        .bind(
          post.slug,
          post.title,
          post.category,
          post.coverImageUrl,
          post.excerpt,
          post.contentHtml,
          post.authorUid,
          post.authorName,
          post.authorRole,
        )
        .run();
    }
  }

  const provCount = await db.prepare('SELECT COUNT(*) AS cnt FROM db_providers').first<{ cnt: number }>();
  if (!provCount || Number(provCount.cnt || 0) === 0) {
    for (const p of DEFAULT_SEED_PROVIDERS) {
      const isD1 = p.providerType === 'cloudflare_d1';
      await db
        .prepare(
          `INSERT INTO db_providers (name, provider_type, connection_mode, host_masked, env_var_ref, is_active, last_health_status, last_latency_ms, config_meta_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          p.name,
          p.providerType,
          p.connectionMode,
          p.hostMasked,
          p.envVarRef,
          isD1 ? 1 : 0,
          isD1 ? 'healthy' : 'configured',
          isD1 ? 3 : 0,
          JSON.stringify(p.configMeta || {}),
        )
        .run();
    }
  }

  const capsRow = await db
    .prepare(`SELECT setting_value FROM system_settings WHERE setting_key = 'capabilities'`)
    .first<{ setting_value: string }>();
  if (!capsRow) {
    const defaultCaps: SystemCapabilities = {
      aiMasterEnabled: true,
      aiDocSummaryEnabled: true,
      effectiveDocAiEnabled: true,
      bookPublishPolicy: 'moderation_first',
      blogCreatePolicy: 'admin_dev',
      commentPolicy: 'open_logged_in',
    };
    await db
      .prepare(`INSERT OR IGNORE INTO system_settings (setting_key, setting_value) VALUES ('capabilities', ?)`)
      .bind(JSON.stringify(defaultCaps))
      .run();
  }

  d1SeededCache.add(db);
}

export async function d1UpsertUser(
  db: D1DatabaseLike,
  authInfo: { uid: string; email: string; displayName: string },
  ownerEmailEnv?: string,
): Promise<DbUserProfile> {
  const ownerEmail = (ownerEmailEnv || DEFAULT_OWNER_EMAIL).toLowerCase();
  const isOwner = authInfo.email.toLowerCase() === ownerEmail;

  const existing = await db
    .prepare('SELECT * FROM users WHERE uid = ?')
    .bind(authInfo.uid)
    .first<Record<string, unknown>>();

  if (existing) {
    const nextRole = isOwner ? 'admin' : String(existing.role || 'user');
    await db
      .prepare('UPDATE users SET email = ?, display_name = ?, role = ? WHERE uid = ?')
      .bind(authInfo.email, authInfo.displayName, nextRole, authInfo.uid)
      .run();
    return {
      id: Number(existing.id),
      uid: authInfo.uid,
      email: authInfo.email,
      displayName: authInfo.displayName,
      role: nextRole as UserRole,
      preferredLang: existing.preferred_lang === 'en' ? 'en' : 'id',
      backupPreferenceMode:
        existing.backup_preference_mode === 'custom_dev' ? 'custom_dev' : 'default_global',
      createdAt: String(existing.created_at || ''),
    };
  }

  const role: UserRole = isOwner ? 'admin' : 'user';
  const res = await db
    .prepare(`INSERT INTO users (uid, email, display_name, role) VALUES (?, ?, ?, ?)`)
    .bind(authInfo.uid, authInfo.email, authInfo.displayName, role)
    .run();

  return {
    id: Number(res.meta?.last_row_id || 1),
    uid: authInfo.uid,
    email: authInfo.email,
    displayName: authInfo.displayName,
    role,
    preferredLang: 'id',
    backupPreferenceMode: 'default_global',
    createdAt: new Date().toISOString(),
  };
}

export async function d1GetCapabilities(db: D1DatabaseLike): Promise<SystemCapabilities> {
  const row = await db
    .prepare(`SELECT setting_value FROM system_settings WHERE setting_key = 'capabilities'`)
    .first<{ setting_value: string }>();
  const parsed = safeJson<Partial<SystemCapabilities>>(row?.setting_value, {});
  const aiMasterEnabled = parsed.aiMasterEnabled !== false;
  const aiDocSummaryEnabled = parsed.aiDocSummaryEnabled !== false;
  return {
    aiMasterEnabled,
    aiDocSummaryEnabled,
    effectiveDocAiEnabled: aiMasterEnabled && aiDocSummaryEnabled,
    bookPublishPolicy: parsed.bookPublishPolicy || 'moderation_first',
    blogCreatePolicy: parsed.blogCreatePolicy || 'admin_dev',
    commentPolicy: parsed.commentPolicy || 'open_logged_in',
  };
}

export async function d1SetCapabilities(
  db: D1DatabaseLike,
  patch: Partial<SystemCapabilities>,
): Promise<SystemCapabilities> {
  const current = await d1GetCapabilities(db);
  const next: SystemCapabilities = {
    aiMasterEnabled: patch.aiMasterEnabled ?? current.aiMasterEnabled,
    aiDocSummaryEnabled: patch.aiDocSummaryEnabled ?? current.aiDocSummaryEnabled,
    effectiveDocAiEnabled:
      (patch.aiMasterEnabled ?? current.aiMasterEnabled) &&
      (patch.aiDocSummaryEnabled ?? current.aiDocSummaryEnabled),
    bookPublishPolicy: patch.bookPublishPolicy || current.bookPublishPolicy,
    blogCreatePolicy: patch.blogCreatePolicy || current.blogCreatePolicy,
    commentPolicy: patch.commentPolicy || current.commentPolicy,
  };
  await db
    .prepare(
      `INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES ('capabilities', ?, datetime('now'))
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`,
    )
    .bind(JSON.stringify(next))
    .run();
  return next;
}

export async function d1GetRuntimeOverrides(db: D1DatabaseLike): Promise<Record<string, string>> {
  const row = await db
    .prepare(`SELECT setting_value FROM system_settings WHERE setting_key = 'runtime_overrides'`)
    .first<{ setting_value: string }>();
  return safeJson<Record<string, string>>(row?.setting_value, {});
}

export async function d1SetRuntimeOverrides(
  db: D1DatabaseLike,
  overrides: Record<string, string>,
): Promise<Record<string, string>> {
  const current = await d1GetRuntimeOverrides(db);
  const merged = { ...current, ...overrides };
  await db
    .prepare(
      `INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES ('runtime_overrides', ?, datetime('now'))
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`,
    )
    .bind(JSON.stringify(merged))
    .run();
  return merged;
}

function mapD1Comic(
  row: Record<string, unknown>,
  ratingStats?: { avg: number; count: number },
  forkCount = 0,
): ComicBookData {
  const pages = safeJson<ComicPageData[]>(row.pages_json, []);
  return {
    id: Number(row.id),
    slug: String(row.slug),
    title: String(row.title),
    titleEn: String(row.title_en || row.title),
    synopsis: String(row.synopsis || ''),
    synopsisEn: String(row.synopsis_en || row.synopsis || ''),
    genre: String(row.genre || 'Misteri'),
    coverImageUrl: String(row.cover_image_url || ''),
    authorUid: String(row.author_uid),
    authorName: String(row.author_name || 'Studio InkFrame'),
    status: (row.status as ComicBookData['status']) || 'published',
    allowUserStoryFork: Number(row.allow_user_story_fork) !== 0,
    initialState: safeJson<Record<string, number>>(row.initial_state_json, {}),
    customization: safeJson<BookCustomization>(row.customization_json, DEFAULT_BOOK_CUSTOMIZATION),
    pageCount: pages.length,
    forkCount,
    avgRating: ratingStats ? Number(ratingStats.avg.toFixed(1)) : 5,
    ratingCount: ratingStats?.count ?? 0,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    pages,
  };
}

export async function d1ListComics(
  db: D1DatabaseLike,
  includeAll: boolean,
  requesterUid?: string,
  requesterRole?: UserRole,
): Promise<ComicBookData[]> {
  const { results } = await db.prepare('SELECT * FROM comics ORDER BY id DESC').all<Record<string, unknown>>();
  const ratingsRes = await db
    .prepare(`SELECT comic_id, AVG(rating) AS avg_r, COUNT(*) AS cnt FROM book_ratings WHERE status = 'approved' GROUP BY comic_id`)
    .all<{ comic_id: number; avg_r: number; cnt: number }>();
  const forksRes = await db
    .prepare(`SELECT comic_id, COUNT(*) AS cnt FROM user_story_forks GROUP BY comic_id`)
    .all<{ comic_id: number; cnt: number }>();

  const ratingMap = new Map<number, { avg: number; count: number }>();
  for (const r of ratingsRes.results) {
    ratingMap.set(Number(r.comic_id), { avg: Number(r.avg_r || 5), count: Number(r.cnt || 0) });
  }
  const forkMap = new Map<number, number>();
  for (const f of forksRes.results) {
    forkMap.set(Number(f.comic_id), Number(f.cnt || 0));
  }

  const all = results.map((r) => mapD1Comic(r, ratingMap.get(Number(r.id)), forkMap.get(Number(r.id)) || 0));
  if (includeAll && requesterRole === 'admin') return all;
  if (requesterRole === 'developer' && requesterUid) {
    return all.filter((c) => c.status === 'published' || c.authorUid === requesterUid);
  }
  return all.filter((c) => c.status === 'published');
}

export async function d1GetComicDetail(
  db: D1DatabaseLike,
  slugOrId: string,
): Promise<ComicBookData | null> {
  const row = /^\d+$/.test(slugOrId)
    ? await db.prepare('SELECT * FROM comics WHERE id = ?').bind(Number(slugOrId)).first<Record<string, unknown>>()
    : await db.prepare('SELECT * FROM comics WHERE slug = ?').bind(slugOrId).first<Record<string, unknown>>();
  if (!row) return null;

  const comicId = Number(row.id);
  const { results: forkRows } = await db
    .prepare('SELECT * FROM user_story_forks WHERE comic_id = ? ORDER BY id DESC')
    .bind(comicId)
    .all<Record<string, unknown>>();

  const forks: UserStoryForkData[] = forkRows.map((f) => ({
    id: Number(f.id),
    comicId,
    parentPageNumber: Number(f.parent_page_number),
    authorUid: String(f.author_uid),
    authorName: String(f.author_name),
    playerPrompt: String(f.player_prompt),
    branchTitle: String(f.branch_title),
    panels: safeJson(f.panels_json, []),
    choices: safeJson(f.choices_json, []),
    createdAt: String(f.created_at || ''),
  }));

  const comic = mapD1Comic(row, undefined, forks.length);
  comic.forks = forks;
  return comic;
}

export async function d1CreateComic(
  db: D1DatabaseLike,
  input: Omit<ComicBookData, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<ComicBookData> {
  const pages = Array.isArray(input.pages) ? input.pages : [];
  const res = await db
    .prepare(
      `INSERT INTO comics (slug, title, title_en, synopsis, synopsis_en, genre, cover_image_url, author_uid, author_name, status, allow_user_story_fork, initial_state_json, customization_json, pages_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.slug,
      input.title,
      input.titleEn || input.title,
      input.synopsis,
      input.synopsisEn || input.synopsis,
      input.genre || 'Misteri',
      input.coverImageUrl || '',
      input.authorUid,
      input.authorName,
      input.status,
      input.allowUserStoryFork ? 1 : 0,
      JSON.stringify(input.initialState || {}),
      JSON.stringify(input.customization || DEFAULT_BOOK_CUSTOMIZATION),
      JSON.stringify(pages),
    )
    .run();
  const createdId = Number(res.meta?.last_row_id || 1);
  return (await d1GetComicDetail(db, String(createdId)))!;
}

export async function d1UpdateComic(
  db: D1DatabaseLike,
  comicId: number,
  input: Partial<ComicBookData>,
): Promise<ComicBookData | null> {
  const existing = await d1GetComicDetail(db, String(comicId));
  if (!existing) return null;
  const nextPages = Array.isArray(input.pages) ? input.pages : existing.pages || [];
  await db
    .prepare(
      `UPDATE comics SET title = ?, title_en = ?, synopsis = ?, synopsis_en = ?, genre = ?, cover_image_url = ?, status = ?, allow_user_story_fork = ?, initial_state_json = ?, customization_json = ?, pages_json = ?, updated_at = datetime('now') WHERE id = ?`,
    )
    .bind(
      input.title ?? existing.title,
      input.titleEn ?? existing.titleEn,
      input.synopsis ?? existing.synopsis,
      input.synopsisEn ?? existing.synopsisEn,
      input.genre ?? existing.genre,
      input.coverImageUrl ?? existing.coverImageUrl,
      input.status ?? existing.status,
      (input.allowUserStoryFork ?? existing.allowUserStoryFork) ? 1 : 0,
      JSON.stringify(input.initialState ?? existing.initialState),
      JSON.stringify(input.customization ?? existing.customization ?? DEFAULT_BOOK_CUSTOMIZATION),
      JSON.stringify(nextPages),
      comicId,
    )
    .run();
  return d1GetComicDetail(db, String(comicId));
}

export async function d1GetOrCreateStats(
  db: D1DatabaseLike,
  uid: string,
  displayName: string,
): Promise<UserGamificationStats> {
  const row = await db
    .prepare('SELECT * FROM user_gamification WHERE user_uid = ?')
    .bind(uid)
    .first<Record<string, unknown>>();
  if (row) {
    return {
      userUid: uid,
      displayName: String(row.display_name || displayName),
      xp: Number(row.xp || 20),
      level: Number(row.level || 1),
      pagesRead: Number(row.pages_read || 0),
      quizzesSolved: Number(row.quizzes_solved || 0),
      forksCreated: Number(row.forks_created || 0),
      booksCompleted: Number(row.books_completed || 0),
      streakDays: Number(row.streak_days || 1),
      badges: safeJson<string[]>(row.badges_json, ['Pembaca Perdana']),
      weeklyActivity: safeJson(row.weekly_activity_json, []),
      updatedAt: String(row.updated_at || new Date().toISOString()),
    };
  }
  const todayStr = new Date().toISOString().slice(0, 10);
  const weekly = [{ date: todayStr, label: todayStr.slice(5), pagesRead: 0, xpEarned: 20 }];
  await db
    .prepare(
      `INSERT INTO user_gamification (user_uid, display_name, xp, level, badges_json, weekly_activity_json) VALUES (?, ?, 20, 1, ?, ?)`,
    )
    .bind(uid, displayName, JSON.stringify(['Pembaca Perdana']), JSON.stringify(weekly))
    .run();
  return {
    userUid: uid,
    displayName,
    xp: 20,
    level: 1,
    pagesRead: 0,
    quizzesSolved: 0,
    forksCreated: 0,
    booksCompleted: 0,
    streakDays: 1,
    badges: ['Pembaca Perdana'],
    weeklyActivity: weekly,
    updatedAt: new Date().toISOString(),
  };
}

export async function d1RecordAuditLog(
  db: D1DatabaseLike,
  entry: Omit<AuditLogEntry, 'id' | 'createdAt'>,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_logs (actor_uid, actor_email, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(entry.actorUid, entry.actorEmail, entry.action, entry.targetType, entry.targetId, entry.detail)
    .run();
}

export async function d1GetAdminOverview(db: D1DatabaseLike) {
  const [usersCount, comicsCount, forksCount] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS cnt FROM users').first<{ cnt: number }>(),
    db.prepare('SELECT COUNT(*) AS cnt FROM comics').first<{ cnt: number }>(),
    db.prepare('SELECT COUNT(*) AS cnt FROM user_story_forks').first<{ cnt: number }>(),
  ]);
  const comicPagesRows = await db.prepare('SELECT pages_json FROM comics').all<{ pages_json: string }>();
  const totalPages = comicPagesRows.results.reduce(
    (sum, r) => sum + safeJson<unknown[]>(r.pages_json, []).length,
    0,
  );

  const [usersRes, providersRes, logsRes, devReqRes, pendingPostsRes, pendingRatingsRes, pendingRepliesRes, pendingBlogCommentsRes, caps] =
    await Promise.all([
      db.prepare('SELECT * FROM users ORDER BY id ASC').all<Record<string, unknown>>(),
      db.prepare('SELECT * FROM db_providers ORDER BY is_active DESC, id ASC').all<Record<string, unknown>>(),
      db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 30').all<Record<string, unknown>>(),
      db.prepare('SELECT * FROM developer_requests ORDER BY id DESC').all<Record<string, unknown>>(),
      db.prepare(`SELECT * FROM blog_posts WHERE status = 'pending_review' ORDER BY id DESC`).all<Record<string, unknown>>(),
      db.prepare(`SELECT * FROM book_ratings WHERE status = 'pending_moderation' ORDER BY id DESC`).all<Record<string, unknown>>(),
      db.prepare(`SELECT * FROM rating_replies WHERE status = 'pending_moderation' ORDER BY id DESC`).all<Record<string, unknown>>(),
      db.prepare(`SELECT * FROM blog_comments WHERE status = 'pending_moderation' ORDER BY id DESC`).all<Record<string, unknown>>(),
      d1GetCapabilities(db),
    ]);

  const users: DbUserProfile[] = usersRes.results.map((u) => ({
    id: Number(u.id),
    uid: String(u.uid),
    email: String(u.email),
    displayName: String(u.display_name),
    role: (u.role as UserRole) || 'user',
    preferredLang: u.preferred_lang === 'en' ? 'en' : 'id',
    backupPreferenceMode: u.backup_preference_mode === 'custom_dev' ? 'custom_dev' : 'default_global',
    createdAt: String(u.created_at || ''),
  }));

  const providers: DbProviderProfile[] = providersRes.results.map((p) => ({
    id: Number(p.id),
    name: String(p.name),
    providerType: p.provider_type as DbProviderProfile['providerType'],
    connectionMode: String(p.connection_mode),
    hostMasked: String(p.host_masked),
    envVarRef: String(p.env_var_ref),
    isActive: Number(p.is_active) === 1,
    lastHealthStatus: String(p.last_health_status || 'configured'),
    lastLatencyMs: Number(p.last_latency_ms || 0),
    configMeta: safeJson(p.config_meta_json, {}),
    lastCheckedAt: p.last_checked_at ? String(p.last_checked_at) : undefined,
  }));

  const logs: AuditLogEntry[] = logsRes.results.map((l) => ({
    id: Number(l.id),
    actorUid: String(l.actor_uid),
    actorEmail: String(l.actor_email),
    action: String(l.action),
    targetType: String(l.target_type),
    targetId: String(l.target_id),
    detail: String(l.detail),
    createdAt: String(l.created_at || ''),
  }));

  const developerRequests: DeveloperAccessRequest[] = devReqRes.results.map((r) => ({
    id: Number(r.id),
    userUid: String(r.user_uid),
    userEmail: String(r.user_email),
    userName: String(r.user_name),
    reason: String(r.reason),
    portfolioNote: String(r.portfolio_note || ''),
    status: (r.status as DeveloperAccessRequest['status']) || 'pending',
    reviewerUid: r.reviewer_uid ? String(r.reviewer_uid) : undefined,
    reviewNote: r.review_note ? String(r.review_note) : undefined,
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  }));

  return {
    stats: {
      totalUsers: Number(usersCount?.cnt || users.length),
      totalComics: Number(comicsCount?.cnt || 0),
      totalPages,
      totalForks: Number(forksCount?.cnt || 0),
    },
    users,
    providers,
    logs,
    capabilities: caps,
    developerRequests,
    moderationQueue: {
      pendingComics: [] as ComicBookData[],
      pendingPosts: pendingPostsRes.results.map((p) => ({
        id: Number(p.id),
        slug: String(p.slug),
        title: String(p.title),
        category: String(p.category),
        coverImageUrl: String(p.cover_image_url),
        excerpt: String(p.excerpt),
        contentHtml: String(p.content_html),
        authorUid: String(p.author_uid),
        authorName: String(p.author_name),
        authorRole: (p.author_role as UserRole) || 'user',
        status: (p.status as BlogPostEntry['status']) || 'pending_review',
        viewsCount: Number(p.views_count || 0),
        createdAt: String(p.created_at || ''),
        updatedAt: String(p.updated_at || ''),
      })),
      pendingRatings: pendingRatingsRes.results.map((r) => ({
        id: Number(r.id),
        comicId: Number(r.comic_id),
        userUid: String(r.user_uid),
        userName: String(r.user_name),
        userRole: (r.user_role as UserRole) || 'user',
        rating: Number(r.rating),
        reviewText: String(r.review_text),
        status: (r.status as BookRatingEntry['status']) || 'pending_moderation',
        replies: [],
        createdAt: String(r.created_at || ''),
        updatedAt: String(r.updated_at || ''),
      })),
      pendingReplies: pendingRepliesRes.results.map((rep) => ({
        id: Number(rep.id),
        ratingId: Number(rep.rating_id),
        comicId: Number(rep.comic_id),
        parentReplyId: rep.parent_reply_id ? Number(rep.parent_reply_id) : null,
        authorUid: String(rep.author_uid),
        authorName: String(rep.author_name),
        authorRole: (rep.author_role as UserRole) || 'user',
        body: String(rep.body),
        status: (rep.status as RatingReplyEntry['status']) || 'pending_moderation',
        createdAt: String(rep.created_at || ''),
      })),
      pendingBlogComments: pendingBlogCommentsRes.results.map((bc) => ({
        id: Number(bc.id),
        postId: Number(bc.post_id),
        parentCommentId: bc.parent_comment_id ? Number(bc.parent_comment_id) : null,
        authorUid: String(bc.author_uid),
        authorName: String(bc.author_name),
        authorRole: (bc.author_role as UserRole) || 'user',
        body: String(bc.body),
        status: (bc.status as BlogCommentEntry['status']) || 'pending_moderation',
        createdAt: String(bc.created_at || ''),
      })),
    },
  };
}

export async function d1ListLeaderboard(db: D1DatabaseLike): Promise<LeaderboardEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT g.*, COALESCE(u.role, 'user') AS u_role FROM user_gamification g LEFT JOIN users u ON u.uid = g.user_uid ORDER BY g.xp DESC LIMIT 25`,
    )
    .all<Record<string, unknown>>();
  return results.map((g, idx) => ({
    rank: idx + 1,
    userUid: String(g.user_uid),
    displayName: String(g.display_name || 'Pembaca'),
    role: (g.u_role as UserRole) || 'user',
    xp: Number(g.xp || 0),
    level: Number(g.level || 1),
    pagesRead: Number(g.pages_read || 0),
    quizzesSolved: Number(g.quizzes_solved || 0),
    booksCompleted: Number(g.books_completed || 0),
    streakDays: Number(g.streak_days || 1),
    badges: safeJson<string[]>(g.badges_json, []),
  }));
}

export async function d1ListCdnAssets(
  db: D1DatabaseLike,
  ownerUid: string,
  isAdmin: boolean,
): Promise<CdnAssetEntry[]> {
  const stmt = isAdmin
    ? db.prepare('SELECT * FROM cdn_assets ORDER BY id DESC LIMIT 100')
    : db.prepare('SELECT * FROM cdn_assets WHERE owner_uid = ? ORDER BY id DESC LIMIT 100').bind(ownerUid);
  const { results } = await stmt.all<Record<string, unknown>>();
  return results.map((a) => ({
    id: Number(a.id),
    assetKey: String(a.asset_key),
    ownerUid: String(a.owner_uid),
    provider: (a.provider as BackupProviderType) || 'r2',
    fileName: String(a.file_name),
    mimeType: String(a.mime_type),
    sizeBytes: Number(a.size_bytes || 0),
    remoteKey: String(a.remote_key),
    driveFileId: String(a.drive_file_id || ''),
    publicUrl: String(a.public_url || ''),
    proxyUrl: String(a.proxy_url),
    createdAt: String(a.created_at || ''),
  }));
}

export async function d1ListBackupsOverview(
  db: D1DatabaseLike,
  ownerUid: string,
  isAdmin: boolean,
): Promise<{ targets: BackupTargetConfig[]; snapshots: BackupSnapshotEntry[] }> {
  const tStmt = isAdmin
    ? db.prepare('SELECT * FROM backup_targets ORDER BY id DESC')
    : db
        .prepare(`SELECT * FROM backup_targets WHERE scope = 'global' OR owner_uid = ? ORDER BY id DESC`)
        .bind(ownerUid);
  const sStmt = isAdmin
    ? db.prepare('SELECT * FROM backup_snapshots ORDER BY id DESC LIMIT 50')
    : db.prepare('SELECT * FROM backup_snapshots WHERE owner_uid = ? ORDER BY id DESC LIMIT 50').bind(ownerUid);

  const [tRes, sRes] = await Promise.all([
    tStmt.all<Record<string, unknown>>(),
    sStmt.all<Record<string, unknown>>(),
  ]);

  const targets: BackupTargetConfig[] = tRes.results.map((t) => ({
    id: Number(t.id),
    ownerUid: String(t.owner_uid),
    scope: (t.scope as BackupScopeMode) || 'global',
    provider: (t.provider as BackupProviderType) || 'r2',
    name: String(t.name),
    configPublic: safeJson(t.config_public_json, {}),
    hasCredentials: true,
    credentialsHashPreview: 'edge-binding',
    isDefault: Number(t.is_default) === 1,
    lastStatus: String(t.last_status || 'configured'),
    lastTestedAt: t.last_tested_at ? String(t.last_tested_at) : undefined,
    createdAt: String(t.created_at || ''),
  }));

  const snapshots: BackupSnapshotEntry[] = sRes.results.map((s) => ({
    id: Number(s.id),
    targetId: Number(s.target_id),
    ownerUid: String(s.owner_uid),
    comicId: s.comic_id ? Number(s.comic_id) : null,
    comicTitle: s.comic_title ? String(s.comic_title) : undefined,
    fileName: String(s.file_name),
    remoteObjectKey: String(s.remote_object_key),
    sizeBytes: Number(s.size_bytes || 0),
    checksumSha256: String(s.checksum_sha256),
    status: String(s.status || 'completed'),
    createdAt: String(s.created_at || ''),
  }));

  return { targets, snapshots };
}
