import { and, asc, count, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { localStore } from './localStore.ts';
import {
  auditLogs,
  backupSnapshots,
  backupTargets,
  blogComments,
  blogPosts,
  bookRatings,
  cdnAssets,
  comics,
  dbProviderConfigs,
  developerRequests,
  googleDriveBindings,
  pages,
  playSessions,
  ratingReplies,
  solvedEduBlocks,
  systemSettings,
  userBookmarks,
  userGamification,
  users,
  userStoryForks,
} from './schema.ts';
import { decryptSecretJson, encryptSecretJson } from '../lib/cryptoVault.ts';
import { DEFAULT_BOOK_CUSTOMIZATION, DEFAULT_SEED_BLOG_POSTS } from '../lib/seedData.ts';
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

let pgUnavailableUntil = 0;

export function isUsingLocalFallback(): boolean {
  return Date.now() < pgUnavailableUntil;
}

export function resetPgAvailabilityCache(): void {
  pgUnavailableUntil = 0;
}

function isPgUnavailableError(err: unknown): boolean {
  const visited = new Set<unknown>();
  let curr: unknown = err;
  while (curr && typeof curr === 'object' && !visited.has(curr)) {
    visited.add(curr);
    const e = curr as { code?: unknown; message?: unknown; cause?: unknown };
    const code = typeof e.code === 'string' ? e.code : '';
    const msg = typeof e.message === 'string' ? e.message : '';
    if (
      ['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', '57P01', '3D000'].includes(
        code,
      ) ||
      /ENOENT|ECONNREFUSED|ECONNRESET|Connection terminated|timeout exceeded|Client has encountered a connection error|does not exist/i.test(
        msg,
      )
    ) {
      return true;
    }
    curr = e.cause;
  }
  return false;
}

async function runWithFallback<T>(
  pgFn: () => Promise<T>,
  localFn: () => Promise<T>,
  errorMessage: string,
): Promise<T> {
  if (isUsingLocalFallback()) {
    await localStore.ensureSeeded();
    return localFn();
  }
  try {
    return await pgFn();
  } catch (error) {
    if (isPgUnavailableError(error)) {
      pgUnavailableUntil = Date.now() + 60_000;
      await localStore.ensureSeeded();
      return localFn();
    }
    console.error(errorMessage, error);
    throw new Error(errorMessage, { cause: error });
  }
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildLast7Days(): WeeklyActivityPoint[] {
  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const points: WeeklyActivityPoint[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000);
    points.push({
      date: d.toISOString().slice(0, 10),
      label: dayNames[d.getDay()],
      pagesRead: 0,
      xpEarned: 0,
    });
  }
  return points;
}

function computeBadgesList(params: {
  badges: string[];
  pagesRead: number;
  quizzesSolved: number;
  forksCreated: number;
  booksCompleted: number;
  xp: number;
}): string[] {
  const set = new Set(params.badges || []);
  if (params.pagesRead >= 1) set.add('Pembaca Perdana');
  if (params.pagesRead >= 10) set.add('Penjelajah Halaman');
  if (params.quizzesSolved >= 1) set.add('Pemikir Saintek');
  if (params.quizzesSolved >= 5) set.add('Master Logika');
  if (params.forksCreated >= 1) set.add('Penulis Cabang');
  if (params.booksCompleted >= 1) set.add('Penakluk Bab');
  if (params.xp >= 250) set.add('Kolektor 250 XP');
  return Array.from(set);
}

function mergeTodayActivity(
  existing: WeeklyActivityPoint[],
  pagesDelta: number,
  xpDelta: number,
): WeeklyActivityPoint[] {
  const todayIso = new Date().toISOString().slice(0, 10);
  const template = buildLast7Days();
  const byDate = new Map(existing.map((p) => [p.date, p]));
  const merged = template.map((pt) => (byDate.has(pt.date) ? { ...byDate.get(pt.date)! } : pt));
  const todayPt = merged.find((p) => p.date === todayIso);
  if (todayPt) {
    todayPt.pagesRead += pagesDelta;
    todayPt.xpEarned += xpDelta;
  }
  return merged;
}

export async function hasAnyComics(): Promise<boolean> {
  return runWithFallback(
    async () => {
      const existing = await db.select({ value: count() }).from(comics);
      return Number(existing[0]?.value ?? 0) > 0;
    },
    async () => {
      const items = await localStore.listComics(true);
      return items.length > 0;
    },
    'Gagal memeriksa ketersediaan komik.',
  );
}

export async function hasAnyDbProviders(): Promise<boolean> {
  return runWithFallback(
    async () => {
      const existing = await db.select({ value: count() }).from(dbProviderConfigs);
      return Number(existing[0]?.value ?? 0) > 0;
    },
    async () => {
      const items = await localStore.listDbProviders();
      return items.length > 0;
    },
    'Gagal memeriksa profil database.',
  );
}

export async function upsertUserFromAuth(
  uid: string,
  email: string,
  displayName: string,
): Promise<DbUserProfile> {
  return runWithFallback(
    async () => {
      const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
      if (existing.length > 0) {
        const updated = await db
          .update(users)
          .set({ email, displayName })
          .where(eq(users.uid, uid))
          .returning();
        return mapUser(updated[0]);
      }

      const totalUsers = await db.select({ value: count() }).from(users);
      const isFirstUser = Number(totalUsers[0]?.value ?? 0) === 0;
      const isOwner = email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase();
      const initialRole: UserRole = isOwner || isFirstUser ? 'admin' : 'user';

      const inserted = await db
        .insert(users)
        .values({
          uid,
          email,
          displayName,
          role: initialRole,
          preferredLang: 'id',
          backupPreferenceMode: 'default_global',
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email, displayName },
        })
        .returning();

      await db
        .insert(userGamification)
        .values({
          userUid: uid,
          xp: 10,
          level: 1,
          badgesJson: JSON.stringify(['Pembaca Perdana']),
          weeklyActivityJson: JSON.stringify(buildLast7Days()),
        })
        .onConflictDoNothing();

      return mapUser(inserted[0]);
    },
    () => localStore.upsertUserFromAuth(uid, email, displayName),
    'Gagal menyinkronkan profil pengguna.',
  );
}

function mapUser(row: typeof users.$inferSelect): DbUserProfile {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    role: (row.role as UserRole) || 'user',
    preferredLang: (row.preferredLang as AppLang) || 'id',
    backupPreferenceMode:
      (row.backupPreferenceMode as DeveloperBackupPreference) || 'default_global',
    createdAt: row.createdAt ? row.createdAt.toISOString() : undefined,
  };
}

export async function updateUserLang(uid: string, lang: AppLang): Promise<DbUserProfile | null> {
  return runWithFallback(
    async () => {
      const res = await db
        .update(users)
        .set({ preferredLang: lang })
        .where(eq(users.uid, uid))
        .returning();
      return res[0] ? mapUser(res[0]) : null;
    },
    () => localStore.updateUserLang(uid, lang),
    'Gagal memperbarui bahasa pengguna.',
  );
}

export async function updateUserBackupPreference(
  uid: string,
  mode: DeveloperBackupPreference,
): Promise<DbUserProfile | null> {
  return runWithFallback(
    async () => {
      const res = await db
        .update(users)
        .set({ backupPreferenceMode: mode })
        .where(eq(users.uid, uid))
        .returning();
      return res[0] ? mapUser(res[0]) : null;
    },
    () => localStore.updateUserBackupPreference(uid, mode),
    'Gagal memperbarui preferensi mode backup.',
  );
}

export async function listAllUsers(): Promise<DbUserProfile[]> {
  return runWithFallback(
    async () => {
      const rows = await db.select().from(users).orderBy(desc(users.createdAt));
      return rows.map(mapUser);
    },
    () => localStore.listAllUsers(),
    'Gagal memuat daftar pengguna.',
  );
}

export async function updateUserRole(uid: string, role: UserRole): Promise<DbUserProfile | null> {
  return runWithFallback(
    async () => {
      const res = await db.update(users).set({ role }).where(eq(users.uid, uid)).returning();
      return res[0] ? mapUser(res[0]) : null;
    },
    () => localStore.updateUserRole(uid, role),
    'Gagal memperbarui peran pengguna.',
  );
}

export async function listComics(includeAll = false): Promise<ComicBookData[]> {
  return runWithFallback<ComicBookData[]>(
    async () => {
      const rows = includeAll
        ? await db.select().from(comics).orderBy(desc(comics.updatedAt))
        : await db
            .select()
            .from(comics)
            .where(eq(comics.status, 'published'))
            .orderBy(desc(comics.updatedAt));

      const [allPages, allForks, allRatings] = await Promise.all([
        db.select({ comicId: pages.comicId }).from(pages),
        db.select({ comicId: userStoryForks.comicId }).from(userStoryForks),
        db
          .select({
            comicId: bookRatings.comicId,
            rating: bookRatings.rating,
            status: bookRatings.status,
          })
          .from(bookRatings),
      ]);

      const pageCounts = new Map<number, number>();
      for (const p of allPages) {
        pageCounts.set(p.comicId, (pageCounts.get(p.comicId) ?? 0) + 1);
      }
      const forkCounts = new Map<number, number>();
      for (const f of allForks) {
        forkCounts.set(f.comicId, (forkCounts.get(f.comicId) ?? 0) + 1);
      }
      const ratingAgg = new Map<number, { sum: number; count: number }>();
      for (const r of allRatings) {
        if (r.status !== 'approved') continue;
        const curr = ratingAgg.get(r.comicId) ?? { sum: 0, count: 0 };
        curr.sum += r.rating;
        curr.count += 1;
        ratingAgg.set(r.comicId, curr);
      }

      return rows.map((row) => {
        const agg = ratingAgg.get(row.id);
        return {
          id: row.id,
          slug: row.slug,
          title: row.title,
          titleEn: row.titleEn,
          synopsis: row.synopsis,
          synopsisEn: row.synopsisEn,
          genre: row.genre,
          coverImageUrl: row.coverImageUrl,
          authorUid: row.authorUid,
          authorName: row.authorName,
          status: row.status as ComicBookData['status'],
          allowUserStoryFork: row.allowUserStoryFork,
          initialState: safeJsonParse<Record<string, number>>(row.initialStateJson, {}),
          customization: {
            ...DEFAULT_BOOK_CUSTOMIZATION,
            ...safeJsonParse<Partial<BookCustomization>>(row.customizationJson, {}),
          },
          avgRating: agg && agg.count > 0 ? Math.round((agg.sum / agg.count) * 10) / 10 : 0,
          ratingCount: agg?.count ?? 0,
          pageCount: pageCounts.get(row.id) ?? 0,
          forkCount: forkCounts.get(row.id) ?? 0,
          createdAt: row.createdAt ? row.createdAt.toISOString() : undefined,
          updatedAt: row.updatedAt ? row.updatedAt.toISOString() : undefined,
        };
      });
    },
    () => localStore.listComics(includeAll),
    'Gagal memuat katalog komik.',
  );
}

