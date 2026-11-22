import fs from 'node:fs/promises';
import path from 'node:path';
import { decryptSecretJson, encryptSecretJson } from '../lib/cryptoVault.ts';
import {
  DEFAULT_BOOK_CUSTOMIZATION,
  DEFAULT_SEED_BLOG_POSTS,
  DEFAULT_SEED_COMICS,
  DEFAULT_SEED_PROVIDERS,
} from '../lib/seedData.ts';
import type {
  AppLang,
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
  ComicChoice,
  ComicPageData,
  ComicPanel,
  CommentPolicy,
  DbProviderProfile,
  DbUserProfile,
  DeveloperAccessRequest,
  DeveloperBackupPreference,
  GoogleDriveBindingInfo,
  GoogleDriveBindMode,
  GoogleDriveVisibilityMode,
  LeaderboardEntry,
  PageEduBlock,
  PageLayoutType,
  PageTextBox,
  RatingReplyEntry,
  SystemCapabilities,
  TransitionStyle,
  UserBookmarkEntry,
  UserGamificationStats,
  UserRole,
  UserStoryForkData,
  WeeklyActivityPoint,
} from '../types/comic.ts';

const OWNER_ADMIN_EMAIL = 'rohmanrudiyanto.1974@gmail.com';
const STORE_DIR = path.resolve(process.cwd(), '.inkframe-data');
const STORE_FILE = path.join(STORE_DIR, 'inkframe-db.json');

interface StoredUserRow {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  preferredLang: AppLang;
  backupPreferenceMode: DeveloperBackupPreference;
  createdAt: string;
}

interface StoredComicRow {
  id: number;
  slug: string;
  title: string;
  titleEn: string;
  synopsis: string;
  synopsisEn: string;
  genre: string;
  coverImageUrl: string;
  authorUid: string;
  authorName: string;
  status: ComicBookData['status'];
  allowUserStoryFork: boolean;
  initialState: Record<string, number>;
  customization?: BookCustomization;
  createdAt: string;
  updatedAt: string;
}

interface StoredPageRow {
  id: number;
  comicId: number;
  pageNumber: number;
  chapterTitle: string;
  layoutType: PageLayoutType;
  panels: ComicPanel[];
  textBoxes?: PageTextBox[];
  eduBlocks?: PageEduBlock[];
  transitionStyle?: TransitionStyle;
  choices: ComicChoice[];
  isEnding: boolean;
  endingLabel: string;
}

interface StoredForkRow {
  id: number;
  comicId: number;
  parentPageNumber: number;
  authorUid: string;
  authorName: string;
  playerPrompt: string;
  branchTitle: string;
  panels: ComicPanel[];
  choices: ComicChoice[];
  createdAt: string;
}

interface StoredPlaySessionRow {
  id: number;
  comicId: number;
  userUid: string;
  currentPageNumber: number;
  variables: Record<string, number>;
  history: number[];
  updatedAt: string;
}

interface StoredDbProviderRow {
  id: number;
  name: string;
  providerType: DbProviderProfile['providerType'];
  connectionMode: string;
  hostMasked: string;
  envVarRef: string;
  isActive: boolean;
  lastHealthStatus: string;
  lastLatencyMs: number;
  configMeta: Record<string, string | boolean | number>;
  lastCheckedAt: string;
}

interface StoredAuditRow {
  id: number;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  createdAt: string;
}

