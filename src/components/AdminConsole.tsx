import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  FileUp,
  Plus,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { t } from '../lib/i18n';
import { BackupManagerPanel } from './BackupManagerPanel';
import type {
  AppLang,
  AuditLogEntry,
  BlogCommentEntry,
  BlogPostEntry,
  BlogCreatePolicy,
  BookPublishPolicy,
  BookRatingEntry,
  ComicBookData,
  CommentPolicy,
  DbDriverMode,
  DbProviderProfile,
  DbUserProfile,
  DeveloperAccessRequest,
  RatingReplyEntry,
  RuntimeConfigSnapshot,
  RuntimeMode,
  StorageDriverMode,
  UserRole,
} from '../types/comic';

interface AdminConsoleProps {
  lang: AppLang;
  comics: ComicBookData[];
  onRefreshComics: () => Promise<void>;
}

type AdminTab = 'overview' | 'users' | 'comics' | 'databases' | 'hosting' | 'ai_policy' | 'backups';
type HostingPlatform =
  | 'cloudflare_d1'
  | 'cloudflare'
  | 'docker_compose'
  | 'vps_node'
  | 'cloudrun'
  | 'vercel'
  | 'netlify'
  | 'heroku';

const HOSTING_GUIDES: Record<
  HostingPlatform,
  { title: string; badge: string; runtime: string; buildCmd: string; startCmd: string; configFile: string; snippet: string }
> = {
  cloudflare_d1: {
    title: '100% Cloudflare (Workers + D1 + R2 + KV)',
    badge: '100% CF Edge',
    runtime: 'Cloudflare Workers + D1 SQLite + R2 Object Storage + Workers KV + Edge Cache API',
    buildCmd: 'npm run build && npx wrangler deploy',
    startCmd: 'workers/index.ts (env.DB + env.MEDIA_BUCKET + env.INKFRAME_KV)',
    configFile: 'wrangler.toml + drizzle/d1-schema.sql',
    snippet: `# 1. Buat D1 Database, R2 Bucket & KV Namespace
npx wrangler d1 create inkframe-db
npx wrangler r2 bucket create inkframe-media
npx wrangler kv namespace create INKFRAME_KV

# 2. Terapkan Skema Tabel ke D1 & isi database_id (D1) + id (KV) di wrangler.toml
npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql

# 3. Setel secret & deploy 100% di Cloudflare
npx wrangler secret put GEMINI_API_KEY
npm run build && npx wrangler deploy`,
  },
  cloudflare: {
    title: 'Cloudflare Workers (Hybrid Proxy ke Origin)',
    badge: 'CF Hybrid Proxy',
    runtime: 'Cloudflare Workers Proxy -> PostgreSQL Backend Penuh + CF Cache API',
    buildCmd: 'npm run build && npx wrangler deploy',
    startCmd: 'workers/index.ts (RUNTIME_MODE=proxy)',
    configFile: 'wrangler.toml',
    snippet: `npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put ORIGIN_API_BASE
# Setel RUNTIME_MODE="proxy" di wrangler.toml [vars]
npm run build && npx wrangler deploy`,
  },
  docker_compose: {
    title: 'Docker Compose Self-Host (App + Postgres + MinIO)',
    badge: 'Docker Self-Host',
    runtime: 'Container Node.js 20 + PostgreSQL 16 Alpine + Opsional MinIO S3 Vault',
    buildCmd: 'docker compose build',
    startCmd: 'docker compose up -d',
    configFile: 'docker-compose.yml',
    snippet: `# 1. Salin .env & konfigurasi deklaratif (opsional)
cp .env.example .env
cp inkframe.config.example.json inkframe.config.json

# 2. Jalankan App + PostgreSQL (+ tambah --profile s3 untuk MinIO lokal)
docker compose up -d
# Atau dengan MinIO S3-Compatible:
docker compose --profile s3 up -d`,
  },
  vps_node: {
    title: 'Linux VPS Self-Host (Node.js + systemd + Caddy)',
    badge: 'VPS Self-Host',
    runtime: 'Ubuntu/Debian LTS · Node.js 20 · PostgreSQL/Vault · Reverse Proxy TLS',
    buildCmd: 'npm ci && npm run build',
    startCmd: 'NODE_ENV=production DISABLE_HMR=true npm start',
    configFile: 'inkframe.config.json + .env',
    snippet: `# 1. Build aplikasi & sinkronkan PostgreSQL (jika pakai Postgres)
npm ci && npm run build
npx drizzle-kit push --config=src/db/drizzle.config.ts

# 2. Jalankan di produksi (port 3000 di balik Caddy/Nginx TLS)
NODE_ENV=production DISABLE_HMR=true PORT=3000 npm start`,
  },
  cloudrun: {
    title: 'Google Cloud Run (Serverless Container)',
    badge: 'Cloud Run',
    runtime: 'Docker Node.js 20 Alpine · Port 8080 · Cloud SQL Auth Proxy',
    buildCmd: 'docker build -t gcr.io/$PROJECT_ID/inkframe-flipbook .',
    startCmd: 'npx tsx server.ts',
    configFile: 'Dockerfile',
    snippet: `gcloud run deploy inkframe-flipbook \\
  --source . \\
  --region asia-southeast1 \\
  --allow-unauthenticated \\
  --set-env-vars NODE_ENV=production,DISABLE_HMR=true`,
  },
  vercel: {
    title: 'Vercel Serverless Functions',
    badge: 'Vercel',
    runtime: 'Node.js Serverless Adapter + Static Vite Bundle (dist/)',
    buildCmd: 'npm run build',
    startCmd: 'api/index.ts (Serverless Function)',
    configFile: 'vercel.json',
    snippet: `vercel deploy --prod
# Env vars: GEMINI_API_KEY, DATABASE_URL (atau EXTERNAL_PG_HOST)`,
  },
  netlify: {
    title: 'Netlify Functions & Edge CDN',
    badge: 'Netlify',
    runtime: 'Netlify Functions v2 + Static Vite SPA',
    buildCmd: 'npm run build',
    startCmd: 'netlify/functions/api.ts',
    configFile: 'netlify.toml',
    snippet: `netlify deploy --prod
# Redirects /api/* -> /.netlify/functions/api/:splat`,
  },
  heroku: {
    title: 'Heroku Container / Node Dyno',
    badge: 'Heroku',
    runtime: 'Heroku-22 Node.js + Managed Heroku Postgres (DATABASE_URL)',
    buildCmd: 'npm run build',
    startCmd: 'web: npx tsx server.ts',
    configFile: 'Procfile',
    snippet: `heroku create inkframe-flipbook
heroku config:set GEMINI_API_KEY=*** NODE_ENV=production DISABLE_HMR=true
git push heroku main`,
  },
};