export async function getComicDetail(slugOrId: string): Promise<ComicBookData | null> {
  return runWithFallback(
    async () => {
      const numericId = Number(slugOrId);
      const comicRows =
        !Number.isNaN(numericId) && Number.isInteger(numericId)
          ? await db.select().from(comics).where(eq(comics.id, numericId)).limit(1)
          : await db.select().from(comics).where(eq(comics.slug, slugOrId)).limit(1);

      if (comicRows.length === 0) return null;
      const row = comicRows[0];

      const [pageRows, forkRows, ratingRows] = await Promise.all([
        db.select().from(pages).where(eq(pages.comicId, row.id)).orderBy(asc(pages.pageNumber)),
        db
          .select()
          .from(userStoryForks)
          .where(eq(userStoryForks.comicId, row.id))
          .orderBy(desc(userStoryForks.createdAt)),
        db
          .select({ rating: bookRatings.rating, status: bookRatings.status })
          .from(bookRatings)
          .where(eq(bookRatings.comicId, row.id)),
      ]);

      const customization: BookCustomization = {
        ...DEFAULT_BOOK_CUSTOMIZATION,
        ...safeJsonParse<Partial<BookCustomization>>(row.customizationJson, {}),
      };

      const mappedPages: ComicPageData[] = pageRows.map((p) => ({
        id: p.id,
        comicId: p.comicId,
        pageNumber: p.pageNumber,
        chapterTitle: p.chapterTitle,
        layoutType: (p.layoutType as PageLayoutType) || 'split-2',
        panels: safeJsonParse<ComicPanel[]>(p.panelsJson, []),
        textBoxes: safeJsonParse<PageTextBox[]>(p.textBoxesJson, []),
        eduBlocks: safeJsonParse<PageEduBlock[]>(p.eduBlocksJson, []),
        transitionStyle: (p.transitionStyle as TransitionStyle) || customization.transitionStyle || 'curl-classic',
        choices: safeJsonParse<ComicChoice[]>(p.choicesJson, []),
        isEnding: p.isEnding,
        endingLabel: p.endingLabel,
      }));

      const mappedForks: UserStoryForkData[] = forkRows.map((f) => ({
        id: f.id,
        comicId: f.comicId,
        parentPageNumber: f.parentPageNumber,
        authorUid: f.authorUid,
        authorName: f.authorName,
        playerPrompt: f.playerPrompt,
        branchTitle: f.branchTitle,
        panels: safeJsonParse<ComicPanel[]>(f.panelsJson, []),
        choices: safeJsonParse<ComicChoice[]>(f.choicesJson, []),
        createdAt: f.createdAt ? f.createdAt.toISOString() : undefined,
      }));

      const approvedRatings = ratingRows.filter((r) => r.status === 'approved');
      const avgRating =
        approvedRatings.length > 0
          ? Math.round(
              (approvedRatings.reduce((acc, r) => acc + r.rating, 0) / approvedRatings.length) * 10,
            ) / 10
          : 0;

      return {
        id: row.id,
        slug: row.slug,
        title: row.title,
        titleEn: row.titleEn,
        synopsis: row.synopsis,
        synopsisEn: row.synopsisEn,
        genre: row.genre,
        coverImageUrl: row.coverImageUrl,
        authorUid: row.authorUid,
        authorName: row.authorName,
        status: row.status as ComicBookData['status'],
        allowUserStoryFork: row.allowUserStoryFork,
        initialState: safeJsonParse<Record<string, number>>(row.initialStateJson, {}),
        customization,
        avgRating,
        ratingCount: approvedRatings.length,
        pages: mappedPages,
        forks: mappedForks,
        pageCount: mappedPages.length,
        forkCount: mappedForks.length,
        createdAt: row.createdAt ? row.createdAt.toISOString() : undefined,
        updatedAt: row.updatedAt ? row.updatedAt.toISOString() : undefined,
      };
    },
    () => localStore.getComicDetail(slugOrId),
    'Gagal memuat detail komik.',
  );
}

