import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import {
  activateDbProvider,
  createBackupSnapshot,
  createBlogComment,
  createBlogPost,
  createComicWithPages,
  createDbProvider,
  createOrUpdateBackupTarget,
  createRatingReply,
  createUserStoryFork,
  deleteBackupTarget,
  deleteComicById,
  deleteDbProvider,
  deleteGoogleDriveBinding,
  getAdminStats,
  getBackupSnapshotRaw,
  getBackupTargetWithSecret,
  getBlogPostDetail,
  getCdnAssetByKey,
  getComicDetail,
  getGoogleDriveBinding,
  getLeaderboard,
  getPlaySession,
  getReaderDashboard,
  getSystemCapabilities,
  isUsingLocalFallback,
  listAllUsers,
  listAuditLogs,
  listBackupSnapshots,
  listBackupTargets,
  listBlogPosts,
  listBookRatings,
  listCdnAssets,
  listComics,
  listDbProviders,
  listDeveloperRequests,
  listModerationQueue,
  moderateCommentOrReview,
  recordAuditLog,
  recordCdnAsset,
  recordEduSolve,
  recordReadProgress,
  resetPgAvailabilityCache,
  reviewDeveloperRequest,
  setSystemCapabilities,
  submitDeveloperRequest,
  toggleBookmark,
  updateBackupTargetStatus,
  updateBlogPostStatus,
  updateComicStatus,
  updateComicWithPages,
  updateDbProviderHealth,
  updateDriveBindingVisibilityAndFolder,
  updateUserBackupPreference,
  updateUserLang,
  updateUserRole,
  upsertBookRating,
  upsertGoogleDriveBinding,
  upsertPlaySession,
} from '../db/queries.ts';
import { ensureSeeded } from '../lib/seed.ts';
import { AuthRequest, optionalAuth, requireAuth, requireRole } from '../middleware/auth.ts';
import {
  askGemmaGameGuide,
  composePanelVisualBlueprint,
  draftComicBranchWithFlashLite,
  researchTopicWithSearchGrounding,
} from '../lib/aiService.ts';
import { buildIfbkArchive, IFBK_MIME, parseIfbkArchive } from '../lib/ifbkFormat.ts';
import { convertDocumentFilesToComic } from '../lib/docImporter.ts';
import {
  assertSafeRemoteUrl,
  downloadFromGcs,
  downloadFromGoogleDrive,
  downloadFromS3,
  downloadPublicGoogleDriveFile,
  listGoogleDriveBackups,
  readLocalVaultFile,
  testGcsConnection,
  testGoogleDriveConnection,
  testS3Connection,
  uploadBufferToGcs,
  uploadBufferToS3,
  uploadMediaToGoogleDrive,
  uploadToGcs,
  uploadToGoogleDrive,
  uploadToS3,
  writeLocalVaultFile,
  type GcsCreds,
  type GcsPublicConfig,
  type S3Creds,
  type S3PublicConfig,
} from '../lib/backupDrivers.ts';
import {
  applyCdnEdgeHeaders,
  getCdnCacheStats,
  getOrFetchCdnAsset,
  purgeCdnCache,
  writeCdnCacheItem,
} from '../lib/cdnCache.ts';
import { sanitizeSafeHtml, stripHtmlToPlainText } from '../lib/sanitizeHtml.ts';
import { sha256Buffer } from '../lib/cryptoVault.ts';
import {
  normalizeDbDriver,
  normalizeRuntimeMode,
  normalizeStorageDriver,
  resolveRuntimeConfig,
  type DeclarativeRuntimeOverrides,
} from '../lib/runtimeConfig.ts';
import type {
  AppLang,
  AspectRatioOption,
  BackupProviderType,
  BackupScopeMode,
  BlogCreatePolicy,
  BlogPostEntry,
  BookPublishPolicy,
  ComicBookData,
  ComicChoice,
  ComicPageData,
  ComicPanel,
  CommentPolicy,
  DbProviderProfile,
  DeveloperBackupPreference,
  GemmaModelVariant,
  GoogleDriveBindMode,
  GoogleDriveVisibilityMode,
  PageLayoutType,
  UserRole,
} from '../types/comic.ts';

function isUnsafeHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '169.254.169.254' ||
    lower.endsWith('.internal') ||
    lower.endsWith('.local')
  ) {
    return true;
  }
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(lower)) {
    return true;
  }
  return false;
}