export function AdminConsole({ lang, comics, onRefreshComics }: AdminConsoleProps) {
  const { profile, authFetch, loginWithGoogle, capabilities, refreshCapabilities } = useAuth();
  const copy = t(lang);

  const [tab, setTab] = useState<AdminTab>('databases');
  const [stats, setStats] = useState({ totalUsers: 0, totalComics: 0, totalPages: 0, totalForks: 0 });
  const [usersList, setUsersList] = useState<DbUserProfile[]>([]);
  const [providers, setProviders] = useState<DbProviderProfile[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [devRequests, setDevRequests] = useState<DeveloperAccessRequest[]>([]);
  const [modQueue, setModQueue] = useState<{
    pendingComics: ComicBookData[];
    pendingPosts: BlogPostEntry[];
    pendingRatings: BookRatingEntry[];
    pendingReplies: RatingReplyEntry[];
    pendingBlogComments: BlogCommentEntry[];
  }>({
    pendingComics: [],
    pendingPosts: [],
    pendingRatings: [],
    pendingReplies: [],
    pendingBlogComments: [],
  });
  const [cdnStats, setCdnStats] = useState<{
    memItems: number;
    memBytes: number;
    diskFiles: number;
    diskBytes: number;
    hitCount: number;
    missCount: number;
    staleShieldCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add DB Form
  const [dbName, setDbName] = useState('');
  const [dbType, setDbType] = useState<DbProviderProfile['providerType']>('external_postgres');
  const [dbMode, setDbMode] = useState('pg_tls_pool');
  const [dbHost, setDbHost] = useState('');
  const [dbEnvRef, setDbEnvRef] = useState('EXTERNAL_PG_HOST');

  // Hosting & modular runtime adapter selector
  const [hostingPlatform, setHostingPlatform] = useState<HostingPlatform>('cloudflare_d1');
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfigSnapshot | null>(null);
  const [cfgRuntimeMode, setCfgRuntimeMode] = useState<RuntimeMode>('auto');
  const [cfgDbDriver, setCfgDbDriver] = useState<DbDriverMode>('auto');
  const [cfgStorageDriver, setCfgStorageDriver] = useState<StorageDriverMode>('auto');
  const [savingRuntimeConfig, setSavingRuntimeConfig] = useState(false);
  const ifbkImportRef = useRef<HTMLInputElement | null>(null);

  const fetchOverview = useCallback(async () => {
    if (profile?.role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/admin/overview');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat konsol admin.');
      setStats(data.stats);
      setUsersList(data.users);
      setProviders(data.providers);
      setLogs(data.logs);
      setDevRequests(data.developerRequests || []);
      if (data.moderationQueue) setModQueue(data.moderationQueue);
      if (data.cdnStats) setCdnStats(data.cdnStats);
      if (data.runtimeConfig) {
        setRuntimeConfig(data.runtimeConfig as RuntimeConfigSnapshot);
        setCfgRuntimeMode(data.runtimeConfig.runtimeMode || 'auto');
        setCfgDbDriver(data.runtimeConfig.dbDriver || 'auto');
        setCfgStorageDriver(data.runtimeConfig.storageDriver || 'auto');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data admin.');
    } finally {
      setLoading(false);
    }
  }, [authFetch, profile?.role]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  if (!profile) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center space-y-4">
        <Shield className="w-10 h-10 text-[#D9482B] mx-auto" />
        <h1 className="font-display text-2xl font-semibold">{copy.adminTitle}</h1>
        <p className="text-sm text-[#575B63]">
          {lang === 'en'
            ? 'Sign in with your Admin Google account to access server, RBAC, and multi-database controls.'
            : 'Masuk dengan akun Google Admin untuk mengelola server, hak akses peran, dan konfigurasi multi-database.'}
        </p>
        <button
          type="button"
          onClick={() => void loginWithGoogle()}
          className="px-5 py-2.5 text-sm font-medium bg-[#141619] text-white rounded-lg hover:bg-[#2A2D33]"
        >
          {copy.signInGoogle}
        </button>
      </div>
    );
  }

  if (profile.role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center space-y-3">
        <Shield className="w-10 h-10 text-[#B91C1C] mx-auto" />
        <h1 className="font-display text-2xl font-semibold">
          {lang === 'en' ? 'Admin Access Restricted' : 'Akses Khusus Admin Server'}
        </h1>
        <p className="text-sm text-[#575B63]">
          {lang === 'en'
            ? `Signed in as ${profile.email} (${profile.role}). Only Admin accounts can modify server & database configs.`
            : `Masuk sebagai ${profile.email} (${profile.role}). Hanya akun Admin yang dapat mengelola server dan database.`}
        </p>
      </div>
    );
  }

  const handleRoleChange = async (uid: string, role: UserRole) => {
    setNotice(null);
    const res = await authFetch(`/api/admin/users/${uid}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    if (res.ok) {
      setNotice(`Peran pengguna diperbarui menjadi ${role}.`);
      await fetchOverview();
    }
  };

  const handleComicStatus = async (comicId: number, status: ComicBookData['status']) => {
    const res = await authFetch(`/api/admin/comics/${comicId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setNotice(`Status komik diperbarui ke ${status}.`);
      await onRefreshComics();
      await fetchOverview();
    }
  };

  const handleAddDb = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await authFetch('/api/admin/databases', {
      method: 'POST',
      body: JSON.stringify({
        name: dbName,
        providerType: dbType,
        connectionMode: dbMode,
        hostDisplay: dbHost,
        envVarRef: dbEnvRef,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Gagal menambah profil database.');
      return;
    }
    setDbName('');
    setDbHost('');
    setNotice(`Profil database "${data.provider.name}" berhasil ditambahkan.`);
    await fetchOverview();
  };

  const handleTestDb = async (id: number) => {
    setNotice(null);
    const res = await authFetch(`/api/admin/databases/${id}/test`, { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setNotice(
        `Hasil uji koneksi "${data.provider.name}": ${data.provider.lastHealthStatus} (${data.provider.lastLatencyMs}ms)`,
      );
      await fetchOverview();
    } else {
      setError(data.error || 'Uji koneksi gagal.');
    }
  };

  const handleActivateDb = async (id: number) => {
    const res = await authFetch(`/api/admin/databases/${id}/activate`, { method: 'POST' });
    if (res.ok) {
      setNotice('Profil database aktif diperbarui.');
      await fetchOverview();
    }
  };

  const handleSaveRuntimeConfig = async () => {
    setError(null);
    setNotice(null);
    setSavingRuntimeConfig(true);
    try {
      const res = await authFetch('/api/admin/runtime-config', {
        method: 'PATCH',
        body: JSON.stringify({
          runtimeMode: cfgRuntimeMode,
          dbDriver: cfgDbDriver,
          storageDriver: cfgStorageDriver,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan override adapter runtime.');
      if (data.runtimeConfig) {
        setRuntimeConfig(data.runtimeConfig as RuntimeConfigSnapshot);
      }
      setNotice('Override adapter runtime/DB/storage berhasil diterapkan. Env vars tetap memiliki prioritas tertinggi.');
      await fetchOverview();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui konfigurasi runtime.');
    } finally {
      setSavingRuntimeConfig(false);
    }
  };

  const handleToggleCapability = async (patch: {
    aiMasterEnabled?: boolean;
    aiDocSummaryEnabled?: boolean;
    bookPublishPolicy?: BookPublishPolicy;
    blogCreatePolicy?: BlogCreatePolicy;
    commentPolicy?: CommentPolicy;
  }) => {
    setError(null);
    setNotice(null);
    const res = await authFetch('/api/admin/system/capabilities', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Gagal memperbarui kebijakan sistem.');
      return;
    }
    await refreshCapabilities();
    await fetchOverview();
    setNotice(
      lang === 'en'
        ? 'Platform governance & AI policies updated immediately.'
        : 'Kebijakan tata kelola & AI sistem berhasil diperbarui secara real-time.',
    );
  };

  const handleReviewDevRequest = async (id: number, decision: 'approved' | 'rejected') => {
    setError(null);
    setNotice(null);
    const res = await authFetch(`/api/admin/developer-requests/${id}`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Gagal memproses permohonan.');
      return;
    }
    setNotice(
      decision === 'approved'
        ? 'Permohonan disetujui! Peran pengguna otomatis ditingkatkan ke Developer.'
        : 'Permohonan Developer ditolak.',
    );
    await fetchOverview();
  };

  const handleModerateBlog = async (id: number, status: BlogPostEntry['status']) => {
    const res = await authFetch(`/api/admin/blog/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setNotice(`Artikel Blog #${id} diperbarui -> ${status}`);
      await fetchOverview();
    }
  };

  const handleModerateComment = async (
    kind: 'rating' | 'rating_reply' | 'blog_comment',
    id: number,
    status: 'approved' | 'hidden',
  ) => {
    const res = await authFetch('/api/admin/moderation/comments', {
      method: 'POST',
      body: JSON.stringify({ kind, id, status }),
    });
    if (res.ok) {
      setNotice(`Item ${kind} #${id} -> ${status}`);
      await fetchOverview();
    }
  };

  const handlePurgeCdnCache = async () => {
    const res = await authFetch('/api/admin/cdn/purge', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      const kvMsg =
        typeof data.result?.clearedKvItems === 'number'
          ? `, ${data.result.clearedKvItems} entri KV`
          : '';
      setNotice(
        `CDN Edge Cache dibersihkan (${data.result.clearedMemItems} objek memori${kvMsg}, ${data.result.clearedDiskFiles} berkas disk).`,
      );
      await fetchOverview();
    }
  };

  const handleExportIfbk = async (comicId: number, comicTitle: string) => {
    const res = await authFetch(`/api/comics/${comicId}/export-ifbk`);
    if (!res.ok) {
      setError('Gagal mengekspor arsip .ifbk.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = comicTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || `comic-${comicId}`;
    a.download = `${slug}.ifbk`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportIfbk = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await authFetch('/api/comics/import-ifbk', {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, base64: String(reader.result || ''), status: 'published' }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal mengimpor .ifbk.');
        await onRefreshComics();
        await fetchOverview();
        setNotice(`Berhasil mengimpor ${data.importedCount} komik dari "${file.name}".`);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Gagal mengimpor .ifbk.');
      } finally {
        if (ifbkImportRef.current) ifbkImportRef.current.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteDb = async (id: number) => {
    const res = await authFetch(`/api/admin/databases/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setNotice('Profil database dihapus.');
      await fetchOverview();
    }
  };

  const activeHostGuide = HOSTING_GUIDES[hostingPlatform];

  return (
    <div className="max-w-[1320px] mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#141619]/10">
        <div>
          <p className="text-xs font-mono-tabular text-[#D9482B]">ADMIN SERVER CONTROL</p>
          <h1 className="font-display text-3xl font-semibold mt-1">{copy.adminTitle}</h1>
          <p className="text-sm text-[#575B63] mt-1">{copy.adminSubtitle}</p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F2EFE9] rounded-lg overflow-x-auto max-w-full">
          {(
            [
              ['databases', 'Multi-Database'],
              ['ai_policy', 'Kebijakan & AI'],
              ['backups', 'Backup & CDN Cache'],
              ['hosting', 'Serverless & Container'],
              ['users', 'Pengguna & Pengajuan Dev'],
              ['comics', 'Moderasi & .ifbk'],
              ['overview', 'Audit & Metrik'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === key ? 'bg-[#141619] text-[#FAF8F4]' : 'text-[#575B63] hover:text-[#141619]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: lang === 'en' ? 'Registered Users' : 'Total Pengguna', val: stats.totalUsers },
          { label: lang === 'en' ? 'Comic Games' : 'Game Komik', val: stats.totalComics },
          { label: lang === 'en' ? 'Interactive Pages' : 'Halaman Interaktif', val: stats.totalPages },
          { label: lang === 'en' ? 'Player Story Forks' : 'Cabang Cerita Pemain', val: stats.totalForks },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-[#F2EFE9] border border-[#141619]/10 rounded-xl px-4 py-3.5"
          >
            <div className="text-xs text-[#575B63]">{kpi.label}</div>
            <div className="text-2xl font-mono-tabular font-semibold text-[#141619] mt-1">
              {kpi.val}
            </div>
          </div>
        ))}
      </div>

      {error && (
        <div className="px-4 py-3 bg-[#FEE2E2] border border-[#B91C1C]/25 text-[#7F1D1D] text-sm rounded-xl">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 bg-[#ECFDF5] border border-[#15803D]/25 text-[#14532D] text-sm rounded-xl">
          {notice}
        </div>
      )}

      {loading && <div className="text-xs font-mono-tabular text-[#575B63]">Memuat data server...</div>}

      {/* TAB: MULTI-DATABASE MANAGER & MODULAR RUNTIME ADAPTERS */}
      {tab === 'databases' && (
        <div className="space-y-6">
          {/* Active Runtime & Adapter Switcher */}
          <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#D9482B]">
                  MODULAR RUNTIME · DB · STORAGE RESOLVER
                </p>
                <h2 className="font-display text-lg font-semibold mt-0.5">
                  {lang === 'en'
                    ? 'Active Adapter Diagnostics & Runtime Switcher'
                    : 'Diagnostik Adapter Aktif & Pengalih Runtime'}
                </h2>
                <p className="text-xs text-[#575B63] mt-0.5">
                  Prioritas resolusi: <span className="font-mono-tabular text-[#141619]">Environment Variables → inkframe.config.json → Admin Override</span>
                </p>
              </div>
              {runtimeConfig && (
                <div className="text-xs font-mono-tabular text-[#575B63] flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>Platform: <strong className="text-[#141619]">{runtimeConfig.platform}</strong></span>
                  <span>·</span>
                  <span>Mode: <strong className="text-[#141619]">{runtimeConfig.activeRuntimeMode}</strong></span>
                  <span>·</span>
                  <span>DB: <strong className="text-[#15803D]">{runtimeConfig.activeDbDriver}</strong></span>
                  <span>·</span>
                  <span>Storage: <strong className="text-[#15803D]">{runtimeConfig.activeStorageDriver}</strong></span>
                </div>
              )}
            </div>

            {runtimeConfig && (
              <div className="bg-[#FAF8F4] border border-[#141619]/10 rounded-lg px-3.5 py-2.5 text-[11px] font-mono-tabular text-[#575B63] flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>D1 Binding: {runtimeConfig.d1Bound ? 'TERDETEKSI' : 'Tidak'}</span>
                <span>·</span>
                <span>R2 Binding: {runtimeConfig.r2Bound ? 'TERDETEKSI' : 'Tidak'}</span>
                <span>·</span>
                <span>KV Binding: {runtimeConfig.kvBound ? 'TERDETEKSI' : 'Tidak'}</span>
                <span>·</span>
                <span>Postgres Env: {runtimeConfig.postgresConfigured ? 'TERKONFIGURASI' : 'Tidak'}</span>
                <span>·</span>
                <span>inkframe.config.json: {runtimeConfig.configFileDetected ? 'AKTIF' : 'Tidak ditemukan'}</span>
                {runtimeConfig.hasOriginProxy && (
                  <>
                    <span>·</span>
                    <span>Origin Proxy: {runtimeConfig.originApiBaseMasked}</span>
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs text-[#575B63] mb-1">RUNTIME_MODE</label>
                <select
                  value={cfgRuntimeMode}
                  onChange={(e) => setCfgRuntimeMode(e.target.value as RuntimeMode)}
                  className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                >
                  <option value="auto">auto (Deteksi Cerdas)</option>
                  <option value="standalone">standalone (Mandiri Edge/Local)</option>
                  <option value="proxy">proxy (Teruskan ORIGIN_API_BASE)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">DB_DRIVER</label>
                <select
                  value={cfgDbDriver}
                  onChange={(e) => setCfgDbDriver(e.target.value as DbDriverMode)}
                  className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                >
                  <option value="auto">auto (D1 / Postgres / Vault)</option>
                  <option value="d1">d1 (Cloudflare D1 Edge SQLite)</option>
                  <option value="postgres">postgres (DATABASE_URL / SQL_*)</option>
                  <option value="sqlite">sqlite (Local SQLite / Vault)</option>
                  <option value="local">local (Persistent JSON Vault)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">STORAGE_DRIVER</label>
                <select
                  value={cfgStorageDriver}
                  onChange={(e) => setCfgStorageDriver(e.target.value as StorageDriverMode)}
                  className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                >
                  <option value="auto">auto (R2 / S3 / Local)</option>
                  <option value="r2">r2 (Cloudflare R2 Bucket)</option>
                  <option value="s3">s3 (AWS S3 / MinIO / Compatible)</option>
                  <option value="gcs">gcs (Google Cloud Storage)</option>
                  <option value="gdrive">gdrive (Google Drive Auto-Public)</option>
                  <option value="local">local (Disk Server Lokal)</option>
                </select>
              </div>
              <div>
                <button
                  type="button"
                  disabled={savingRuntimeConfig}
                  onClick={() => void handleSaveRuntimeConfig()}
                  className="w-full py-2 px-4 text-xs font-semibold bg-[#141619] text-[#FAF8F4] rounded-lg hover:bg-[#2A2D33] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingRuntimeConfig ? 'Menyimpan...' : 'Terapkan Override'}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-3">
              <h2 className="font-display text-lg font-semibold">
                {lang === 'en'
                  ? 'Managed Database Providers (D1 · PostgreSQL · SQLite · Firebase)'
                  : 'Profil Koneksi Database Terkelola (D1 · PostgreSQL · SQLite · Firebase)'}
              </h2>
              <div className="space-y-3">
                {providers.map((p) => (
                  <div
                    key={p.id}
                    className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Database className="w-4 h-4 text-[#D9482B] shrink-0" />
                        <span className="font-semibold text-sm truncate">{p.name}</span>
                        {p.isActive && (
                          <span className="text-[11px] font-mono-tabular text-[#15803D] font-semibold">
                            · AKTIF
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono-tabular text-[#575B63] truncate">
                        {p.providerType} · {p.connectionMode} · {p.hostMasked}
                      </div>
                      <div className="text-xs text-[#575B63] flex items-center gap-3">
                        <span>Env: {p.envVarRef}</span>
                        <span>·</span>
                        <span className="font-mono-tabular">
                          Status: {p.lastHealthStatus} ({p.lastLatencyMs}ms)
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTestDb(p.id)}
                        className="px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        <span>Uji</span>
                      </button>
                      {!p.isActive && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleActivateDb(p.id)}
                            className="px-3 py-1.5 text-xs font-medium bg-[#141619] text-white rounded-lg hover:bg-[#2A2D33] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Aktifkan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDb(p.id)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2] rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleAddDb}
              className="lg:col-span-5 bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-3.5"
            >
              <h3 className="font-display text-base font-semibold">
                {lang === 'en' ? 'Register Database Connection Profile' : 'Tambah Profil Database Baru'}
              </h3>
              <p className="text-xs text-[#575B63] leading-relaxed">
                Kredensial rahasia dibaca langsung dari variabel lingkungan server agar tidak pernah terekspos ke browser.
              </p>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Nama Profil</label>
                <input
                  type="text"
                  required
                  value={dbName}
                  onChange={(e) => setDbName(e.target.value)}
                  placeholder="mis. Cloudflare D1 Production"
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Tipe Provider</label>
                <select
                  value={dbType}
                  onChange={(e) => setDbType(e.target.value as DbProviderProfile['providerType'])}
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                >
                  <option value="external_postgres">External PostgreSQL (DATABASE_URL / Supabase / Neon / Docker)</option>
                  <option value="cloudflare_d1">Cloudflare D1 (Serverless Edge SQLite)</option>
                  <option value="sqlite_local">Local SQLite / Persistent Vault (Self-Host)</option>
                  <option value="cloudsql_postgres">Cloud SQL PostgreSQL (Internal)</option>
                  <option value="firebase_firestore">Firebase Cloud Firestore</option>
                  <option value="prisma_accelerate">Prisma DB / Prisma Accelerate</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs text-[#575B63] mb-1">Mode Driver</label>
                  <input
                    type="text"
                    value={dbMode}
                    onChange={(e) => setDbMode(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#575B63] mb-1">Variabel Env Server</label>
                  <input
                    type="text"
                    value={dbEnvRef}
                    onChange={(e) => setDbEnvRef(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Endpoint / Host Display</label>
                <input
                  type="text"
                  value={dbHost}
                  onChange={(e) => setDbHost(e.target.value)}
                  placeholder="db.neon.tech:5432/inkframe atau env.DB"
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 text-xs font-medium bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Simpan Profil Database</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB: SERVERLESS, SELF-HOST & CONTAINER DEPLOYMENT */}
      {tab === 'hosting' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(HOSTING_GUIDES) as HostingPlatform[]).map((plat) => (
              <button
                key={plat}
                type="button"
                onClick={() => setHostingPlatform(plat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  hostingPlatform === plat
                    ? 'bg-[#141619] text-white border-[#141619]'
                    : 'bg-[#F2EFE9] text-[#141619] border-[#141619]/15 hover:bg-[#E7E2D8]'
                }`}
              >
                {HOSTING_GUIDES[plat].badge}
              </button>
            ))}
          </div>

          <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-[#D9482B]" />
                  <h2 className="font-display text-lg font-semibold">{activeHostGuide.title}</h2>
                </div>
                <p className="text-xs text-[#575B63] mt-1">{activeHostGuide.runtime}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(activeHostGuide.snippet);
                  setNotice(`Perintah deployment ${activeHostGuide.configFile} disalin ke clipboard.`);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin CLI</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="bg-[#FAF8F4] border border-[#141619]/10 rounded-lg p-3">
                <div className="text-[#575B63]">Berkas Konfigurasi</div>
                <div className="font-mono-tabular font-semibold mt-1">{activeHostGuide.configFile}</div>
              </div>
              <div className="bg-[#FAF8F4] border border-[#141619]/10 rounded-lg p-3">
                <div className="text-[#575B63]">Build Command</div>
                <div className="font-mono-tabular font-semibold mt-1">{activeHostGuide.buildCmd}</div>
              </div>
              <div className="bg-[#FAF8F4] border border-[#141619]/10 rounded-lg p-3">
                <div className="text-[#575B63]">Entrypoint</div>
                <div className="font-mono-tabular font-semibold mt-1">{activeHostGuide.startCmd}</div>
              </div>
            </div>

            <pre className="bg-[#141619] text-[#FAF8F4] p-4 rounded-xl text-xs font-mono-tabular overflow-x-auto">
              {activeHostGuide.snippet}
            </pre>
          </div>

          {/* Interactive Self-Host Config Generator */}
          <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold">
                  Generator Konfigurasi Portabel (inkframe.config.json &amp; .env)
                </h3>
                <p className="text-xs text-[#575B63] mt-0.5">
                  Salin templat deklaratif sesuai pilihan adapter Anda untuk deployment self-host maupun Cloudflare.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const jsonConfig = JSON.stringify(
                      {
                        runtimeMode: cfgRuntimeMode,
                        dbDriver: cfgDbDriver,
                        storageDriver: cfgStorageDriver,
                        originApiBase: '',
                        ownerAdminEmail: runtimeConfig?.ownerAdminEmail || 'admin@example.com',
                      },
                      null,
                      2,
                    );
                    void navigator.clipboard.writeText(jsonConfig);
                    setNotice('Templat inkframe.config.json disalin ke clipboard.');
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-[#141619] text-[#FAF8F4] rounded-lg hover:bg-[#2A2D33] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin inkframe.config.json</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const envLines = [
                      `RUNTIME_MODE=${cfgRuntimeMode}`,
                      `DB_DRIVER=${cfgDbDriver}`,
                      `STORAGE_DRIVER=${cfgStorageDriver}`,
                      `DATABASE_URL=postgresql://inkframe:secret@localhost:5432/inkframe`,
                      `OWNER_ADMIN_EMAIL=${runtimeConfig?.ownerAdminEmail || 'admin@example.com'}`,
                      `DISABLE_HMR=true`,
                    ].join('\n');
                    void navigator.clipboard.writeText(envLines);
                    setNotice('Templat .env self-host disalin ke clipboard.');
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin .env</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <pre className="bg-[#141619] text-[#FAF8F4] p-3.5 rounded-lg text-xs font-mono-tabular overflow-x-auto">
{JSON.stringify(
  {
    runtimeMode: cfgRuntimeMode,
    dbDriver: cfgDbDriver,
    storageDriver: cfgStorageDriver,
    originApiBase: '',
    ownerAdminEmail: runtimeConfig?.ownerAdminEmail || 'admin@example.com',
  },
  null,
  2,
)}
              </pre>
              <pre className="bg-[#141619] text-[#FAF8F4] p-3.5 rounded-lg text-xs font-mono-tabular overflow-x-auto">
{`RUNTIME_MODE=${cfgRuntimeMode}
DB_DRIVER=${cfgDbDriver}
STORAGE_DRIVER=${cfgStorageDriver}
DATABASE_URL=postgresql://inkframe:secret@localhost:5432/inkframe
OWNER_ADMIN_EMAIL=${runtimeConfig?.ownerAdminEmail || 'admin@example.com'}
DISABLE_HMR=true`}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* TAB: USERS, RBAC & DEVELOPER ACCESS REQUESTS */}
      {tab === 'users' && (
        <div className="space-y-6">
          {/* Developer Access Requests Queue */}
          <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#141619]/10 flex items-center justify-between">
              <span className="font-display font-semibold text-base">
                Permohonan Akses Developer dari Pembaca ({devRequests.filter((r) => r.status === 'pending').length} Menunggu)
              </span>
            </div>
            {devRequests.length === 0 ? (
              <p className="p-4 text-xs text-[#575B63]">Belum ada permohonan akses Developer.</p>
            ) : (
              <div className="divide-y divide-[#141619]/10">
                {devRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAF8F4]/70"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm">{req.userName}</span>
                        <span className="text-xs font-mono text-[#575B63]">{req.userEmail}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            req.status === 'approved'
                              ? 'bg-[#D1FAE5] text-[#065F46]'
                              : req.status === 'rejected'
                                ? 'bg-[#FEE2E2] text-[#991B1B]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#141619]">{req.reason}</p>
                      {req.portfolioNote && (
                        <p className="text-[11px] font-mono text-[#575B63]">Portofolio: {req.portfolioNote}</p>
                      )}
                    </div>
                    {req.status === 'pending' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleReviewDevRequest(req.id, 'approved')}
                          className="px-3 py-1.5 rounded-lg bg-[#15803D] text-white text-xs font-semibold cursor-pointer"
                        >
                          Setujui (Jadikan Developer)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewDevRequest(req.id, 'rejected')}
                          className="px-3 py-1.5 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer"
                        >
                          Tolak
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#141619]/10 text-xs text-[#575B63]">
                <tr>
                  <th className="px-4 py-3 font-medium">Pengguna</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Bahasa</th>
                  <th className="px-4 py-3 font-medium text-right">Peran (RBAC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141619]/10">
                {usersList.map((u) => (
                  <tr key={u.uid} className="hover:bg-[#FAF8F4]/60">
                    <td className="px-4 py-3 font-medium">{u.displayName}</td>
                    <td className="px-4 py-3 font-mono-tabular text-xs text-[#575B63]">{u.email}</td>
                    <td className="px-4 py-3 font-mono-tabular text-xs uppercase">{u.preferredLang}</td>
                    <td className="px-4 py-3 text-right">
                      <select
                        value={u.role}
                        onChange={(e) => void handleRoleChange(u.uid, e.target.value as UserRole)}
                        className="px-2.5 py-1 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-md"
                      >
                        <option value="user">user (Pembaca)</option>
                        <option value="developer">developer (Kreator)</option>
                        <option value="admin">admin (Pengelola)</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: AI POLICY & GOVERNANCE PERMISSION MATRIX */}
      {tab === 'ai_policy' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-mono-tabular text-[#D9482B]">SAKLAR UTAMA SISTEM</div>
                  <h2 className="font-display text-xl font-semibold mt-1 flex items-center gap-2">
                    <Bot className="w-5 h-5 text-[#D9482B]" />
                    <span>Semua Fitur AI (Master Kill-Switch)</span>
                  </h2>
                  <p className="text-xs text-[#575B63] mt-1.5 leading-relaxed">
                    Jika dimatikan (OFF), seluruh fitur AI (Pemandu Gemma, Search Grounding, Draft Panel, dan Rangkum Dokumen) hilang dari UI & diblokir server.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={capabilities.aiMasterEnabled}
                  onClick={() =>
                    void handleToggleCapability({ aiMasterEnabled: !capabilities.aiMasterEnabled })
                  }
                  className={`px-4 py-2 rounded-lg text-xs font-mono-tabular font-semibold shrink-0 cursor-pointer ${
                    capabilities.aiMasterEnabled ? 'bg-[#15803D] text-white' : 'bg-[#B91C1C] text-white'
                  }`}
                >
                  {capabilities.aiMasterEnabled ? 'ON · AKTIF' : 'OFF · NONAKTIF'}
                </button>
              </div>
            </div>

            <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-mono-tabular text-[#575B63]">SAKLAR IMPORTER DOKUMEN</div>
                  <h2 className="font-display text-xl font-semibold mt-1 flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-[#D9482B]" />
                    <span>Opsi Rangkum Dokumen AI</span>
                  </h2>
                  <p className="text-xs text-[#575B63] mt-1.5 leading-relaxed">
                    Saklar khusus perangkuman PDF/EPUB/DOCX/PPTX/RTF menjadi panel komik. Konversi langsung tanpa AI tetap tersedia.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={capabilities.aiDocSummaryEnabled}
                  onClick={() =>
                    void handleToggleCapability({
                      aiDocSummaryEnabled: !capabilities.aiDocSummaryEnabled,
                    })
                  }
                  className={`px-4 py-2 rounded-lg text-xs font-mono-tabular font-semibold shrink-0 cursor-pointer ${
                    capabilities.aiDocSummaryEnabled
                      ? 'bg-[#15803D] text-white'
                      : 'bg-[#575B63] text-white'
                  }`}
                >
                  {capabilities.aiDocSummaryEnabled ? 'ON · AKTIF' : 'OFF · MATI'}
                </button>
              </div>
            </div>
          </div>

          {/* 3-Column Governance Permission Matrix */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-[#141619]">
                Kebijakan Unggah Buku Developer
              </h3>
              <p className="text-xs text-[#575B63]">
                Atur bagaimana buku baru dari akun Developer ditangani oleh platform.
              </p>
              <select
                value={capabilities.bookPublishPolicy}
                onChange={(e) =>
                  void handleToggleCapability({
                    bookPublishPolicy: e.target.value as BookPublishPolicy,
                  })
                }
                className="w-full px-3 py-2 text-xs font-semibold bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
              >
                <option value="direct_publish">Langsung Publish (Tanpa Antrean)</option>
                <option value="moderation_first">Moderasi Admin Dulu (Recommended)</option>
                <option value="admin_only">Hanya Admin yang Bisa Buat Buku</option>
              </select>
            </div>

            <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-[#141619]">
                Kebijakan Pembuatan Blog & Berita
              </h3>
              <p className="text-xs text-[#575B63]">
                Atur peran yang boleh menulis dan menerbitkan artikel Blog & Berita.
              </p>
              <select
                value={capabilities.blogCreatePolicy}
                onChange={(e) =>
                  void handleToggleCapability({
                    blogCreatePolicy: e.target.value as BlogCreatePolicy,
                  })
                }
                className="w-full px-3 py-2 text-xs font-semibold bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
              >
                <option value="admin_only">Hanya Admin</option>
                <option value="admin_dev">Admin & Developer</option>
                <option value="moderation_first">Semua User Login (Moderasi Dulu)</option>
                <option value="all_logged_in">Semua User Login Langsung Publish</option>
              </select>
            </div>

            <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-[#141619]">
                Kebijakan Komentar, Rating & Balasan
              </h3>
              <p className="text-xs text-[#575B63]">
                Kontrol izin ulasan bintang buku, balasan publik, dan komentar Blog/Berita.
              </p>
              <select
                value={capabilities.commentPolicy}
                onChange={(e) =>
                  void handleToggleCapability({
                    commentPolicy: e.target.value as CommentPolicy,
                  })
                }
                className="w-full px-3 py-2 text-xs font-semibold bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
              >
                <option value="open_logged_in">Terbuka untuk Semua User Login</option>
                <option value="moderation_first">Moderasi Admin Sebelum Tampil</option>
                <option value="admin_dev_only">Hanya Admin & Developer</option>
                <option value="disabled">Nonaktifkan Semua Komentar</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* TAB: BACKUP MULTI-DESTINASI GLOBAL + CDN EDGE CACHE STATUS */}
      {tab === 'backups' && (
        <div className="space-y-6">
          {cdnStats && (
            <div className="bg-[#141619] text-[#FAF8F4] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-mono uppercase tracking-wider text-[#F59E0B]">
                  Google Drive CDN Proxy & Multi-Tier Edge Cache
                </p>
                <div className="flex flex-wrap gap-4 text-xs font-mono text-[#D1D5DB]">
                  <span>RAM Cache: {cdnStats.memItems} item ({Math.round(cdnStats.memBytes / 1024)} KB)</span>
                  <span>Disk Vault: {cdnStats.diskFiles} file ({Math.round(cdnStats.diskBytes / 1024)} KB)</span>
                  <span>Edge Hits: {cdnStats.hitCount}</span>
                  <span>Misses: {cdnStats.missCount}</span>
                  <span>Quota Shields: {cdnStats.staleShieldCount}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handlePurgeCdnCache()}
                className="px-4 py-2 rounded-lg bg-[#D9482B] hover:bg-[#b83b22] text-white text-xs font-bold cursor-pointer"
              >
                Bersihkan Cache Edge
              </button>
            </div>
          )}

          <BackupManagerPanel
            mode="admin"
            lang={lang}
            comics={comics}
            onComicsRestored={onRefreshComics}
          />
        </div>
      )}

      {/* TAB: COMIC, BLOG & COMMENT MODERATION + .IFBK IMPORT/EXPORT */}
      {tab === 'comics' && (
        <div className="space-y-6">
          {/* Moderation Queue for Blog Posts & Comments/Reviews */}
          {(modQueue.pendingPosts.length > 0 ||
            modQueue.pendingRatings.length > 0 ||
            modQueue.pendingReplies.length > 0 ||
            modQueue.pendingBlogComments.length > 0) && (
            <div className="bg-[#FFFBEB] border border-[#F59E0B]/40 rounded-xl p-4 space-y-3">
              <h3 className="font-display font-bold text-sm text-[#92400E]">
                Antrean Moderasi Artikel Blog, Rating & Komentar
              </h3>
              <div className="space-y-2 text-xs">
                {modQueue.pendingPosts.map((p) => (
                  <div
                    key={`mp-${p.id}`}
                    className="p-3 rounded-lg bg-white border border-[#FDE68A] flex items-center justify-between gap-2"
                  >
                    <span>
                      <strong>[Blog]</strong> {p.title} oleh {p.authorName}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleModerateBlog(p.id, 'published')}
                        className="px-2.5 py-1 rounded bg-[#15803D] text-white font-semibold cursor-pointer"
                      >
                        Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleModerateBlog(p.id, 'rejected')}
                        className="px-2.5 py-1 rounded bg-[#B91C1C] text-white font-semibold cursor-pointer"
                      >
                        Tolak
                      </button>
                    </div>
                  </div>
                ))}
                {modQueue.pendingRatings.map((r) => (
                  <div
                    key={`mr-${r.id}`}
                    className="p-3 rounded-lg bg-white border border-[#FDE68A] flex items-center justify-between gap-2"
                  >
                    <span>
                      <strong>[Ulasan ★{r.rating}]</strong> {r.reviewText} — {r.userName}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleModerateComment('rating', r.id, 'approved')}
                        className="px-2.5 py-1 rounded bg-[#15803D] text-white font-semibold cursor-pointer"
                      >
                        Setujui
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleModerateComment('rating', r.id, 'hidden')}
                        className="px-2.5 py-1 rounded bg-[#B91C1C] text-white font-semibold cursor-pointer"
                      >
                        Sembunyikan
                      </button>
                    </div>
                  </div>
                ))}
                {modQueue.pendingReplies.map((rep) => (
                  <div
                    key={`mrep-${rep.id}`}
                    className="p-3 rounded-lg bg-white border border-[#FDE68A] flex items-center justify-between gap-2"
                  >
                    <span>
                      <strong>[Balasan Ulasan]</strong> {rep.body} — {rep.authorName}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleModerateComment('rating_reply', rep.id, 'approved')}
                        className="px-2.5 py-1 rounded bg-[#15803D] text-white font-semibold cursor-pointer"
                      >
                        Setujui
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleModerateComment('rating_reply', rep.id, 'hidden')}
                        className="px-2.5 py-1 rounded bg-[#B91C1C] text-white font-semibold cursor-pointer"
                      >
                        Sembunyikan
                      </button>
                    </div>
                  </div>
                ))}
                {modQueue.pendingBlogComments.map((bc) => (
                  <div
                    key={`mbc-${bc.id}`}
                    className="p-3 rounded-lg bg-white border border-[#FDE68A] flex items-center justify-between gap-2"
                  >
                    <span>
                      <strong>[Komentar Blog]</strong> {bc.body} — {bc.authorName}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleModerateComment('blog_comment', bc.id, 'approved')}
                        className="px-2.5 py-1 rounded bg-[#15803D] text-white font-semibold cursor-pointer"
                      >
                        Setujui
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleModerateComment('blog_comment', bc.id, 'hidden')}
                        className="px-2.5 py-1 rounded bg-[#B91C1C] text-white font-semibold cursor-pointer"
                      >
                        Sembunyikan
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#141619]/10 flex flex-wrap items-center justify-between gap-3">
              <span className="font-display font-semibold text-base">
                Moderasi Katalog & Paket .ifbk
              </span>
              <div>
                <input
                  ref={ifbkImportRef}
                  type="file"
                  accept=".ifbk"
                  className="hidden"
                  onChange={(e) => void handleImportIfbk(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => ifbkImportRef.current?.click()}
                  className="px-3.5 py-1.5 text-xs font-medium bg-[#141619] text-[#FAF8F4] rounded-lg hover:bg-[#2A2D33] flex items-center gap-1.5 cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Import File .ifbk</span>
                </button>
              </div>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#141619]/10 text-xs text-[#575B63]">
                <tr>
                  <th className="px-4 py-3 font-medium">Judul Komik</th>
                  <th className="px-4 py-3 font-medium">Pembuat</th>
                  <th className="px-4 py-3 font-medium text-right">Halaman</th>
                  <th className="px-4 py-3 font-medium text-right">Ekspor .ifbk</th>
                  <th className="px-4 py-3 font-medium text-right">Status Publikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141619]/10">
                {comics.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FAF8F4]/60">
                    <td className="px-4 py-3 font-medium">{c.title}</td>
                    <td className="px-4 py-3 text-xs text-[#575B63]">{c.authorName}</td>
                    <td className="px-4 py-3 text-right font-mono-tabular text-xs">
                      {c.pageCount ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleExportIfbk(c.id, c.title)}
                        className="px-2.5 py-1 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded hover:bg-[#E7E2D8] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>.ifbk</span>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <select
                        value={c.status}
                        onChange={(e) =>
                          void handleComicStatus(c.id, e.target.value as ComicBookData['status'])
                        }
                        className="px-2.5 py-1 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-md"
                      >
                        <option value="published">published</option>
                        <option value="pending_review">pending_review</option>
                        <option value="draft">draft</option>
                        <option value="rejected">rejected</option>
                        <option value="archived">archived</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: AUDIT LOGS */}
      {tab === 'overview' && (
        <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#141619]/10 font-display font-semibold text-base">
            Riwayat Audit Server
          </div>
          <div className="divide-y divide-[#141619]/10 max-h-96 overflow-y-auto">
            {logs.length === 0 ? (
              <div className="p-6 text-sm text-[#575B63]">Belum ada catatan aktivitas audit.</div>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-tabular font-semibold text-[#D9482B]">{log.action}</span>
                    <span className="text-[#575B63] mx-2">·</span>
                    <span>{log.detail || `${log.targetType} #${log.targetId}`}</span>
                  </div>
                  <div className="font-mono-tabular text-[#575B63]">
                    {log.actorEmail} · {log.createdAt ? new Date(log.createdAt).toLocaleString() : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