export async function createComicWithPages(input: {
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
  return runWithFallback(
    async () => {
      const customization: BookCustomization = {
        ...DEFAULT_BOOK_CUSTOMIZATION,
        ...(input.customization || {}),
      };
      const inserted = await db
        .insert(comics)
        .values({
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
          initialStateJson: JSON.stringify(input.initialState ?? {}),
          customizationJson: JSON.stringify(customization),
        })
        .returning();

      const comic = inserted[0];
      if (input.pages.length > 0) {
        await db.insert(pages).values(
          input.pages.map((p, idx) => ({
            comicId: comic.id,
            pageNumber: p.pageNumber || idx + 1,
            chapterTitle: p.chapterTitle || `Bab ${idx + 1}`,
            layoutType: p.layoutType || 'split-2',
            panelsJson: JSON.stringify(p.panels ?? []),
            textBoxesJson: JSON.stringify(p.textBoxes ?? []),
            eduBlocksJson: JSON.stringify(p.eduBlocks ?? []),
            transitionStyle: p.transitionStyle || customization.transitionStyle || 'curl-classic',
            choicesJson: JSON.stringify(p.choices ?? []),
            isEnding: Boolean(p.isEnding),
            endingLabel: p.endingLabel || '',
          })),
        );
      }

      const detail = await getComicDetail(String(comic.id));
      if (!detail) throw new Error('Comic creation verification failed');
      return detail;
    },
    () => localStore.createComicWithPages(input),
    'Gagal menyimpan game komik baru.',
  );
}

export async function updateComicWithPages(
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
  return runWithFallback(
    async () => {
      const existingRows = await db.select().from(comics).where(eq(comics.id, comicId)).limit(1);
      if (existingRows.length === 0) return null;
      const existingCustom = safeJsonParse<BookCustomization>(
        existingRows[0].customizationJson,
        DEFAULT_BOOK_CUSTOMIZATION,
      );
      const nextCustom: BookCustomization = {
        ...DEFAULT_BOOK_CUSTOMIZATION,
        ...existingCustom,
        ...(input.customization || {}),
      };

      await db
        .update(comics)
        .set({
          title: input.title,
          titleEn: input.titleEn || input.title,
          synopsis: input.synopsis,
          synopsisEn: input.synopsisEn || input.synopsis,
          genre: input.genre,
          coverImageUrl: input.coverImageUrl,
          status: input.status,
          allowUserStoryFork: input.allowUserStoryFork,
          initialStateJson: JSON.stringify(input.initialState ?? {}),
          customizationJson: JSON.stringify(nextCustom),
          updatedAt: new Date(),
        })
        .where(eq(comics.id, comicId));

      await db.delete(pages).where(eq(pages.comicId, comicId));
      if (input.pages.length > 0) {
        await db.insert(pages).values(
          input.pages.map((p, idx) => ({
            comicId,
            pageNumber: p.pageNumber || idx + 1,
            chapterTitle: p.chapterTitle || `Bab ${idx + 1}`,
            layoutType: p.layoutType || 'split-2',
            panelsJson: JSON.stringify(p.panels ?? []),
            textBoxesJson: JSON.stringify(p.textBoxes ?? []),
            eduBlocksJson: JSON.stringify(p.eduBlocks ?? []),
            transitionStyle: p.transitionStyle || nextCustom.transitionStyle || 'curl-classic',
            choicesJson: JSON.stringify(p.choices ?? []),
            isEnding: Boolean(p.isEnding),
            endingLabel: p.endingLabel || '',
          })),
        );
      }

      return await getComicDetail(String(comicId));
    },
    () => localStore.updateComicWithPages(comicId, input),
    'Gagal memperbarui komik.',
  );
}

export async function updateComicStatus(
  comicId: number,
  status: ComicBookData['status'],
): Promise<ComicBookData | null> {
  return runWithFallback(
    async () => {
      const res = await db
        .update(comics)
        .set({ status, updatedAt: new Date() })
        .where(eq(comics.id, comicId))
        .returning();
      if (!res[0]) return null;
      return await getComicDetail(String(comicId));
    },
    () => localStore.updateComicStatus(comicId, status),
    'Gagal memperbarui status publikasi komik.',
  );
}

export async function deleteComicById(comicId: number): Promise<boolean> {
  return runWithFallback(
    async () => {
      const res = await db.delete(comics).where(eq(comics.id, comicId)).returning();
      return res.length > 0;
    },
    () => localStore.deleteComicById(comicId),
    'Gagal menghapus komik.',
  );
}

export async function createUserStoryFork(input: {
  comicId: number;
  parentPageNumber: number;
  authorUid: string;
  authorName: string;
  playerPrompt: string;
  branchTitle: string;
  panels: ComicPanel[];
  choices: ComicChoice[];
}): Promise<UserStoryForkData> {
  return runWithFallback(
    async () => {
      const inserted = await db
        .insert(userStoryForks)
        .values({
          comicId: input.comicId,
          parentPageNumber: input.parentPageNumber,
          authorUid: input.authorUid,
          authorName: input.authorName,
          playerPrompt: input.playerPrompt,
          branchTitle: input.branchTitle,
          panelsJson: JSON.stringify(input.panels),
          choicesJson: JSON.stringify(input.choices),
        })
        .returning();

      if (input.authorUid && input.authorUid !== 'guest-reader') {
        const gRows = await db
          .select()
          .from(userGamification)
          .where(eq(userGamification.userUid, input.authorUid))
          .limit(1);
        const curr = gRows[0];
        const nextXp = (curr?.xp ?? 10) + 25;
        const nextForks = (curr?.forksCreated ?? 0) + 1;
        const weekly = mergeTodayActivity(
          safeJsonParse<WeeklyActivityPoint[]>(curr?.weeklyActivityJson || '[]', []),
          0,
          25,
        );
        const badges = computeBadgesList({
          badges: safeJsonParse<string[]>(curr?.badgesJson || '[]', []),
          pagesRead: curr?.pagesRead ?? 0,
          quizzesSolved: curr?.quizzesSolved ?? 0,
          forksCreated: nextForks,
          booksCompleted: curr?.booksCompleted ?? 0,
          xp: nextXp,
        });
        await db
          .insert(userGamification)
          .values({
            userUid: input.authorUid,
            xp: nextXp,
            level: Math.floor(nextXp / 100) + 1,
            forksCreated: nextForks,
            badgesJson: JSON.stringify(badges),
            weeklyActivityJson: JSON.stringify(weekly),
          })
          .onConflictDoUpdate({
            target: userGamification.userUid,
            set: {
              xp: nextXp,
              level: Math.floor(nextXp / 100) + 1,
              forksCreated: nextForks,
              badgesJson: JSON.stringify(badges),
              weeklyActivityJson: JSON.stringify(weekly),
              updatedAt: new Date(),
            },
          });
      }

      const f = inserted[0];
      return {
        id: f.id,
        comicId: f.comicId,
        parentPageNumber: f.parentPageNumber,
        authorUid: f.authorUid,
        authorName: f.authorName,
        playerPrompt: f.playerPrompt,
        branchTitle: f.branchTitle,
        panels: safeJsonParse<ComicPanel[]>(f.panelsJson, []),
        choices: safeJsonParse<ComicChoice[]>(f.choicesJson, []),
        createdAt: f.createdAt ? f.createdAt.toISOString() : undefined,
      };
    },
    () => localStore.createUserStoryFork(input),
    'Gagal menyimpan alur cerita pemain.',
  );
}

export async function upsertPlaySession(input: {
  comicId: number;
  userUid: string;
  currentPageNumber: number;
  variables: Record<string, number>;
  history: number[];
}): Promise<{ currentPageNumber: number; variables: Record<string, number>; history: number[] }> {
  return runWithFallback(
    async () => {
      const existing = await db
        .select()
        .from(playSessions)
        .where(and(eq(playSessions.comicId, input.comicId), eq(playSessions.userUid, input.userUid)))
        .limit(1);

      if (existing.length > 0) {
        const updated = await db
          .update(playSessions)
          .set({
            currentPageNumber: input.currentPageNumber,
            variablesJson: JSON.stringify(input.variables),
            historyJson: JSON.stringify(input.history),
            updatedAt: new Date(),
          })
          .where(eq(playSessions.id, existing[0].id))
          .returning();
        return {
          currentPageNumber: updated[0].currentPageNumber,
          variables: safeJsonParse<Record<string, number>>(updated[0].variablesJson, {}),
          history: safeJsonParse<number[]>(updated[0].historyJson, [1]),
        };
      }

      const inserted = await db
        .insert(playSessions)
        .values({
          comicId: input.comicId,
          userUid: input.userUid,
          currentPageNumber: input.currentPageNumber,
          variablesJson: JSON.stringify(input.variables),
          historyJson: JSON.stringify(input.history),
        })
        .returning();
      return {
        currentPageNumber: inserted[0].currentPageNumber,
        variables: safeJsonParse<Record<string, number>>(inserted[0].variablesJson, {}),
        history: safeJsonParse<number[]>(inserted[0].historyJson, [1]),
      };
    },
    async () => {
      const saved = await localStore.upsertPlaySession(input);
      return {
        currentPageNumber: saved.currentPageNumber,
        variables: saved.variables,
        history: saved.history,
      };
    },
    'Gagal menyimpan progres permainan.',
  );
}

export async function getPlaySession(comicId: number, userUid: string) {
  return runWithFallback(
    async () => {
      const rows = await db
        .select()
        .from(playSessions)
        .where(and(eq(playSessions.comicId, comicId), eq(playSessions.userUid, userUid)))
        .limit(1);
      if (!rows[0]) return null;
      return {
        currentPageNumber: rows[0].currentPageNumber,
        variables: safeJsonParse<Record<string, number>>(rows[0].variablesJson, {}),
        history: safeJsonParse<number[]>(rows[0].historyJson, [1]),
      };
    },
    () => localStore.getPlaySession(comicId, userUid),
    'Gagal membaca progres permainan.',
  );
}

function mapDbProvider(row: typeof dbProviderConfigs.$inferSelect): DbProviderProfile {
  return {
    id: row.id,
    name: row.name,
    providerType: row.providerType as DbProviderProfile['providerType'],
    connectionMode: row.connectionMode,
    hostMasked: row.hostMasked,
    envVarRef: row.envVarRef,
    isActive: row.isActive,
    lastHealthStatus: row.lastHealthStatus,
    lastLatencyMs: row.lastLatencyMs,
    configMeta: safeJsonParse<Record<string, string | boolean | number>>(row.configMetaJson, {}),
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : undefined,
  };
}

export async function listDbProviders(): Promise<DbProviderProfile[]> {
  return runWithFallback(
    async () => {
      const rows = await db
        .select()
        .from(dbProviderConfigs)
        .orderBy(desc(dbProviderConfigs.isActive), asc(dbProviderConfigs.id));
      return rows.map(mapDbProvider);
    },
    () => localStore.listDbProviders(),
    'Gagal memuat konfigurasi database.',
  );
}

export async function createDbProvider(input: {
  name: string;
  providerType: DbProviderProfile['providerType'];
  connectionMode: string;
  hostMasked: string;
  envVarRef: string;
  configMeta: Record<string, string | boolean | number>;
}): Promise<DbProviderProfile> {
  return runWithFallback(
    async () => {
      const inserted = await db
        .insert(dbProviderConfigs)
        .values({
          name: input.name,
          providerType: input.providerType,
          connectionMode: input.connectionMode,
          hostMasked: input.hostMasked,
          envVarRef: input.envVarRef,
          isActive: false,
          lastHealthStatus: 'configured',
          lastLatencyMs: 0,
          configMetaJson: JSON.stringify(input.configMeta),
        })
        .returning();
      return mapDbProvider(inserted[0]);
    },
    () => localStore.createDbProvider(input),
    'Gagal menambahkan profil database.',
  );
}

export async function updateDbProviderHealth(
  id: number,
  status: string,
  latencyMs: number,
): Promise<DbProviderProfile | null> {
  return runWithFallback(
    async () => {
      const res = await db
        .update(dbProviderConfigs)
        .set({
          lastHealthStatus: status,
          lastLatencyMs: latencyMs,
          lastCheckedAt: new Date(),
        })
        .where(eq(dbProviderConfigs.id, id))
        .returning();
      return res[0] ? mapDbProvider(res[0]) : null;
    },
    () => localStore.updateDbProviderHealth(id, status, latencyMs),
    'Gagal memperbarui status koneksi database.',
  );
}

export async function activateDbProvider(id: number): Promise<DbProviderProfile[]> {
  return runWithFallback(
    async () => {
      await db.update(dbProviderConfigs).set({ isActive: false });
      await db
        .update(dbProviderConfigs)
        .set({ isActive: true, lastCheckedAt: new Date() })
        .where(eq(dbProviderConfigs.id, id));
      return await listDbProviders();
    },
    () => localStore.activateDbProvider(id),
    'Gagal mengaktifkan profil database.',
  );
}

export async function deleteDbProvider(id: number): Promise<boolean> {
  return runWithFallback(
    async () => {
      const res = await db
        .delete(dbProviderConfigs)
        .where(and(eq(dbProviderConfigs.id, id), eq(dbProviderConfigs.isActive, false)))
        .returning();
      return res.length > 0;
    },
    () => localStore.deleteDbProvider(id),
    'Profil database aktif tidak dapat dihapus.',
  );
}

export async function recordAuditLog(input: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId?: string;
  detail?: string;
}) {
  try {
    if (isUsingLocalFallback()) {
      await localStore.recordAuditLog(input);
      return;
    }
    await db.insert(auditLogs).values({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId || '',
      detail: input.detail || '',
    });
  } catch (error) {
    if (isPgUnavailableError(error)) {
      pgUnavailableUntil = Date.now() + 60_000;
      await localStore.recordAuditLog(input);
      return;
    }
    console.error('Audit log insert failed:', error);
  }
}

export async function listAuditLogs(limitCount = 40): Promise<AuditLogEntry[]> {
  return runWithFallback(
    async () => {
      const rows = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limitCount);
      return rows.map((r) => ({
        id: r.id,
        actorUid: r.actorUid,
        actorEmail: r.actorEmail,
        action: r.action,
        targetType: r.targetType,
        targetId: r.targetId,
        detail: r.detail,
        createdAt: r.createdAt ? r.createdAt.toISOString() : undefined,
      }));
    },
    () => localStore.listAuditLogs(limitCount),
    'Gagal membaca log audit.',
  );
}

export async function getAdminStats() {
  return runWithFallback(
    async () => {
      const [uCount, cCount, pCount, fCount] = await Promise.all([
        db.select({ value: count() }).from(users),
        db.select({ value: count() }).from(comics),
        db.select({ value: count() }).from(pages),
        db.select({ value: count() }).from(userStoryForks),
      ]);
      return {
        totalUsers: Number(uCount[0]?.value ?? 0),
        totalComics: Number(cCount[0]?.value ?? 0),
        totalPages: Number(pCount[0]?.value ?? 0),
        totalForks: Number(fCount[0]?.value ?? 0),
      };
    },
    () => localStore.getAdminStats(),
    'Gagal menghitung statistik server.',
  );
}