interface StoredBackupTargetRow {
  id: number;
  ownerUid: string;
  scope: BackupScopeMode;
  provider: BackupProviderType;
  name: string;
  configPublic: BackupTargetConfig['configPublic'];
  credentialsEncrypted: string;
  credentialsHash: string;
  isDefault: boolean;
  lastStatus: string;
  lastTestedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredDriveBindingRow {
  id: number;
  ownerUid: string;
  scope: BackupScopeMode;
  bindMode: GoogleDriveBindMode;
  boundEmail: string;
  visibilityMode: GoogleDriveVisibilityMode;
  folderId: string;
  tokenEncrypted: string;
  tokenHash: string;
  expiresAt?: string;
  updatedAt: string;
}

interface StoredBackupSnapshotRow {
  id: number;
  targetId: number;
  ownerUid: string;
  comicId: number | null;
  fileName: string;
  remoteObjectKey: string;
  sizeBytes: number;
  checksumSha256: string;
  status: string;
  payloadFallback: string;
  createdAt: string;
}

interface StoredSystemSettings {
  ai_master_enabled: boolean;
  ai_doc_summary_enabled: boolean;
  book_publish_policy: BookPublishPolicy;
  blog_create_policy: BlogCreatePolicy;
  comment_policy: CommentPolicy;
}

interface StoredBookRatingRow {
  id: number;
  comicId: number;
  userUid: string;
  userName: string;
  userRole: UserRole;
  rating: number;
  reviewText: string;
  status: BookRatingEntry['status'];
  createdAt: string;
  updatedAt: string;
}

interface StoredRatingReplyRow {
  id: number;
  ratingId: number;
  comicId: number;
  parentReplyId: number | null;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  status: RatingReplyEntry['status'];
  createdAt: string;
}

interface StoredBlogPostRow {
  id: number;
  slug: string;
  title: string;
  category: string;
  coverImageUrl: string;
  excerpt: string;
  contentHtml: string;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  status: BlogPostEntry['status'];
  viewsCount: number;
  createdAt: string;
  updatedAt: string;
}

interface StoredBlogCommentRow {
  id: number;
  postId: number;
  parentCommentId: number | null;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  status: BlogCommentEntry['status'];
  createdAt: string;
}

interface StoredDeveloperRequestRow {
  id: number;
  userUid: string;
  userEmail: string;
  userName: string;
  reason: string;
  portfolioNote: string;
  status: DeveloperAccessRequest['status'];
  reviewerUid: string;
  reviewNote: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredBookmarkRow {
  id: number;
  userUid: string;
  comicId: number;
  createdAt: string;
}

interface StoredGamificationRow {
  userUid: string;
  xp: number;
  level: number;
  pagesRead: number;
  quizzesSolved: number;
  forksCreated: number;
  booksCompleted: number;
  streakDays: number;
  badges: string[];
  weeklyActivity: WeeklyActivityPoint[];
  updatedAt: string;
}

interface StoredSolvedEduRow {
  id: number;
  userUid: string;
  comicId: number;
  pageNumber: number;
  blockId: string;
  xpAwarded: number;
  createdAt: string;
}

interface StoredCdnAssetRow {
  id: number;
  assetKey: string;
  ownerUid: string;
  provider: BackupProviderType;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  remoteKey: string;
  driveFileId: string;
  publicUrl: string;
  proxyUrl: string;
  createdAt: string;
}

interface LocalDbState {
  nextId: number;
  users: StoredUserRow[];
  comics: StoredComicRow[];
  pages: StoredPageRow[];
  forks: StoredForkRow[];
  playSessions: StoredPlaySessionRow[];
  dbProviders: StoredDbProviderRow[];
  auditLogs: StoredAuditRow[];
  systemSettings: StoredSystemSettings;
  backupTargets: StoredBackupTargetRow[];
  googleDriveBindings: StoredDriveBindingRow[];
  backupSnapshots: StoredBackupSnapshotRow[];
  bookRatings: StoredBookRatingRow[];
  ratingReplies: StoredRatingReplyRow[];
  blogPosts: StoredBlogPostRow[];
  blogComments: StoredBlogCommentRow[];
  developerRequests: StoredDeveloperRequestRow[];
  userBookmarks: StoredBookmarkRow[];
  userGamification: StoredGamificationRow[];
  solvedEduBlocks: StoredSolvedEduRow[];
  cdnAssets: StoredCdnAssetRow[];
}

function createEmptyState(): LocalDbState {
  return {
    nextId: 1,
    users: [],
    comics: [],
    pages: [],
    forks: [],
    playSessions: [],
    dbProviders: [],
    auditLogs: [],
    systemSettings: {
      ai_master_enabled: true,
      ai_doc_summary_enabled: true,
      book_publish_policy: 'moderation_first',
      blog_create_policy: 'admin_dev',
      comment_policy: 'open_logged_in',
    },
    backupTargets: [],
    googleDriveBindings: [],
    backupSnapshots: [],
    bookRatings: [],
    ratingReplies: [],
    blogPosts: [],
    blogComments: [],
    developerRequests: [],
    userBookmarks: [],
    userGamification: [],
    solvedEduBlocks: [],
    cdnAssets: [],
  };
}

let cachedState: LocalDbState | null = null;
let ioQueue: Promise<unknown> = Promise.resolve();

function allocId(state: LocalDbState): number {
  const id = state.nextId || 1;
  state.nextId = id + 1;
  return id;
}

async function readStateFromDisk(): Promise<LocalDbState> {
  if (cachedState) return cachedState;
  try {
    const raw = await fs.readFile(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDbState>;
    const defaults = createEmptyState();
    cachedState = {
      ...defaults,
      ...parsed,
      systemSettings: {
        ...defaults.systemSettings,
        ...(parsed.systemSettings || {}),
      },
      bookRatings: parsed.bookRatings || [],
      ratingReplies: parsed.ratingReplies || [],
      blogPosts: parsed.blogPosts || [],
      blogComments: parsed.blogComments || [],
      developerRequests: parsed.developerRequests || [],
      userBookmarks: parsed.userBookmarks || [],
      userGamification: parsed.userGamification || [],
      solvedEduBlocks: parsed.solvedEduBlocks || [],
      cdnAssets: parsed.cdnAssets || [],
    };
  } catch {
    cachedState = createEmptyState();
  }
  return cachedState;
}

async function persistState(state: LocalDbState): Promise<void> {
  await fs.mkdir(STORE_DIR, { recursive: true });
  const tmpFile = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(tmpFile, STORE_FILE);
}

function withStoreLock<T>(fn: (state: LocalDbState) => Promise<T> | T, mutate = false): Promise<T> {
  const run = ioQueue.then(async () => {
    const state = await readStateFromDisk();
    const result = await fn(state);
    if (mutate) {
      await persistState(state);
    }
    return result;
  });
  ioQueue = run.catch(() => undefined);
  return run;
}

function buildLast7Days(): WeeklyActivityPoint[] {
  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const points: WeeklyActivityPoint[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000);
    const iso = d.toISOString().slice(0, 10);
    points.push({
      date: iso,
      label: dayNames[d.getDay()],
      pagesRead: 0,
      xpEarned: 0,
    });
  }
  return points;
}

function computeBadges(row: StoredGamificationRow): string[] {
  const set = new Set(row.badges || []);
  if (row.pagesRead >= 1) set.add('Pembaca Perdana');
  if (row.pagesRead >= 10) set.add('Penjelajah Halaman');
  if (row.quizzesSolved >= 1) set.add('Pemikir Saintek');
  if (row.quizzesSolved >= 5) set.add('Master Logika');
  if (row.forksCreated >= 1) set.add('Penulis Cabang');
  if (row.booksCompleted >= 1) set.add('Penakluk Bab');
  if (row.xp >= 250) set.add('Kolektor 250 XP');
  return Array.from(set);
}

function getOrCreateGamification(state: LocalDbState, userUid: string): StoredGamificationRow {
  let row = state.userGamification.find((g) => g.userUid === userUid);
  if (!row) {
    row = {
      userUid,
      xp: 10,
      level: 1,
      pagesRead: 0,
      quizzesSolved: 0,
      forksCreated: 0,
      booksCompleted: 0,
      streakDays: 1,
      badges: ['Pembaca Perdana'],
      weeklyActivity: buildLast7Days(),
      updatedAt: new Date().toISOString(),
    };
    state.userGamification.push(row);
  }
  return row;
}

function addTodayActivity(row: StoredGamificationRow, pagesDelta: number, xpDelta: number): void {
  const todayIso = new Date().toISOString().slice(0, 10);
  const template = buildLast7Days();
  const byDate = new Map(row.weeklyActivity.map((p) => [p.date, p]));
  row.weeklyActivity = template.map((pt) => {
    const existing = byDate.get(pt.date);
    return existing ? { ...existing } : pt;
  });
  const todayPoint = row.weeklyActivity.find((p) => p.date === todayIso);
  if (todayPoint) {
    todayPoint.pagesRead += pagesDelta;
    todayPoint.xpEarned += xpDelta;
  }
}

function seedStateInPlace(state: LocalDbState): boolean {
  let changed = false;
  const now = new Date().toISOString();

  if (state.comics.length === 0) {
    for (const c of DEFAULT_SEED_COMICS) {
      const comicId = allocId(state);
      state.comics.push({
        id: comicId,
        slug: c.slug,
        title: c.title,
        titleEn: c.titleEn,
        synopsis: c.synopsis,
        synopsisEn: c.synopsisEn,
        genre: c.genre,
        coverImageUrl: c.coverImageUrl,
        authorUid: c.authorUid,
        authorName: c.authorName,
        status: c.status,
        allowUserStoryFork: c.allowUserStoryFork,
        initialState: { ...c.initialState },
        customization: c.customization ? { ...c.customization } : { ...DEFAULT_BOOK_CUSTOMIZATION },
        createdAt: now,
        updatedAt: now,
      });
      c.pages.forEach((p, idx) => {
        state.pages.push({
          id: allocId(state),
          comicId,
          pageNumber: p.pageNumber || idx + 1,
          chapterTitle: p.chapterTitle || `Bab ${idx + 1}`,
          layoutType: p.layoutType || 'split-2',
          panels: p.panels ?? [],
          textBoxes: p.textBoxes ?? [],
          eduBlocks: p.eduBlocks ?? [],
          transitionStyle: p.transitionStyle || c.customization?.transitionStyle || 'curl-classic',
          choices: p.choices ?? [],
          isEnding: Boolean(p.isEnding),
          endingLabel: p.endingLabel || '',
        });
      });
    }
    changed = true;
  } else {
    // Ensure existing seed stores also receive the 3rd STEM seed comic if not present yet
    const eduSeed = DEFAULT_SEED_COMICS.find((c) => c.slug === 'ekspedisi-logika-sains-sd');
    if (eduSeed && !state.comics.some((c) => c.slug === eduSeed.slug)) {
      const comicId = allocId(state);
      state.comics.push({
        id: comicId,
        slug: eduSeed.slug,
        title: eduSeed.title,
        titleEn: eduSeed.titleEn,
        synopsis: eduSeed.synopsis,
        synopsisEn: eduSeed.synopsisEn,
        genre: eduSeed.genre,
        coverImageUrl: eduSeed.coverImageUrl,
        authorUid: eduSeed.authorUid,
        authorName: eduSeed.authorName,
        status: eduSeed.status,
        allowUserStoryFork: eduSeed.allowUserStoryFork,
        initialState: { ...eduSeed.initialState },
        customization: eduSeed.customization
          ? { ...eduSeed.customization }
          : { ...DEFAULT_BOOK_CUSTOMIZATION },
        createdAt: now,
        updatedAt: now,
      });
      eduSeed.pages.forEach((p, idx) => {
        state.pages.push({
          id: allocId(state),
          comicId,
          pageNumber: p.pageNumber || idx + 1,
          chapterTitle: p.chapterTitle || `Bab ${idx + 1}`,
          layoutType: p.layoutType || 'split-2',
          panels: p.panels ?? [],
          textBoxes: p.textBoxes ?? [],
          eduBlocks: p.eduBlocks ?? [],
          transitionStyle: p.transitionStyle || 'slide-snap',
          choices: p.choices ?? [],
          isEnding: Boolean(p.isEnding),
          endingLabel: p.endingLabel || '',
        });
      });
      changed = true;
    }
  }

  if (state.blogPosts.length === 0) {
    for (const post of DEFAULT_SEED_BLOG_POSTS) {
      state.blogPosts.push({
        id: allocId(state),
        slug: post.slug,
        title: post.title,
        category: post.category,
        coverImageUrl: post.coverImageUrl,
        excerpt: post.excerpt,
        contentHtml: post.contentHtml,
        authorUid: post.authorUid,
        authorName: post.authorName,
        authorRole: post.authorRole,
        status: 'published',
        viewsCount: 24,
        createdAt: now,
        updatedAt: now,
      });
    }
    changed = true;
  }

  if (state.bookRatings.length === 0 && state.comics.length > 0) {
    const firstComic = state.comics[0];
    const ratingId = allocId(state);
    state.bookRatings.push({
      id: ratingId,
      comicId: firstComic.id,
      userUid: 'seed-reader-01',
      userName: 'Raka Pratama',
      userRole: 'user',
      rating: 5,
      reviewText: 'Atmosfer 3D buku lipatnya terasa hidup dan suara kertasnya bikin betah menelusuri setiap petunjuk.',
      status: 'approved',
      createdAt: now,
      updatedAt: now,
    });
    state.ratingReplies.push({
      id: allocId(state),
      ratingId,
      comicId: firstComic.id,
      parentReplyId: null,
      authorUid: 'studio-inkframe',
      authorName: 'Studio InkFrame',
      authorRole: 'developer',
      body: 'Terima kasih banyak! Jangan lupa coba fitur tulis cabang ceritamu di halaman ending.',
      status: 'approved',
      createdAt: now,
    });
    changed = true;
  }

  if (state.dbProviders.length === 0) {
    for (const p of DEFAULT_SEED_PROVIDERS) {
      state.dbProviders.push({
        id: allocId(state),
        name: p.name,
        providerType: p.providerType,
        connectionMode: p.connectionMode,
        hostMasked: p.hostMasked,
        envVarRef: p.envVarRef,
        isActive: Boolean(p.activate),
        lastHealthStatus: 'configured',
        lastLatencyMs: 0,
        configMeta: { ...p.configMeta },
        lastCheckedAt: now,
      });
    }
    changed = true;
  }

  if (!state.systemSettings.book_publish_policy) {
    state.systemSettings.book_publish_policy = 'moderation_first';
    changed = true;
  }
  if (!state.systemSettings.blog_create_policy) {
    state.systemSettings.blog_create_policy = 'admin_dev';
    changed = true;
  }
  if (!state.systemSettings.comment_policy) {
    state.systemSettings.comment_policy = 'open_logged_in';
    changed = true;
  }

  if (!state.backupTargets.some((t) => t.scope === 'global')) {
    state.backupTargets.push({
      id: allocId(state),
      ownerUid: '__global__',
      scope: 'global',
      provider: 'local',
      name: 'Local Server Vault (.ifbk)',
      configPublic: { localSubdir: 'global_vault' },
      credentialsEncrypted: '',
      credentialsHash: '',
      isDefault: true,
      lastStatus: 'ready',
      lastTestedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    changed = true;
  }

  return changed;
}

function getRatingSummaryForComic(state: LocalDbState, comicId: number): { avgRating: number; ratingCount: number } {
  const approved = state.bookRatings.filter((r) => r.comicId === comicId && r.status === 'approved');
  if (approved.length === 0) return { avgRating: 0, ratingCount: 0 };
  const sum = approved.reduce((acc, item) => acc + item.rating, 0);
  return {
    avgRating: Math.round((sum / approved.length) * 10) / 10,
    ratingCount: approved.length,
  };
}

export async function ensureLocalStoreSeeded(): Promise<void> {
  await withStoreLock((state) => seedStateInPlace(state), true);
}

export const localStore = {
  async ensureSeeded(): Promise<void> {
    await withStoreLock((state) => seedStateInPlace(state), true);
  },

  async upsertUserFromAuth(uid: string, email: string, displayName: string): Promise<DbUserProfile> {
    return withStoreLock((state) => {
      const existing = state.users.find((u) => u.uid === uid);
      if (existing) {
        existing.email = email;
        existing.displayName = displayName;
        getOrCreateGamification(state, uid);
        return { ...existing };
      }
      const isFirstUser = state.users.length === 0;
      const isOwner = email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase();
      const row: StoredUserRow = {
        id: allocId(state),
        uid,
        email,
        displayName,
        role: isOwner || isFirstUser ? 'admin' : 'user',
        preferredLang: 'id',
        backupPreferenceMode: 'default_global',
        createdAt: new Date().toISOString(),
      };
      state.users.push(row);
      getOrCreateGamification(state, uid);
      return { ...row };
    }, true);
  },

  async updateUserLang(uid: string, lang: AppLang): Promise<DbUserProfile | null> {
    return withStoreLock((state) => {
      const user = state.users.find((u) => u.uid === uid);
      if (!user) return null;
      user.preferredLang = lang;
      return { ...user };
    }, true);
  },

  async updateUserBackupPreference(
    uid: string,
    mode: DeveloperBackupPreference,
  ): Promise<DbUserProfile | null> {
    return withStoreLock((state) => {
      const user = state.users.find((u) => u.uid === uid);
      if (!user) return null;
      user.backupPreferenceMode = mode;
      return { ...user };
    }, true);
  },

  async listAllUsers(): Promise<DbUserProfile[]> {
    return withStoreLock((state) => {
      return [...state.users]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((u) => ({ ...u }));
    });
  },

  async updateUserRole(uid: string, role: UserRole): Promise<DbUserProfile | null> {
    return withStoreLock((state) => {
      const user = state.users.find((u) => u.uid === uid);
      if (!user) return null;
      user.role = role;
      return { ...user };
    }, true);
  },

  async listComics(includeAll = false): Promise<ComicBookData[]> {
    return withStoreLock((state) => {
      if (state.comics.length === 0) seedStateInPlace(state);
      const filtered = includeAll
        ? state.comics
        : state.comics.filter((c) => c.status === 'published');

      return [...filtered]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((row) => {
          const ratingSum = getRatingSummaryForComic(state, row.id);
          return {
            ...row,
            customization: row.customization || { ...DEFAULT_BOOK_CUSTOMIZATION },
            avgRating: ratingSum.avgRating,
            ratingCount: ratingSum.ratingCount,
            pageCount: state.pages.filter((p) => p.comicId === row.id).length,
            forkCount: state.forks.filter((f) => f.comicId === row.id).length,
          };
        });
    });
  },

  async getComicDetail(slugOrId: string): Promise<ComicBookData | null> {
    return withStoreLock((state) => {
      if (state.comics.length === 0) seedStateInPlace(state);
      const numericId = Number(slugOrId);
      const row =
        !Number.isNaN(numericId) && Number.isInteger(numericId)
          ? state.comics.find((c) => c.id === numericId)
          : state.comics.find((c) => c.slug === slugOrId);
      if (!row) return null;

      const mappedPages: ComicPageData[] = state.pages
        .filter((p) => p.comicId === row.id)
        .sort((a, b) => a.pageNumber - b.pageNumber)
        .map((p) => ({
          ...p,
          textBoxes: p.textBoxes || [],
          eduBlocks: p.eduBlocks || [],
          transitionStyle: p.transitionStyle || row.customization?.transitionStyle || 'curl-classic',
        }));

      const mappedForks: UserStoryForkData[] = state.forks
        .filter((f) => f.comicId === row.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((f) => ({ ...f }));

      const ratingSum = getRatingSummaryForComic(state, row.id);
      return {
        ...row,
        customization: row.customization || { ...DEFAULT_BOOK_CUSTOMIZATION },
        avgRating: ratingSum.avgRating,
        ratingCount: ratingSum.ratingCount,
        pages: mappedPages,
        forks: mappedForks,
        pageCount: mappedPages.length,
        forkCount: mappedForks.length,
      };
    });
  },

  async createComicWithPages(input: {
    slug: string;
    title: string;
    titleEn?: string;
    synopsis: string;
    synopsisEn?: string;
    genre: string;
    coverImageUrl: string;
    authorUid: string;
    authorName: string;
    status: ComicBookData['status'];
    allowUserStoryFork: boolean;
    initialState: Record<string, number>;
    customization?: BookCustomization;
    pages: ComicPageData[];
  }): Promise<ComicBookData> {
    return withStoreLock((state) => {
      const now = new Date().toISOString();
      const comicId = allocId(state);
      const custom: BookCustomization = {
        ...DEFAULT_BOOK_CUSTOMIZATION,
        ...(input.customization || {}),
      };
      const row: StoredComicRow = {
        id: comicId,
        slug: input.slug,
        title: input.title,
        titleEn: input.titleEn || input.title,
        synopsis: input.synopsis,
        synopsisEn: input.synopsisEn || input.synopsis,
        genre: input.genre,
        coverImageUrl: input.coverImageUrl,
        authorUid: input.authorUid,
        authorName: input.authorName,
        status: input.status,
        allowUserStoryFork: input.allowUserStoryFork,
        initialState: { ...(input.initialState ?? {}) },
        customization: custom,
        createdAt: now,
        updatedAt: now,
      };
      state.comics.push(row);

      const createdPages: ComicPageData[] = input.pages.map((p, idx) => {
        const pageRow: StoredPageRow = {
          id: allocId(state),
          comicId,
          pageNumber: p.pageNumber || idx + 1,
          chapterTitle: p.chapterTitle || `Bab ${idx + 1}`,
          layoutType: p.layoutType || 'split-2',
          panels: p.panels ?? [],
          textBoxes: p.textBoxes ?? [],
          eduBlocks: p.eduBlocks ?? [],
          transitionStyle: p.transitionStyle || custom.transitionStyle || 'curl-classic',
          choices: p.choices ?? [],
          isEnding: Boolean(p.isEnding),
          endingLabel: p.endingLabel || '',
        };
        state.pages.push(pageRow);
        return { ...pageRow };
      });

      return {
        ...row,
        avgRating: 0,
        ratingCount: 0,
        pages: createdPages,
        forks: [],
        pageCount: createdPages.length,
        forkCount: 0,
      };
    }, true);
  },

  async updateComicWithPages(
    comicId: number,
    input: {
      title: string;
      titleEn?: string;
      synopsis: string;
      synopsisEn?: string;
      genre: string;
      coverImageUrl: string;
      status: ComicBookData['status'];
      allowUserStoryFork: boolean;
      initialState: Record<string, number>;
      customization?: BookCustomization;
      pages: ComicPageData[];
    },
  ): Promise<ComicBookData | null> {
    return withStoreLock((state) => {
      const row = state.comics.find((c) => c.id === comicId);
      if (!row) return null;

      row.title = input.title;
      row.titleEn = input.titleEn || input.title;
      row.synopsis = input.synopsis;
      row.synopsisEn = input.synopsisEn || input.synopsis;
      row.genre = input.genre;
      row.coverImageUrl = input.coverImageUrl;
      row.status = input.status;
      row.allowUserStoryFork = input.allowUserStoryFork;
      row.initialState = { ...(input.initialState ?? {}) };
      if (input.customization) {
        row.customization = {
          ...DEFAULT_BOOK_CUSTOMIZATION,
          ...(row.customization || {}),
          ...input.customization,
        };
      }
      row.updatedAt = new Date().toISOString();

      state.pages = state.pages.filter((p) => p.comicId !== comicId);
      const updatedPages: ComicPageData[] = input.pages.map((p, idx) => {
        const pageRow: StoredPageRow = {
          id: allocId(state),
          comicId,
          pageNumber: p.pageNumber || idx + 1,
          chapterTitle: p.chapterTitle || `Bab ${idx + 1}`,
          layoutType: p.layoutType || 'split-2',
          panels: p.panels ?? [],
          textBoxes: p.textBoxes ?? [],
          eduBlocks: p.eduBlocks ?? [],
          transitionStyle: p.transitionStyle || row.customization?.transitionStyle || 'curl-classic',
          choices: p.choices ?? [],
          isEnding: Boolean(p.isEnding),
          endingLabel: p.endingLabel || '',
        };
        state.pages.push(pageRow);
        return { ...pageRow };
      });

      const forks = state.forks.filter((f) => f.comicId === comicId);
      const ratingSum = getRatingSummaryForComic(state, row.id);
      return {
        ...row,
        avgRating: ratingSum.avgRating,
        ratingCount: ratingSum.ratingCount,
        pages: updatedPages,
        forks,
        pageCount: updatedPages.length,
        forkCount: forks.length,
      };
    }, true);
  },

  async updateComicStatus(
    comicId: number,
    status: ComicBookData['status'],
  ): Promise<ComicBookData | null> {
    const updated = await withStoreLock((state) => {
      const row = state.comics.find((c) => c.id === comicId);
      if (!row) return false;
      row.status = status;
      row.updatedAt = new Date().toISOString();
      return true;
    }, true);
    if (!updated) return null;
    return localStore.getComicDetail(String(comicId));
  },

  async deleteComicById(comicId: number): Promise<boolean> {
    return withStoreLock((state) => {
      const before = state.comics.length;
      state.comics = state.comics.filter((c) => c.id !== comicId);
      state.pages = state.pages.filter((p) => p.comicId !== comicId);
      state.forks = state.forks.filter((f) => f.comicId !== comicId);
      state.playSessions = state.playSessions.filter((s) => s.comicId !== comicId);
      state.bookRatings = state.bookRatings.filter((r) => r.comicId !== comicId);
      state.ratingReplies = state.ratingReplies.filter((r) => r.comicId !== comicId);
      state.userBookmarks = state.userBookmarks.filter((b) => b.comicId !== comicId);
      return state.comics.length < before;
    }, true);
  },

  async createUserStoryFork(input: {
    comicId: number;
    parentPageNumber: number;
    authorUid: string;
    authorName: string;
    playerPrompt: string;
    branchTitle: string;
    panels: ComicPanel[];
    choices: ComicChoice[];
  }): Promise<UserStoryForkData> {
    return withStoreLock((state) => {
      const fork: StoredForkRow = {
        id: allocId(state),
        comicId: input.comicId,
        parentPageNumber: input.parentPageNumber,
        authorUid: input.authorUid,
        authorName: input.authorName,
        playerPrompt: input.playerPrompt,
        branchTitle: input.branchTitle,
        panels: input.panels,
        choices: input.choices,
        createdAt: new Date().toISOString(),
      };
      state.forks.push(fork);
      if (input.authorUid && input.authorUid !== 'guest-reader') {
        const g = getOrCreateGamification(state, input.authorUid);
        g.forksCreated += 1;
        g.xp += 25;
        g.level = Math.floor(g.xp / 100) + 1;
        addTodayActivity(g, 0, 25);
        g.badges = computeBadges(g);
        g.updatedAt = new Date().toISOString();
      }
      return { ...fork };
    }, true);
  },

  async upsertPlaySession(input: {
    comicId: number;
    userUid: string;
    currentPageNumber: number;
    variables: Record<string, number>;
    history: number[];
  }) {
    return withStoreLock((state) => {
      const existing = state.playSessions.find(
        (s) => s.comicId === input.comicId && s.userUid === input.userUid,
      );
      if (existing) {
        existing.currentPageNumber = input.currentPageNumber;
        existing.variables = { ...input.variables };
        existing.history = [...input.history];
        existing.updatedAt = new Date().toISOString();
        return { ...existing };
      }
      const created: StoredPlaySessionRow = {
        id: allocId(state),
        comicId: input.comicId,
        userUid: input.userUid,
        currentPageNumber: input.currentPageNumber,
        variables: { ...input.variables },
        history: [...input.history],
        updatedAt: new Date().toISOString(),
      };
      state.playSessions.push(created);
      return { ...created };
    }, true);
  },

  async getPlaySession(comicId: number, userUid: string) {
    return withStoreLock((state) => {
      const row = state.playSessions.find(
        (s) => s.comicId === comicId && s.userUid === userUid,
      );
      if (!row) return null;
      return {
        currentPageNumber: row.currentPageNumber,
        variables: { ...row.variables },
        history: [...row.history],
      };
    });
  },

  async listDbProviders(): Promise<DbProviderProfile[]> {
    return withStoreLock((state) => {
      if (state.dbProviders.length === 0) seedStateInPlace(state);
      return [...state.dbProviders]
        .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.id - b.id)
        .map((p) => ({ ...p }));
    });
  },

  async createDbProvider(input: {
    name: string;
    providerType: DbProviderProfile['providerType'];
    connectionMode: string;
    hostMasked: string;
    envVarRef: string;
    configMeta: Record<string, string | boolean | number>;
  }): Promise<DbProviderProfile> {
    return withStoreLock((state) => {
      const row: StoredDbProviderRow = {
        id: allocId(state),
        name: input.name,
        providerType: input.providerType,
        connectionMode: input.connectionMode,
        hostMasked: input.hostMasked,
        envVarRef: input.envVarRef,
        isActive: false,
        lastHealthStatus: 'configured',
        lastLatencyMs: 0,
        configMeta: { ...input.configMeta },
        lastCheckedAt: new Date().toISOString(),
      };
      state.dbProviders.push(row);
      return { ...row };
    }, true);
  },

  async updateDbProviderHealth(
    id: number,
    status: string,
    latencyMs: number,
  ): Promise<DbProviderProfile | null> {
    return withStoreLock((state) => {
      const row = state.dbProviders.find((p) => p.id === id);
      if (!row) return null;
      row.lastHealthStatus = status;
      row.lastLatencyMs = latencyMs;
      row.lastCheckedAt = new Date().toISOString();
      return { ...row };
    }, true);
  },

  async activateDbProvider(id: number): Promise<DbProviderProfile[]> {
    return withStoreLock((state) => {
      const now = new Date().toISOString();
      for (const p of state.dbProviders) {
        p.isActive = p.id === id;
        if (p.id === id) p.lastCheckedAt = now;
      }
      return [...state.dbProviders]
        .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.id - b.id)
        .map((p) => ({ ...p }));
    }, true);
  },

  async deleteDbProvider(id: number): Promise<boolean> {
    return withStoreLock((state) => {
      const target = state.dbProviders.find((p) => p.id === id);
      if (!target || target.isActive) return false;
      state.dbProviders = state.dbProviders.filter((p) => p.id !== id);
      return true;
    }, true);
  },

  async recordAuditLog(input: {
    actorUid: string;
    actorEmail: string;
    action: string;
    targetType: string;
    targetId?: string;
    detail?: string;
  }) {
    await withStoreLock((state) => {
      state.auditLogs.unshift({
        id: allocId(state),
        actorUid: input.actorUid,
        actorEmail: input.actorEmail,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId || '',
        detail: input.detail || '',
        createdAt: new Date().toISOString(),
      });
      if (state.auditLogs.length > 200) {
        state.auditLogs = state.auditLogs.slice(0, 200);
      }
    }, true);
  },

  async listAuditLogs(limitCount = 40): Promise<AuditLogEntry[]> {
    return withStoreLock((state) => state.auditLogs.slice(0, limitCount));
  },

  async getAdminStats() {
    return withStoreLock((state) => ({
      totalUsers: state.users.length,
      totalComics: state.comics.length,
      totalPages: state.pages.length,
      totalForks: state.forks.length,
    }));
  },

  async ensureSystemDefaultsSeeded(): Promise<void> {
    await withStoreLock((state) => seedStateInPlace(state), true);
  },

  async getSystemCapabilities(): Promise<SystemCapabilities> {
    return withStoreLock((state) => {
      const aiMasterEnabled = state.systemSettings.ai_master_enabled ?? true;
      const aiDocSummaryEnabled = state.systemSettings.ai_doc_summary_enabled ?? true;
      return {
        aiMasterEnabled,
        aiDocSummaryEnabled,
        effectiveDocAiEnabled: aiMasterEnabled && aiDocSummaryEnabled,
        bookPublishPolicy: state.systemSettings.book_publish_policy || 'moderation_first',
        blogCreatePolicy: state.systemSettings.blog_create_policy || 'admin_dev',
        commentPolicy: state.systemSettings.comment_policy || 'open_logged_in',
      };
    });
  },

  async setSystemCapabilities(input: {
    aiMasterEnabled?: boolean;
    aiDocSummaryEnabled?: boolean;
    bookPublishPolicy?: BookPublishPolicy;
    blogCreatePolicy?: BlogCreatePolicy;
    commentPolicy?: CommentPolicy;
    updatedByUid: string;
  }): Promise<SystemCapabilities> {
    return withStoreLock((state) => {
      if (typeof input.aiMasterEnabled === 'boolean') {
        state.systemSettings.ai_master_enabled = input.aiMasterEnabled;
      }
      if (typeof input.aiDocSummaryEnabled === 'boolean') {
        state.systemSettings.ai_doc_summary_enabled = input.aiDocSummaryEnabled;
      }
      if (input.bookPublishPolicy) {
        state.systemSettings.book_publish_policy = input.bookPublishPolicy;
      }
      if (input.blogCreatePolicy) {
        state.systemSettings.blog_create_policy = input.blogCreatePolicy;
      }
      if (input.commentPolicy) {
        state.systemSettings.comment_policy = input.commentPolicy;
      }
      const aiMasterEnabled = state.systemSettings.ai_master_enabled ?? true;
      const aiDocSummaryEnabled = state.systemSettings.ai_doc_summary_enabled ?? true;
      return {
        aiMasterEnabled,
        aiDocSummaryEnabled,
        effectiveDocAiEnabled: aiMasterEnabled && aiDocSummaryEnabled,
        bookPublishPolicy: state.systemSettings.book_publish_policy,
        blogCreatePolicy: state.systemSettings.blog_create_policy,
        commentPolicy: state.systemSettings.comment_policy,
      };
    }, true);
  },

  // --- RATINGS & NESTED REPLIES ---
  async listBookRatings(comicId: number, includeAll = false): Promise<BookRatingEntry[]> {
    return withStoreLock((state) => {
      const ratings = state.bookRatings
        .filter((r) => r.comicId === comicId && (includeAll || r.status === 'approved'))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      return ratings.map((r) => ({
        ...r,
        replies: state.ratingReplies
          .filter((rep) => rep.ratingId === r.id && (includeAll || rep.status === 'approved'))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((rep) => ({ ...rep })),
      }));
    });
  },

  async upsertBookRating(input: {
    comicId: number;
    userUid: string;
    userName: string;
    userRole: UserRole;
    rating: number;
    reviewText: string;
    status: BookRatingEntry['status'];
  }): Promise<BookRatingEntry> {
    return withStoreLock((state) => {
      const now = new Date().toISOString();
      const clamped = Math.max(1, Math.min(5, Math.round(input.rating)));
      const existing = state.bookRatings.find(
        (r) => r.comicId === input.comicId && r.userUid === input.userUid,
      );
      if (existing) {
        existing.rating = clamped;
        existing.reviewText = input.reviewText;
        existing.userName = input.userName;
        existing.userRole = input.userRole;
        existing.status = input.status;
        existing.updatedAt = now;
        const replies = state.ratingReplies.filter((rep) => rep.ratingId === existing.id);
        return { ...existing, replies };
      }

      const row: StoredBookRatingRow = {
        id: allocId(state),
        comicId: input.comicId,
        userUid: input.userUid,
        userName: input.userName,
        userRole: input.userRole,
        rating: clamped,
        reviewText: input.reviewText,
        status: input.status,
        createdAt: now,
        updatedAt: now,
      };
      state.bookRatings.push(row);

      const g = getOrCreateGamification(state, input.userUid);
      g.xp += 15;
      g.level = Math.floor(g.xp / 100) + 1;
      addTodayActivity(g, 0, 15);
      g.badges = computeBadges(g);
      g.updatedAt = now;

      return { ...row, replies: [] };
    }, true);
  },

  async createRatingReply(input: {
    ratingId: number;
    comicId: number;
    parentReplyId?: number | null;
    authorUid: string;
    authorName: string;
    authorRole: UserRole;
    body: string;
    status: RatingReplyEntry['status'];
  }): Promise<RatingReplyEntry> {
    return withStoreLock((state) => {
      const row: StoredRatingReplyRow = {
        id: allocId(state),
        ratingId: input.ratingId,
        comicId: input.comicId,
        parentReplyId: input.parentReplyId ?? null,
        authorUid: input.authorUid,
        authorName: input.authorName,
        authorRole: input.authorRole,
        body: input.body,
        status: input.status,
        createdAt: new Date().toISOString(),
      };
      state.ratingReplies.push(row);
      return { ...row };
    }, true);
  },

  // --- BLOG & NEWS ---
  async listBlogPosts(includeAll = false): Promise<BlogPostEntry[]> {
    return withStoreLock((state) => {
      if (state.blogPosts.length === 0) seedStateInPlace(state);
      const list = includeAll
        ? state.blogPosts
        : state.blogPosts.filter((p) => p.status === 'published');
      return [...list]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => ({
          ...p,
          commentCount: state.blogComments.filter((c) => c.postId === p.id && c.status === 'approved').length,
        }));
    });
  },

  async getBlogPostDetail(slugOrId: string, incrementView = false): Promise<BlogPostEntry | null> {
    return withStoreLock((state) => {
      if (state.blogPosts.length === 0) seedStateInPlace(state);
      const numId = Number(slugOrId);
      const post =
        !Number.isNaN(numId) && Number.isInteger(numId)
          ? state.blogPosts.find((p) => p.id === numId)
          : state.blogPosts.find((p) => p.slug === slugOrId);
      if (!post) return null;
      if (incrementView) {
        post.viewsCount += 1;
      }
      const comments = state.blogComments
        .filter((c) => c.postId === post.id)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((c) => ({ ...c }));
      return {
        ...post,
        commentCount: comments.filter((c) => c.status === 'approved').length,
        comments,
      };
    }, incrementView);
  },

  async createBlogPost(input: {
    slug: string;
    title: string;
    category: string;
    coverImageUrl: string;
    excerpt: string;
    contentHtml: string;
    authorUid: string;
    authorName: string;
    authorRole: UserRole;
    status: BlogPostEntry['status'];
  }): Promise<BlogPostEntry> {
    return withStoreLock((state) => {
      const now = new Date().toISOString();
      const row: StoredBlogPostRow = {
        id: allocId(state),
        slug: input.slug,
        title: input.title,
        category: input.category,
        coverImageUrl: input.coverImageUrl,
        excerpt: input.excerpt,
        contentHtml: input.contentHtml,
        authorUid: input.authorUid,
        authorName: input.authorName,
        authorRole: input.authorRole,
        status: input.status,
        viewsCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      state.blogPosts.push(row);
      return { ...row, commentCount: 0, comments: [] };
    }, true);
  },

  async updateBlogPostStatus(postId: number, status: BlogPostEntry['status']): Promise<BlogPostEntry | null> {
    return withStoreLock((state) => {
      const post = state.blogPosts.find((p) => p.id === postId);
      if (!post) return null;
      post.status = status;
      post.updatedAt = new Date().toISOString();
      return { ...post };
    }, true);
  },

  async createBlogComment(input: {
    postId: number;
    parentCommentId?: number | null;
    authorUid: string;
    authorName: string;
    authorRole: UserRole;
    body: string;
    status: BlogCommentEntry['status'];
  }): Promise<BlogCommentEntry> {
    return withStoreLock((state) => {
      const row: StoredBlogCommentRow = {
        id: allocId(state),
        postId: input.postId,
        parentCommentId: input.parentCommentId ?? null,
        authorUid: input.authorUid,
        authorName: input.authorName,
        authorRole: input.authorRole,
        body: input.body,
        status: input.status,
        createdAt: new Date().toISOString(),
      };
      state.blogComments.push(row);
      return { ...row };
    }, true);
  },

  async listModerationQueue() {
    return withStoreLock((state) => ({
      pendingComics: state.comics.filter((c) => c.status === 'pending_review').map((c) => ({ ...c })),
      pendingBlogs: state.blogPosts.filter((p) => p.status === 'pending_review').map((p) => ({ ...p })),
      pendingRatings: state.bookRatings.filter((r) => r.status === 'pending_moderation').map((r) => ({ ...r })),
      pendingReplies: state.ratingReplies.filter((r) => r.status === 'pending_moderation').map((r) => ({ ...r })),
      pendingBlogComments: state.blogComments.filter((c) => c.status === 'pending_moderation').map((c) => ({ ...c })),
    }));
  },

  async moderateCommentOrReview(input: {
    kind: 'rating' | 'rating_reply' | 'blog_comment';
    id: number;
    status: 'approved' | 'hidden';
  }): Promise<boolean> {
    return withStoreLock((state) => {
      if (input.kind === 'rating') {
        const item = state.bookRatings.find((r) => r.id === input.id);
        if (!item) return false;
        item.status = input.status;
        return true;
      }
      if (input.kind === 'rating_reply') {
        const item = state.ratingReplies.find((r) => r.id === input.id);
        if (!item) return false;
        item.status = input.status;
        return true;
      }
      const item = state.blogComments.find((c) => c.id === input.id);
      if (!item) return false;
      item.status = input.status;
      return true;
    }, true);
  },

  // --- DEVELOPER ACCESS REQUESTS ---
  async submitDeveloperRequest(input: {
    userUid: string;
    userEmail: string;
    userName: string;
    reason: string;
    portfolioNote: string;
  }): Promise<DeveloperAccessRequest> {
    return withStoreLock((state) => {
      const now = new Date().toISOString();
      const existingPending = state.developerRequests.find(
        (r) => r.userUid === input.userUid && r.status === 'pending',
      );
      if (existingPending) {
        existingPending.reason = input.reason;
        existingPending.portfolioNote = input.portfolioNote;
        existingPending.updatedAt = now;
        return { ...existingPending };
      }
      const row: StoredDeveloperRequestRow = {
        id: allocId(state),
        userUid: input.userUid,
        userEmail: input.userEmail,
        userName: input.userName,
        reason: input.reason,
        portfolioNote: input.portfolioNote,
        status: 'pending',
        reviewerUid: '',
        reviewNote: '',
        createdAt: now,
        updatedAt: now,
      };
      state.developerRequests.push(row);
      return { ...row };
    }, true);
  },

  async listDeveloperRequests(userUid?: string): Promise<DeveloperAccessRequest[]> {
    return withStoreLock((state) => {
      const list = userUid
        ? state.developerRequests.filter((r) => r.userUid === userUid)
        : state.developerRequests;
      return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    });
  },

  async reviewDeveloperRequest(input: {
    id: number;
    decision: 'approved' | 'rejected';
    reviewerUid: string;
    reviewNote: string;
  }): Promise<DeveloperAccessRequest | null> {
    return withStoreLock((state) => {
      const reqRow = state.developerRequests.find((r) => r.id === input.id);
      if (!reqRow) return null;
      reqRow.status = input.decision;
      reqRow.reviewerUid = input.reviewerUid;
      reqRow.reviewNote = input.reviewNote;
      reqRow.updatedAt = new Date().toISOString();
      if (input.decision === 'approved') {
        const user = state.users.find((u) => u.uid === reqRow.userUid);
        if (user && user.role === 'user') {
          user.role = 'developer';
        }
      }
      return { ...reqRow };
    }, true);
  },

  // --- BOOKMARKS, GAMIFICATION & LEADERBOARD ---
  async toggleBookmark(userUid: string, comicId: number): Promise<{ bookmarked: boolean; bookmarkIds: number[] }> {
    return withStoreLock((state) => {
      const existingIdx = state.userBookmarks.findIndex(
        (b) => b.userUid === userUid && b.comicId === comicId,
      );
      let bookmarked = false;
      if (existingIdx >= 0) {
        state.userBookmarks.splice(existingIdx, 1);
      } else {
        state.userBookmarks.push({
          id: allocId(state),
          userUid,
          comicId,
          createdAt: new Date().toISOString(),
        });
        bookmarked = true;
      }
      const bookmarkIds = state.userBookmarks
        .filter((b) => b.userUid === userUid)
        .map((b) => b.comicId);
      return { bookmarked, bookmarkIds };
    }, true);
  },

  async listUserBookmarks(userUid: string): Promise<UserBookmarkEntry[]> {
    return withStoreLock((state) =>
      state.userBookmarks.filter((b) => b.userUid === userUid).map((b) => ({ ...b })),
    );
  },

  async recordReadProgress(input: {
    userUid: string;
    displayName: string;
    comicId: number;
    pageNumber: number;
    isEnding: boolean;
  }): Promise<UserGamificationStats> {
    return withStoreLock((state) => {
      const g = getOrCreateGamification(state, input.userUid);
      g.pagesRead += 1;
      const gained = input.isEnding ? 30 : 5;
      g.xp += gained;
      if (input.isEnding) {
        g.booksCompleted += 1;
      }
      g.level = Math.floor(g.xp / 100) + 1;
      addTodayActivity(g, 1, gained);
      g.badges = computeBadges(g);
      g.updatedAt = new Date().toISOString();
      return { ...g, displayName: input.displayName };
    }, true);
  },

  async recordEduSolve(input: {
    userUid: string;
    displayName: string;
    comicId: number;
    pageNumber: number;
    blockId: string;
    xpAwarded: number;
  }): Promise<{ alreadySolved: boolean; xpAdded: number; stats: UserGamificationStats }> {
    return withStoreLock((state) => {
      const existing = state.solvedEduBlocks.find(
        (s) =>
          s.userUid === input.userUid &&
          s.comicId === input.comicId &&
          s.blockId === input.blockId,
      );
      const g = getOrCreateGamification(state, input.userUid);
      if (existing) {
        return {
          alreadySolved: true,
          xpAdded: 0,
          stats: { ...g, displayName: input.displayName },
        };
      }

      const xp = Math.max(5, Math.min(100, input.xpAwarded));
      state.solvedEduBlocks.push({
        id: allocId(state),
        userUid: input.userUid,
        comicId: input.comicId,
        pageNumber: input.pageNumber,
        blockId: input.blockId,
        xpAwarded: xp,
        createdAt: new Date().toISOString(),
      });
      g.quizzesSolved += 1;
      g.xp += xp;
      g.level = Math.floor(g.xp / 100) + 1;
      addTodayActivity(g, 0, xp);
      g.badges = computeBadges(g);
      g.updatedAt = new Date().toISOString();

      return {
        alreadySolved: false,
        xpAdded: xp,
        stats: { ...g, displayName: input.displayName },
      };
    }, true);
  },

  async getReaderDashboard(userUid: string, displayName: string) {
    return withStoreLock((state) => {
      const statsRow = getOrCreateGamification(state, userUid);
      const bookmarks = state.userBookmarks.filter((b) => b.userUid === userUid);
      const sessions = state.playSessions.filter((s) => s.userUid === userUid);
      const solvedBlocks = state.solvedEduBlocks.filter((s) => s.userUid === userUid);
      const devRequests = state.developerRequests
        .filter((r) => r.userUid === userUid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const comicMap = new Map(state.comics.map((c) => [c.id, c]));
      const readProgress = sessions.map((s) => {
        const comic = comicMap.get(s.comicId);
        const totalPages = state.pages.filter((p) => p.comicId === s.comicId).length || 1;
        return {
          comicId: s.comicId,
          comicTitle: comic?.title || `Buku #${s.comicId}`,
          genre: comic?.genre || 'Umum',
          coverImageUrl: comic?.coverImageUrl || '',
          currentPageNumber: s.currentPageNumber,
          totalPages,
          updatedAt: s.updatedAt,
        };
      });

      return {
        stats: { ...statsRow, displayName },
        bookmarkIds: bookmarks.map((b) => b.comicId),
        readProgress,
        solvedBlockIds: solvedBlocks.map((s) => `${s.comicId}:${s.blockId}`),
        developerRequests: devRequests,
      };
    });
  },

  async getLeaderboard(limitCount = 25): Promise<LeaderboardEntry[]> {
    return withStoreLock((state) => {
      const userMap = new Map(state.users.map((u) => [u.uid, u]));
      const sorted = [...state.userGamification]
        .sort((a, b) => b.xp - a.xp || b.quizzesSolved - a.quizzesSolved)
        .slice(0, limitCount);

      return sorted.map((g, idx) => {
        const u = userMap.get(g.userUid);
        return {
          rank: idx + 1,
          userUid: g.userUid,
          displayName: u?.displayName || 'Pembaca InkFrame',
          role: u?.role || 'user',
          xp: g.xp,
          level: g.level,
          pagesRead: g.pagesRead,
          quizzesSolved: g.quizzesSolved,
          booksCompleted: g.booksCompleted,
          streakDays: g.streakDays,
          badges: g.badges,
        };
      });
    });
  },

  // --- CDN ASSETS ---
  async recordCdnAsset(input: Omit<CdnAssetEntry, 'id' | 'createdAt'>): Promise<CdnAssetEntry> {
    return withStoreLock((state) => {
      const row: StoredCdnAssetRow = {
        id: allocId(state),
        ...input,
        createdAt: new Date().toISOString(),
      };
      state.cdnAssets.unshift(row);
      return { ...row };
    }, true);
  },

  async listCdnAssets(ownerUid: string, isAdmin: boolean): Promise<CdnAssetEntry[]> {
    return withStoreLock((state) => {
      const list = isAdmin
        ? state.cdnAssets
        : state.cdnAssets.filter((a) => a.ownerUid === ownerUid);
      return list.slice(0, 50).map((a) => ({ ...a }));
    });
  },

  async getCdnAssetByKey(assetKey: string): Promise<CdnAssetEntry | null> {
    return withStoreLock((state) => {
      const found = state.cdnAssets.find((a) => a.assetKey === assetKey);
      return found ? { ...found } : null;
    });
  },

  async listBackupTargets(
    ownerUid: string,
    scope: BackupScopeMode,
  ): Promise<BackupTargetConfig[]> {
    const effectiveOwner = scope === 'global' ? '__global__' : ownerUid;
    return withStoreLock((state) => {
      return state.backupTargets
        .filter((t) => t.ownerUid === effectiveOwner && t.scope === scope)
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.id - b.id)
        .map((row) => ({
          id: row.id,
          ownerUid: row.ownerUid,
          scope: row.scope,
          provider: row.provider,
          name: row.name,
          configPublic: row.configPublic,
          hasCredentials: Boolean(row.credentialsEncrypted),
          credentialsHashPreview: row.credentialsHash
            ? `${row.credentialsHash.slice(0, 12)}...`
            : '',
          isDefault: row.isDefault,
          lastStatus: row.lastStatus,
          lastTestedAt: row.lastTestedAt,
          createdAt: row.createdAt,
        }));
    });
  },

  async createOrUpdateBackupTarget(input: {
    id?: number;
    ownerUid: string;
    scope: BackupScopeMode;
    provider: BackupProviderType;
    name: string;
    configPublic: BackupTargetConfig['configPublic'];
    credentialsSecret?: Record<string, unknown>;
    isDefault?: boolean;
  }): Promise<BackupTargetConfig> {
    const effectiveOwner = input.scope === 'global' ? '__global__' : input.ownerUid;
    const sealed =
      input.credentialsSecret && Object.keys(input.credentialsSecret).length > 0
        ? encryptSecretJson(input.credentialsSecret)
        : null;

    return withStoreLock((state) => {
      const now = new Date().toISOString();
      if (input.isDefault) {
        for (const t of state.backupTargets) {
          if (t.ownerUid === effectiveOwner && t.scope === input.scope) {
            t.isDefault = false;
          }
        }
      }

      if (input.id) {
        const existing = state.backupTargets.find(
          (t) => t.id === input.id && t.ownerUid === effectiveOwner,
        );
        if (existing) {
          existing.name = input.name;
          existing.provider = input.provider;
          existing.configPublic = input.configPublic;
          if (sealed) {
            existing.credentialsEncrypted = sealed.encrypted;
            existing.credentialsHash = sealed.hash;
          }
          existing.isDefault = Boolean(input.isDefault);
          existing.updatedAt = now;
          return {
            id: existing.id,
            ownerUid: existing.ownerUid,
            scope: existing.scope,
            provider: existing.provider,
            name: existing.name,
            configPublic: existing.configPublic,
            hasCredentials: Boolean(existing.credentialsEncrypted),
            credentialsHashPreview: existing.credentialsHash
              ? `${existing.credentialsHash.slice(0, 12)}...`
              : '',
            isDefault: existing.isDefault,
            lastStatus: existing.lastStatus,
            lastTestedAt: existing.lastTestedAt,
            createdAt: existing.createdAt,
          };
        }
      }

      const row: StoredBackupTargetRow = {
        id: allocId(state),
        ownerUid: effectiveOwner,
        scope: input.scope,
        provider: input.provider,
        name: input.name,
        configPublic: input.configPublic,
        credentialsEncrypted: sealed?.encrypted || '',
        credentialsHash: sealed?.hash || '',
        isDefault: Boolean(input.isDefault),
        lastStatus: 'configured',
        createdAt: now,
        updatedAt: now,
      };
      state.backupTargets.push(row);
      return {
        id: row.id,
        ownerUid: row.ownerUid,
        scope: row.scope,
        provider: row.provider,
        name: row.name,
        configPublic: row.configPublic,
        hasCredentials: Boolean(row.credentialsEncrypted),
        credentialsHashPreview: row.credentialsHash
          ? `${row.credentialsHash.slice(0, 12)}...`
          : '',
        isDefault: row.isDefault,
        lastStatus: row.lastStatus,
        lastTestedAt: row.lastTestedAt,
        createdAt: row.createdAt,
      };
    }, true);
  },

  async getBackupTargetWithSecret(id: number): Promise<{
    target: BackupTargetConfig;
    credentials: Record<string, unknown> | null;
  } | null> {
    return withStoreLock((state) => {
      const row = state.backupTargets.find((t) => t.id === id);
      if (!row) return null;
      const credentials = row.credentialsEncrypted
        ? decryptSecretJson<Record<string, unknown>>(row.credentialsEncrypted)
        : null;
      return {
        target: {
          id: row.id,
          ownerUid: row.ownerUid,
          scope: row.scope,
          provider: row.provider,
          name: row.name,
          configPublic: row.configPublic,
          hasCredentials: Boolean(row.credentialsEncrypted),
          credentialsHashPreview: row.credentialsHash
            ? `${row.credentialsHash.slice(0, 12)}...`
            : '',
          isDefault: row.isDefault,
          lastStatus: row.lastStatus,
          lastTestedAt: row.lastTestedAt,
          createdAt: row.createdAt,
        },
        credentials,
      };
    });
  },

  async updateBackupTargetStatus(id: number, status: string) {
    return withStoreLock((state) => {
      const row = state.backupTargets.find((t) => t.id === id);
      if (!row) return null;
      const now = new Date().toISOString();
      row.lastStatus = status;
      row.lastTestedAt = now;
      row.updatedAt = now;
      return {
        id: row.id,
        ownerUid: row.ownerUid,
        scope: row.scope,
        provider: row.provider,
        name: row.name,
        configPublic: row.configPublic,
        hasCredentials: Boolean(row.credentialsEncrypted),
        credentialsHashPreview: row.credentialsHash
          ? `${row.credentialsHash.slice(0, 12)}...`
          : '',
        isDefault: row.isDefault,
        lastStatus: row.lastStatus,
        lastTestedAt: row.lastTestedAt,
        createdAt: row.createdAt,
      };
    }, true);
  },

  async deleteBackupTarget(id: number, ownerUid: string, isAdmin: boolean): Promise<boolean> {
    return withStoreLock((state) => {
      const row = state.backupTargets.find((t) => t.id === id);
      if (!row) return false;
      if (!isAdmin && row.ownerUid !== ownerUid) return false;
      if (row.scope === 'global' && row.provider === 'local' && row.isDefault) return false;
      state.backupTargets = state.backupTargets.filter((t) => t.id !== id);
      return true;
    }, true);
  },

  async upsertGoogleDriveBinding(input: {
    ownerUid: string;
    scope: BackupScopeMode;
    bindMode: GoogleDriveBindMode;
    boundEmail: string;
    visibilityMode: GoogleDriveVisibilityMode;
    folderId: string;
    accessToken: string;
    expiresInSeconds?: number;
  }): Promise<GoogleDriveBindingInfo> {
    const effectiveOwner = input.scope === 'global' ? '__global__' : input.ownerUid;
    const sealed = encryptSecretJson({
      accessToken: input.accessToken,
      boundEmail: input.boundEmail,
      bindMode: input.bindMode,
    });
    const expiresAt = new Date(Date.now() + (input.expiresInSeconds || 3500) * 1000).toISOString();

    return withStoreLock((state) => {
      const now = new Date().toISOString();
      const existing = state.googleDriveBindings.find(
        (b) => b.ownerUid === effectiveOwner && b.scope === input.scope,
      );
      if (existing) {
        existing.bindMode = input.bindMode;
        existing.boundEmail = input.boundEmail;
        existing.visibilityMode = input.visibilityMode;
        existing.folderId = input.folderId;
        existing.tokenEncrypted = sealed.encrypted;
        existing.tokenHash = sealed.hash;
        existing.expiresAt = expiresAt;
        existing.updatedAt = now;
        return {
          id: existing.id,
          ownerUid: existing.ownerUid,
          scope: existing.scope,
          bindMode: existing.bindMode,
          boundEmail: existing.boundEmail,
          visibilityMode: existing.visibilityMode,
          folderId: existing.folderId,
          tokenHashPreview: `${existing.tokenHash.slice(0, 12)}...`,
          expiresAt: existing.expiresAt,
          isExpired: new Date(existing.expiresAt).getTime() < Date.now(),
          updatedAt: existing.updatedAt,
        };
      }

      const row: StoredDriveBindingRow = {
        id: allocId(state),
        ownerUid: effectiveOwner,
        scope: input.scope,
        bindMode: input.bindMode,
        boundEmail: input.boundEmail,
        visibilityMode: input.visibilityMode,
        folderId: input.folderId,
        tokenEncrypted: sealed.encrypted,
        tokenHash: sealed.hash,
        expiresAt,
        updatedAt: now,
      };
      state.googleDriveBindings.push(row);
      return {
        id: row.id,
        ownerUid: row.ownerUid,
        scope: row.scope,
        bindMode: row.bindMode,
        boundEmail: row.boundEmail,
        visibilityMode: row.visibilityMode,
        folderId: row.folderId,
        tokenHashPreview: `${row.tokenHash.slice(0, 12)}...`,
        expiresAt: row.expiresAt,
        isExpired: new Date(expiresAt).getTime() < Date.now(),
        updatedAt: row.updatedAt,
      };
    }, true);
  },

  async getGoogleDriveBinding(
    ownerUid: string,
    scope: BackupScopeMode,
  ): Promise<{ info: GoogleDriveBindingInfo; accessToken: string } | null> {
    const effectiveOwner = scope === 'global' ? '__global__' : ownerUid;
    return withStoreLock((state) => {
      const row = state.googleDriveBindings.find(
        (b) => b.ownerUid === effectiveOwner && b.scope === scope,
      );
      if (!row) return null;
      const decrypted = decryptSecretJson<{ accessToken?: string }>(row.tokenEncrypted);
      return {
        info: {
          id: row.id,
          ownerUid: row.ownerUid,
          scope: row.scope,
          bindMode: row.bindMode,
          boundEmail: row.boundEmail,
          visibilityMode: row.visibilityMode,
          folderId: row.folderId,
          tokenHashPreview: `${row.tokenHash.slice(0, 12)}...`,
          expiresAt: row.expiresAt,
          isExpired: row.expiresAt ? new Date(row.expiresAt).getTime() < Date.now() : false,
          updatedAt: row.updatedAt,
        },
        accessToken: decrypted?.accessToken || '',
      };
    });
  },

  async updateDriveBindingVisibilityAndFolder(
    bindingId: number,
    visibilityMode: GoogleDriveVisibilityMode,
    folderId: string,
  ) {
    await withStoreLock((state) => {
      const row = state.googleDriveBindings.find((b) => b.id === bindingId);
      if (row) {
        row.visibilityMode = visibilityMode;
        row.folderId = folderId;
        row.updatedAt = new Date().toISOString();
      }
    }, true);
  },

  async deleteGoogleDriveBinding(ownerUid: string, scope: BackupScopeMode): Promise<boolean> {
    const effectiveOwner = scope === 'global' ? '__global__' : ownerUid;
    return withStoreLock((state) => {
      const before = state.googleDriveBindings.length;
      state.googleDriveBindings = state.googleDriveBindings.filter(
        (b) => !(b.ownerUid === effectiveOwner && b.scope === scope),
      );
      return state.googleDriveBindings.length < before;
    }, true);
  },

  async createBackupSnapshot(input: {
    targetId: number;
    ownerUid: string;
    comicId: number | null;
    fileName: string;
    remoteObjectKey: string;
    sizeBytes: number;
    checksumSha256: string;
    status: string;
    payloadFallback?: string;
  }): Promise<BackupSnapshotEntry> {
    return withStoreLock((state) => {
      const row: StoredBackupSnapshotRow = {
        id: allocId(state),
        targetId: input.targetId,
        ownerUid: input.ownerUid,
        comicId: input.comicId,
        fileName: input.fileName,
        remoteObjectKey: input.remoteObjectKey,
        sizeBytes: input.sizeBytes,
        checksumSha256: input.checksumSha256,
        status: input.status,
        payloadFallback: input.payloadFallback || '',
        createdAt: new Date().toISOString(),
      };
      state.backupSnapshots.push(row);
      return {
        id: row.id,
        targetId: row.targetId,
        ownerUid: row.ownerUid,
        comicId: row.comicId,
        fileName: row.fileName,
        remoteObjectKey: row.remoteObjectKey,
        sizeBytes: row.sizeBytes,
        checksumSha256: row.checksumSha256,
        status: row.status,
        createdAt: row.createdAt,
      };
    }, true);
  },

  async listBackupSnapshots(ownerUid: string, isAdmin: boolean): Promise<BackupSnapshotEntry[]> {
    return withStoreLock((state) => {
      const rows = isAdmin
        ? [...state.backupSnapshots]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 40)
        : state.backupSnapshots
            .filter((s) => s.ownerUid === ownerUid)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 30);

      const tMap = new Map(state.backupTargets.map((t) => [t.id, t]));
      const cMap = new Map(state.comics.map((c) => [c.id, c.title]));

      return rows.map((s) => {
        const t = tMap.get(s.targetId);
        return {
          id: s.id,
          targetId: s.targetId,
          targetName: t?.name,
          provider: t?.provider,
          scope: t?.scope,
          ownerUid: s.ownerUid,
          comicId: s.comicId,
          comicTitle: s.comicId ? cMap.get(s.comicId) || `Komik #${s.comicId}` : 'Full Platform Vault',
          fileName: s.fileName,
          remoteObjectKey: s.remoteObjectKey,
          sizeBytes: s.sizeBytes,
          checksumSha256: s.checksumSha256,
          status: s.status,
          createdAt: s.createdAt,
        };
      });
    });
  },

  async getBackupSnapshotRaw(id: number) {
    return withStoreLock((state) => {
      return state.backupSnapshots.find((s) => s.id === id) || null;
    });
  },
};
