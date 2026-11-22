import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { authorizeGoogleDriveAccount } from '../lib/firebase';
import type {
  AppLang,
  BackupProviderType,
  BackupScopeMode,
  BackupSnapshotEntry,
  BackupTargetConfig,
  ComicBookData,
  DeveloperBackupPreference,
  GoogleDriveBindingInfo,
  GoogleDriveBindMode,
  GoogleDriveVisibilityMode,
} from '../types/comic';

interface BackupManagerPanelProps {
  mode: 'admin' | 'developer';
  lang: AppLang;
  comics: ComicBookData[];
  onComicsRestored: () => Promise<void>;
}

interface DriveRemoteFile {
  id: string;
  name: string;
  size?: string;
  modifiedTime?: string;
}

export function BackupManagerPanel({
  mode,
  lang,
  comics,
  onComicsRestored,
}: BackupManagerPanelProps) {
  const { profile, authFetch, refreshProfile } = useAuth();
  const scope: BackupScopeMode = mode === 'admin' ? 'global' : 'developer_custom';

  const [prefMode, setPrefMode] = useState<DeveloperBackupPreference>(
    profile?.backupPreferenceMode || 'default_global',
  );
  const [globalTargets, setGlobalTargets] = useState<BackupTargetConfig[]>([]);
  const [customTargets, setCustomTargets] = useState<BackupTargetConfig[]>([]);
  const [driveBinding, setDriveBinding] = useState<GoogleDriveBindingInfo | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveRemoteFile[]>([]);
  const [snapshots, setSnapshots] = useState<BackupSnapshotEntry[]>([]);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add/configure destination form
  const [provider, setProvider] = useState<BackupProviderType>('s3_compatible');
  const [targetName, setTargetName] = useState('');
  const [bucket, setBucket] = useState('');
  const [region, setRegion] = useState('auto');
  const [endpoint, setEndpoint] = useState('');
  const [prefix, setPrefix] = useState('inkframe-backups');
  const [localSubdir, setLocalSubdir] = useState('');
  const [accessKeyId, setAccessKeyId] = useState('');
  const [secretAccessKey, setSecretAccessKey] = useState('');
  const [serviceAccountJson, setServiceAccountJson] = useState('');
  const [isDefaultTarget, setIsDefaultTarget] = useState(false);

  // Google Drive options
  const [driveVisibility, setDriveVisibility] =
    useState<GoogleDriveVisibilityMode>('hidden_appdata');

  // Run Backup selection
  const [selectedTargetId, setSelectedTargetId] = useState<number | ''>('');
  const [selectedComicId, setSelectedComicId] = useState<string>('');

  // Inline confirmation states (avoid window.confirm in iframe)
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'restore'; snapshot: BackupSnapshotEntry }
    | { type: 'unbind_drive' }
    | { type: 'delete_target'; target: BackupTargetConfig }
    | null
  >(null);

  const isDevUsingGlobal = mode === 'developer' && prefMode === 'default_global';
  const editableTargets = mode === 'admin' ? globalTargets : customTargets;
  const runnableTargets =
    mode === 'admin'
      ? globalTargets
      : prefMode === 'default_global'
        ? globalTargets
        : customTargets;

  const loadOverview = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const res = await authFetch(`/api/backups/overview?scope=${scope}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat konfigurasi backup.');
      setGlobalTargets(data.globalTargets || []);
      setCustomTargets(data.customTargets || []);
      setDriveBinding(data.driveBinding || null);
      if (data.driveBinding?.visibilityMode) {
        setDriveVisibility(data.driveBinding.visibilityMode);
      }
      setSnapshots(data.snapshots || []);
      if (data.backupPreferenceMode) {
        setPrefMode(data.backupPreferenceMode);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat konfigurasi backup.');
    } finally {
      setLoading(false);
    }
  }, [authFetch, profile, scope]);

  const loadDriveFiles = useCallback(async () => {
    if (!profile || !driveBinding) {
      setDriveFiles([]);
      return;
    }
    try {
      const res = await authFetch(`/api/backups/google-drive/files?scope=${scope}`);
      if (res.ok) {
        const data = await res.json();
        setDriveFiles(data.files || []);
      }
    } catch {
      // silent
    }
  }, [authFetch, driveBinding, profile, scope]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (driveBinding && !driveBinding.isExpired) {
      void loadDriveFiles();
    } else {
      setDriveFiles([]);
    }
  }, [driveBinding, loadDriveFiles]);

  useEffect(() => {
    if (runnableTargets.length > 0) {
      const stillExists = runnableTargets.some((t) => t.id === selectedTargetId);
      if (!stillExists) {
        const def = runnableTargets.find((t) => t.isDefault) || runnableTargets[0];
        setSelectedTargetId(def.id);
      }
    } else {
      setSelectedTargetId('');
    }
  }, [runnableTargets, selectedTargetId]);

  const handleSwitchPrefMode = async (nextMode: DeveloperBackupPreference) => {
    setError(null);
    setNotice(null);
    setBusy(lang === 'en' ? 'Switching backup mode...' : 'Mengubah mode backup...');
    try {
      const res = await authFetch('/api/auth/backup-preference', {
        method: 'PATCH',
        body: JSON.stringify({ backupPreferenceMode: nextMode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah preferensi.');
      setPrefMode(nextMode);
      await refreshProfile();
      await loadOverview();
      setNotice(
        nextMode === 'default_global'
          ? lang === 'en'
            ? 'Switched to Default (Global Admin-provided backup storage).'
            : 'Mode diatur ke Default (menggunakan penyimpanan global dari Admin Server).'
          : lang === 'en'
            ? 'Switched to Custom Config (use your own S3, GCS, Local, or Google Drive storage).'
            : 'Mode diatur ke Custom Config (Anda mengelola konfigurasi & penyimpanan sendiri).',
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah mode backup.');
    } finally {
      setBusy(null);
    }
  };

  const handleSaveDestination = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(lang === 'en' ? 'Encrypting & saving destination...' : 'Mengenkripsi & menyimpan destinasi...');
    try {
      const configPublic: Record<string, unknown> = {};
      const credentialsSecret: Record<string, unknown> = {};

      if (provider === 'local') {
        configPublic.localSubdir = localSubdir.trim() || `${scope}_${profile?.uid.slice(0, 8) || 'vault'}`;
      } else if (provider === 'r2' || provider === 's3' || provider === 's3_compatible') {
        configPublic.bucket = bucket.trim() || (provider === 'r2' ? 'inkframe-media' : '');
        configPublic.region = region.trim() || (provider === 'r2' ? 'auto' : 'us-east-1');
        if (endpoint.trim()) configPublic.endpoint = endpoint.trim();
        configPublic.prefix = prefix.trim() || 'inkframe-backups';
        configPublic.forcePathStyle = true;
        if (accessKeyId.trim()) credentialsSecret.accessKeyId = accessKeyId.trim();
        if (secretAccessKey.trim()) credentialsSecret.secretAccessKey = secretAccessKey.trim();
      } else if (provider === 'gcs') {
        configPublic.bucket = bucket.trim();
        configPublic.prefix = prefix.trim() || 'inkframe-backups';
        if (serviceAccountJson.trim()) {
          credentialsSecret.serviceAccountJson = serviceAccountJson.trim();
        }
      }

      const res = await authFetch('/api/backups/destinations', {
        method: 'POST',
        body: JSON.stringify({
          scope,
          provider,
          name: targetName.trim(),
          configPublic,
          credentialsSecret,
          isDefault: isDefaultTarget,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan destinasi.');

      setTargetName('');
      setAccessKeyId('');
      setSecretAccessKey('');
      setServiceAccountJson('');
      await loadOverview();
      setNotice(
        lang === 'en'
          ? `Backup destination "${data.target.name}" saved with AES-256-GCM encryption.`
          : `Destinasi "${data.target.name}" tersimpan (kredensial terenkripsi AES-256-GCM di DB).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan destinasi.');
    } finally {
      setBusy(null);
    }
  };

  const handleTestDestination = async (targetId: number) => {
    setError(null);
    setNotice(null);
    setBusy(lang === 'en' ? 'Testing storage connection...' : 'Menguji koneksi penyimpanan...');
    try {
      const res = await authFetch(`/api/backups/destinations/${targetId}/test`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Uji koneksi gagal.');
      await loadOverview();
      setNotice(`Status "${data.target.name}": ${data.target.lastStatus}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Uji koneksi gagal.');
      await loadOverview();
    } finally {
      setBusy(null);
    }
  };

  const handleBindGoogleDrive = async (bindMode: GoogleDriveBindMode) => {
    setError(null);
    setNotice(null);
    setBusy(
      lang === 'en'
        ? 'Opening isolated Google Drive OAuth popup...'
        : 'Membuka popup Google Drive terisolasi (login utama tidak terganti)...',
    );
    try {
      const { accessToken, boundEmail } = await authorizeGoogleDriveAccount(
        bindMode,
        profile?.email,
      );
      const res = await authFetch('/api/backups/google-drive/bind', {
        method: 'POST',
        body: JSON.stringify({
          scope,
          bindMode,
          boundEmail,
          visibilityMode: driveVisibility,
          accessToken,
          expiresInSeconds: 3500,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan sesi Google Drive.');
      await loadOverview();
      setNotice(
        lang === 'en'
          ? `Google Drive (${boundEmail}) bound and encrypted in Cloud SQL! Primary login (${profile?.email}) remains unchanged.`
          : `Google Drive (${boundEmail}) terhubung & tersimpan terenkripsi di DB! Akun login utama (${profile?.email}) tetap aman tidak berubah.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Otorisasi Google Drive dibatalkan atau gagal.');
    } finally {
      setBusy(null);
    }
  };

  const handleChangeDriveVisibility = async (nextVis: GoogleDriveVisibilityMode) => {
    setDriveVisibility(nextVis);
    if (!driveBinding) return;
    setError(null);
    setBusy(lang === 'en' ? 'Updating Google Drive visibility...' : 'Memperbarui mode folder Drive...');
    try {
      const res = await authFetch('/api/backups/google-drive/visibility', {
        method: 'PATCH',
        body: JSON.stringify({ scope, visibilityMode: nextVis }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah opsi folder Drive.');
      await loadOverview();
      setNotice(
        nextVis === 'hidden_appdata'
          ? 'Google Drive diatur ke mode Tersembunyi (Hidden AppData Folder).'
          : 'Google Drive diatur ke mode Tampil di My Drive (Folder InkFrame Backups).',
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah mode Drive.');
    } finally {
      setBusy(null);
    }
  };

  const handleRunBackup = async () => {
    if (!selectedTargetId) return;
    setError(null);
    setNotice(null);
    setBusy(lang === 'en' ? 'Packing .ifbk archive & uploading...' : 'Mengemas arsip .ifbk & mengunggah...');
    try {
      const res = await authFetch('/api/backups/run', {
        method: 'POST',
        body: JSON.stringify({
          targetId: Number(selectedTargetId),
          comicId: selectedComicId ? Number(selectedComicId) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backup gagal.');
      await loadOverview();
      setNotice(
        lang === 'en'
          ? `Backup snapshot created: ${data.snapshot.fileName} (${Math.round(data.snapshot.sizeBytes / 1024)} KB)`
          : `Backup .ifbk selesai: ${data.snapshot.fileName} (${Math.round(data.snapshot.sizeBytes / 1024)} KB)`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan backup.');
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadSnapshot = async (snap: BackupSnapshotEntry) => {
    setError(null);
    setBusy(lang === 'en' ? 'Downloading .ifbk snapshot...' : 'Mengunduh berkas .ifbk...');
    try {
      const res = await authFetch(`/api/backups/snapshots/${snap.id}/download`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Gagal mengunduh snapshot.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = snap.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh snapshot.');
    } finally {
      setBusy(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setError(null);
    setNotice(null);

    try {
      if (action.type === 'restore') {
        setBusy('Memulihkan komik dari arsip .ifbk...');
        const res = await authFetch(`/api/backups/snapshots/${action.snapshot.id}/restore`, {
          method: 'POST',
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal memulihkan snapshot.');
        await onComicsRestored();
        setNotice(
          lang === 'en'
            ? `Restored ${data.restoredCount} comic(s) from ${action.snapshot.fileName}.`
            : `Berhasil memulihkan ${data.restoredCount} komik dari ${action.snapshot.fileName}.`,
        );
      } else if (action.type === 'unbind_drive') {
        setBusy('Melepas ikatan Google Drive...');
        const res = await authFetch(`/api/backups/google-drive/bind?scope=${scope}`, {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error('Gagal melepas tautan Google Drive.');
        await loadOverview();
        setNotice('Ikatan Google Drive dihapus dari brankas terenkripsi DB.');
      } else if (action.type === 'delete_target') {
        setBusy('Menghapus destinasi...');
        const res = await authFetch(`/api/backups/destinations/${action.target.id}`, {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error('Gagal menghapus destinasi.');
        await loadOverview();
        setNotice(`Destinasi "${action.target.name}" dihapus.`);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Operasi gagal.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Developer Backup Mode Selector (Default Global Admin vs Custom Developer Storage) */}
      {mode === 'developer' && (
        <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold">
                {lang === 'en'
                  ? 'Developer Backup Storage Mode'
                  : 'Mode Konfigurasi Backup Developer'}
              </h2>
              <p className="text-xs text-[#575B63] mt-0.5">
                {lang === 'en'
                  ? 'Choose whether to use Admin-provided global storage or configure your own destinations.'
                  : 'Pilih mengikuti penyimpanan global yang disediakan Admin Server atau menyiapkan konfigurasi penyimpanan milik Anda sendiri.'}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void handleSwitchPrefMode('default_global')}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                prefMode === 'default_global'
                  ? 'bg-[#141619] text-[#FAF8F4] border-[#141619]'
                  : 'bg-[#FAF8F4] text-[#141619] border-[#141619]/15 hover:bg-[#E7E2D8]'
              }`}
            >
              <div className="text-xs font-mono-tabular font-semibold">
                1. DEFAULT (IKUTI GLOBAL ADMIN)
              </div>
              <p className="text-xs opacity-80 mt-1">
                Menggunakan destinasi penyimpanan terkelola yang disediakan Admin Server ({globalTargets.length} destinasi tersedia).
              </p>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchPrefMode('custom_dev')}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                prefMode === 'custom_dev'
                  ? 'bg-[#141619] text-[#FAF8F4] border-[#141619]'
                  : 'bg-[#FAF8F4] text-[#141619] border-[#141619]/15 hover:bg-[#E7E2D8]'
              }`}
            >
              <div className="text-xs font-mono-tabular font-semibold">
                2. CUSTOM CONFIG (PENYIMPANAN SENDIRI)
              </div>
              <p className="text-xs opacity-80 mt-1">
                Siapkan kredensial Local, AWS S3, S3-Compatible (R2/MinIO), GCS, atau Google Drive Anda sendiri secara terenkripsi.
              </p>
            </button>
          </div>
        </div>
      )}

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
      {busy && <div className="text-xs font-mono-tabular text-[#D9482B]">{busy}</div>}

      {/* Inline Confirmation Dialog */}
      {confirmAction && (
        <div className="p-4 bg-[#FEF3C7] border border-[#B45309]/30 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-[#78350F]">
            {confirmAction.type === 'restore' &&
              `Pulihkan dan impor ulang komik dari snapshot "${confirmAction.snapshot.fileName}" ke katalog aktif?`}
            {confirmAction.type === 'unbind_drive' &&
              'Putuskan ikatan sesi Google Drive terenkripsi dari database? Anda perlu mengotorisasi ulang jika ingin memakainya lagi.'}
            {confirmAction.type === 'delete_target' &&
              `Hapus destinasi backup "${confirmAction.target.name}"?`}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmAction(null)}
              className="px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void executeConfirmedAction()}
              className="px-3.5 py-1.5 text-xs font-semibold bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21]"
            >
              Ya, Lanjutkan
            </button>
          </div>
        </div>
      )}

      {/* RUN BACKUP BAR (.ifbk Multi-Destination Executor) */}
      <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold flex items-center gap-2">
              <CloudUpload className="w-4 h-4 text-[#D9482B]" />
              <span>
                {lang === 'en'
                  ? 'Execute .ifbk Multi-Destination Backup'
                  : 'Eksekusi Backup Arsip .ifbk Multi-Destinasi'}
              </span>
            </h3>
            <p className="text-xs text-[#575B63] mt-0.5">
              {isDevUsingGlobal
                ? 'Menggunakan penyimpanan Global yang disediakan Admin Server.'
                : 'Pilih tujuan penyimpanan aktif untuk mengemas dan mengirim snapshot .ifbk.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="px-3 py-1.5 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs text-[#575B63] mb-1">Destinasi Tujuan</label>
            <select
              value={selectedTargetId}
              onChange={(e) => setSelectedTargetId(Number(e.target.value) || '')}
              className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
            >
              {runnableTargets.length === 0 ? (
                <option value="">Belum ada destinasi aktif pada mode ini</option>
              ) : (
                runnableTargets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} [{t.provider}] {t.scope === 'global' ? '(Global Admin)' : '(Custom)'}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs text-[#575B63] mb-1">Cakupan Data Komik</label>
            <select
              value={selectedComicId}
              onChange={(e) => setSelectedComicId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
            >
              <option value="">Semua Komik (Full Vault .ifbk)</option>
              {comics.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  Komik Tunggal: {c.title}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <button
              type="button"
              disabled={!selectedTargetId || Boolean(busy)}
              onClick={() => void handleRunBackup()}
              className="w-full py-2.5 px-4 text-xs font-semibold bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <CloudUpload className="w-4 h-4" />
              <span>Jalankan Backup</span>
            </button>
          </div>
        </div>
      </div>

      {/* CONFIGURATION SECTION (Hidden only if Developer chose Default Global, otherwise full config!) */}
      {!isDevUsingGlobal && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Configured Targets + Isolated Google Drive SSO Card */}
          <div className="lg:col-span-7 space-y-5">
            {/* Isolated Google Drive SSO Binding Card */}
            <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#D9482B]" />
                    <span>Google Drive Backup · Isolasi SSO & Enkripsi DB</span>
                  </h3>
                  <p className="text-xs text-[#575B63] mt-1 leading-relaxed">
                    Akun login aplikasi (<strong>{profile?.email}</strong>) dipisahkan dari akun Google Drive backup. Anda dapat memakai akun yang sama atau akun Google lain (mis.{' '}
                    <span className="font-mono-tabular">backup@gmail.com</span>) tanpa mengganti akun login Anda. Token disimpan terenkripsi AES-256-GCM di Cloud SQL agar sinkron lintas perangkat.
                  </p>
                </div>
              </div>

              {/* 2 Visibility Options: Hidden AppData vs Visible My Drive */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleChangeDriveVisibility('hidden_appdata')}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    driveVisibility === 'hidden_appdata'
                      ? 'bg-[#141619] text-[#FAF8F4] border-[#141619]'
                      : 'bg-[#FAF8F4] text-[#141619] border-[#141619]/15'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Hidden di Google Drive</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-1">
                    Menyimpan arsip ke ruang privat <span className="font-mono-tabular">appDataFolder</span> (tidak terlihat di daftar folder My Drive).
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => void handleChangeDriveVisibility('visible_mydrive')}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    driveVisibility === 'visible_mydrive'
                      ? 'bg-[#141619] text-[#FAF8F4] border-[#141619]'
                      : 'bg-[#FAF8F4] text-[#141619] border-[#141619]/15'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Eye className="w-3.5 h-3.5" />
                    <span>Tampil di My Drive</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-1">
                    Membuat & menampilkan folder <span className="font-mono-tabular">InkFrame Backups</span> langsung di My Drive akun terhubung.
                  </p>
                </button>
              </div>

              {/* Binding Status & 2 SSO Options */}
              {driveBinding ? (
                <div className="bg-[#FAF8F4] border border-[#141619]/12 rounded-lg p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold flex items-center gap-1.5 text-[#15803D]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Terhubung Terenkripsi di DB ({driveBinding.boundEmail})</span>
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#575B63]">
                        Mode: {driveBinding.bindMode === 'same_as_login' ? 'Akun Sama dgn Login' : 'Akun Terpisah'} · Hash SHA-256: {driveBinding.tokenHashPreview}
                        {driveBinding.isExpired ? ' · (Perlu Otorisasi Ulang)' : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleBindGoogleDrive(driveBinding.bindMode)}
                        className="px-2.5 py-1.5 text-xs bg-[#F2EFE9] border border-[#141619]/15 rounded-md hover:bg-[#E7E2D8]"
                      >
                        Perbarui Sesi
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ type: 'unbind_drive' })}
                        className="px-2.5 py-1.5 text-xs text-[#B91C1C] bg-[#FEE2E2] rounded-md hover:bg-[#FECACA] flex items-center gap-1"
                      >
                        <Unlink className="w-3 h-3" />
                        <span>Lepas</span>
                      </button>
                    </div>
                  </div>

                  {driveFiles.length > 0 && (
                    <div className="pt-2 border-t border-[#141619]/10">
                      <div className="text-[11px] font-mono-tabular text-[#575B63] mb-1">
                        File di Google Drive ({driveBinding.visibilityMode === 'hidden_appdata' ? 'AppData Hidden' : 'My Drive / InkFrame Backups'}):
                      </div>
                      <div className="max-h-28 overflow-y-auto space-y-1">
                        {driveFiles.map((df) => (
                          <div key={df.id} className="text-[11px] font-mono-tabular flex justify-between text-[#141619]">
                            <span className="truncate">{df.name}</span>
                            <span className="text-[#575B63] shrink-0 ml-2">
                              {df.size ? `${Math.round(Number(df.size) / 1024)} KB` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs text-[#575B63] bg-[#FAF8F4] border border-dashed border-[#141619]/20 rounded-lg p-3">
                  Belum ada akun Google Drive yang terikat untuk ruang lingkup ini. Pilih salah satu opsi otorisasi di bawah:
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleBindGoogleDrive('same_as_login')}
                  className="px-3.5 py-2 text-xs font-medium bg-[#141619] text-[#FAF8F4] rounded-lg hover:bg-[#2A2D33] flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Gunakan Akun Login ({profile?.email})</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleBindGoogleDrive('separate_account')}
                  className="px-3.5 py-2 text-xs font-medium bg-[#FAF8F4] text-[#141619] border border-[#141619]/20 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5 text-[#D9482B]" />
                  <span>Bind Akun Google Lain (Terisolasi)</span>
                </button>
              </div>
            </div>

            {/* Active Targets List */}
            <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-base font-semibold">
                {mode === 'admin'
                  ? 'Daftar Destinasi Backup Global'
                  : 'Daftar Destinasi Custom Developer'}
              </h3>
              {editableTargets.length === 0 ? (
                <p className="text-xs text-[#575B63]">
                  Belum ada destinasi custom tersimpan. Tambahkan Local Vault, S3, GCS, atau ikat Google Drive di samping.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {editableTargets.map((t) => (
                    <div
                      key={t.id}
                      className="bg-[#FAF8F4] border border-[#141619]/12 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          <HardDrive className="w-4 h-4 text-[#D9482B] shrink-0" />
                          <span className="truncate">{t.name}</span>
                          {t.isDefault && (
                            <span className="text-[11px] font-mono-tabular text-[#15803D]">· DEFAULT</span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[#575B63] truncate">
                          {t.provider}
                          {t.configPublic.bucket ? ` · bucket: ${t.configPublic.bucket}` : ''}
                          {t.configPublic.endpoint ? ` · ${t.configPublic.endpoint}` : ''}
                          {t.configPublic.driveVisibilityMode ? ` · ${t.configPublic.driveVisibilityMode}` : ''}
                        </div>
                        <div className="text-[11px] text-[#575B63]">
                          Status: <span className="font-mono-tabular">{t.lastStatus}</span>
                          {t.credentialsHashPreview ? ` · Hash: ${t.credentialsHashPreview}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleTestDestination(t.id)}
                          className="px-2.5 py-1.5 text-xs bg-[#F2EFE9] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8]"
                        >
                          Uji Koneksi
                        </button>
                        {!(t.scope === 'global' && t.provider === 'local' && t.isDefault) && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ type: 'delete_target', target: t })}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2] rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Add Storage Destination Form (Local, AWS S3, S3-Compatible, GCS) */}
          <form
            onSubmit={handleSaveDestination}
            className="lg:col-span-5 bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-5 space-y-3.5"
          >
            <h3 className="font-display text-base font-semibold flex items-center gap-2">
              <Database className="w-4 h-4 text-[#D9482B]" />
              <span>Tambah Destinasi Storage (S3 · R2 · GCS · Local)</span>
            </h3>
            <p className="text-xs text-[#575B63]">
              Untuk Google Drive, gunakan kartu Otorisasi Google Drive Terisolasi di sebelah kiri.
            </p>

            <div>
              <label className="block text-xs text-[#575B63] mb-1">Tipe Penyimpanan</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as BackupProviderType)}
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
              >
                <option value="local">Local / Internal Server Vault</option>
                <option value="r2">Cloudflare R2 (Edge Binding / S3 API)</option>
                <option value="s3">Amazon AWS S3</option>
                <option value="s3_compatible">S3-Compatible (MinIO / DO Spaces / Wasabi)</option>
                <option value="gcs">Google Cloud Storage (GCS)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#575B63] mb-1">Nama Profil Destinasi</label>
              <input
                type="text"
                required
                value={targetName}
                onChange={(e) => setTargetName(e.target.value)}
                placeholder="mis. Cloudflare R2 Studio Vault"
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
              />
            </div>

            {provider === 'local' && (
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Subfolder Vault Lokal</label>
                <input
                  type="text"
                  value={localSubdir}
                  onChange={(e) => setLocalSubdir(e.target.value)}
                  placeholder="mis. studio_archive"
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                />
              </div>
            )}

            {(provider === 'r2' || provider === 's3' || provider === 's3_compatible') && (
              <>
                {provider === 'r2' && (
                  <p className="text-[11px] text-[#575B63] bg-[#FAF8F4] border border-[#141619]/10 rounded-lg p-2.5 leading-relaxed">
                    Pada Cloudflare Workers (binding <span className="font-mono-tabular">MEDIA_BUCKET</span>), Endpoint &amp; API Key bersifat opsional. Untuk Node/Docker/VPS, isi Endpoint S3 R2 dan R2 Token.
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-[#575B63] mb-1">Bucket Name</label>
                    <input
                      type="text"
                      required={provider !== 'r2'}
                      value={bucket}
                      onChange={(e) => setBucket(e.target.value)}
                      placeholder={provider === 'r2' ? 'inkframe-media' : 'inkframe-backups'}
                      className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#575B63] mb-1">Region</label>
                    <input
                      type="text"
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      placeholder={provider === 'r2' ? 'auto' : 'ap-southeast-1 / auto'}
                      className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    />
                  </div>
                </div>
                {(provider === 's3_compatible' || provider === 'r2') && (
                  <div>
                    <label className="block text-xs text-[#575B63] mb-1">
                      {provider === 'r2' ? 'R2 S3 Endpoint (Opsional di Worker)' : 'Custom S3 Endpoint (HTTPS)'}
                    </label>
                    <input
                      type="url"
                      required={provider === 's3_compatible'}
                      value={endpoint}
                      onChange={(e) => setEndpoint(e.target.value)}
                      placeholder="https://<accountid>.r2.cloudflarestorage.com"
                      className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs text-[#575B63] mb-1">Folder Prefix</label>
                  <input
                    type="text"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#575B63] mb-1">
                    Access Key ID {provider === 'r2' ? '(Opsional di Worker)' : '(Terenkripsi)'}
                  </label>
                  <input
                    type="password"
                    required={provider !== 'r2'}
                    value={accessKeyId}
                    onChange={(e) => setAccessKeyId(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#575B63] mb-1">
                    Secret Access Key {provider === 'r2' ? '(Opsional di Worker)' : '(Terenkripsi)'}
                  </label>
                  <input
                    type="password"
                    required={provider !== 'r2'}
                    value={secretAccessKey}
                    onChange={(e) => setSecretAccessKey(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  />
                </div>
              </>
            )}

            {provider === 'gcs' && (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-[#575B63] mb-1">GCS Bucket</label>
                    <input
                      type="text"
                      required
                      value={bucket}
                      onChange={(e) => setBucket(e.target.value)}
                      placeholder="my-inkframe-gcs"
                      className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#575B63] mb-1">Prefix</label>
                    <input
                      type="text"
                      value={prefix}
                      onChange={(e) => setPrefix(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#575B63] mb-1">
                    Service Account JSON (Terenkripsi AES-256-GCM)
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={serviceAccountJson}
                    onChange={(e) => setServiceAccountJson(e.target.value)}
                    placeholder='{"type":"service_account","client_email":"...","private_key":"..."}'
                    className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  />
                </div>
              </>
            )}

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={isDefaultTarget}
                onChange={(e) => setIsDefaultTarget(e.target.checked)}
                className="accent-[#D9482B]"
              />
              <span>Jadikan destinasi backup utama (Default)</span>
            </label>

            <button
              type="submit"
              disabled={Boolean(busy)}
              className="w-full py-2.5 text-xs font-semibold bg-[#141619] text-white rounded-lg hover:bg-[#2A2D33] disabled:opacity-50"
            >
              Enkripsi & Simpan Destinasi
            </button>
          </form>
        </div>
      )}

      {/* SNAPSHOT HISTORY TABLE */}
      <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#141619]/10 flex items-center justify-between">
          <h3 className="font-display text-base font-semibold">
            {lang === 'en' ? 'Backup Snapshots (.ifbk)' : 'Riwayat Snapshot Backup (.ifbk)'}
          </h3>
          <span className="text-xs font-mono-tabular text-[#575B63]">
            {snapshots.length} snapshot
          </span>
        </div>
        {snapshots.length === 0 ? (
          <div className="p-6 text-xs text-[#575B63]">
            Belum ada snapshot backup. Jalankan backup pertama di panel Eksekusi Backup di atas.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#141619]/10 text-[#575B63]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Berkas .ifbk</th>
                  <th className="px-4 py-2.5 font-medium">Destinasi</th>
                  <th className="px-4 py-2.5 font-medium">Cakupan</th>
                  <th className="px-4 py-2.5 font-medium">Ukuran & SHA-256</th>
                  <th className="px-4 py-2.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141619]/10">
                {snapshots.map((snap) => (
                  <tr key={snap.id} className="hover:bg-[#FAF8F4]/70">
                    <td className="px-4 py-2.5 font-mono-tabular font-medium text-[#141619]">
                      <div>{snap.fileName}</div>
                      <div className="text-[11px] text-[#575B63]">
                        {snap.createdAt ? new Date(snap.createdAt).toLocaleString() : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div>{snap.targetName || `#${snap.targetId}`}</div>
                      <div className="text-[11px] font-mono-tabular text-[#575B63]">{snap.provider}</div>
                    </td>
                    <td className="px-4 py-2.5">{snap.comicTitle}</td>
                    <td className="px-4 py-2.5 font-mono-tabular">
                      <div>{Math.max(1, Math.round(snap.sizeBytes / 1024))} KB</div>
                      <div className="text-[11px] text-[#575B63]">
                        {snap.checksumSha256.slice(0, 12)}...
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDownloadSnapshot(snap)}
                          className="px-2.5 py-1 bg-[#FAF8F4] border border-[#141619]/15 rounded hover:bg-[#E7E2D8] inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          <span>Unduh</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ type: 'restore', snapshot: snap })}
                          className="px-2.5 py-1 bg-[#D9482B] text-white rounded hover:bg-[#BD3B21] inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Pulihkan</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