// ============================================================================
// SYSTEM SETTINGS (AI GOVERNANCE + PERMISSION MATRIX) & SEED DEFAULTS
// ============================================================================
export async function ensureSystemDefaultsSeeded(): Promise<void> {
  return runWithFallback(
    async () => {
      const defaults: Array<{ key: string; valueJson: string }> = [
        { key: 'ai_master_enabled', valueJson: 'true' },
        { key: 'ai_doc_summary_enabled', valueJson: 'true' },
        { key: 'book_publish_policy', valueJson: '"moderation_first"' },
        { key: 'blog_create_policy', valueJson: '"admin_dev"' },
        { key: 'comment_policy', valueJson: '"open_logged_in"' },
      ];
      for (const d of defaults) {
        await db
          .insert(systemSettings)
          .values({ key: d.key, valueJson: d.valueJson, updatedByUid: 'system' })
          .onConflictDoNothing();
      }

      const existingBlogs = await db.select({ value: count() }).from(blogPosts);
      if (Number(existingBlogs[0]?.value ?? 0) === 0) {
        for (const post of DEFAULT_SEED_BLOG_POSTS) {
          await db
            .insert(blogPosts)
            .values({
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
            })
            .onConflictDoNothing();
        }
      }

      const existingTargets = await db
        .select({ value: count() })
        .from(backupTargets)
        .where(eq(backupTargets.scope, 'global'));
      if (Number(existingTargets[0]?.value ?? 0) === 0) {
        await db.insert(backupTargets).values({
          ownerUid: '__global__',
          scope: 'global',
          provider: 'local',
          name: 'Local Server Vault (.ifbk)',
          configPublicJson: JSON.stringify({ localSubdir: 'global_vault' }),
          credentialsEncrypted: '',
          credentialsHash: '',
          isDefault: true,
          lastStatus: 'ready',
          lastTestedAt: new Date(),
        });
      }
    },
    () => localStore.ensureSystemDefaultsSeeded(),
    'Gagal menyinkronkan pengaturan sistem.',
  );
}

export async function getSystemCapabilities(): Promise<SystemCapabilities> {
  return runWithFallback(
    async () => {
      const rows = await db.select().from(systemSettings);
      const map = new Map<string, unknown>();
      for (const r of rows) {
        map.set(r.key, safeJsonParse<unknown>(r.valueJson, true));
      }
      const aiMasterEnabled = Boolean(map.get('ai_master_enabled') ?? true);
      const aiDocSummaryEnabled = Boolean(map.get('ai_doc_summary_enabled') ?? true);
      const bookPublishPolicy =
        (map.get('book_publish_policy') as BookPublishPolicy) || 'moderation_first';
      const blogCreatePolicy =
        (map.get('blog_create_policy') as BlogCreatePolicy) || 'admin_dev';
      const commentPolicy =
        (map.get('comment_policy') as CommentPolicy) || 'open_logged_in';

      return {
        aiMasterEnabled,
        aiDocSummaryEnabled,
        effectiveDocAiEnabled: aiMasterEnabled && aiDocSummaryEnabled,
        bookPublishPolicy,
        blogCreatePolicy,
        commentPolicy,
      };
    },
    () => localStore.getSystemCapabilities(),
    'Gagal membaca kebijakan sistem.',
  );
}

export async function setSystemCapabilities(input: {
  aiMasterEnabled?: boolean;
  aiDocSummaryEnabled?: boolean;
  bookPublishPolicy?: BookPublishPolicy;
  blogCreatePolicy?: BlogCreatePolicy;
  commentPolicy?: CommentPolicy;
  updatedByUid: string;
}): Promise<SystemCapabilities> {
  return runWithFallback(
    async () => {
      const pairs: Array<[string, unknown]> = [];
      if (typeof input.aiMasterEnabled === 'boolean') pairs.push(['ai_master_enabled', input.aiMasterEnabled]);
      if (typeof input.aiDocSummaryEnabled === 'boolean') pairs.push(['ai_doc_summary_enabled', input.aiDocSummaryEnabled]);
      if (input.bookPublishPolicy) pairs.push(['book_publish_policy', input.bookPublishPolicy]);
      if (input.blogCreatePolicy) pairs.push(['blog_create_policy', input.blogCreatePolicy]);
      if (input.commentPolicy) pairs.push(['comment_policy', input.commentPolicy]);

      for (const [key, val] of pairs) {
        await db
          .insert(systemSettings)
          .values({
            key,
            valueJson: JSON.stringify(val),
            updatedByUid: input.updatedByUid,
          })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: {
              valueJson: JSON.stringify(val),
              updatedByUid: input.updatedByUid,
              updatedAt: new Date(),
            },
          });
      }
      return getSystemCapabilities();
    },
    () => localStore.setSystemCapabilities(input),
    'Gagal menyimpan kebijakan sistem.',
  );
}

// ============================================================================
// BOOK RATINGS & PUBLIC NESTED REPLIES
// ============================================================================
export async function listBookRatings(comicId: number, includeAll = false): Promise<BookRatingEntry[]> {
  return runWithFallback(
    async () => {
      const ratings = await db
        .select()
        .from(bookRatings)
        .where(eq(bookRatings.comicId, comicId))
        .orderBy(desc(bookRatings.createdAt));

      const filteredRatings = includeAll ? ratings : ratings.filter((r) => r.status === 'approved');
      const replies = await db
        .select()
        .from(ratingReplies)
        .where(eq(ratingReplies.comicId, comicId))
        .orderBy(asc(ratingReplies.createdAt));

      return filteredRatings.map((r) => ({
        id: r.id,
        comicId: r.comicId,
        userUid: r.userUid,
        userName: r.userName,
        userRole: (r.userRole as UserRole) || 'user',
        rating: r.rating,
        reviewText: r.reviewText,
        status: r.status as BookRatingEntry['status'],
        createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
        updatedAt: r.updatedAt ? r.updatedAt.toISOString() : new Date().toISOString(),
        replies: replies
          .filter((rep) => rep.ratingId === r.id && (includeAll || rep.status === 'approved'))
          .map((rep) => ({
            id: rep.id,
            ratingId: rep.ratingId,
            comicId: rep.comicId,
            parentReplyId: rep.parentReplyId ?? null,
            authorUid: rep.authorUid,
            authorName: rep.authorName,
            authorRole: (rep.authorRole as UserRole) || 'user',
            body: rep.body,
            status: rep.status as RatingReplyEntry['status'],
            createdAt: rep.createdAt ? rep.createdAt.toISOString() : new Date().toISOString(),
          })),
      }));
    },
    () => localStore.listBookRatings(comicId, includeAll),
    'Gagal memuat ulasan dan rating buku.',
  );
}

export async function upsertBookRating(input: {
  comicId: number;
  userUid: string;
  userName: string;
  userRole: UserRole;
  rating: number;
  reviewText: string;
  status: BookRatingEntry['status'];
}): Promise<BookRatingEntry> {
  return runWithFallback(
    async () => {
      const clamped = Math.max(1, Math.min(5, Math.round(input.rating)));
      const existing = await db
        .select()
        .from(bookRatings)
        .where(and(eq(bookRatings.comicId, input.comicId), eq(bookRatings.userUid, input.userUid)))
        .limit(1);

      let saved: typeof bookRatings.$inferSelect;
      if (existing[0]) {
        const updated = await db
          .update(bookRatings)
          .set({
            rating: clamped,
            reviewText: input.reviewText,
            userName: input.userName,
            userRole: input.userRole,
            status: input.status,
            updatedAt: new Date(),
          })
          .where(eq(bookRatings.id, existing[0].id))
          .returning();
        saved = updated[0];
      } else {
        const inserted = await db
          .insert(bookRatings)
          .values({
            comicId: input.comicId,
            userUid: input.userUid,
            userName: input.userName,
            userRole: input.userRole,
            rating: clamped,
            reviewText: input.reviewText,
            status: input.status,
          })
          .returning();
        saved = inserted[0];
      }

      const list = await listBookRatings(input.comicId, true);
      const found = list.find((r) => r.id === saved.id);
      return (
        found || {
          id: saved.id,
          comicId: saved.comicId,
          userUid: saved.userUid,
          userName: saved.userName,
          userRole: (saved.userRole as UserRole) || 'user',
          rating: saved.rating,
          reviewText: saved.reviewText,
          status: saved.status as BookRatingEntry['status'],
          replies: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
      );
    },
    () => localStore.upsertBookRating(input),
    'Gagal menyimpan rating buku.',
  );
}

export async function createRatingReply(input: {
  ratingId: number;
  comicId: number;
  parentReplyId?: number | null;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  status: RatingReplyEntry['status'];
}): Promise<RatingReplyEntry> {
  return runWithFallback(
    async () => {
      const inserted = await db
        .insert(ratingReplies)
        .values({
          ratingId: input.ratingId,
          comicId: input.comicId,
          parentReplyId: input.parentReplyId ?? null,
          authorUid: input.authorUid,
          authorName: input.authorName,
          authorRole: input.authorRole,
          body: input.body,
          status: input.status,
        })
        .returning();
      const rep = inserted[0];
      return {
        id: rep.id,
        ratingId: rep.ratingId,
        comicId: rep.comicId,
        parentReplyId: rep.parentReplyId ?? null,
        authorUid: rep.authorUid,
        authorName: rep.authorName,
        authorRole: (rep.authorRole as UserRole) || 'user',
        body: rep.body,
        status: rep.status as RatingReplyEntry['status'],
        createdAt: rep.createdAt ? rep.createdAt.toISOString() : new Date().toISOString(),
      };
    },
    () => localStore.createRatingReply(input),
    'Gagal mengirim balasan ulasan.',
  );
}

// ============================================================================
// BLOG & NEWS + COMMENTS
// ============================================================================
export async function listBlogPosts(includeAll = false): Promise<BlogPostEntry[]> {
  return runWithFallback<BlogPostEntry[]>(
    async () => {
      const rows = includeAll
        ? await db.select().from(blogPosts).orderBy(desc(blogPosts.createdAt))
        : await db
            .select()
            .from(blogPosts)
            .where(eq(blogPosts.status, 'published'))
            .orderBy(desc(blogPosts.createdAt));

      const allComments = await db
        .select({ postId: blogComments.postId, status: blogComments.status })
        .from(blogComments);
      const cMap = new Map<number, number>();
      for (const c of allComments) {
        if (c.status === 'approved') {
          cMap.set(c.postId, (cMap.get(c.postId) ?? 0) + 1);
        }
      }

      return rows.map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        category: p.category,
        coverImageUrl: p.coverImageUrl,
        excerpt: p.excerpt,
        contentHtml: p.contentHtml,
        authorUid: p.authorUid,
        authorName: p.authorName,
        authorRole: (p.authorRole as UserRole) || 'admin',
        status: p.status as BlogPostEntry['status'],
        viewsCount: p.viewsCount,
        commentCount: cMap.get(p.id) ?? 0,
        createdAt: p.createdAt ? p.createdAt.toISOString() : new Date().toISOString(),
        updatedAt: p.updatedAt ? p.updatedAt.toISOString() : new Date().toISOString(),
      }));
    },
    () => localStore.listBlogPosts(includeAll),
    'Gagal memuat daftar artikel blog & berita.',
  );
}