function readInkframeConfigFile(): {
  detected: boolean;
  overrides: DeclarativeRuntimeOverrides;
} {
  try {
    const configPath = path.resolve(process.cwd(), 'inkframe.config.json');
    if (!fs.existsSync(configPath)) {
      return { detected: false, overrides: {} };
    }
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    return {
      detected: true,
      overrides: {
        runtimeMode: typeof raw.runtimeMode === 'string' ? normalizeRuntimeMode(raw.runtimeMode) : undefined,
        dbDriver: typeof raw.dbDriver === 'string' ? normalizeDbDriver(raw.dbDriver) : undefined,
        storageDriver:
          typeof raw.storageDriver === 'string' ? normalizeStorageDriver(raw.storageDriver) : undefined,
        originApiBase: typeof raw.originApiBase === 'string' ? raw.originApiBase : undefined,
        ownerAdminEmail: typeof raw.ownerAdminEmail === 'string' ? raw.ownerAdminEmail : undefined,
      },
    };
  } catch {
    return { detected: false, overrides: {} };
  }
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '35mb' }));
  let adminRuntimeOverrides: DeclarativeRuntimeOverrides = {};

  function getRuntimeConfigSnapshot() {
    const fileCfg = readInkframeConfigFile();
    return resolveRuntimeConfig({
      platform: process.env.K_SERVICE ? 'cloud-run' : 'node-express',
      envMap: process.env as Record<string, string | undefined>,
      fileOverrides: fileCfg.overrides,
      adminOverrides: adminRuntimeOverrides,
      usingLocalFallback: isUsingLocalFallback(),
      configFileDetected: fileCfg.detected,
    });
  }

  app.get('/api/health', async (_req, res) => {
    try {
      await ensureSeeded();
      const providers = await listDbProviders();
      const active = providers.find((p) => p.isActive) ?? providers[0] ?? null;
      const runtimeConfig = getRuntimeConfigSnapshot();
      res.json({
        ok: true,
        runtime: runtimeConfig.platform,
        storageMode: isUsingLocalFallback() ? 'local-persistent' : 'postgres',
        activeDatabase: active ? { name: active.name, providerType: active.providerType } : null,
        runtimeConfig,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Health check error';
      res.status(500).json({ ok: false, error: msg });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    res.json({ user: req.dbUser });
  });

  app.get('/api/system/capabilities', async (_req, res) => {
    try {
      await ensureSeeded();
      const capabilities = await getSystemCapabilities();
      res.json({ capabilities });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal membaca kebijakan AI sistem.';
      res.status(500).json({ error: msg });
    }
  });

  app.patch('/api/auth/preferences', requireAuth, async (req: AuthRequest, res) => {
    const lang = req.body?.preferredLang === 'en' ? 'en' : 'id';
    try {
      const updated = await updateUserLang(req.dbUser!.uid, lang);
      res.json({ user: updated });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memperbarui preferensi.';
      res.status(500).json({ error: msg });
    }
  });

  app.patch('/api/auth/backup-preference', requireAuth, async (req: AuthRequest, res) => {
    const mode: DeveloperBackupPreference =
      req.body?.backupPreferenceMode === 'custom_dev' ? 'custom_dev' : 'default_global';
    try {
      const updated = await updateUserBackupPreference(req.dbUser!.uid, mode);
      res.json({ user: updated });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memperbarui mode backup.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/comics', optionalAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const role = req.dbUser?.role ?? 'user';
      const includeAll = role === 'admin' || role === 'developer';
      const items = await listComics(includeAll);
      const visible =
        role === 'developer' && req.dbUser
          ? items.filter((c) => c.status === 'published' || c.authorUid === req.dbUser!.uid)
          : items;
      res.json({ comics: visible });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat katalog komik.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/comics/:slugOrId', optionalAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const comic = await getComicDetail(String(req.params.slugOrId));
      if (!comic) {
        return res.status(404).json({ error: 'Komik tidak ditemukan.' });
      }
      const isPrivileged =
        req.dbUser?.role === 'admin' ||
        (req.dbUser?.role === 'developer' && comic.authorUid === req.dbUser.uid);

      if (comic.status !== 'published' && !isPrivileged) {
        return res.status(403).json({ error: 'Komik ini belum dipublikasikan.' });
      }
      res.json({ comic });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat detail komik.';
      res.status(500).json({ error: msg });
    }
  });

  app.post(
    '/api/comics',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const caps = await getSystemCapabilities();
        const isAdmin = req.dbUser!.role === 'admin';
        if (!isAdmin && caps.bookPublishPolicy === 'admin_only') {
          return res.status(403).json({
            error: 'Kebijakan saat ini hanya mengizinkan Admin untuk membuat atau memublikasikan buku baru.',
          });
        }

        const body = req.body as Partial<ComicBookData> & { pages?: ComicPageData[] };
        const title = String(body.title || '').trim();
        const synopsis = String(body.synopsis || '').trim();
        if (!title || !synopsis) {
          return res.status(400).json({ error: 'Judul dan sinopsis komik wajib diisi.' });
        }

        const slugBase = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 48);
        const slug = `${slugBase || 'komik'}-${Date.now().toString(36)}`;

        let requestedStatus: ComicBookData['status'];
        if (body.status === 'draft') {
          requestedStatus = 'draft';
        } else if (isAdmin) {
          requestedStatus = body.status || 'published';
        } else {
          requestedStatus =
            caps.bookPublishPolicy === 'moderation_first' ? 'pending_review' : 'published';
        }

        const sanitizedPages = (Array.isArray(body.pages) ? body.pages : []).map((pg) => ({
          ...pg,
          textBoxes: (pg.textBoxes || []).map((tb) => ({
            ...tb,
            htmlContent: sanitizeSafeHtml(tb.htmlContent || ''),
          })),
        }));

        const created = await createComicWithPages({
          slug,
          title,
          titleEn: String(body.titleEn || title),
          synopsis,
          synopsisEn: String(body.synopsisEn || synopsis),
          genre: String(body.genre || 'Petualangan'),
          coverImageUrl: String(
            body.coverImageUrl || '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg',
          ),
          authorUid: req.dbUser!.uid,
          authorName: req.dbUser!.displayName,
          status: requestedStatus,
          allowUserStoryFork: body.allowUserStoryFork !== false,
          initialState: body.initialState || { poin: 1 },
          customization: body.customization,
          pages: sanitizedPages,
        });

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'COMIC_CREATED',
          targetType: 'comic',
          targetId: String(created.id),
          detail: `${created.title} (${requestedStatus})`,
        });

        res.status(201).json({ comic: created });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal membuat komik.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.put(
    '/api/comics/:id',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const comicId = Number(req.params.id);
        const existing = await getComicDetail(String(comicId));
        if (!existing) {
          return res.status(404).json({ error: 'Komik tidak ditemukan.' });
        }
        const isAdmin = req.dbUser!.role === 'admin';
        if (!isAdmin && existing.authorUid !== req.dbUser!.uid) {
          return res.status(403).json({ error: 'Anda hanya dapat menyunting komik buatan Anda.' });
        }

        const caps = await getSystemCapabilities();
        if (!isAdmin && caps.bookPublishPolicy === 'admin_only') {
          return res.status(403).json({
            error: 'Kebijakan admin saat ini membatasi publikasi buku hanya untuk Admin.',
          });
        }

        const body = req.body as Partial<ComicBookData> & { pages?: ComicPageData[] };
        let nextStatus: ComicBookData['status'] = body.status || existing.status;
        if (!isAdmin && nextStatus === 'published' && caps.bookPublishPolicy === 'moderation_first') {
          nextStatus = 'pending_review';
        }

        const sanitizedPages = (Array.isArray(body.pages) ? body.pages : existing.pages || []).map(
          (pg) => ({
            ...pg,
            textBoxes: (pg.textBoxes || []).map((tb) => ({
              ...tb,
              htmlContent: sanitizeSafeHtml(tb.htmlContent || ''),
            })),
          }),
        );

        const updated = await updateComicWithPages(comicId, {
          title: String(body.title || existing.title),
          titleEn: String(body.titleEn || existing.titleEn),
          synopsis: String(body.synopsis || existing.synopsis),
          synopsisEn: String(body.synopsisEn || existing.synopsisEn),
          genre: String(body.genre || existing.genre),
          coverImageUrl: String(body.coverImageUrl || existing.coverImageUrl),
          status: nextStatus,
          allowUserStoryFork:
            typeof body.allowUserStoryFork === 'boolean'
              ? body.allowUserStoryFork
              : existing.allowUserStoryFork,
          initialState: body.initialState || existing.initialState,
          customization: body.customization || existing.customization,
          pages: sanitizedPages,
        });

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'COMIC_UPDATED',
          targetType: 'comic',
          targetId: String(comicId),
          detail: `${updated?.title || ''} (${nextStatus})`,
        });

        res.json({ comic: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memperbarui komik.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.delete(
    '/api/comics/:id',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const comicId = Number(req.params.id);
        const existing = await getComicDetail(String(comicId));
        if (!existing) {
          return res.status(404).json({ error: 'Komik tidak ditemukan.' });
        }
        if (req.dbUser!.role !== 'admin' && existing.authorUid !== req.dbUser!.uid) {
          return res.status(403).json({ error: 'Tidak memiliki izin menghapus komik ini.' });
        }
        await deleteComicById(comicId);
        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'COMIC_DELETED',
          targetType: 'comic',
          targetId: String(comicId),
          detail: existing.title,
        });
        res.json({ deleted: true });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal menghapus komik.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post('/api/comics/:id/fork', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const comicId = Number(req.params.id);
      const comic = await getComicDetail(String(comicId));
      if (!comic) {
        return res.status(404).json({ error: 'Komik tidak ditemukan.' });
      }
      if (!comic.allowUserStoryFork) {
        return res.status(403).json({ error: 'Input alur cerita dinonaktifkan pada komik ini.' });
      }

      const parentPageNumber = Number(req.body?.parentPageNumber || 1);
      const playerPrompt = String(req.body?.playerPrompt || '').trim();
      const mode = req.body?.mode === 'ai' ? 'ai' : 'manual';
      const lang: AppLang = req.body?.lang === 'en' ? 'en' : 'id';
      const aspectRatio: AspectRatioOption = req.body?.aspectRatio || '4:3';

      if (!playerPrompt || playerPrompt.length < 4) {
        return res.status(400).json({ error: 'Tuliskan alur cerita minimal 4 karakter.' });
      }

      let branchTitle = String(req.body?.branchTitle || '').trim();
      let panels: ComicPanel[] = Array.isArray(req.body?.panels) ? req.body.panels : [];
      let choices: ComicChoice[] = Array.isArray(req.body?.choices) ? req.body.choices : [];

      if (mode === 'ai') {
        const caps = await getSystemCapabilities();
        if (!caps.aiMasterEnabled) {
          return res.status(403).json({ error: 'Fitur AI sedang dinonaktifkan oleh Admin Server.' });
        }
        const drafted = await draftComicBranchWithFlashLite({
          prompt: playerPrompt,
          comicTitle: comic.title,
          lang,
          aspectRatio,
        });
        branchTitle = drafted.branchTitle || playerPrompt.slice(0, 48);
        panels = drafted.panels.map((p, i) => ({
          id: `fork-${Date.now()}-${i}`,
          caption: p.caption,
          speaker: p.speaker,
          dialogue: p.dialogue,
          aspectRatio,
          sceneTheme:
            p.sceneTheme === 'clocktower' ||
            p.sceneTheme === 'archive' ||
            p.sceneTheme === 'alley' ||
            p.sceneTheme === 'sky-dock' ||
            p.sceneTheme === 'glider'
              ? p.sceneTheme
              : 'custom',
          moodColor: p.moodColor || '#D9482B',
        }));
        choices = drafted.choices.map((c, i) => ({
          id: `fork-c-${Date.now()}-${i}`,
          label: c.label,
          targetPageNumber: 1,
          effectVar: c.effectVar || 'petunjuk',
          effectDelta: typeof c.effectDelta === 'number' ? c.effectDelta : 1,
        }));
      } else {
        if (!branchTitle) {
          branchTitle = playerPrompt.slice(0, 48);
        }
        if (panels.length === 0) {
          panels = [
            {
              id: `fork-m-${Date.now()}`,
              caption: playerPrompt,
              speaker: String(req.body?.speaker || req.dbUser?.displayName || 'Pemain'),
              dialogue: String(req.body?.dialogue || playerPrompt),
              aspectRatio,
              sceneTheme: 'custom',
              moodColor: '#D9482B',
            },
          ];
        }
      }

      const savedFork = await createUserStoryFork({
        comicId,
        parentPageNumber,
        authorUid: req.dbUser?.uid || 'guest-reader',
        authorName: req.dbUser?.displayName || 'Pemain Tamu',
        playerPrompt,
        branchTitle,
        panels,
        choices,
      });

      res.status(201).json({ fork: savedFork });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal membuat cabang cerita.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/sessions/:comicId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const session = await getPlaySession(Number(req.params.comicId), req.dbUser!.uid);
      res.json({ session });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat sesi.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/sessions/:comicId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const session = await upsertPlaySession({
        comicId: Number(req.params.comicId),
        userUid: req.dbUser!.uid,
        currentPageNumber: Number(req.body?.currentPageNumber || 1),
        variables: req.body?.variables || {},
        history: Array.isArray(req.body?.history) ? req.body.history : [1],
      });
      res.json({ session });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal menyimpan sesi.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/ai/gemma-guide', async (req, res) => {
    try {
      const caps = await getSystemCapabilities();
      if (!caps.aiMasterEnabled) {
        return res.status(403).json({ error: 'Asisten Gemma dinonaktifkan oleh Admin Server.' });
      }
      const modelVariant: GemmaModelVariant =
        req.body?.modelVariant === 'gemma-3-27b-it' ? 'gemma-3-27b-it' : 'gemma-3-4b-it';
      const message = String(req.body?.message || '').trim();
      if (!message) {
        return res.status(400).json({ error: 'Pesan untuk asisten Gemma wajib diisi.' });
      }

      const result = await askGemmaGameGuide({
        modelVariant,
        lang: req.body?.lang === 'en' ? 'en' : 'id',
        comicTitle: String(req.body?.comicTitle || 'InkFrame Flipbook'),
        chapterTitle: String(req.body?.chapterTitle || 'Bab 1'),
        pageNumber: Number(req.body?.pageNumber || 1),
        pageSummary: String(req.body?.pageSummary || ''),
        choicesText: String(req.body?.choicesText || ''),
        variables: req.body?.variables || {},
        history: Array.isArray(req.body?.history) ? req.body.history : [],
        message,
      });

      res.json(result);
    } catch (error: unknown) {
      console.error('Gemma guide error:', error);
      const msg = error instanceof Error ? error.message : 'Asisten Gemma gagal merespons.';
      res.status(500).json({ error: msg });
    }
  });

  app.post(
    '/api/ai/draft-branch',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const caps = await getSystemCapabilities();
        if (!caps.aiMasterEnabled) {
          return res.status(403).json({ error: 'Fitur penyusun draf AI dinonaktifkan oleh Admin Server.' });
        }
        const prompt = String(req.body?.prompt || '').trim();
        if (!prompt) {
          return res.status(400).json({ error: 'Deskripsi ide cabang cerita wajib diisi.' });
        }
        const drafted = await draftComicBranchWithFlashLite({
          prompt,
          comicTitle: String(req.body?.comicTitle || 'Komik Baru'),
          lang: req.body?.lang === 'en' ? 'en' : 'id',
          aspectRatio: req.body?.aspectRatio || '4:3',
        });
        res.json({ drafted });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal menyusun draf cabang.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post('/api/ai/compose-panel-scene', requireAuth, async (req: AuthRequest, res) => {
    try {
      const caps = await getSystemCapabilities();
      if (!caps.aiMasterEnabled) {
        return res.status(403).json({ error: 'Fitur komposisi panel AI dinonaktifkan oleh Admin Server.' });
      }
      const prompt = String(req.body?.prompt || '').trim();
      const aspectRatio: AspectRatioOption = req.body?.aspectRatio || '4:3';
      if (!prompt) {
        return res.status(400).json({ error: 'Deskripsi adegan panel wajib diisi.' });
      }
      const blueprint = await composePanelVisualBlueprint({
        prompt,
        aspectRatio,
        lang: req.body?.lang === 'en' ? 'en' : 'id',
      });
      res.json({ blueprint, aspectRatio });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal menyusun komposisi panel.';
      res.status(500).json({ error: msg });
    }
  });

  // --- MULTI-FILE DOCUMENT IMPORTER (.pdf, .epub, .docx, .pptx, .rtf, .doc, .ppt, .txt, .md) ---
  app.post(
    '/api/import/document',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];
        if (rawFiles.length === 0 || rawFiles.length > 10) {
          return res.status(400).json({ error: 'Unggah antara 1 hingga 10 berkas dokumen.' });
        }

        const conversionMode = req.body?.conversionMode === 'ai_summary' ? 'ai_summary' : 'direct';
        if (conversionMode === 'ai_summary') {
          const caps = await getSystemCapabilities();
          if (!caps.effectiveDocAiEnabled) {
            return res.status(403).json({
              error: 'Fitur rangkuman dokumen AI sedang dinonaktifkan oleh Admin Server.',
            });
          }
        }

        const parsedFiles = rawFiles.map((f: { fileName?: string; base64?: string }) => {
          const fileName = String(f?.fileName || 'document.txt').trim();
          const base64Clean = String(f?.base64 || '').replace(/^data:[^;]+;base64,/, '');
          if (!base64Clean) {
            throw new Error(`Isi berkas "${fileName}" kosong.`);
          }
          return { fileName, buffer: Buffer.from(base64Clean, 'base64') };
        });

        const modelVariant: GemmaModelVariant =
          req.body?.modelVariant === 'gemma-3-27b-it' ? 'gemma-3-27b-it' : 'gemma-3-4b-it';
        const lang: AppLang = req.body?.lang === 'en' ? 'en' : 'id';
        const aspectRatio: AspectRatioOption = req.body?.aspectRatio || '4:3';
        const layoutType: PageLayoutType = req.body?.layoutType || 'split-2';

        const draft = await convertDocumentFilesToComic({
          files: parsedFiles,
          conversionMode,
          modelVariant,
          lang,
          aspectRatio,
          layoutType,
        });

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'DOCUMENT_IMPORTED',
          targetType: 'importer',
          targetId: draft.sourceFormat,
          detail: `${draft.title} (${conversionMode}, ${draft.pages.length} hal)`,
        });

        res.json({ draft });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengonversi dokumen menjadi komik.';
        res.status(500).json({ error: msg });
      }
    },
  );

  // --- CUSTOM .IFBK ARCHIVE EXPORT & IMPORT ---
  app.get('/api/comics/:id/export-ifbk', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const comic = await getComicDetail(String(req.params.id));
      if (!comic) {
        return res.status(404).json({ error: 'Komik tidak ditemukan.' });
      }
      const isPrivileged =
        req.dbUser?.role === 'admin' ||
        (req.dbUser?.role === 'developer' && comic.authorUid === req.dbUser.uid);
      if (comic.status !== 'published' && !isPrivileged) {
        return res.status(403).json({ error: 'Anda tidak memiliki izin mengekspor komik draf ini.' });
      }

      const { buffer, sha256 } = await buildIfbkArchive([comic], 'single');
      const safeSlug = (comic.slug || `comic-${comic.id}`).replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader('Content-Type', IFBK_MIME);
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.ifbk"`);
      res.setHeader('X-Ifbk-Sha256', sha256);
      res.send(buffer);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal mengekspor arsip .ifbk.';
      res.status(500).json({ error: msg });
    }
  });

  app.post(
    '/api/comics/import-ifbk',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const rawBase64 = String(req.body?.base64 || '').replace(/^data:[^;]+;base64,/, '');
        if (!rawBase64) {
          return res.status(400).json({ error: 'File arsip .ifbk wajib disertakan.' });
        }
        const caps = await getSystemCapabilities();
        const isAdmin = req.dbUser!.role === 'admin';
        if (!isAdmin && caps.bookPublishPolicy === 'admin_only') {
          return res.status(403).json({
            error: 'Kebijakan Admin saat ini membatasi unggahan & impor buku hanya untuk Admin.',
          });
        }
        const buffer = Buffer.from(rawBase64, 'base64');
        const manifest = await parseIfbkArchive(buffer);
        let requestedStatus: ComicBookData['status'] =
          req.body?.status === 'draft' ? 'draft' : 'published';
        if (!isAdmin && requestedStatus === 'published' && caps.bookPublishPolicy === 'moderation_first') {
          requestedStatus = 'pending_review';
        }

        const importedComics: ComicBookData[] = [];
        for (const item of manifest.comics) {
          const slugBase = item.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 42);
          const slug = `${slugBase || 'ifbk'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          const created = await createComicWithPages({
            slug,
            title: item.title,
            titleEn: item.titleEn || item.title,
            synopsis: item.synopsis,
            synopsisEn: item.synopsisEn || item.synopsis,
            genre: item.genre || 'Petualangan',
            coverImageUrl: item.coverImageUrl,
            authorUid: req.dbUser!.uid,
            authorName: req.dbUser!.displayName,
            status: requestedStatus,
            allowUserStoryFork: item.allowUserStoryFork !== false,
            initialState: item.initialState || { petunjuk: 1 },
            customization: item.customization,
            pages: item.pages || [],
          });
          importedComics.push(created);
        }

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'IFBK_IMPORTED',
          targetType: 'comic',
          targetId: importedComics.map((c) => c.id).join(','),
          detail: `${importedComics.length} komik diimpor dari .ifbk (${requestedStatus})`,
        });

        res.status(201).json({ importedCount: importedComics.length, comics: importedComics });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengimpor file .ifbk.';
        res.status(400).json({ error: msg });
      }
    },
  );

  // --- MULTI-DESTINATION BACKUP & ISOLATED GOOGLE DRIVE SSO BINDING ---
  async function downloadSnapshotBuffer(snapshotId: number, requesterUid: string, isAdmin: boolean) {
    const snap = await getBackupSnapshotRaw(snapshotId);
    if (!snap) throw new Error('Snapshot backup tidak ditemukan.');
    if (!isAdmin && snap.ownerUid !== requesterUid) {
      throw new Error('Tidak memiliki akses ke snapshot backup ini.');
    }

    const targetWithSecret = await getBackupTargetWithSecret(snap.targetId);
    if (!targetWithSecret) {
      if (snap.payloadFallback) {
        return { snap, buffer: Buffer.from(snap.payloadFallback, 'base64') };
      }
      throw new Error('Konfigurasi destinasi backup tidak ditemukan.');
    }

    const { target, credentials } = targetWithSecret;
    let buffer: Buffer | null = null;

    if (target.provider === 'local') {
      buffer = readLocalVaultFile(snap.remoteObjectKey);
      if (!buffer && snap.payloadFallback) {
        buffer = Buffer.from(snap.payloadFallback, 'base64');
      }
    } else if (target.provider === 'r2' || target.provider === 's3' || target.provider === 's3_compatible') {
      if (!credentials?.accessKeyId || !credentials?.secretAccessKey) {
        throw new Error('Kredensial S3/R2 tidak ditemukan.');
      }
      buffer = await downloadFromS3(
        target.configPublic as S3PublicConfig,
        credentials as unknown as S3Creds,
        snap.remoteObjectKey,
      );
    } else if (target.provider === 'gcs') {
      if (!credentials?.serviceAccountJson) {
        throw new Error('Kredensial GCS tidak ditemukan.');
      }
      buffer = await downloadFromGcs(
        target.configPublic as GcsPublicConfig,
        credentials as unknown as GcsCreds,
        snap.remoteObjectKey,
      );
    } else if (target.provider === 'google_drive') {
      const bindingOwner = target.scope === 'global' ? '__global__' : target.ownerUid;
      const binding = await getGoogleDriveBinding(bindingOwner, target.scope);
      if (!binding || !binding.accessToken) {
        throw new Error('Sesi Google Drive terenkripsi tidak ditemukan atau telah dihapus.');
      }
      buffer = await downloadFromGoogleDrive(binding.accessToken, snap.remoteObjectKey);
    }

    if (!buffer) {
      throw new Error('Berkas backup tidak ditemukan di penyimpanan tujuan.');
    }
    return { snap, buffer };
  }

  app.get(
    '/api/backups/overview',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        await ensureSeeded();
        const isAdmin = req.dbUser!.role === 'admin';
        const requestedScope: BackupScopeMode =
          req.query.scope === 'global' && isAdmin ? 'global' : 'developer_custom';

        const [customTargets, globalTargets, driveBinding, globalDriveBinding, snapshots] = await Promise.all([
          listBackupTargets(req.dbUser!.uid, 'developer_custom'),
          listBackupTargets('__global__', 'global'),
          getGoogleDriveBinding(req.dbUser!.uid, 'developer_custom'),
          isAdmin ? getGoogleDriveBinding('__global__', 'global') : Promise.resolve(null),
          listBackupSnapshots(req.dbUser!.uid, isAdmin),
        ]);

        res.json({
          scope: requestedScope,
          backupPreferenceMode: req.dbUser!.backupPreferenceMode || 'default_global',
          targets: requestedScope === 'global' ? globalTargets : customTargets,
          globalTargets,
          customTargets,
          driveBinding:
            requestedScope === 'global'
              ? globalDriveBinding?.info ?? null
              : driveBinding?.info ?? null,
          snapshots,
        });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memuat konfigurasi backup.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/backups/destinations',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const isAdmin = req.dbUser!.role === 'admin';
        const scope: BackupScopeMode = req.body?.scope === 'global' ? 'global' : 'developer_custom';
        if (scope === 'global' && !isAdmin) {
          return res.status(403).json({ error: 'Hanya Admin yang dapat mengubah destinasi Global.' });
        }

        const provider = req.body?.provider as BackupProviderType;
        if (!['local', 'r2', 's3', 's3_compatible', 'gcs', 'google_drive'].includes(provider)) {
          return res.status(400).json({ error: 'Tipe destinasi backup tidak valid.' });
        }

        const name = String(req.body?.name || '').trim();
        if (!name) {
          return res.status(400).json({ error: 'Nama destinasi backup wajib diisi.' });
        }

        const configPublic =
          typeof req.body?.configPublic === 'object' && req.body.configPublic ? req.body.configPublic : {};
        if (configPublic.endpoint && String(configPublic.endpoint).trim()) {
          assertSafeRemoteUrl(String(configPublic.endpoint).trim());
        }

        const credentialsSecret =
          typeof req.body?.credentialsSecret === 'object' && req.body.credentialsSecret
            ? req.body.credentialsSecret
            : undefined;

        const target = await createOrUpdateBackupTarget({
          id: req.body?.id ? Number(req.body.id) : undefined,
          ownerUid: req.dbUser!.uid,
          scope,
          provider,
          name,
          configPublic,
          credentialsSecret,
          isDefault: Boolean(req.body?.isDefault),
        });

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'BACKUP_TARGET_SAVED',
          targetType: 'backup_target',
          targetId: String(target.id),
          detail: `${target.name} (${target.provider} · ${target.scope})`,
        });

        res.status(201).json({ target });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal menyimpan destinasi backup.';
        res.status(400).json({ error: msg });
      }
    },
  );

  app.delete(
    '/api/backups/destinations/:id',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const deleted = await deleteBackupTarget(
          Number(req.params.id),
          req.dbUser!.uid,
          req.dbUser!.role === 'admin',
        );
        if (!deleted) {
          return res.status(400).json({ error: 'Destinasi tidak ditemukan, tidak diizinkan, atau merupakan vault default.' });
        }
        res.json({ deleted: true });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal menghapus destinasi backup.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/backups/destinations/:id/test',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const found = await getBackupTargetWithSecret(Number(req.params.id));
        if (!found) {
          return res.status(404).json({ error: 'Destinasi backup tidak ditemukan.' });
        }
        const { target, credentials } = found;
        const isAdmin = req.dbUser!.role === 'admin';
        if (target.scope === 'developer_custom' && !isAdmin && target.ownerUid !== req.dbUser!.uid) {
          return res.status(403).json({ error: 'Tidak memiliki izin menguji destinasi ini.' });
        }

        let statusMsg = 'ready';
        if (target.provider === 'local') {
          statusMsg = 'ready (local vault + DB mirror)';
        } else if (target.provider === 'r2' || target.provider === 's3' || target.provider === 's3_compatible') {
          if (!credentials?.accessKeyId || !credentials?.secretAccessKey) {
            throw new Error('Access Key ID dan Secret Access Key wajib diisi.');
          }
          statusMsg = await testS3Connection(
            target.configPublic as S3PublicConfig,
            credentials as unknown as S3Creds,
          );
        } else if (target.provider === 'gcs') {
          if (!credentials?.serviceAccountJson) {
            throw new Error('JSON Service Account GCS wajib diisi.');
          }
          statusMsg = await testGcsConnection(
            target.configPublic as GcsPublicConfig,
            credentials as unknown as GcsCreds,
          );
        } else if (target.provider === 'google_drive') {
          const bindingOwner = target.scope === 'global' ? '__global__' : target.ownerUid;
          const binding = await getGoogleDriveBinding(bindingOwner, target.scope);
          if (!binding || !binding.accessToken) {
            throw new Error('Akun Google Drive belum di-bind pada ruang lingkup ini.');
          }
          const testRes = await testGoogleDriveConnection(
            binding.accessToken,
            target.configPublic.driveVisibilityMode || binding.info.visibilityMode,
          );
          statusMsg = testRes.status;
        }

        const updated = await updateBackupTargetStatus(target.id, statusMsg);
        res.json({ target: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Uji koneksi destinasi gagal.';
        await updateBackupTargetStatus(Number(req.params.id), `error: ${msg.slice(0, 80)}`);
        res.status(400).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/backups/google-drive/bind',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const isAdmin = req.dbUser!.role === 'admin';
        const scope: BackupScopeMode = req.body?.scope === 'global' ? 'global' : 'developer_custom';
        if (scope === 'global' && !isAdmin) {
          return res.status(403).json({ error: 'Hanya Admin yang dapat mengikat Google Drive Global.' });
        }

        const accessToken = String(req.body?.accessToken || '').trim();
        const boundEmail = String(req.body?.boundEmail || req.dbUser!.email).trim();
        const bindMode: GoogleDriveBindMode =
          req.body?.bindMode === 'same_as_login' ? 'same_as_login' : 'separate_account';
        const visibilityMode: GoogleDriveVisibilityMode =
          req.body?.visibilityMode === 'visible_mydrive' ? 'visible_mydrive' : 'hidden_appdata';
        const expiresInSeconds = Number(req.body?.expiresInSeconds || 3500);

        if (!accessToken) {
          return res.status(400).json({ error: 'Access token OAuth Google Drive tidak diterima.' });
        }

        const driveTest = await testGoogleDriveConnection(accessToken, visibilityMode);
        const binding = await upsertGoogleDriveBinding({
          ownerUid: req.dbUser!.uid,
          scope,
          bindMode,
          boundEmail,
          visibilityMode,
          folderId: driveTest.folderId,
          accessToken,
          expiresInSeconds,
        });

        // Ensure a corresponding google_drive backup target exists
        const existingTargets = await listBackupTargets(req.dbUser!.uid, scope);
        const existingDriveTarget = existingTargets.find((t) => t.provider === 'google_drive');
        const target = await createOrUpdateBackupTarget({
          id: existingDriveTarget?.id,
          ownerUid: req.dbUser!.uid,
          scope,
          provider: 'google_drive',
          name: `Google Drive (${boundEmail})`,
          configPublic: {
            driveVisibilityMode: visibilityMode,
            boundEmail,
          },
          isDefault: existingDriveTarget?.isDefault || false,
        });
        await updateBackupTargetStatus(target.id, driveTest.status);

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'GOOGLE_DRIVE_BOUND',
          targetType: 'google_drive',
          targetId: String(binding.id),
          detail: `${scope} · ${boundEmail} (${visibilityMode}, ${bindMode})`,
        });

        res.json({ binding, target });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengikat akun Google Drive.';
        res.status(400).json({ error: msg });
      }
    },
  );

  app.patch(
    '/api/backups/google-drive/visibility',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const isAdmin = req.dbUser!.role === 'admin';
        const scope: BackupScopeMode = req.body?.scope === 'global' ? 'global' : 'developer_custom';
        if (scope === 'global' && !isAdmin) {
          return res.status(403).json({ error: 'Hanya Admin yang dapat mengubah opsi Drive Global.' });
        }
        const visibilityMode: GoogleDriveVisibilityMode =
          req.body?.visibilityMode === 'visible_mydrive' ? 'visible_mydrive' : 'hidden_appdata';

        const binding = await getGoogleDriveBinding(req.dbUser!.uid, scope);
        if (!binding) {
          return res.status(404).json({ error: 'Akun Google Drive belum terhubung.' });
        }

        const driveTest = await testGoogleDriveConnection(binding.accessToken, visibilityMode);
        await updateDriveBindingVisibilityAndFolder(binding.info.id, visibilityMode, driveTest.folderId);

        const existingTargets = await listBackupTargets(req.dbUser!.uid, scope);
        const driveTarget = existingTargets.find((t) => t.provider === 'google_drive');
        if (driveTarget) {
          await createOrUpdateBackupTarget({
            id: driveTarget.id,
            ownerUid: req.dbUser!.uid,
            scope,
            provider: 'google_drive',
            name: driveTarget.name,
            configPublic: {
              ...driveTarget.configPublic,
              driveVisibilityMode: visibilityMode,
            },
            isDefault: driveTarget.isDefault,
          });
          await updateBackupTargetStatus(driveTarget.id, driveTest.status);
        }

        const refreshed = await getGoogleDriveBinding(req.dbUser!.uid, scope);
        res.json({ binding: refreshed?.info || null });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengubah mode visibilitas Drive.';
        res.status(400).json({ error: msg });
      }
    },
  );

  app.delete(
    '/api/backups/google-drive/bind',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const isAdmin = req.dbUser!.role === 'admin';
        const scope: BackupScopeMode = req.query.scope === 'global' && isAdmin ? 'global' : 'developer_custom';
        await deleteGoogleDriveBinding(req.dbUser!.uid, scope);
        res.json({ unbound: true });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal melepas tautan Google Drive.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.get(
    '/api/backups/google-drive/files',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const isAdmin = req.dbUser!.role === 'admin';
        const scope: BackupScopeMode = req.query.scope === 'global' && isAdmin ? 'global' : 'developer_custom';
        const binding = await getGoogleDriveBinding(req.dbUser!.uid, scope);
        if (!binding || !binding.accessToken) {
          return res.json({ files: [] });
        }
        const files = await listGoogleDriveBackups(
          binding.accessToken,
          binding.info.visibilityMode,
          binding.info.folderId,
        );
        res.json({ files });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal membaca daftar file Google Drive.';
        res.status(400).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/backups/run',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const targetId = Number(req.body?.targetId);
        const comicId = req.body?.comicId ? Number(req.body.comicId) : null;
        if (!targetId) {
          return res.status(400).json({ error: 'Destinasi backup wajib dipilih.' });
        }

        const found = await getBackupTargetWithSecret(targetId);
        if (!found) {
          return res.status(404).json({ error: 'Destinasi backup tidak ditemukan.' });
        }
        const { target, credentials } = found;
        const isAdmin = req.dbUser!.role === 'admin';

        if (target.scope === 'developer_custom' && !isAdmin && target.ownerUid !== req.dbUser!.uid) {
          return res.status(403).json({ error: 'Tidak memiliki izin menjalankan backup ke destinasi ini.' });
        }

        // Gather comic(s) to archive
        const comicsToArchive: ComicBookData[] = [];
        if (comicId) {
          const detail = await getComicDetail(String(comicId));
          if (!detail) {
            return res.status(404).json({ error: 'Komik target tidak ditemukan.' });
          }
          if (!isAdmin && detail.authorUid !== req.dbUser!.uid && detail.status !== 'published') {
            return res.status(403).json({ error: 'Tidak memiliki akses ke komik ini.' });
          }
          comicsToArchive.push(detail);
        } else {
          const list = await listComics(true);
          const filtered = isAdmin
            ? list
            : list.filter((c) => c.authorUid === req.dbUser!.uid);
          const targetList = filtered.length > 0 ? filtered : list.filter((c) => c.status === 'published');
          for (const item of targetList.slice(0, 30)) {
            const detail = await getComicDetail(String(item.id));
            if (detail) comicsToArchive.push(detail);
          }
        }

        if (comicsToArchive.length === 0) {
          return res.status(400).json({ error: 'Tidak ada komik yang siap di-backup.' });
        }

        const bundleType = comicId ? 'single' : 'vault';
        const { buffer, sha256 } = await buildIfbkArchive(comicsToArchive, bundleType);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const baseName = comicId
          ? (comicsToArchive[0].slug || `comic-${comicId}`).replace(/[^a-zA-Z0-9_-]/g, '_')
          : 'inkframe-full-vault';
        const fileName = `${baseName}_${stamp}.ifbk`;

        let remoteObjectKey = '';
        let payloadFallback = '';

        if (target.provider === 'local') {
          const folder = target.configPublic.localSubdir || (target.scope === 'global' ? 'global_vault' : req.dbUser!.uid);
          remoteObjectKey = writeLocalVaultFile(folder, fileName, buffer);
          if (buffer.length < 8 * 1024 * 1024) {
            payloadFallback = buffer.toString('base64');
          }
        } else if (target.provider === 'r2' || target.provider === 's3' || target.provider === 's3_compatible') {
          if (!credentials?.accessKeyId || !credentials?.secretAccessKey) {
            throw new Error('Kredensial S3/R2 belum dikonfigurasi.');
          }
          const cfg = target.configPublic as S3PublicConfig;
          const prefix = (cfg.prefix || 'inkframe-backups').replace(/^\/+|\/+$/g, '');
          const objectKey = `${prefix}/${fileName}`;
          remoteObjectKey = await uploadToS3(cfg, credentials as unknown as S3Creds, objectKey, buffer);
        } else if (target.provider === 'gcs') {
          if (!credentials?.serviceAccountJson) {
            throw new Error('Service Account JSON GCS belum dikonfigurasi.');
          }
          const cfg = target.configPublic as GcsPublicConfig;
          const prefix = (cfg.prefix || 'inkframe-backups').replace(/^\/+|\/+$/g, '');
          const objectKey = `${prefix}/${fileName}`;
          remoteObjectKey = await uploadToGcs(cfg, credentials as unknown as GcsCreds, objectKey, buffer);
        } else if (target.provider === 'google_drive') {
          const bindingOwner = target.scope === 'global' ? '__global__' : target.ownerUid;
          const binding = await getGoogleDriveBinding(bindingOwner, target.scope);
          if (!binding || !binding.accessToken) {
            throw new Error('Sesi Google Drive belum terhubung atau perlu otorisasi ulang.');
          }
          const vis = target.configPublic.driveVisibilityMode || binding.info.visibilityMode;
          const uploaded = await uploadToGoogleDrive({
            accessToken: binding.accessToken,
            visibilityMode: vis,
            existingFolderId: vis === binding.info.visibilityMode ? binding.info.folderId : undefined,
            fileName,
            buffer,
          });
          remoteObjectKey = uploaded.fileId;
        }

        const snapshot = await createBackupSnapshot({
          targetId: target.id,
          ownerUid: req.dbUser!.uid,
          comicId,
          fileName,
          remoteObjectKey,
          sizeBytes: buffer.length,
          checksumSha256: sha256,
          status: 'success',
          payloadFallback,
        });

        await updateBackupTargetStatus(target.id, `last backup ok (${fileName})`);
        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'BACKUP_EXECUTED',
          targetType: 'backup_snapshot',
          targetId: String(snapshot.id),
          detail: `${target.provider}: ${fileName} (${Math.round(buffer.length / 1024)} KB)`,
        });

        res.status(201).json({ snapshot });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal menjalankan backup.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.get(
    '/api/backups/snapshots/:id/download',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const { snap, buffer } = await downloadSnapshotBuffer(
          Number(req.params.id),
          req.dbUser!.uid,
          req.dbUser!.role === 'admin',
        );
        const actualSha = sha256Buffer(buffer);
        if (snap.checksumSha256 && actualSha !== snap.checksumSha256) {
          return res.status(500).json({ error: 'Checksum SHA-256 berkas backup tidak cocok.' });
        }
        res.setHeader('Content-Type', IFBK_MIME);
        res.setHeader('Content-Disposition', `attachment; filename="${snap.fileName}"`);
        res.send(buffer);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengunduh snapshot.';
        res.status(400).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/backups/snapshots/:id/restore',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const { snap, buffer } = await downloadSnapshotBuffer(
          Number(req.params.id),
          req.dbUser!.uid,
          req.dbUser!.role === 'admin',
        );
        const manifest = await parseIfbkArchive(buffer);

        const restoredComics: ComicBookData[] = [];
        for (const item of manifest.comics) {
          const slugBase = item.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 40);
          const slug = `${slugBase || 'restore'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          const created = await createComicWithPages({
            slug,
            title: item.title,
            titleEn: item.titleEn || item.title,
            synopsis: item.synopsis,
            synopsisEn: item.synopsisEn || item.synopsis,
            genre: item.genre || 'Petualangan',
            coverImageUrl: item.coverImageUrl,
            authorUid: req.dbUser!.uid,
            authorName: req.dbUser!.displayName,
            status: 'published',
            allowUserStoryFork: item.allowUserStoryFork !== false,
            initialState: item.initialState || { petunjuk: 1 },
            pages: item.pages || [],
          });
          restoredComics.push(created);
        }

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'BACKUP_RESTORED',
          targetType: 'backup_snapshot',
          targetId: String(snap.id),
          detail: `Dipulihkan ${restoredComics.length} komik dari ${snap.fileName}`,
        });

        res.json({ restoredCount: restoredComics.length, comics: restoredComics });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memulihkan snapshot backup.';
        res.status(400).json({ error: msg });
      }
    },
  );

  // --- ADMIN SERVER CONSOLE ROUTES ---
  app.get(
    '/api/admin/overview',
    requireAuth,
    requireRole('admin'),
    async (_req: AuthRequest, res) => {
      try {
        await ensureSeeded();
        const [stats, usersList, providers, logs, capabilities, devRequests, modQueue, cdnStats] =
          await Promise.all([
            getAdminStats(),
            listAllUsers(),
            listDbProviders(),
            listAuditLogs(30),
            getSystemCapabilities(),
            listDeveloperRequests(),
            listModerationQueue(),
            getCdnCacheStats(),
          ]);
        res.json({
          stats,
          users: usersList,
          providers,
          logs,
          capabilities,
          developerRequests: devRequests,
          moderationQueue: modQueue,
          cdnStats,
          runtimeConfig: getRuntimeConfigSnapshot(),
        });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memuat data admin.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.get(
    '/api/admin/runtime-config',
    requireAuth,
    requireRole('admin'),
    (_req: AuthRequest, res) => {
      res.json({ runtimeConfig: getRuntimeConfigSnapshot() });
    },
  );

  app.patch(
    '/api/admin/runtime-config',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        if (typeof req.body?.runtimeMode === 'string') {
          adminRuntimeOverrides.runtimeMode = normalizeRuntimeMode(req.body.runtimeMode);
        }
        if (typeof req.body?.dbDriver === 'string') {
          adminRuntimeOverrides.dbDriver = normalizeDbDriver(req.body.dbDriver);
        }
        if (typeof req.body?.storageDriver === 'string') {
          adminRuntimeOverrides.storageDriver = normalizeStorageDriver(req.body.storageDriver);
        }
        const runtimeConfig = getRuntimeConfigSnapshot();
        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'RUNTIME_CONFIG_UPDATED',
          targetType: 'system_settings',
          targetId: 'runtime_config',
          detail: `mode=${runtimeConfig.runtimeMode}, db=${runtimeConfig.dbDriver}, storage=${runtimeConfig.storageDriver}`,
        });
        res.json({ runtimeConfig });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memperbarui konfigurasi runtime.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.patch(
    '/api/admin/system/capabilities',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const bookPolicyRaw = req.body?.bookPublishPolicy as BookPublishPolicy | undefined;
        const blogPolicyRaw = req.body?.blogCreatePolicy as BlogCreatePolicy | undefined;
        const commentPolicyRaw = req.body?.commentPolicy as CommentPolicy | undefined;

        const bookPublishPolicy =
          bookPolicyRaw && ['direct_publish', 'moderation_first', 'admin_only'].includes(bookPolicyRaw)
            ? bookPolicyRaw
            : undefined;
        const blogCreatePolicy =
          blogPolicyRaw &&
          ['admin_only', 'admin_dev', 'moderation_first', 'all_logged_in'].includes(blogPolicyRaw)
            ? blogPolicyRaw
            : undefined;
        const commentPolicy =
          commentPolicyRaw &&
          ['open_logged_in', 'moderation_first', 'admin_dev_only', 'disabled'].includes(commentPolicyRaw)
            ? commentPolicyRaw
            : undefined;

        const updated = await setSystemCapabilities({
          aiMasterEnabled:
            typeof req.body?.aiMasterEnabled === 'boolean' ? req.body.aiMasterEnabled : undefined,
          aiDocSummaryEnabled:
            typeof req.body?.aiDocSummaryEnabled === 'boolean'
              ? req.body.aiDocSummaryEnabled
              : undefined,
          bookPublishPolicy,
          blogCreatePolicy,
          commentPolicy,
          updatedByUid: req.dbUser!.uid,
        });

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'SYSTEM_POLICY_UPDATED',
          targetType: 'system_settings',
          targetId: 'governance_matrix',
          detail: `AI=${updated.aiMasterEnabled}, Book=${updated.bookPublishPolicy}, Blog=${updated.blogCreatePolicy}, Comment=${updated.commentPolicy}`,
        });

        res.json({ capabilities: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memperbarui kebijakan sistem.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.patch(
    '/api/admin/users/:uid/role',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const role = req.body?.role as UserRole;
        if (role !== 'admin' && role !== 'developer' && role !== 'user') {
          return res.status(400).json({ error: 'Peran tidak valid.' });
        }
        const updated = await updateUserRole(String(req.params.uid), role);
        if (!updated) {
          return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
        }
        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'USER_ROLE_CHANGED',
          targetType: 'user',
          targetId: updated.uid,
          detail: `${updated.email} -> ${role}`,
        });
        res.json({ user: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memperbarui peran.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.patch(
    '/api/admin/comics/:id/status',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const status = req.body?.status as ComicBookData['status'];
        if (!['draft', 'pending_review', 'published', 'archived', 'rejected'].includes(status)) {
          return res.status(400).json({ error: 'Status publikasi tidak valid.' });
        }
        const updated = await updateComicStatus(Number(req.params.id), status);
        if (!updated) {
          return res.status(404).json({ error: 'Komik tidak ditemukan.' });
        }
        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'COMIC_STATUS_CHANGED',
          targetType: 'comic',
          targetId: String(updated.id),
          detail: `${updated.title} -> ${status}`,
        });
        res.json({ comic: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengubah status komik.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/admin/developer-requests/:id',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
        const reviewNote = String(req.body?.reviewNote || '').trim().slice(0, 400);
        const reviewed = await reviewDeveloperRequest({
          id: Number(req.params.id),
          decision,
          reviewerUid: req.dbUser!.uid,
          reviewNote,
        });
        if (!reviewed) {
          return res.status(404).json({ error: 'Permohonan tidak ditemukan.' });
        }
        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'DEVELOPER_REQUEST_REVIEWED',
          targetType: 'developer_request',
          targetId: String(reviewed.id),
          detail: `${reviewed.userEmail} -> ${decision}`,
        });
        res.json({ request: reviewed });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memproses permohonan Developer.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.patch(
    '/api/admin/blog/:id/status',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const status = req.body?.status as BlogPostEntry['status'];
        if (!['published', 'pending_review', 'draft', 'rejected'].includes(status)) {
          return res.status(400).json({ error: 'Status artikel tidak valid.' });
        }
        const updated = await updateBlogPostStatus(Number(req.params.id), status);
        if (!updated) {
          return res.status(404).json({ error: 'Artikel tidak ditemukan.' });
        }
        res.json({ post: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memoderasi artikel.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/admin/moderation/comments',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const kind = req.body?.kind as 'rating' | 'rating_reply' | 'blog_comment';
        const status = req.body?.status === 'approved' ? 'approved' : 'hidden';
        const id = Number(req.body?.id);
        if (!['rating', 'rating_reply', 'blog_comment'].includes(kind) || !id) {
          return res.status(400).json({ error: 'Parameter moderasi tidak valid.' });
        }
        const ok = await moderateCommentOrReview({ kind, id, status });
        if (!ok) {
          return res.status(404).json({ error: 'Item moderasi tidak ditemukan.' });
        }
        res.json({ ok: true });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memoderasi komentar.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/admin/cdn/purge',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const result = await purgeCdnCache();
        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'CDN_CACHE_PURGED',
          targetType: 'cdn_cache',
          targetId: 'global',
          detail: `Mem=${result.clearedMemItems}, Disk=${result.clearedDiskFiles}`,
        });
        res.json({ result });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal membersihkan CDN Edge Cache.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/admin/databases',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const name = String(req.body?.name || '').trim();
        const providerType = req.body?.providerType as DbProviderProfile['providerType'];
        const connectionMode = String(req.body?.connectionMode || 'pg_tls_pool').trim();
        const rawHost = String(req.body?.hostDisplay || '').trim();
        const envVarRef = String(req.body?.envVarRef || 'EXTERNAL_PG_HOST').trim();

        if (!name || !providerType) {
          return res.status(400).json({ error: 'Nama dan tipe provider database wajib diisi.' });
        }
        if (
          ![
            'cloudsql_postgres',
            'external_postgres',
            'cloudflare_d1',
            'sqlite_local',
            'firebase_firestore',
            'prisma_accelerate',
          ].includes(providerType)
        ) {
          return res.status(400).json({ error: 'Tipe provider database tidak dikenal.' });
        }

        if (rawHost && providerType === 'external_postgres' && isUnsafeHost(rawHost)) {
          return res.status(400).json({
            error: 'Host internal/loopback tidak diizinkan untuk profil PostgreSQL eksternal.',
          });
        }

        const hostMasked = rawHost
          ? rawHost.replace(/(:\/\/[^:]+:)[^@]+(@)/, '$1***$2')
          : `${providerType}://managed-via-${envVarRef}`;

        const created = await createDbProvider({
          name,
          providerType,
          connectionMode,
          hostMasked,
          envVarRef,
          configMeta: typeof req.body?.configMeta === 'object' && req.body.configMeta ? req.body.configMeta : {},
        });

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'DB_PROFILE_CREATED',
          targetType: 'database',
          targetId: String(created.id),
          detail: `${created.name} (${created.providerType})`,
        });

        res.status(201).json({ provider: created });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal menambah profil database.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/admin/databases/:id/test',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const id = Number(req.params.id);
        const providers = await listDbProviders();
        const target = providers.find((p) => p.id === id);
        if (!target) {
          return res.status(404).json({ error: 'Profil database tidak ditemukan.' });
        }

        const start = Date.now();
        let status = 'configured';

        if (target.providerType === 'cloudsql_postgres') {
          resetPgAvailabilityCache();
          try {
            await db.execute(sql`SELECT 1`);
            status = 'healthy';
          } catch {
            status = 'proxy_unreachable_using_vault';
          }
        } else if (target.providerType === 'firebase_firestore') {
          status = 'ready_client_sdk';
        } else if (target.providerType === 'cloudflare_d1') {
          status = 'edge_d1_binding_target';
        } else if (target.providerType === 'sqlite_local') {
          status = isUsingLocalFallback() ? 'healthy_active_vault' : 'ready_local_vault';
        } else if (target.providerType === 'prisma_accelerate') {
          status = process.env.PRISMA_ACCELERATE_URL ? 'healthy' : 'awaiting_env_secret';
        } else if (target.providerType === 'external_postgres') {
          status =
            process.env.DATABASE_URL || process.env.EXTERNAL_PG_HOST
              ? 'ready_env_bound'
              : 'awaiting_env_secret';
        }

        const latency = Math.max(1, Date.now() - start);
        const updated = await updateDbProviderHealth(id, status, latency);

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'DB_PROFILE_TESTED',
          targetType: 'database',
          targetId: String(id),
          detail: `${target.name}: ${status} (${latency}ms)`,
        });

        res.json({ provider: updated, poolTotalCount: pool.totalCount });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Uji koneksi gagal.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/admin/databases/:id/activate',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const id = Number(req.params.id);
        const providers = await activateDbProvider(id);
        const active = providers.find((p) => p.id === id);

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'DB_PROFILE_ACTIVATED',
          targetType: 'database',
          targetId: String(id),
          detail: active?.name || '',
        });

        res.json({ providers });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengaktifkan profil database.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.delete(
    '/api/admin/databases/:id',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const deleted = await deleteDbProvider(Number(req.params.id));
        if (!deleted) {
          return res
            .status(400)
            .json({ error: 'Profil aktif tidak dapat dihapus atau tidak ditemukan.' });
        }
        res.json({ deleted: true });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal menghapus profil database.';
        res.status(500).json({ error: msg });
      }
    },
  );

  // --- GEMINI GOOGLE SEARCH GROUNDING (FOR BLOG / EDU RESEARCH) ---
  app.post(
    '/api/ai/search-grounding',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const caps = await getSystemCapabilities();
        if (!caps.aiMasterEnabled) {
          return res.status(403).json({ error: 'Fitur AI & Riset dinonaktifkan oleh Admin Server.' });
        }
        const query = String(req.body?.query || '').trim();
        if (!query || query.length < 3) {
          return res.status(400).json({ error: 'Masukkan topik riset minimal 3 karakter.' });
        }
        const result = await researchTopicWithSearchGrounding({
          query,
          lang: req.body?.lang === 'en' ? 'en' : 'id',
        });
        res.json(result);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Riset Search Grounding gagal.';
        res.status(500).json({ error: msg });
      }
    },
  );

  // --- CDN PUSH & EDGE-CACHED FETCH (GOOGLE DRIVE AUTO-PUBLIC / S3 / GCS / LOCAL) ---
  app.get(
    '/api/cdn/assets',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const assets = await listCdnAssets(req.dbUser!.uid, req.dbUser!.role === 'admin');
        const stats = await getCdnCacheStats();
        res.json({ assets, cacheStats: stats });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memuat aset CDN.';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/cdn/upload',
    requireAuth,
    requireRole('developer', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const fileName = String(req.body?.fileName || `media_${Date.now()}.png`).replace(
          /[^a-zA-Z0-9._-]/g,
          '_',
        );
        const mimeType = String(req.body?.mimeType || 'image/png');
        const base64Clean = String(req.body?.base64 || '').replace(/^data:[^;]+;base64,/, '');
        if (!base64Clean) {
          return res.status(400).json({ error: 'Data media kosong.' });
        }
        const buffer = Buffer.from(base64Clean, 'base64');
        if (buffer.length > 15 * 1024 * 1024) {
          return res.status(400).json({ error: 'Ukuran media maksimum adalah 15 MB.' });
        }

        const targetId = req.body?.targetId ? Number(req.body.targetId) : null;
        let provider: BackupProviderType = 'local';
        let remoteKey = '';
        let driveFileId = '';
        let publicUrl = '';
        const assetKey = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}-${fileName}`;

        if (targetId) {
          const found = await getBackupTargetWithSecret(targetId);
          if (found) {
            const { target, credentials } = found;
            const isAdmin = req.dbUser!.role === 'admin';
            if (target.scope === 'developer_custom' && !isAdmin && target.ownerUid !== req.dbUser!.uid) {
              return res.status(403).json({ error: 'Tidak memiliki izin ke target CDN ini.' });
            }
            provider = target.provider;

            if (provider === 'google_drive') {
              const bindingOwner = target.scope === 'global' ? '__global__' : target.ownerUid;
              const binding = await getGoogleDriveBinding(bindingOwner, target.scope);
              if (!binding || !binding.accessToken) {
                throw new Error('Akun Google Drive belum terhubung pada ruang lingkup ini.');
              }
              const uploaded = await uploadMediaToGoogleDrive({
                accessToken: binding.accessToken,
                fileName: `${assetKey}`,
                mimeType,
                buffer,
                makePublic: true,
              });
              driveFileId = uploaded.fileId;
              remoteKey = uploaded.fileId;
              publicUrl = uploaded.publicViewUrl;
              await writeCdnCacheItem(`drive:${driveFileId}`, buffer, mimeType);
            } else if (provider === 'r2' || provider === 's3' || provider === 's3_compatible') {
              if (!credentials?.accessKeyId || !credentials?.secretAccessKey) {
                throw new Error('Kredensial S3/R2 belum lengkap.');
              }
              const cfg = target.configPublic as S3PublicConfig;
              const prefix = (cfg.prefix || 'inkframe-cdn').replace(/^\/+|\/+$/g, '');
              remoteKey = `${prefix}/${assetKey}`;
              await uploadBufferToS3(cfg, credentials as unknown as S3Creds, remoteKey, buffer, mimeType);
              await writeCdnCacheItem(`media:${assetKey}`, buffer, mimeType);
            } else if (provider === 'gcs') {
              if (!credentials?.serviceAccountJson) {
                throw new Error('Service Account JSON GCS belum lengkap.');
              }
              const cfg = target.configPublic as GcsPublicConfig;
              const prefix = (cfg.prefix || 'inkframe-cdn').replace(/^\/+|\/+$/g, '');
              remoteKey = `${prefix}/${assetKey}`;
              await uploadBufferToGcs(cfg, credentials as unknown as GcsCreds, remoteKey, buffer, mimeType);
              await writeCdnCacheItem(`media:${assetKey}`, buffer, mimeType);
            } else {
              remoteKey = writeLocalVaultFile('cdn_media', assetKey, buffer);
              await writeCdnCacheItem(`media:${assetKey}`, buffer, mimeType);
            }
          }
        }

        if (!remoteKey) {
          provider = 'local';
          remoteKey = writeLocalVaultFile('cdn_media', assetKey, buffer);
          await writeCdnCacheItem(`media:${assetKey}`, buffer, mimeType);
        }

        const proxyUrl = driveFileId
          ? `/api/cdn/drive/${encodeURIComponent(driveFileId)}`
          : `/api/cdn/media/${encodeURIComponent(assetKey)}`;
        if (!publicUrl) publicUrl = proxyUrl;

        const asset = await recordCdnAsset({
          assetKey,
          ownerUid: req.dbUser!.uid,
          provider,
          fileName,
          mimeType,
          sizeBytes: buffer.length,
          remoteKey,
          driveFileId,
          publicUrl,
          proxyUrl,
        });

        await recordAuditLog({
          actorUid: req.dbUser!.uid,
          actorEmail: req.dbUser!.email,
          action: 'CDN_MEDIA_UPLOADED',
          targetType: 'cdn_asset',
          targetId: asset.assetKey,
          detail: `${provider} -> ${fileName} (public=${Boolean(driveFileId)})`,
        });

        res.status(201).json({ asset });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengunggah media ke CDN.';
        res.status(400).json({ error: msg });
      }
    },
  );

  app.get('/api/cdn/drive/:fileId', async (req, res) => {
    try {
      const fileId = String(req.params.fileId || '').trim();
      if (!fileId || !/^[a-zA-Z0-9_-]{8,128}$/.test(fileId)) {
        return res.status(400).json({ error: 'ID berkas Google Drive tidak valid.' });
      }

      const { item, cacheStatus } = await getOrFetchCdnAsset(`drive:${fileId}`, async () => {
        const globalDrive = await getGoogleDriveBinding('__global__', 'global');
        return downloadPublicGoogleDriveFile(fileId, globalDrive?.accessToken);
      });

      if (req.headers['if-none-match'] === item.etag) {
        return res.status(304).end();
      }
      applyCdnEdgeHeaders(res, item, cacheStatus);
      return res.send(item.buffer);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Media Drive tidak dapat diambil.';
      return res.status(502).json({ error: msg });
    }
  });

  app.get('/api/cdn/media/:assetKey', async (req, res) => {
    try {
      const assetKey = String(req.params.assetKey || '').trim();
      if (!assetKey) return res.status(400).json({ error: 'Asset key kosong.' });
      const meta = await getCdnAssetByKey(assetKey);

      const { item, cacheStatus } = await getOrFetchCdnAsset(`media:${assetKey}`, async () => {
        if (!meta) {
          const fallbackBuf = readLocalVaultFile(`cdn_media/${assetKey}`);
          if (!fallbackBuf) throw new Error('Aset media tidak ditemukan.');
          return { buffer: fallbackBuf, mimeType: 'application/octet-stream' };
        }
        if (meta.provider === 'google_drive' && meta.driveFileId) {
          return downloadPublicGoogleDriveFile(meta.driveFileId);
        }
        if (meta.provider === 'local') {
          const buf = readLocalVaultFile(meta.remoteKey);
          if (!buf) throw new Error('Berkas media lokal tidak ditemukan.');
          return { buffer: buf, mimeType: meta.mimeType };
        }
        throw new Error('Media CDN upstream belum di-cache.');
      });

      if (req.headers['if-none-match'] === item.etag) {
        return res.status(304).end();
      }
      applyCdnEdgeHeaders(res, item, cacheStatus);
      return res.send(item.buffer);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Aset CDN tidak ditemukan.';
      return res.status(404).json({ error: msg });
    }
  });

  // --- READER PROFILE, BOOKMARKS, GAMIFICATION & LEADERBOARD ---
  app.get('/api/reader/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dashboard = await getReaderDashboard(req.dbUser!.uid, req.dbUser!.displayName);
      res.json(dashboard);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat dasbor pembaca.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/reader/bookmarks/:comicId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await toggleBookmark(req.dbUser!.uid, Number(req.params.comicId));
      res.json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal menyimpan bookmark.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/reader/progress', requireAuth, async (req: AuthRequest, res) => {
    try {
      const stats = await recordReadProgress({
        userUid: req.dbUser!.uid,
        displayName: req.dbUser!.displayName,
        comicId: Number(req.body?.comicId || 1),
        pageNumber: Number(req.body?.pageNumber || 1),
        isEnding: Boolean(req.body?.isEnding),
      });
      res.json({ stats });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal mencatat progres baca.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/reader/edu-solve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const comicId = Number(req.body?.comicId || 0);
      const pageNumber = Number(req.body?.pageNumber || 1);
      const blockId = String(req.body?.blockId || '').trim();
      const xpAwarded = Number(req.body?.xpAwarded || 25);
      if (!comicId || !blockId) {
        return res.status(400).json({ error: 'ID buku dan blok edukasi wajib disertakan.' });
      }
      const result = await recordEduSolve({
        userUid: req.dbUser!.uid,
        displayName: req.dbUser!.displayName,
        comicId,
        pageNumber,
        blockId,
        xpAwarded,
      });
      res.json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal menyimpan poin latihan.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/leaderboard', async (_req, res) => {
    try {
      await ensureSeeded();
      const leaderboard = await getLeaderboard(30);
      res.json({ leaderboard });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat papan peringkat.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/reader/request-developer', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.dbUser!.role === 'developer' || req.dbUser!.role === 'admin') {
        return res.status(400).json({ error: 'Akun Anda sudah memiliki akses kreator/admin.' });
      }
      const reason = String(req.body?.reason || '').trim();
      const portfolioNote = String(req.body?.portfolioNote || '').trim();
      if (reason.length < 10) {
        return res.status(400).json({ error: 'Jelaskan alasan permohonan minimal 10 karakter.' });
      }
      const requestItem = await submitDeveloperRequest({
        userUid: req.dbUser!.uid,
        userEmail: req.dbUser!.email,
        userName: req.dbUser!.displayName,
        reason: reason.slice(0, 800),
        portfolioNote: portfolioNote.slice(0, 600),
      });
      await recordAuditLog({
        actorUid: req.dbUser!.uid,
        actorEmail: req.dbUser!.email,
        action: 'DEVELOPER_ACCESS_REQUESTED',
        targetType: 'developer_request',
        targetId: String(requestItem.id),
        detail: req.dbUser!.displayName,
      });
      res.status(201).json({ request: requestItem });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal mengirim permohonan Developer.';
      res.status(500).json({ error: msg });
    }
  });

  // --- BOOK RATINGS & PUBLIC REPLIES ---
  app.get('/api/comics/:id/ratings', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const comicId = Number(req.params.id);
      const isAdmin = req.dbUser?.role === 'admin';
      const ratings = await listBookRatings(comicId, isAdmin);
      res.json({ ratings });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat ulasan buku.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/comics/:id/ratings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const caps = await getSystemCapabilities();
      if (caps.commentPolicy === 'disabled') {
        return res.status(403).json({ error: 'Fitur rating & ulasan sementara dinonaktifkan Admin.' });
      }
      if (
        caps.commentPolicy === 'admin_dev_only' &&
        req.dbUser!.role !== 'admin' &&
        req.dbUser!.role !== 'developer'
      ) {
        return res.status(403).json({ error: 'Saat ini hanya Admin & Developer yang diizinkan mengulas.' });
      }

      const comicId = Number(req.params.id);
      const rating = Number(req.body?.rating || 5);
      const reviewText = stripHtmlToPlainText(String(req.body?.reviewText || '')).trim();
      if (reviewText.length < 3) {
        return res.status(400).json({ error: 'Tuliskan ulasan minimal 3 karakter.' });
      }

      const status =
        caps.commentPolicy === 'moderation_first' && req.dbUser!.role !== 'admin'
          ? 'pending_moderation'
          : 'approved';

      const saved = await upsertBookRating({
        comicId,
        userUid: req.dbUser!.uid,
        userName: req.dbUser!.displayName,
        userRole: req.dbUser!.role,
        rating,
        reviewText: reviewText.slice(0, 1200),
        status,
      });
      res.status(201).json({ rating: saved });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal mengirim rating & ulasan.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/ratings/:ratingId/replies', requireAuth, async (req: AuthRequest, res) => {
    try {
      const caps = await getSystemCapabilities();
      if (caps.commentPolicy === 'disabled') {
        return res.status(403).json({ error: 'Balasan ulasan dinonaktifkan oleh Admin.' });
      }
      if (
        caps.commentPolicy === 'admin_dev_only' &&
        req.dbUser!.role !== 'admin' &&
        req.dbUser!.role !== 'developer'
      ) {
        return res.status(403).json({ error: 'Saat ini hanya Admin & Developer yang dapat membalas ulasan.' });
      }

      const ratingId = Number(req.params.ratingId);
      const comicId = Number(req.body?.comicId || 0);
      const body = stripHtmlToPlainText(String(req.body?.body || '')).trim();
      if (!comicId || body.length < 2) {
        return res.status(400).json({ error: 'Isi balasan minimal 2 karakter.' });
      }
      const status =
        caps.commentPolicy === 'moderation_first' && req.dbUser!.role !== 'admin'
          ? 'pending_moderation'
          : 'approved';

      const reply = await createRatingReply({
        ratingId,
        comicId,
        parentReplyId: req.body?.parentReplyId ? Number(req.body.parentReplyId) : null,
        authorUid: req.dbUser!.uid,
        authorName: req.dbUser!.displayName,
        authorRole: req.dbUser!.role,
        body: body.slice(0, 800),
        status,
      });
      res.status(201).json({ reply });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal mengirim balasan ulasan.';
      res.status(500).json({ error: msg });
    }
  });

  // --- BLOG & NEWS + COMMENTS ---
  app.get('/api/blog', optionalAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const isAdmin = req.dbUser?.role === 'admin';
      const posts = await listBlogPosts(isAdmin);
      res.json({ posts });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat artikel blog.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/blog/:slugOrId', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const post = await getBlogPostDetail(String(req.params.slugOrId), true);
      if (!post) {
        return res.status(404).json({ error: 'Artikel tidak ditemukan.' });
      }
      const isPrivileged =
        req.dbUser?.role === 'admin' || req.dbUser?.uid === post.authorUid;
      if (post.status !== 'published' && !isPrivileged) {
        return res.status(403).json({ error: 'Artikel ini sedang menunggu peninjauan.' });
      }
      if (!isPrivileged && post.comments) {
        post.comments = post.comments.filter((c) => c.status === 'approved');
      }
      res.json({ post });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat artikel.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/blog', requireAuth, async (req: AuthRequest, res) => {
    try {
      const caps = await getSystemCapabilities();
      const role = req.dbUser!.role;
      const isAdmin = role === 'admin';

      if (!isAdmin) {
        if (caps.blogCreatePolicy === 'admin_only') {
          return res.status(403).json({ error: 'Kebijakan Admin: hanya Admin yang boleh membuat artikel Blog/Berita.' });
        }
        if (caps.blogCreatePolicy === 'admin_dev' && role !== 'developer') {
          return res.status(403).json({ error: 'Hanya Admin atau Developer yang boleh menerbitkan artikel Blog/Berita.' });
        }
      }

      const title = String(req.body?.title || '').trim();
      const contentHtml = sanitizeSafeHtml(String(req.body?.contentHtml || ''));
      if (!title || stripHtmlToPlainText(contentHtml).length < 15) {
        return res.status(400).json({ error: 'Judul dan isi artikel minimal 15 karakter.' });
      }

      const excerptRaw = stripHtmlToPlainText(contentHtml).slice(0, 220);
      const slugBase = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 50);
      const slug = `${slugBase || 'artikel'}-${Date.now().toString(36)}`;

      const status: BlogPostEntry['status'] =
        isAdmin
          ? 'published'
          : caps.blogCreatePolicy === 'moderation_first' || role === 'user'
            ? 'pending_review'
            : 'published';

      const created = await createBlogPost({
        slug,
        title: title.slice(0, 160),
        category: String(req.body?.category || 'Berita').slice(0, 48),
        coverImageUrl: String(
          req.body?.coverImageUrl || '/src/assets/images/panel_secret_archive_1795317507268.jpg',
        ),
        excerpt: String(req.body?.excerpt || excerptRaw).slice(0, 260),
        contentHtml,
        authorUid: req.dbUser!.uid,
        authorName: req.dbUser!.displayName,
        authorRole: role,
        status,
      });

      await recordAuditLog({
        actorUid: req.dbUser!.uid,
        actorEmail: req.dbUser!.email,
        action: 'BLOG_POST_CREATED',
        targetType: 'blog_post',
        targetId: String(created.id),
        detail: `${created.title} (${status})`,
      });

      res.status(201).json({ post: created });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal membuat artikel blog.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/blog/:id/comments', requireAuth, async (req: AuthRequest, res) => {
    try {
      const caps = await getSystemCapabilities();
      if (caps.commentPolicy === 'disabled') {
        return res.status(403).json({ error: 'Komentar dinonaktifkan oleh Admin.' });
      }
      if (
        caps.commentPolicy === 'admin_dev_only' &&
        req.dbUser!.role !== 'admin' &&
        req.dbUser!.role !== 'developer'
      ) {
        return res.status(403).json({ error: 'Saat ini hanya Admin & Developer yang dapat berkomentar.' });
      }

      const postId = Number(req.params.id);
      const body = stripHtmlToPlainText(String(req.body?.body || '')).trim();
      if (!postId || body.length < 2) {
        return res.status(400).json({ error: 'Isi komentar minimal 2 karakter.' });
      }

      const status =
        caps.commentPolicy === 'moderation_first' && req.dbUser!.role !== 'admin'
          ? 'pending_moderation'
          : 'approved';

      const comment = await createBlogComment({
        postId,
        parentCommentId: req.body?.parentCommentId ? Number(req.body.parentCommentId) : null,
        authorUid: req.dbUser!.uid,
        authorName: req.dbUser!.displayName,
        authorRole: req.dbUser!.role,
        body: body.slice(0, 1000),
        status,
      });
      res.status(201).json({ comment });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal mengirim komentar.';
      res.status(500).json({ error: msg });
    }
  });

  return app;
}