export async function getBlogPostDetail(slugOrId: string, incrementView = false): Promise<BlogPostEntry | null> {
  return runWithFallback(
    async () => {
      const numId = Number(slugOrId);
      const rows =
        !Number.isNaN(numId) && Number.isInteger(numId)
          ? await db.select().from(blogPosts).where(eq(blogPosts.id, numId)).limit(1)
          : await db.select().from(blogPosts).where(eq(blogPosts.slug, slugOrId)).limit(1);
      if (!rows[0]) return null;
      const p = rows[0];
      let viewsCount = p.viewsCount;
      if (incrementView) {
        viewsCount += 1;
        await db.update(blogPosts).set({ viewsCount }).where(eq(blogPosts.id, p.id));
      }

      const cRows = await db
        .select()
        .from(blogComments)
        .where(eq(blogComments.postId, p.id))
        .orderBy(asc(blogComments.createdAt));

      const comments: BlogCommentEntry[] = cRows.map((c) => ({
        id: c.id,
        postId: c.postId,
        parentCommentId: c.parentCommentId ?? null,
        authorUid: c.authorUid,
        authorName: c.authorName,
        authorRole: (c.authorRole as UserRole) || 'user',
        body: c.body,
        status: c.status as BlogCommentEntry['status'],
        createdAt: c.createdAt ? c.createdAt.toISOString() : new Date().toISOString(),
      }));

      return {
        id: p.id,
        slug: p.slug,
        title: p.title,
        category: p.category,
        coverImageUrl: p.coverImageUrl,
        excerpt: p.excerpt,
        contentHtml: p.contentHtml,
        authorUid: p.authorUid,
        authorName: p.authorName,
        authorRole: (p.authorRole as UserRole) || 'admin',
        status: p.status as BlogPostEntry['status'],
        viewsCount,
        commentCount: comments.filter((c) => c.status === 'approved').length,
        comments,
        createdAt: p.createdAt ? p.createdAt.toISOString() : new Date().toISOString(),
        updatedAt: p.updatedAt ? p.updatedAt.toISOString() : new Date().toISOString(),
      };
    },
    () => localStore.getBlogPostDetail(slugOrId, incrementView),
    'Gagal memuat artikel blog.',
  );
}

export async function createBlogPost(input: {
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
  return runWithFallback(
    async () => {
      const inserted = await db
        .insert(blogPosts)
        .values({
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
        })
        .returning();
      const p = inserted[0];
      return {
        id: p.id,
        slug: p.slug,
        title: p.title,
        category: p.category,
        coverImageUrl: p.coverImageUrl,
        excerpt: p.excerpt,
        contentHtml: p.contentHtml,
        authorUid: p.authorUid,
        authorName: p.authorName,
        authorRole: (p.authorRole as UserRole) || 'user',
        status: p.status as BlogPostEntry['status'],
        viewsCount: 0,
        commentCount: 0,
        comments: [],
        createdAt: p.createdAt ? p.createdAt.toISOString() : new Date().toISOString(),
        updatedAt: p.updatedAt ? p.updatedAt.toISOString() : new Date().toISOString(),
      };
    },
    () => localStore.createBlogPost(input),
    'Gagal menyimpan artikel blog.',
  );
}

export async function updateBlogPostStatus(
  postId: number,
  status: BlogPostEntry['status'],
): Promise<BlogPostEntry | null> {
  return runWithFallback(
    async () => {
      const updated = await db
        .update(blogPosts)
        .set({ status, updatedAt: new Date() })
        .where(eq(blogPosts.id, postId))
        .returning();
      if (!updated[0]) return null;
      return getBlogPostDetail(String(postId));
    },
    () => localStore.updateBlogPostStatus(postId, status),
    'Gagal memperbarui status artikel blog.',
  );
}

export async function createBlogComment(input: {
  postId: number;
  parentCommentId?: number | null;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  status: BlogCommentEntry['status'];
}): Promise<BlogCommentEntry> {
  return runWithFallback(
    async () => {
      const inserted = await db
        .insert(blogComments)
        .values({
          postId: input.postId,
          parentCommentId: input.parentCommentId ?? null,
          authorUid: input.authorUid,
          authorName: input.authorName,
          authorRole: input.authorRole,
          body: input.body,
          status: input.status,
        })
        .returning();
      const c = inserted[0];
      return {
        id: c.id,
        postId: c.postId,
        parentCommentId: c.parentCommentId ?? null,
        authorUid: c.authorUid,
        authorName: c.authorName,
        authorRole: (c.authorRole as UserRole) || 'user',
        body: c.body,
        status: c.status as BlogCommentEntry['status'],
        createdAt: c.createdAt ? c.createdAt.toISOString() : new Date().toISOString(),
      };
    },
    () => localStore.createBlogComment(input),
    'Gagal mengirim komentar artikel.',
  );
}

export async function listModerationQueue() {
  return runWithFallback(
    async () => {
      const [cRows, bRows, rRows, repRows, bcRows] = await Promise.all([
        db.select().from(comics).where(eq(comics.status, 'pending_review')),
        db.select().from(blogPosts).where(eq(blogPosts.status, 'pending_review')),
        db.select().from(bookRatings).where(eq(bookRatings.status, 'pending_moderation')),
        db.select().from(ratingReplies).where(eq(ratingReplies.status, 'pending_moderation')),
        db.select().from(blogComments).where(eq(blogComments.status, 'pending_moderation')),
      ]);
      return {
        pendingComics: cRows.map((c) => ({
          id: c.id,
          slug: c.slug,
          title: c.title,
          authorName: c.authorName,
          genre: c.genre,
          status: c.status,
        })),
        pendingBlogs: bRows.map((b) => ({
          id: b.id,
          slug: b.slug,
          title: b.title,
          authorName: b.authorName,
          category: b.category,
          status: b.status,
        })),
        pendingRatings: rRows.map((r) => ({
          id: r.id,
          comicId: r.comicId,
          userName: r.userName,
          rating: r.rating,
          reviewText: r.reviewText,
        })),
        pendingReplies: repRows.map((rep) => ({
          id: rep.id,
          comicId: rep.comicId,
          authorName: rep.authorName,
          body: rep.body,
        })),
        pendingBlogComments: bcRows.map((c) => ({
          id: c.id,
          postId: c.postId,
          authorName: c.authorName,
          body: c.body,
        })),
      };
    },
    () => localStore.listModerationQueue(),
    'Gagal memuat antrean moderasi.',
  );
}

export async function moderateCommentOrReview(input: {
  kind: 'rating' | 'rating_reply' | 'blog_comment';
  id: number;
  status: 'approved' | 'hidden';
}): Promise<boolean> {
  return runWithFallback(
    async () => {
      if (input.kind === 'rating') {
        const res = await db
          .update(bookRatings)
          .set({ status: input.status })
          .where(eq(bookRatings.id, input.id))
          .returning();
        return res.length > 0;
      }
      if (input.kind === 'rating_reply') {
        const res = await db
          .update(ratingReplies)
          .set({ status: input.status })
          .where(eq(ratingReplies.id, input.id))
          .returning();
        return res.length > 0;
      }
      const res = await db
        .update(blogComments)
        .set({ status: input.status })
        .where(eq(blogComments.id, input.id))
        .returning();
      return res.length > 0;
    },
    () => localStore.moderateCommentOrReview(input),
    'Gagal memoderasi komentar/ulasan.',
  );
}

// ============================================================================
// DEVELOPER ACCESS REQUESTS
// ============================================================================
export async function submitDeveloperRequest(input: {
  userUid: string;
  userEmail: string;
  userName: string;
  reason: string;
  portfolioNote: string;
}): Promise<DeveloperAccessRequest> {
  return runWithFallback(
    async () => {
      const existing = await db
        .select()
        .from(developerRequests)
        .where(and(eq(developerRequests.userUid, input.userUid), eq(developerRequests.status, 'pending')))
        .limit(1);

      const row = existing[0]
        ? (
            await db
              .update(developerRequests)
              .set({
                reason: input.reason,
                portfolioNote: input.portfolioNote,
                updatedAt: new Date(),
              })
              .where(eq(developerRequests.id, existing[0].id))
              .returning()
          )[0]
        : (
            await db
              .insert(developerRequests)
              .values({
                userUid: input.userUid,
                userEmail: input.userEmail,
                userName: input.userName,
                reason: input.reason,
                portfolioNote: input.portfolioNote,
                status: 'pending',
              })
              .returning()
          )[0];

      return {
        id: row.id,
        userUid: row.userUid,
        userEmail: row.userEmail,
        userName: row.userName,
        reason: row.reason,
        portfolioNote: row.portfolioNote,
        status: row.status as DeveloperAccessRequest['status'],
        reviewerUid: row.reviewerUid || undefined,
        reviewNote: row.reviewNote || undefined,
        createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
        updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
      };
    },
    () => localStore.submitDeveloperRequest(input),
    'Gagal mengirim permohonan akses Developer.',
  );
}

export async function listDeveloperRequests(userUid?: string): Promise<DeveloperAccessRequest[]> {
  return runWithFallback(
    async () => {
      const rows = userUid
        ? await db
            .select()
            .from(developerRequests)
            .where(eq(developerRequests.userUid, userUid))
            .orderBy(desc(developerRequests.createdAt))
        : await db.select().from(developerRequests).orderBy(desc(developerRequests.createdAt));

      return rows.map((r) => ({
        id: r.id,
        userUid: r.userUid,
        userEmail: r.userEmail,
        userName: r.userName,
        reason: r.reason,
        portfolioNote: r.portfolioNote,
        status: r.status as DeveloperAccessRequest['status'],
        reviewerUid: r.reviewerUid || undefined,
        reviewNote: r.reviewNote || undefined,
        createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
        updatedAt: r.updatedAt ? r.updatedAt.toISOString() : new Date().toISOString(),
      }));
    },
    () => localStore.listDeveloperRequests(userUid),
    'Gagal memuat daftar permohonan Developer.',
  );
}

export async function reviewDeveloperRequest(input: {
  id: number;
  decision: 'approved' | 'rejected';
  reviewerUid: string;
  reviewNote: string;
}): Promise<DeveloperAccessRequest | null> {
  return runWithFallback(
    async () => {
      const updated = await db
        .update(developerRequests)
        .set({
          status: input.decision,
          reviewerUid: input.reviewerUid,
          reviewNote: input.reviewNote,
          updatedAt: new Date(),
        })
        .where(eq(developerRequests.id, input.id))
        .returning();
      if (!updated[0]) return null;
      const r = updated[0];

      if (input.decision === 'approved') {
        const uRows = await db.select().from(users).where(eq(users.uid, r.userUid)).limit(1);
        if (uRows[0] && uRows[0].role === 'user') {
          await db.update(users).set({ role: 'developer' }).where(eq(users.uid, r.userUid));
        }
      }

      return {
        id: r.id,
        userUid: r.userUid,
        userEmail: r.userEmail,
        userName: r.userName,
        reason: r.reason,
        portfolioNote: r.portfolioNote,
        status: r.status as DeveloperAccessRequest['status'],
        reviewerUid: r.reviewerUid || undefined,
        reviewNote: r.reviewNote || undefined,
        createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
        updatedAt: r.updatedAt ? r.updatedAt.toISOString() : new Date().toISOString(),
      };
    },
    () => localStore.reviewDeveloperRequest(input),
    'Gagal memproses permohonan Developer.',
  );
}

// ============================================================================
// BOOKMARKS, GAMIFICATION, EDU SOLVE & LEADERBOARD
// ============================================================================
export async function toggleBookmark(
  userUid: string,
  comicId: number,
): Promise<{ bookmarked: boolean; bookmarkIds: number[] }> {
  return runWithFallback(
    async () => {
      const existing = await db
        .select()
        .from(userBookmarks)
        .where(and(eq(userBookmarks.userUid, userUid), eq(userBookmarks.comicId, comicId)))
        .limit(1);
      let bookmarked = false;
      if (existing[0]) {
        await db.delete(userBookmarks).where(eq(userBookmarks.id, existing[0].id));
      } else {
        await db.insert(userBookmarks).values({ userUid, comicId });
        bookmarked = true;
      }
      const rows = await db
        .select({ comicId: userBookmarks.comicId })
        .from(userBookmarks)
        .where(eq(userBookmarks.userUid, userUid));
      return { bookmarked, bookmarkIds: rows.map((r) => r.comicId) };
    },
    () => localStore.toggleBookmark(userUid, comicId),
    'Gagal menyimpan bookmark buku.',
  );
}

export async function listUserBookmarks(userUid: string): Promise<UserBookmarkEntry[]> {
  return runWithFallback(
    async () => {
      const rows = await db
        .select()
        .from(userBookmarks)
        .where(eq(userBookmarks.userUid, userUid));
      return rows.map((b) => ({
        id: b.id,
        userUid: b.userUid,
        comicId: b.comicId,
        createdAt: b.createdAt ? b.createdAt.toISOString() : new Date().toISOString(),
      }));
    },
    () => localStore.listUserBookmarks(userUid),
    'Gagal membaca daftar bookmark.',
  );
}

export async function recordReadProgress(input: {
  userUid: string;
  displayName: string;
  comicId: number;
  pageNumber: number;
  isEnding: boolean;
}): Promise<UserGamificationStats> {
  return runWithFallback(
    async () => {
      const existing = await db
        .select()
        .from(userGamification)
        .where(eq(userGamification.userUid, input.userUid))
        .limit(1);
      const curr = existing[0];
      const gained = input.isEnding ? 30 : 5;
      const nextXp = (curr?.xp ?? 10) + gained;
      const nextPages = (curr?.pagesRead ?? 0) + 1;
      const nextCompleted = (curr?.booksCompleted ?? 0) + (input.isEnding ? 1 : 0);
      const weekly = mergeTodayActivity(
        safeJsonParse<WeeklyActivityPoint[]>(curr?.weeklyActivityJson || '[]', []),
        1,
        gained,
      );
      const badges = computeBadgesList({
        badges: safeJsonParse<string[]>(curr?.badgesJson || '[]', []),
        pagesRead: nextPages,
        quizzesSolved: curr?.quizzesSolved ?? 0,
        forksCreated: curr?.forksCreated ?? 0,
        booksCompleted: nextCompleted,
        xp: nextXp,
      });
      const level = Math.floor(nextXp / 100) + 1;

      await db
        .insert(userGamification)
        .values({
          userUid: input.userUid,
          xp: nextXp,
          level,
          pagesRead: nextPages,
          booksCompleted: nextCompleted,
          badgesJson: JSON.stringify(badges),
          weeklyActivityJson: JSON.stringify(weekly),
        })
        .onConflictDoUpdate({
          target: userGamification.userUid,
          set: {
            xp: nextXp,
            level,
            pagesRead: nextPages,
            booksCompleted: nextCompleted,
            badgesJson: JSON.stringify(badges),
            weeklyActivityJson: JSON.stringify(weekly),
            updatedAt: new Date(),
          },
        });

      return {
        userUid: input.userUid,
        displayName: input.displayName,
        xp: nextXp,
        level,
        pagesRead: nextPages,
        quizzesSolved: curr?.quizzesSolved ?? 0,
        forksCreated: curr?.forksCreated ?? 0,
        booksCompleted: nextCompleted,
        streakDays: curr?.streakDays ?? 1,
        badges,
        weeklyActivity: weekly,
        updatedAt: new Date().toISOString(),
      };
    },
    () => localStore.recordReadProgress(input),
    'Gagal mencatat XP progres baca.',
  );
}

export async function recordEduSolve(input: {
  userUid: string;
  displayName: string;
  comicId: number;
  pageNumber: number;
  blockId: string;
  xpAwarded: number;
}): Promise<{ alreadySolved: boolean; xpAdded: number; stats: UserGamificationStats }> {
  return runWithFallback(
    async () => {
      const existingSolve = await db
        .select()
        .from(solvedEduBlocks)
        .where(
          and(
            eq(solvedEduBlocks.userUid, input.userUid),
            eq(solvedEduBlocks.comicId, input.comicId),
            eq(solvedEduBlocks.blockId, input.blockId),
          ),
        )
        .limit(1);

      const gRows = await db
        .select()
        .from(userGamification)
        .where(eq(userGamification.userUid, input.userUid))
        .limit(1);
      const curr = gRows[0];

      if (existingSolve[0]) {
        return {
          alreadySolved: true,
          xpAdded: 0,
          stats: {
            userUid: input.userUid,
            displayName: input.displayName,
            xp: curr?.xp ?? 10,
            level: curr?.level ?? 1,
            pagesRead: curr?.pagesRead ?? 0,
            quizzesSolved: curr?.quizzesSolved ?? 0,
            forksCreated: curr?.forksCreated ?? 0,
            booksCompleted: curr?.booksCompleted ?? 0,
            streakDays: curr?.streakDays ?? 1,
            badges: safeJsonParse<string[]>(curr?.badgesJson || '[]', []),
            weeklyActivity: mergeTodayActivity(
              safeJsonParse<WeeklyActivityPoint[]>(curr?.weeklyActivityJson || '[]', []),
              0,
              0,
            ),
            updatedAt: new Date().toISOString(),
          },
        };
      }

      const xp = Math.max(5, Math.min(100, input.xpAwarded));
      await db.insert(solvedEduBlocks).values({
        userUid: input.userUid,
        comicId: input.comicId,
        pageNumber: input.pageNumber,
        blockId: input.blockId,
        xpAwarded: xp,
      });

      const nextXp = (curr?.xp ?? 10) + xp;
      const nextQuizzes = (curr?.quizzesSolved ?? 0) + 1;
      const level = Math.floor(nextXp / 100) + 1;
      const weekly = mergeTodayActivity(
        safeJsonParse<WeeklyActivityPoint[]>(curr?.weeklyActivityJson || '[]', []),
        0,
        xp,
      );
      const badges = computeBadgesList({
        badges: safeJsonParse<string[]>(curr?.badgesJson || '[]', []),
        pagesRead: curr?.pagesRead ?? 0,
        quizzesSolved: nextQuizzes,
        forksCreated: curr?.forksCreated ?? 0,
        booksCompleted: curr?.booksCompleted ?? 0,
        xp: nextXp,
      });

      await db
        .insert(userGamification)
        .values({
          userUid: input.userUid,
          xp: nextXp,
          level,
          quizzesSolved: nextQuizzes,
          badgesJson: JSON.stringify(badges),
          weeklyActivityJson: JSON.stringify(weekly),
        })
        .onConflictDoUpdate({
          target: userGamification.userUid,
          set: {
            xp: nextXp,
            level,
            quizzesSolved: nextQuizzes,
            badgesJson: JSON.stringify(badges),
            weeklyActivityJson: JSON.stringify(weekly),
            updatedAt: new Date(),
          },
        });

      return {
        alreadySolved: false,
        xpAdded: xp,
        stats: {
          userUid: input.userUid,
          displayName: input.displayName,
          xp: nextXp,
          level,
          pagesRead: curr?.pagesRead ?? 0,
          quizzesSolved: nextQuizzes,
          forksCreated: curr?.forksCreated ?? 0,
          booksCompleted: curr?.booksCompleted ?? 0,
          streakDays: curr?.streakDays ?? 1,
          badges,
          weeklyActivity: weekly,
          updatedAt: new Date().toISOString(),
        },
      };
    },
    () => localStore.recordEduSolve(input),
    'Gagal mencatat penyelesaian blok edukasi.',
  );
}

export async function getReaderDashboard(userUid: string, displayName: string) {
  return runWithFallback(
    async () => {
      const [gRows, bookmarks, sessions, solvedRows, devReqRows, allComics, allPages] = await Promise.all([
        db.select().from(userGamification).where(eq(userGamification.userUid, userUid)).limit(1),
        db.select().from(userBookmarks).where(eq(userBookmarks.userUid, userUid)),
        db.select().from(playSessions).where(eq(playSessions.userUid, userUid)),
        db.select().from(solvedEduBlocks).where(eq(solvedEduBlocks.userUid, userUid)),
        db
          .select()
          .from(developerRequests)
          .where(eq(developerRequests.userUid, userUid))
          .orderBy(desc(developerRequests.createdAt)),
        db.select().from(comics),
        db.select({ comicId: pages.comicId }).from(pages),
      ]);

      const g = gRows[0];
      const comicMap = new Map(allComics.map((c) => [c.id, c]));
      const pageCountMap = new Map<number, number>();
      for (const p of allPages) {
        pageCountMap.set(p.comicId, (pageCountMap.get(p.comicId) ?? 0) + 1);
      }

      return {
        stats: {
          userUid,
          displayName,
          xp: g?.xp ?? 10,
          level: g?.level ?? 1,
          pagesRead: g?.pagesRead ?? 0,
          quizzesSolved: g?.quizzesSolved ?? 0,
          forksCreated: g?.forksCreated ?? 0,
          booksCompleted: g?.booksCompleted ?? 0,
          streakDays: g?.streakDays ?? 1,
          badges: safeJsonParse<string[]>(g?.badgesJson || '["Pembaca Perdana"]', ['Pembaca Perdana']),
          weeklyActivity: mergeTodayActivity(
            safeJsonParse<WeeklyActivityPoint[]>(g?.weeklyActivityJson || '[]', []),
            0,
            0,
          ),
          updatedAt: g?.updatedAt ? g.updatedAt.toISOString() : new Date().toISOString(),
        },
        bookmarkIds: bookmarks.map((b) => b.comicId),
        readProgress: sessions.map((s) => {
          const c = comicMap.get(s.comicId);
          return {
            comicId: s.comicId,
            comicTitle: c?.title || `Buku #${s.comicId}`,
            genre: c?.genre || 'Umum',
            coverImageUrl: c?.coverImageUrl || '',
            currentPageNumber: s.currentPageNumber,
            totalPages: pageCountMap.get(s.comicId) || 1,
            updatedAt: s.updatedAt ? s.updatedAt.toISOString() : new Date().toISOString(),
          };
        }),
        solvedBlockIds: solvedRows.map((s) => `${s.comicId}:${s.blockId}`),
        developerRequests: devReqRows.map((r) => ({
          id: r.id,
          userUid: r.userUid,
          userEmail: r.userEmail,
          userName: r.userName,
          reason: r.reason,
          portfolioNote: r.portfolioNote,
          status: r.status as DeveloperAccessRequest['status'],
          reviewerUid: r.reviewerUid || undefined,
          reviewNote: r.reviewNote || undefined,
          createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
          updatedAt: r.updatedAt ? r.updatedAt.toISOString() : new Date().toISOString(),
        })),
      };
    },
    () => localStore.getReaderDashboard(userUid, displayName),
    'Gagal memuat dasbor pembaca.',
  );
}

export async function getLeaderboard(limitCount = 25): Promise<LeaderboardEntry[]> {
  return runWithFallback(
    async () => {
      const [gRows, uRows] = await Promise.all([
        db
          .select()
          .from(userGamification)
          .orderBy(desc(userGamification.xp), desc(userGamification.quizzesSolved))
          .limit(limitCount),
        db.select().from(users),
      ]);
      const uMap = new Map(uRows.map((u) => [u.uid, u]));
      return gRows.map((g, idx) => {
        const u = uMap.get(g.userUid);
        return {
          rank: idx + 1,
          userUid: g.userUid,
          displayName: u?.displayName || 'Pembaca InkFrame',
          role: (u?.role as UserRole) || 'user',
          xp: g.xp,
          level: g.level,
          pagesRead: g.pagesRead,
          quizzesSolved: g.quizzesSolved,
          booksCompleted: g.booksCompleted,
          streakDays: g.streakDays,
          badges: safeJsonParse<string[]>(g.badgesJson, []),
        };
      });
    },
    () => localStore.getLeaderboard(limitCount),
    'Gagal memuat papan peringkat pembaca.',
  );
}

// ============================================================================
// CDN ASSETS REGISTRY
// ============================================================================
export async function recordCdnAsset(
  input: Omit<CdnAssetEntry, 'id' | 'createdAt'>,
): Promise<CdnAssetEntry> {
  return runWithFallback(
    async () => {
      const inserted = await db
        .insert(cdnAssets)
        .values({
          assetKey: input.assetKey,
          ownerUid: input.ownerUid,
          provider: input.provider,
          fileName: input.fileName,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          remoteKey: input.remoteKey,
          driveFileId: input.driveFileId,
          publicUrl: input.publicUrl,
          proxyUrl: input.proxyUrl,
        })
        .returning();
      const r = inserted[0];
      return {
        id: r.id,
        assetKey: r.assetKey,
        ownerUid: r.ownerUid,
        provider: r.provider as BackupProviderType,
        fileName: r.fileName,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
        remoteKey: r.remoteKey,
        driveFileId: r.driveFileId,
        publicUrl: r.publicUrl,
        proxyUrl: r.proxyUrl,
        createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
      };
    },
    () => localStore.recordCdnAsset(input),
    'Gagal mencatat aset CDN.',
  );
}

export async function listCdnAssets(ownerUid: string, isAdmin: boolean): Promise<CdnAssetEntry[]> {
  return runWithFallback(
    async () => {
      const rows = isAdmin
        ? await db.select().from(cdnAssets).orderBy(desc(cdnAssets.createdAt)).limit(50)
        : await db
            .select()
            .from(cdnAssets)
            .where(eq(cdnAssets.ownerUid, ownerUid))
            .orderBy(desc(cdnAssets.createdAt))
            .limit(50);
      return rows.map((r) => ({
        id: r.id,
        assetKey: r.assetKey,
        ownerUid: r.ownerUid,
        provider: r.provider as BackupProviderType,
        fileName: r.fileName,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
        remoteKey: r.remoteKey,
        driveFileId: r.driveFileId,
        publicUrl: r.publicUrl,
        proxyUrl: r.proxyUrl,
        createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
      }));
    },
    () => localStore.listCdnAssets(ownerUid, isAdmin),
    'Gagal memuat daftar aset CDN.',
  );
}

export async function getCdnAssetByKey(assetKey: string): Promise<CdnAssetEntry | null> {
  return runWithFallback(
    async () => {
      const rows = await db
        .select()
        .from(cdnAssets)
        .where(eq(cdnAssets.assetKey, assetKey))
        .limit(1);
      if (!rows[0]) return null;
      const r = rows[0];
      return {
        id: r.id,
        assetKey: r.assetKey,
        ownerUid: r.ownerUid,
        provider: r.provider as BackupProviderType,
        fileName: r.fileName,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
        remoteKey: r.remoteKey,
        driveFileId: r.driveFileId,
        publicUrl: r.publicUrl,
        proxyUrl: r.proxyUrl,
        createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
      };
    },
    () => localStore.getCdnAssetByKey(assetKey),
    'Gagal mencari aset CDN.',
  );
}

// ============================================================================
// BACKUP TARGETS, GOOGLE DRIVE BINDINGS & SNAPSHOTS
// ============================================================================
function mapBackupTarget(row: typeof backupTargets.$inferSelect): BackupTargetConfig {
  return {
    id: row.id,
    ownerUid: row.ownerUid,
    scope: (row.scope as BackupScopeMode) || 'global',
    provider: row.provider as BackupProviderType,
    name: row.name,
    configPublic: safeJsonParse<BackupTargetConfig['configPublic']>(row.configPublicJson, {}),
    hasCredentials: Boolean(row.credentialsEncrypted),
    credentialsHashPreview: row.credentialsHash ? `${row.credentialsHash.slice(0, 12)}...` : '',
    isDefault: row.isDefault,
    lastStatus: row.lastStatus,
    lastTestedAt: row.lastTestedAt ? row.lastTestedAt.toISOString() : undefined,
    createdAt: row.createdAt ? row.createdAt.toISOString() : undefined,
  };
}

export async function listBackupTargets(
  ownerUid: string,
  scope: BackupScopeMode,
): Promise<BackupTargetConfig[]> {
  return runWithFallback(
    async () => {
      const effectiveOwner = scope === 'global' ? '__global__' : ownerUid;
      const rows = await db
        .select()
        .from(backupTargets)
        .where(and(eq(backupTargets.ownerUid, effectiveOwner), eq(backupTargets.scope, scope)))
        .orderBy(desc(backupTargets.isDefault), asc(backupTargets.id));
      return rows.map(mapBackupTarget);
    },
    () => localStore.listBackupTargets(ownerUid, scope),
    'Gagal memuat daftar destinasi backup.',
  );
}

export async function createOrUpdateBackupTarget(input: {
  id?: number;
  ownerUid: string;
  scope: BackupScopeMode;
  provider: BackupProviderType;
  name: string;
  configPublic: BackupTargetConfig['configPublic'];
  credentialsSecret?: Record<string, unknown>;
  isDefault?: boolean;
}): Promise<BackupTargetConfig> {
  return runWithFallback(
    async () => {
      const effectiveOwner = input.scope === 'global' ? '__global__' : input.ownerUid;
      const sealed =
        input.credentialsSecret && Object.keys(input.credentialsSecret).length > 0
          ? encryptSecretJson(input.credentialsSecret)
          : null;

      if (input.isDefault) {
        await db
          .update(backupTargets)
          .set({ isDefault: false })
          .where(and(eq(backupTargets.ownerUid, effectiveOwner), eq(backupTargets.scope, input.scope)));
      }

      if (input.id) {
        const existing = await db
          .select()
          .from(backupTargets)
          .where(and(eq(backupTargets.id, input.id), eq(backupTargets.ownerUid, effectiveOwner)))
          .limit(1);
        if (existing[0]) {
          const updated = await db
            .update(backupTargets)
            .set({
              name: input.name,
              provider: input.provider,
              configPublicJson: JSON.stringify(input.configPublic),
              credentialsEncrypted: sealed ? sealed.encrypted : existing[0].credentialsEncrypted,
              credentialsHash: sealed ? sealed.hash : existing[0].credentialsHash,
              isDefault: Boolean(input.isDefault),
              updatedAt: new Date(),
            })
            .where(eq(backupTargets.id, input.id))
            .returning();
          return mapBackupTarget(updated[0]);
        }
      }

      const inserted = await db
        .insert(backupTargets)
        .values({
          ownerUid: effectiveOwner,
          scope: input.scope,
          provider: input.provider,
          name: input.name,
          configPublicJson: JSON.stringify(input.configPublic),
          credentialsEncrypted: sealed?.encrypted || '',
          credentialsHash: sealed?.hash || '',
          isDefault: Boolean(input.isDefault),
          lastStatus: 'configured',
        })
        .returning();
      return mapBackupTarget(inserted[0]);
    },
    () => localStore.createOrUpdateBackupTarget(input),
    'Gagal menyimpan destinasi backup.',
  );
}

export async function getBackupTargetWithSecret(id: number): Promise<{
  target: BackupTargetConfig;
  credentials: Record<string, unknown> | null;
} | null> {
  return runWithFallback(
    async () => {
      const rows = await db.select().from(backupTargets).where(eq(backupTargets.id, id)).limit(1);
      if (!rows[0]) return null;
      const target = mapBackupTarget(rows[0]);
      const credentials = rows[0].credentialsEncrypted
        ? decryptSecretJson<Record<string, unknown>>(rows[0].credentialsEncrypted)
        : null;
      return { target, credentials };
    },
    () => localStore.getBackupTargetWithSecret(id),
    'Gagal membaca target backup.',
  );
}

export async function updateBackupTargetStatus(id: number, status: string) {
  return runWithFallback(
    async () => {
      const rows = await db
        .update(backupTargets)
        .set({ lastStatus: status, lastTestedAt: new Date(), updatedAt: new Date() })
        .where(eq(backupTargets.id, id))
        .returning();
      return rows[0] ? mapBackupTarget(rows[0]) : null;
    },
    () => localStore.updateBackupTargetStatus(id, status),
    'Gagal memperbarui status target backup.',
  );
}

export async function deleteBackupTarget(
  id: number,
  ownerUid: string,
  isAdmin: boolean,
): Promise<boolean> {
  return runWithFallback(
    async () => {
      const rows = await db.select().from(backupTargets).where(eq(backupTargets.id, id)).limit(1);
      if (!rows[0]) return false;
      if (!isAdmin && rows[0].ownerUid !== ownerUid) return false;
      if (rows[0].scope === 'global' && rows[0].provider === 'local' && rows[0].isDefault) return false;
      const deleted = await db.delete(backupTargets).where(eq(backupTargets.id, id)).returning();
      return deleted.length > 0;
    },
    () => localStore.deleteBackupTarget(id, ownerUid, isAdmin),
    'Gagal menghapus target backup.',
  );
}

function mapDriveBinding(row: typeof googleDriveBindings.$inferSelect): GoogleDriveBindingInfo {
  const expiresAtIso = row.expiresAt ? row.expiresAt.toISOString() : undefined;
  const isExpired = row.expiresAt ? row.expiresAt.getTime() < Date.now() : false;
  return {
    id: row.id,
    ownerUid: row.ownerUid,
    scope: (row.scope as BackupScopeMode) || 'global',
    bindMode: (row.bindMode as GoogleDriveBindMode) || 'separate_account',
    boundEmail: row.boundEmail,
    visibilityMode: (row.visibilityMode as GoogleDriveVisibilityMode) || 'hidden_appdata',
    folderId: row.folderId,
    tokenHashPreview: `${row.tokenHash.slice(0, 12)}...`,
    expiresAt: expiresAtIso,
    isExpired,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : undefined,
  };
}

export async function upsertGoogleDriveBinding(input: {
  ownerUid: string;
  scope: BackupScopeMode;
  bindMode: GoogleDriveBindMode;
  boundEmail: string;
  visibilityMode: GoogleDriveVisibilityMode;
  folderId: string;
  accessToken: string;
  expiresInSeconds?: number;
}): Promise<GoogleDriveBindingInfo> {
  return runWithFallback(
    async () => {
      const effectiveOwner = input.scope === 'global' ? '__global__' : input.ownerUid;
      const sealed = encryptSecretJson({
        accessToken: input.accessToken,
        boundEmail: input.boundEmail,
        bindMode: input.bindMode,
      });
      const expiresAt = new Date(Date.now() + (input.expiresInSeconds || 3500) * 1000);

      const existing = await db
        .select()
        .from(googleDriveBindings)
        .where(and(eq(googleDriveBindings.ownerUid, effectiveOwner), eq(googleDriveBindings.scope, input.scope)))
        .limit(1);

      if (existing[0]) {
        const updated = await db
          .update(googleDriveBindings)
          .set({
            bindMode: input.bindMode,
            boundEmail: input.boundEmail,
            visibilityMode: input.visibilityMode,
            folderId: input.folderId,
            tokenEncrypted: sealed.encrypted,
            tokenHash: sealed.hash,
            expiresAt,
            updatedAt: new Date(),
          })
          .where(eq(googleDriveBindings.id, existing[0].id))
          .returning();
        return mapDriveBinding(updated[0]);
      }

      const inserted = await db
        .insert(googleDriveBindings)
        .values({
          ownerUid: effectiveOwner,
          scope: input.scope,
          bindMode: input.bindMode,
          boundEmail: input.boundEmail,
          visibilityMode: input.visibilityMode,
          folderId: input.folderId,
          tokenEncrypted: sealed.encrypted,
          tokenHash: sealed.hash,
          expiresAt,
        })
        .returning();
      return mapDriveBinding(inserted[0]);
    },
    () => localStore.upsertGoogleDriveBinding(input),
    'Gagal menyimpan sesi Google Drive.',
  );
}

export async function getGoogleDriveBinding(
  ownerUid: string,
  scope: BackupScopeMode,
): Promise<{ info: GoogleDriveBindingInfo; accessToken: string } | null> {
  return runWithFallback(
    async () => {
      const effectiveOwner = scope === 'global' ? '__global__' : ownerUid;
      const rows = await db
        .select()
        .from(googleDriveBindings)
        .where(and(eq(googleDriveBindings.ownerUid, effectiveOwner), eq(googleDriveBindings.scope, scope)))
        .limit(1);
      if (!rows[0]) return null;
      const decrypted = decryptSecretJson<{ accessToken?: string }>(rows[0].tokenEncrypted);
      return {
        info: mapDriveBinding(rows[0]),
        accessToken: decrypted?.accessToken || '',
      };
    },
    () => localStore.getGoogleDriveBinding(ownerUid, scope),
    'Gagal membaca sesi Google Drive.',
  );
}

export async function updateDriveBindingVisibilityAndFolder(
  bindingId: number,
  visibilityMode: GoogleDriveVisibilityMode,
  folderId: string,
) {
  return runWithFallback(
    async () => {
      await db
        .update(googleDriveBindings)
        .set({ visibilityMode, folderId, updatedAt: new Date() })
        .where(eq(googleDriveBindings.id, bindingId));
    },
    () => localStore.updateDriveBindingVisibilityAndFolder(bindingId, visibilityMode, folderId),
    'Gagal memperbarui mode folder Google Drive.',
  );
}

export async function deleteGoogleDriveBinding(
  ownerUid: string,
  scope: BackupScopeMode,
): Promise<boolean> {
  return runWithFallback(
    async () => {
      const effectiveOwner = scope === 'global' ? '__global__' : ownerUid;
      const res = await db
        .delete(googleDriveBindings)
        .where(and(eq(googleDriveBindings.ownerUid, effectiveOwner), eq(googleDriveBindings.scope, scope)))
        .returning();
      return res.length > 0;
    },
    () => localStore.deleteGoogleDriveBinding(ownerUid, scope),
    'Gagal memutus koneksi Google Drive.',
  );
}

export async function createBackupSnapshot(input: {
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
  return runWithFallback<BackupSnapshotEntry>(
    async () => {
      const inserted = await db
        .insert(backupSnapshots)
        .values({
          targetId: input.targetId,
          ownerUid: input.ownerUid,
          comicId: input.comicId,
          fileName: input.fileName,
          remoteObjectKey: input.remoteObjectKey,
          sizeBytes: input.sizeBytes,
          checksumSha256: input.checksumSha256,
          status: input.status,
          payloadFallback: input.payloadFallback || '',
        })
        .returning();
      const s = inserted[0];
      return {
        id: s.id,
        targetId: s.targetId,
        ownerUid: s.ownerUid,
        comicId: s.comicId ?? null,
        fileName: s.fileName,
        remoteObjectKey: s.remoteObjectKey,
        sizeBytes: s.sizeBytes,
        checksumSha256: s.checksumSha256,
        status: s.status,
        createdAt: s.createdAt ? s.createdAt.toISOString() : undefined,
      };
    },
    () => localStore.createBackupSnapshot(input),
    'Gagal mencatat riwayat snapshot backup.',
  );
}

export async function listBackupSnapshots(
  ownerUid: string,
  isAdmin: boolean,
): Promise<BackupSnapshotEntry[]> {
  return runWithFallback(
    async () => {
      const rows = isAdmin
        ? await db.select().from(backupSnapshots).orderBy(desc(backupSnapshots.createdAt)).limit(40)
        : await db
            .select()
            .from(backupSnapshots)
            .where(eq(backupSnapshots.ownerUid, ownerUid))
            .orderBy(desc(backupSnapshots.createdAt))
            .limit(30);

      const targets = await db.select().from(backupTargets);
      const tMap = new Map(targets.map((t) => [t.id, t]));
      const comicRows = await db.select({ id: comics.id, title: comics.title }).from(comics);
      const cMap = new Map(comicRows.map((c) => [c.id, c.title]));

      return rows.map((s) => {
        const t = tMap.get(s.targetId);
        return {
          id: s.id,
          targetId: s.targetId,
          targetName: t?.name,
          provider: t?.provider as BackupProviderType | undefined,
          scope: t?.scope as BackupScopeMode | undefined,
          ownerUid: s.ownerUid,
          comicId: s.comicId ?? null,
          comicTitle: s.comicId ? cMap.get(s.comicId) || `Komik #${s.comicId}` : 'Full Platform Vault',
          fileName: s.fileName,
          remoteObjectKey: s.remoteObjectKey,
          sizeBytes: s.sizeBytes,
          checksumSha256: s.checksumSha256,
          status: s.status,
          createdAt: s.createdAt ? s.createdAt.toISOString() : undefined,
        };
      });
    },
    () => localStore.listBackupSnapshots(ownerUid, isAdmin),
    'Gagal memuat daftar snapshot backup.',
  );
}

export async function getBackupSnapshotRaw(id: number): Promise<{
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
} | null> {
  return runWithFallback(
    async () => {
      const rows = await db.select().from(backupSnapshots).where(eq(backupSnapshots.id, id)).limit(1);
      if (!rows[0]) return null;
      return {
        id: rows[0].id,
        targetId: rows[0].targetId,
        ownerUid: rows[0].ownerUid,
        comicId: rows[0].comicId ?? null,
        fileName: rows[0].fileName,
        remoteObjectKey: rows[0].remoteObjectKey,
        sizeBytes: rows[0].sizeBytes,
        checksumSha256: rows[0].checksumSha256,
        status: rows[0].status,
        payloadFallback: rows[0].payloadFallback,
      };
    },
    () => localStore.getBackupSnapshotRaw(id),
    'Gagal membaca snapshot backup.',
  );
}
