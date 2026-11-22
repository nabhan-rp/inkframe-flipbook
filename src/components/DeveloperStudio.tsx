import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Calculator,
  CloudUpload,
  Code2,
  Download,
  Eye,
  FileText,
  FileUp,
  Grid,
  GripVertical,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Music,
  Palette,
  Plus,
  Save,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { t } from '../lib/i18n';
import { renderProceduralAspectArtDataUrl } from '../lib/comicRenderer';
import { DEFAULT_BOOK_CUSTOMIZATION } from '../lib/seedData';
import { BackupManagerPanel } from './BackupManagerPanel';
import { RichTextEditor } from './RichTextEditor';
import type {
  AppLang,
  AspectRatioOption,
  BacksoundPreset,
  BackupTargetConfig,
  BookCustomization,
  CdnAssetEntry,
  ClickSfxPreset,
  ComicBookData,
  ComicChoice,
  ComicPageData,
  ComicPanel,
  GemmaModelVariant,
  PageEduBlock,
  PageLayoutType,
  PageTextBox,
  TransitionStyle,
} from '../types/comic';

interface DeveloperStudioProps {
  comics: ComicBookData[];
  lang: AppLang;
  onRefreshComics: () => Promise<void>;
  onPreviewComic: (slugOrId: string) => void;
}

type StudioTab = 'editor' | 'importer' | 'backup';
type EditorComplexity = 'simple' | 'advanced';

const ASPECT_RATIOS: AspectRatioOption[] = ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9'];
const STUDIO_PRESET_ART = [
  { label: 'Menara Jam Batavia (3:4)', url: '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg' },
  { label: 'Gang Batu Malam (4:3)', url: '/src/assets/images/panel_clocktower_alley_1795317506634.jpg' },
  { label: 'Arsip Rahasia (4:3)', url: '/src/assets/images/panel_secret_archive_1795317507268.jpg' },
  { label: 'Kurir Cakrawala (3:4)', url: '/src/assets/images/cover_stellar_courier_1795317506737.jpg' },
  { label: 'Dermaga Langit (16:9)', url: '/src/assets/images/panel_orbital_dock_1795317507221.jpg' },
];

const COVER_THEME_PRESETS: Array<{ name: string; coverColor: string; spineColor: string; accentColor: string }> = [
  { name: 'Batavia Ink', coverColor: '#1C2237', spineColor: '#131726', accentColor: '#D9482B' },
  { name: 'Emerald STEM', coverColor: '#0F3D3E', spineColor: '#082728', accentColor: '#10B981' },
  { name: 'Burgundy Klasik', coverColor: '#4A1D24', spineColor: '#2F1015', accentColor: '#F59E0B' },
  { name: 'Nordic Slate', coverColor: '#242936', spineColor: '#171A23', accentColor: '#38BDF8' },
];

function createBlankPage(pageNumber: number): ComicPageData {
  return {
    pageNumber,
    chapterTitle: `Bab ${pageNumber}`,
    layoutType: 'split-2',
    transitionStyle: 'curl-classic',
    isEnding: false,
    endingLabel: '',
    panels: [
      {
        id: `p-${Date.now()}-1`,
        caption: 'Adegan pembuka halaman baru.',
        speaker: 'Karakter',
        dialogue: 'Kita harus menentukan langkah berikutnya di sini.',
        imageUrl: '/src/assets/images/panel_clocktower_alley_1795317506634.jpg',
        aspectRatio: '4:3',
        sceneTheme: 'alley',
        x: 2,
        y: 2,
        w: 96,
        h: 46,
      },
    ],
    textBoxes: [],
    eduBlocks: [],
    choices: [],
  };
}

export function DeveloperStudio({
  comics,
  lang,
  onRefreshComics,
  onPreviewComic,
}: DeveloperStudioProps) {
  const { profile, authFetch, loginWithGoogle, capabilities } = useAuth();
  const copy = t(lang);

  const [studioTab, setStudioTab] = useState<StudioTab>('editor');
  const [editorMode, setEditorMode] = useState<EditorComplexity>('simple');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [genre, setGenre] = useState('Petualangan');
  const [coverImageUrl, setCoverImageUrl] = useState(STUDIO_PRESET_ART[0].url);
  const [allowUserStoryFork, setAllowUserStoryFork] = useState(true);
  const [customization, setCustomization] = useState<BookCustomization>({
    ...DEFAULT_BOOK_CUSTOMIZATION,
  });
  const [pages, setPages] = useState<ComicPageData[]>([createBlankPage(1)]);
  const [activePageIdx, setActivePageIdx] = useState(0);

  // Drag-and-drop state for panels
  const [dragPanelIdx, setDragPanelIdx] = useState<number | null>(null);

  // Panel Art Generator & AI Drafter
  const [artPrompt, setArtPrompt] = useState('');
  const [artAspect, setArtAspect] = useState<AspectRatioOption>('4:3');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // CDN Assets & Targets for automated Push & Fetch
  const [cdnTargets, setCdnTargets] = useState<BackupTargetConfig[]>([]);
  const [selectedCdnTargetId, setSelectedCdnTargetId] = useState<number | ''>('');
  const [cdnAssets, setCdnAssets] = useState<CdnAssetEntry[]>([]);
  const [cdnCacheHitCount, setCdnCacheHitCount] = useState(0);

  // Multi-File Document Importer State
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [docMode, setDocMode] = useState<'direct' | 'ai_summary'>('direct');
  const [docGemmaModel, setDocGemmaModel] = useState<GemmaModelVariant>('gemma-3-4b-it');
  const [docAspect, setDocAspect] = useState<AspectRatioOption>('4:3');
  const [docLayout, setDocLayout] = useState<PageLayoutType>('split-2');
  const ifbkFileInputRef = useRef<HTMLInputElement | null>(null);

  const canPublish = profile?.role === 'developer' || profile?.role === 'admin';
  const effectiveDocMode =
    capabilities.effectiveDocAiEnabled && docMode === 'ai_summary' ? 'ai_summary' : 'direct';

  const loadCdnContext = useCallback(async () => {
    if (!canPublish) return;
    try {
      const [assetsRes, backupsRes] = await Promise.all([
        authFetch('/api/cdn/assets'),
        authFetch('/api/backups/overview'),
      ]);
      if (assetsRes.ok) {
        const aData = await assetsRes.json();
        setCdnAssets(aData.assets || []);
        setCdnCacheHitCount(aData.cacheStats?.hitCount || 0);
      }
      if (backupsRes.ok) {
        const bData = await backupsRes.json();
        const combined: BackupTargetConfig[] = [
          ...(bData.customTargets || []),
          ...(bData.globalTargets || []),
        ];
        setCdnTargets(combined);
        if (!selectedCdnTargetId && combined.length > 0) {
          const driveTarget = combined.find((tgt) => tgt.provider === 'google_drive');
          setSelectedCdnTargetId(driveTarget?.id ?? combined[0].id);
        }
      }
    } catch {
      // ignore initial CDN load failure
    }
  }, [authFetch, canPublish, selectedCdnTargetId]);

  useEffect(() => {
    void loadCdnContext();
  }, [loadCdnContext]);

  const loadComicIntoEditor = async (comicId: number) => {
    setFeedback(null);
    const res = await authFetch(`/api/comics/${comicId}`);
    if (!res.ok) return;
    const data = await res.json();
    const c: ComicBookData = data.comic;
    setEditingId(c.id);
    setTitle(c.title);
    setSynopsis(c.synopsis);
    setGenre(c.genre);
    setCoverImageUrl(c.coverImageUrl || STUDIO_PRESET_ART[0].url);
    setAllowUserStoryFork(c.allowUserStoryFork);
    setCustomization({
      ...DEFAULT_BOOK_CUSTOMIZATION,
      ...(c.customization || {}),
    });
    setPages(c.pages && c.pages.length > 0 ? c.pages : [createBlankPage(1)]);
    setActivePageIdx(0);
  };

  const startNewComic = () => {
    setEditingId(null);
    setTitle('');
    setSynopsis('');
    setGenre('Petualangan');
    setCoverImageUrl(STUDIO_PRESET_ART[0].url);
    setAllowUserStoryFork(true);
    setCustomization({ ...DEFAULT_BOOK_CUSTOMIZATION });
    setPages([createBlankPage(1)]);
    setActivePageIdx(0);
    setFeedback(null);
  };

  const activePage = pages[activePageIdx] || pages[0];

  const updateActivePage = (updater: (p: ComicPageData) => ComicPageData) => {
    setPages((prev) => prev.map((p, idx) => (idx === activePageIdx ? updater(p) : p)));
  };

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Gagal membaca berkas ${file.name}`));
      reader.readAsDataURL(file);
    });

  const pushFileToCdn = async (
    file: File,
    onSuccess: (proxyUrl: string, asset: CdnAssetEntry) => void,
  ) => {
    setBusyMsg(`Mengunggah "${file.name}" ke CDN (Auto-Public + Edge Cache)...`);
    setFeedback(null);
    try {
      const base64 = await fileToBase64(file);
      const res = await authFetch('/api/cdn/upload', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64,
          targetId: selectedCdnTargetId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengunggah media ke CDN.');
      const asset: CdnAssetEntry = data.asset;
      onSuccess(asset.proxyUrl, asset);
      await loadCdnContext();
      setFeedback({
        type: 'ok',
        text:
          asset.provider === 'google_drive'
            ? `Berhasil push ke Google Drive CDN (${asset.fileName}), izin "Anyone with link can view" diaktifkan otomatis, & Edge Cache siap!`
            : `Media "${asset.fileName}" berhasil diunggah ke CDN (${asset.provider}) & disimpan ke Edge Cache.`,
      });
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal upload CDN.' });
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePanelDrop = (targetIdx: number) => {
    if (dragPanelIdx === null || dragPanelIdx === targetIdx) {
      setDragPanelIdx(null);
      return;
    }
    updateActivePage((p) => {
      const next = [...p.panels];
      const [moved] = next.splice(dragPanelIdx, 1);
      next.splice(targetIdx, 0, moved);
      return { ...p, panels: next };
    });
    setDragPanelIdx(null);
  };

  const handleApplyGridPreset = (layout: PageLayoutType) => {
    const targetCount =
      layout === 'single'
        ? 1
        : layout === 'split-2'
          ? 2
          : layout === 'grid-3'
            ? 3
            : layout === 'comic-4'
              ? 4
              : layout === 'grid-6'
                ? 6
                : activePage.panels.length;

    updateActivePage((p) => {
      const nextPanels = [...p.panels];
      while (nextPanels.length < targetCount) {
        const idx = nextPanels.length + 1;
        nextPanels.push({
          id: `pan-${Date.now()}-${idx}`,
          caption: `Panel ${idx}`,
          speaker: 'Narator',
          dialogue: '',
          aspectRatio: '4:3',
          sceneTheme: 'custom',
          imageUrl: STUDIO_PRESET_ART[idx % STUDIO_PRESET_ART.length].url,
          x: ((idx - 1) % 2) * 51,
          y: Math.floor((idx - 1) / 2) * 33,
          w: 48,
          h: 31,
        });
      }
      return { ...p, layoutType: layout, panels: nextPanels };
    });
  };

  const handleAiDraftPage = async () => {
    if (!draftPrompt.trim()) return;
    setBusyMsg(lang === 'en' ? 'Drafting page via Gemini Flash Lite...' : 'Menyusun draf halaman...');
    setFeedback(null);
    try {
      const res = await authFetch('/api/ai/draft-branch', {
        method: 'POST',
        body: JSON.stringify({
          prompt: draftPrompt,
          comicTitle: title || 'Komik Baru',
          lang,
          aspectRatio: artAspect,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyusun draf.');
      const drafted = data.drafted;
      const newPanels: ComicPanel[] = (drafted.panels || []).map(
        (p: { caption: string; speaker: string; dialogue: string }, i: number) => ({
          id: `ai-p-${Date.now()}-${i}`,
          caption: p.caption,
          speaker: p.speaker,
          dialogue: p.dialogue,
          aspectRatio: artAspect,
          sceneTheme: 'custom',
          imageUrl: renderProceduralAspectArtDataUrl(p.caption, artAspect),
        }),
      );
      const newChoices: ComicChoice[] = (drafted.choices || []).map(
        (c: { label: string; effectVar?: string; effectDelta?: number }, i: number) => ({
          id: `ai-c-${Date.now()}-${i}`,
          label: c.label,
          targetPageNumber: activePage.pageNumber,
          effectVar: c.effectVar || 'poin',
          effectDelta: c.effectDelta ?? 1,
        }),
      );
      updateActivePage((p) => ({
        ...p,
        chapterTitle: drafted.branchTitle || p.chapterTitle,
        panels: newPanels.length > 0 ? newPanels : p.panels,
        choices: newChoices,
      }));
      setDraftPrompt('');
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat draf.' });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleComposePanelArt = async (panelIndex: number) => {
    const promptText = artPrompt.trim() || activePage.panels[panelIndex]?.caption || title || 'Comic scene';
    setBusyMsg(lang === 'en' ? 'Composing aspect artwork...' : 'Menyusun ilustrasi panel...');
    try {
      let blueprint = undefined;
      if (canPublish && capabilities.aiMasterEnabled) {
        const res = await authFetch('/api/ai/compose-panel-scene', {
          method: 'POST',
          body: JSON.stringify({ prompt: promptText, aspectRatio: artAspect, lang }),
        });
        if (res.ok) {
          const data = await res.json();
          blueprint = data.blueprint;
        }
      }
      const dataUrl = renderProceduralAspectArtDataUrl(promptText, artAspect, blueprint);
      updateActivePage((p) => ({
        ...p,
        panels: p.panels.map((pan, idx) =>
          idx === panelIndex ? { ...pan, imageUrl: dataUrl, aspectRatio: artAspect } : pan,
        ),
      }));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleExportIfbk = async (comicId: number, comicTitle: string) => {
    setBusyMsg(lang === 'en' ? 'Packing .ifbk archive...' : 'Mengemas arsip .ifbk...');
    setFeedback(null);
    try {
      const res = await authFetch(`/api/comics/${comicId}/export-ifbk`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Gagal mengekspor .ifbk.');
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
      setFeedback({ type: 'ok', text: `Arsip ${slug}.ifbk berhasil diekspor.` });
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal ekspor .ifbk.' });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleImportIfbkFile = async (file: File | null) => {
    if (!file) return;
    if (!canPublish) {
      setFeedback({ type: 'err', text: 'Peran Developer atau Admin diperlukan untuk mengimpor .ifbk.' });
      return;
    }
    setBusyMsg(lang === 'en' ? 'Importing .ifbk archive...' : 'Mengimpor arsip .ifbk...');
    setFeedback(null);
    try {
      const base64 = await fileToBase64(file);
      const res = await authFetch('/api/comics/import-ifbk', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, base64, status: 'published' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengimpor file .ifbk.');
      await onRefreshComics();
      if (data.comics?.[0]) {
        await loadComicIntoEditor(data.comics[0].id);
        setStudioTab('editor');
      }
      setFeedback({
        type: 'ok',
        text: `Berhasil mengimpor ${data.importedCount} komik dari "${file.name}".`,
      });
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengimpor .ifbk.' });
    } finally {
      setBusyMsg(null);
      if (ifbkFileInputRef.current) ifbkFileInputRef.current.value = '';
    }
  };

  const handleConvertDocuments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPublish) {
      setFeedback({ type: 'err', text: 'Masuk sebagai Developer/Admin untuk mengonversi dokumen.' });
      return;
    }
    if (docFiles.length === 0) {
      setFeedback({ type: 'err', text: 'Pilih minimal 1 file dokumen (.pdf, .epub, .docx, .pptx, .rtf, .txt).' });
      return;
    }

    setBusyMsg(
      effectiveDocMode === 'ai_summary'
        ? `Meringkas dokumen dengan ${docGemmaModel}...`
        : 'Mengonversi halaman dokumen menjadi panel komik...',
    );
    setFeedback(null);
    try {
      const encoded = await Promise.all(
        docFiles.map(async (f) => ({
          fileName: f.name,
          base64: await fileToBase64(f),
        })),
      );

      const res = await authFetch('/api/import/document', {
        method: 'POST',
        body: JSON.stringify({
          files: encoded,
          conversionMode: effectiveDocMode,
          modelVariant: docGemmaModel,
          lang,
          aspectRatio: docAspect,
          layoutType: docLayout,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengonversi dokumen.');

      const draft = data.draft;
      const hydratedPages: ComicPageData[] = (draft.pages || []).map((p: ComicPageData) => ({
        ...p,
        panels: (p.panels || []).map((pan) => ({
          ...pan,
          imageUrl: pan.imageUrl || renderProceduralAspectArtDataUrl(pan.caption, docAspect),
        })),
      }));

      setEditingId(null);
      setTitle(draft.title || 'Komik Dokumen');
      setSynopsis(draft.synopsis || 'Hasil konversi dokumen.');
      setGenre(draft.genre || 'Pustaka Digital');
      setCoverImageUrl(draft.coverImageUrl || STUDIO_PRESET_ART[2].url);
      setPages(hydratedPages.length > 0 ? hydratedPages : [createBlankPage(1)]);
      setActivePageIdx(0);
      setStudioTab('editor');
      setFeedback({
        type: 'ok',
        text: `Dokumen (${draft.sourceFormat}) berhasil dikonversi menjadi ${hydratedPages.length} halaman komik.`,
      });
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengonversi dokumen.' });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleSave = async (targetStatus: 'published' | 'draft') => {
    if (!canPublish) {
      setFeedback({
        type: 'err',
        text: 'Peran Developer atau Admin diperlukan untuk menyimpan komik.',
      });
      return;
    }
    if (!title.trim() || !synopsis.trim()) {
      setFeedback({
        type: 'err',
        text: lang === 'en' ? 'Title and synopsis are required.' : 'Judul dan sinopsis wajib diisi.',
      });
      return;
    }

    setBusyMsg(lang === 'en' ? 'Saving comic book...' : 'Menyimpan buku & aset...');
    setFeedback(null);

    try {
      const payload = {
        title: title.trim(),
        synopsis: synopsis.trim(),
        genre,
        coverImageUrl,
        status: targetStatus,
        allowUserStoryFork,
        initialState: { petunjuk: 1, reputasi: 1 },
        customization,
        pages,
      };
      const url = editingId ? `/api/comics/${editingId}` : '/api/comics';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, { method, body: JSON.stringify(payload) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan komik.');

      setEditingId(data.comic.id);
      await onRefreshComics();
      setFeedback({
        type: 'ok',
        text:
          data.comic.status === 'pending_review'
            ? `Komik "${data.comic.title}" tersimpan dan masuk antrean moderasi Admin sebelum terbit.`
            : `Komik "${data.comic.title}" berhasil disimpan (${data.comic.status}).`,
      });
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan.' });
    } finally {
      setBusyMsg(null);
    }
  };

  const addTextBox = () => {
    const newTb: PageTextBox = {
      id: `tb-${Date.now()}`,
      x: 10,
      y: 12,
      width: 65,
      htmlContent: '<p><strong>Catatan Belajar:</strong> Tulis teks atau rumus manual di sini.</p>',
      bgColor: '#FFFAEB',
      textColor: '#141619',
      borderStyle: 'solid',
      align: 'left',
    };
    updateActivePage((p) => ({
      ...p,
      textBoxes: [...(p.textBoxes || []), newTb],
    }));
  };

  const addEduBlock = (type: PageEduBlock['type']) => {
    const newBlock: PageEduBlock =
      type === 'math'
        ? {
            id: `edu-${Date.now()}`,
            type: 'math',
            title: 'Latihan Operasi Matematika',
            difficulty: 'dasar',
            operationMode: 'arithmetic',
            formula: '24 × 3 + 18 = ?',
            promptText: 'Hitung total energi surya yang terkumpul oleh panel!',
            expectedAnswer: '90',
            unit: 'Watt',
            steps: ['Kalikan 24 × 3 = 72', 'Tambahkan 72 + 18 = 90 Watt'],
            xpReward: 25,
          }
        : type === 'coding_sd'
          ? {
              id: `edu-${Date.now()}`,
              type: 'coding_sd',
              title: 'Misi Logika Robot Lumi (Coding SD)',
              difficulty: 'dasar',
              storyMission: 'Bantu Lumi berjalan di peta grid menuju Bintang Energi (★) sambil menghindari batu!',
              gridSize: 4,
              startPos: { x: 0, y: 0 },
              goalPos: { x: 2, y: 1 },
              obstacles: [{ x: 1, y: 1 }],
              availableBlocks: ['MAJU', 'BELOK_KANAN', 'BELOK_KIRI', 'ULANGI_2X', 'LOMPAT'],
              maxBlocks: 8,
              solutionHint: 'Coba MAJU 2 kali ke kanan, BELOK_KANAN ke bawah, lalu MAJU 1 kali!',
              xpReward: 40,
            }
          : {
              id: `edu-${Date.now()}`,
              type: 'quiz',
              title: 'Kuis Pemahaman Cerita & Sains',
              difficulty: 'dasar',
              quizMode: 'multiple_choice',
              question: 'Mengapa panel surya bekerja paling optimal saat menghadap langsung ke matahari?',
              options: [
                'Karena intensitas cahaya tegak lurus lebih tinggi',
                'Karena warnanya berubah menjadi putih',
                'Agar suhu malam hari meningkat drastis',
              ],
              correctIndex: 0,
              explanation: 'Sudut datang sinar tegak lurus memaksimalkan energi foton yang ditangkap sel surya.',
              xpReward: 20,
            };

    updateActivePage((p) => ({
      ...p,
      eduBlocks: [...(p.eduBlocks || []), newBlock],
    }));
  };

  const imageAssetsOnly = cdnAssets.filter((a) => a.mimeType.startsWith('image/'));
  const audioAssetsOnly = cdnAssets.filter((a) => a.mimeType.startsWith('audio/'));

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#141619]/10">
        <div>
          <p className="text-xs font-mono-tabular text-[#D9482B]">DEVELOPER & EDTECH STUDIO</p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#141619] mt-1">
            {copy.devTitle}
          </h1>
          <p className="text-xs sm:text-sm text-[#575B63] mt-1">{copy.devSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={ifbkFileInputRef}
            type="file"
            accept=".ifbk"
            className="hidden"
            onChange={(e) => void handleImportIfbkFile(e.target.files?.[0] || null)}
          />
          <button
            type="button"
            onClick={() => ifbkFileInputRef.current?.click()}
            className="px-3 py-2 text-xs font-medium bg-[#F2EFE9] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5 cursor-pointer"
          >
            <FileUp className="w-3.5 h-3.5 text-[#D9482B]" />
            <span>{copy.importIfbk}</span>
          </button>
          {editingId && (
            <button
              type="button"
              onClick={() => void handleExportIfbk(editingId, title)}
              className="px-3 py-2 text-xs font-medium bg-[#F2EFE9] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{copy.exportIfbk}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              startNewComic();
              setStudioTab('editor');
            }}
            className="px-3.5 py-2 text-xs font-medium bg-[#F2EFE9] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{copy.newComic}</span>
          </button>
          {editingId && (
            <button
              type="button"
              onClick={() => onPreviewComic(String(editingId))}
              className="px-3.5 py-2 text-xs font-medium bg-[#141619] text-[#FAF8F4] rounded-lg hover:bg-[#2A2D33] flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview 3D</span>
            </button>
          )}
          {studioTab === 'editor' && (
            <>
              <button
                type="button"
                onClick={() => void handleSave('draft')}
                className="px-3.5 py-2 text-xs font-medium border border-[#141619]/20 rounded-lg hover:bg-[#F2EFE9] cursor-pointer"
              >
                {copy.saveDraft}
              </button>
              <button
                type="button"
                onClick={() => void handleSave('published')}
                className="px-4 py-2 text-xs font-semibold bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {profile?.role === 'developer' && capabilities.bookPublishPolicy === 'moderation_first'
                    ? 'Ajukan Publikasi'
                    : copy.saveComic}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Workspace Tabs + Simple/Advanced Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F2EFE9] rounded-xl border border-[#141619]/10">
          <button
            type="button"
            onClick={() => setStudioTab('editor')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
              studioTab === 'editor' ? 'bg-[#141619] text-[#FAF8F4]' : 'text-[#575B63] hover:text-[#141619]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Editor Visual & APE</span>
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('importer')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
              studioTab === 'importer' ? 'bg-[#141619] text-[#FAF8F4]' : 'text-[#575B63] hover:text-[#141619]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Import Multi-Dokumen & .ifbk</span>
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('backup')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
              studioTab === 'backup' ? 'bg-[#141619] text-[#FAF8F4]' : 'text-[#575B63] hover:text-[#141619]'
            }`}
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>Backup & CDN Storage</span>
          </button>
        </div>

        {studioTab === 'editor' && (
          <div className="flex items-center gap-2 bg-[#F2EFE9] p-1 rounded-xl border border-[#141619]/10">
            <button
              type="button"
              onClick={() => setEditorMode('simple')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                editorMode === 'simple'
                  ? 'bg-white text-[#141619] shadow-sm'
                  : 'text-[#575B63] hover:text-[#141619]'
              }`}
            >
              Mode Sederhana
            </button>
            <button
              type="button"
              onClick={() => setEditorMode('advanced')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors ${
                editorMode === 'advanced'
                  ? 'bg-[#D9482B] text-white shadow-sm'
                  : 'text-[#575B63] hover:text-[#141619]'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Mode Lanjutan (Pro + APE)</span>
            </button>
          </div>
        )}
      </div>

      {/* Role & Policy Alerts */}
      {!profile && (
        <div className="p-4 bg-[#F2EFE9] border border-[#141619]/15 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#141619]">
            Masuk dengan akun Google berizin Developer/Admin untuk menyimpan & menerbitkan buku.
          </p>
          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            className="px-4 py-2 text-xs font-medium bg-[#141619] text-white rounded-lg cursor-pointer"
          >
            {copy.signInGoogle}
          </button>
        </div>
      )}

      {profile && !canPublish && (
        <div className="p-4 bg-[#FEF3C7] border border-[#B45309]/25 rounded-xl text-sm text-[#92400E]">
          Peran akun Anda saat ini adalah <strong>{profile.role}</strong>. Anda dapat mengajukan upgrade ke Developer lewat menu <strong>Peringkat & Profil → Ajukan Akses Developer</strong>.
        </div>
      )}

      {profile?.role === 'developer' && capabilities.bookPublishPolicy === 'admin_only' && (
        <div className="p-3.5 bg-[#FEE2E2] border border-[#B91C1C]/25 rounded-xl text-xs text-[#7F1D1D]">
          Kebijakan Admin saat ini: Hanya Admin Server yang diizinkan membuat/mengunggah buku baru.
        </div>
      )}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl text-sm border ${
            feedback.type === 'ok'
              ? 'bg-[#ECFDF5] border-[#15803D]/25 text-[#14532D]'
              : 'bg-[#FEE2E2] border-[#B91C1C]/25 text-[#7F1D1D]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {busyMsg && <div className="text-xs font-mono-tabular text-[#D9482B]">{busyMsg}</div>}

      {/* TAB: IMPORTER */}
      {studioTab === 'importer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleConvertDocuments}
            className="lg:col-span-7 bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#D9482B]" />
                <span>Multi-File Document to Comic Importer</span>
              </h2>
              <p className="text-xs text-[#575B63] mt-1 leading-relaxed">
                Unggah berkas <span className="font-mono-tabular">.pdf, .epub, .docx, .doc, .pptx, .ppt, .rtf, .txt, .md, .html</span> untuk diubah menjadi halaman komik flipbook 3D.
              </p>
            </div>

            <div className="bg-[#FAF8F4] border border-dashed border-[#141619]/25 rounded-xl p-4 space-y-2">
              <input
                type="file"
                multiple
                accept=".pdf,.epub,.rtf,.doc,.docx,.ppt,.pptx,.txt,.md,.html,.htm"
                onChange={(e) => setDocFiles(Array.from(e.target.files || []))}
                className="block w-full text-xs text-[#575B63] file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#141619] file:text-[#FAF8F4]"
              />
              {docFiles.length > 0 && (
                <div className="text-xs font-mono-tabular text-[#141619] pt-1">
                  Dipilih ({docFiles.length}): {docFiles.map((f) => f.name).join(', ')}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#575B63]">Metode Konversi Dokumen</label>
              <div className={`grid grid-cols-1 ${capabilities.effectiveDocAiEnabled ? 'sm:grid-cols-2' : ''} gap-2.5`}>
                <button
                  type="button"
                  onClick={() => setDocMode('direct')}
                  className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    effectiveDocMode === 'direct'
                      ? 'bg-[#141619] text-[#FAF8F4] border-[#141619]'
                      : 'bg-[#FAF8F4] text-[#141619] border-[#141619]/15'
                  }`}
                >
                  <div className="text-xs font-semibold">Konversi Langsung (Tanpa AI)</div>
                  <p className="text-[11px] opacity-80 mt-1">
                    Ekstrak halaman, bab, dan slide secara langsung tanpa kuota AI.
                  </p>
                </button>

                {capabilities.effectiveDocAiEnabled && (
                  <button
                    type="button"
                    onClick={() => setDocMode('ai_summary')}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      effectiveDocMode === 'ai_summary'
                        ? 'bg-[#D9482B] text-white border-[#D9482B]'
                        : 'bg-[#FAF8F4] text-[#141619] border-[#141619]/15'
                    }`}
                  >
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Rangkum & Susun AI Gemma 3</span>
                    </div>
                    <p className="text-[11px] opacity-90 mt-1">
                      Meringkas dokumen panjang menjadi panel komik berdialog & pilihan cabang.
                    </p>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Layout Halaman</label>
                <select
                  value={docLayout}
                  onChange={(e) => setDocLayout(e.target.value as PageLayoutType)}
                  className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                >
                  <option value="split-2">Split Vertikal (2 Panel)</option>
                  <option value="single">Single Full (1 Panel)</option>
                  <option value="grid-3">Grid Editorial (3 Panel)</option>
                  <option value="comic-4">Komik Klasik (4 Panel)</option>
                  <option value="grid-6">Grid 6 Panel</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Rasio Aspek</label>
                <select
                  value={docAspect}
                  onChange={(e) => setDocAspect(e.target.value as AspectRatioOption)}
                  className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                >
                  {ASPECT_RATIOS.map((ar) => (
                    <option key={ar} value={ar}>
                      {ar}
                    </option>
                  ))}
                </select>
              </div>
              {capabilities.effectiveDocAiEnabled && effectiveDocMode === 'ai_summary' && (
                <div>
                  <label className="block text-xs text-[#575B63] mb-1">Model Gemma 3</label>
                  <select
                    value={docGemmaModel}
                    onChange={(e) => setDocGemmaModel(e.target.value as GemmaModelVariant)}
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  >
                    <option value="gemma-3-4b-it">Gemma 3 · 4B (Cepat & Irit)</option>
                    <option value="gemma-3-27b-it">Gemma 3 · 27B (Dalam)</option>
                  </select>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={docFiles.length === 0 || Boolean(busyMsg)}
              className="w-full py-2.5 text-xs font-semibold bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] disabled:opacity-50 cursor-pointer"
            >
              Konversi Dokumen ke Komik Flipbook
            </button>
          </form>

          <div className="lg:col-span-5 bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold flex items-center gap-2">
              <FileUp className="w-5 h-5 text-[#D9482B]" />
              <span>Arsip Flipbook Kustom (.ifbk)</span>
            </h2>
            <p className="text-xs text-[#575B63] leading-relaxed">
              Format <span className="font-mono-tabular font-semibold">.ifbk</span> membundel metadata, kustomisasi buku, halaman bercabang, modul APE, text box, serta aset dengan checksum SHA-256.
            </p>
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={() => ifbkFileInputRef.current?.click()}
                className="w-full py-2.5 px-4 text-xs font-semibold bg-[#141619] text-[#FAF8F4] rounded-lg hover:bg-[#2A2D33] flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
                <span>Pilih & Impor File .ifbk</span>
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => void handleExportIfbk(editingId, title)}
                  className="w-full py-2.5 px-4 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/20 rounded-lg hover:bg-[#E7E2D8] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Ekspor Proyek Aktif ke .ifbk</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: BACKUP */}
      {studioTab === 'backup' && (
        <BackupManagerPanel
          mode="developer"
          lang={lang}
          comics={comics}
          onComicsRestored={onRefreshComics}
        />
      )}

      {/* TAB: VISUAL EDITOR + CUSTOMIZATION + EDTECH APE */}
      {studioTab === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Rail: Projects, Book Identity, Cover Colors & Backsound, CDN Push Target */}
          <div className="lg:col-span-4 space-y-5">
            <div className="bg-[#F2EFE9] border border-[#141619]/10 rounded-xl p-4 space-y-3">
              <h2 className="font-display text-base font-semibold">Daftar Proyek Komik & APE</h2>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {comics.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void loadComicIntoEditor(c.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      editingId === c.id
                        ? 'bg-[#141619] text-[#FAF8F4]'
                        : 'bg-[#FAF8F4] hover:bg-[#E7E2D8] text-[#141619]'
                    }`}
                  >
                    <span className="truncate font-medium">{c.title}</span>
                    <span className="text-[11px] font-mono-tabular opacity-75 shrink-0">
                      {c.status} · {c.pageCount ?? 0}p
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Book Identity & Direct CDN Cover Upload */}
            <div className="bg-[#F2EFE9] border border-[#141619]/10 rounded-xl p-4 space-y-3">
              <h2 className="font-display text-base font-semibold">Identitas Buku</h2>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Judul Komik / Bahan Ajar</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ekspedisi Logika & Sains SD"
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Genre / Kategori</label>
                <input
                  type="text"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  placeholder="Edukasi STEM & Coding SD"
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Sinopsis</label>
                <textarea
                  rows={2}
                  value={synopsis}
                  onChange={(e) => setSynopsis(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#575B63] mb-1">Sampul Buku (Preset / Upload CDN)</label>
                <div className="flex gap-2">
                  <select
                    value={STUDIO_PRESET_ART.some((a) => a.url === coverImageUrl) ? coverImageUrl : ''}
                    onChange={(e) => e.target.value && setCoverImageUrl(e.target.value)}
                    className="flex-1 px-2.5 py-2 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  >
                    <option value="">{coverImageUrl ? 'Custom CDN Cover Aktif' : 'Pilih Preset...'}</option>
                    {STUDIO_PRESET_ART.map((art) => (
                      <option key={art.url} value={art.url}>
                        {art.label}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#141619] text-white text-xs font-semibold cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" /> CDN
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void pushFileToCdn(f, (url) => setCoverImageUrl(url));
                      }}
                    />
                  </label>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#141619] pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowUserStoryFork}
                  onChange={(e) => setAllowUserStoryFork(e.target.checked)}
                  className="accent-[#D9482B]"
                />
                <span>Izinkan pemain menulis cabang cerita lanjutan</span>
              </label>
            </div>

            {/* Book Customization: Colors + Audio + Transitions */}
            <div className="bg-[#F2EFE9] border border-[#141619]/10 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold flex items-center gap-1.5">
                  <Palette className="w-4 h-4 text-[#D9482B]" />
                  <span>Kustomisasi Sampul & Audio</span>
                </h2>
                <span className="text-[10px] font-mono text-[#575B63] uppercase">{editorMode}</span>
              </div>

              {/* Cover presets (Available in both Simple & Advanced) */}
              <div className="grid grid-cols-2 gap-1.5">
                {COVER_THEME_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() =>
                      setCustomization((prev) => ({
                        ...prev,
                        coverColor: preset.coverColor,
                        spineColor: preset.spineColor,
                        accentColor: preset.accentColor,
                      }))
                    }
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#FAF8F4] border border-[#141619]/12 text-[11px] font-medium hover:border-[#D9482B] cursor-pointer"
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/20"
                      style={{ backgroundColor: preset.coverColor }}
                    />
                    <span className="truncate">{preset.name}</span>
                  </button>
                ))}
              </div>

              {editorMode === 'advanced' && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <label className="text-[11px] text-[#575B63] space-y-1">
                    <span>Sampul 3D</span>
                    <input
                      type="color"
                      value={customization.coverColor}
                      onChange={(e) =>
                        setCustomization((p) => ({ ...p, coverColor: e.target.value }))
                      }
                      className="w-full h-8 rounded cursor-pointer border border-[#DCD6C8]"
                    />
                  </label>
                  <label className="text-[11px] text-[#575B63] space-y-1">
                    <span>Punggung Buku</span>
                    <input
                      type="color"
                      value={customization.spineColor}
                      onChange={(e) =>
                        setCustomization((p) => ({ ...p, spineColor: e.target.value }))
                      }
                      className="w-full h-8 rounded cursor-pointer border border-[#DCD6C8]"
                    />
                  </label>
                  <label className="text-[11px] text-[#575B63] space-y-1">
                    <span>Aksen / Logam</span>
                    <input
                      type="color"
                      value={customization.accentColor}
                      onChange={(e) =>
                        setCustomization((p) => ({ ...p, accentColor: e.target.value }))
                      }
                      className="w-full h-8 rounded cursor-pointer border border-[#DCD6C8]"
                    />
                  </label>
                  <label className="text-[11px] text-[#575B63] space-y-1">
                    <span>Kertas Halaman</span>
                    <input
                      type="color"
                      value={customization.paperColor}
                      onChange={(e) =>
                        setCustomization((p) => ({ ...p, paperColor: e.target.value }))
                      }
                      className="w-full h-8 rounded cursor-pointer border border-[#DCD6C8]"
                    />
                  </label>
                  <label className="text-[11px] text-[#575B63] space-y-1">
                    <span>Teks & Bingkai</span>
                    <input
                      type="color"
                      value={customization.textColor}
                      onChange={(e) =>
                        setCustomization((p) => ({ ...p, textColor: e.target.value }))
                      }
                      className="w-full h-8 rounded cursor-pointer border border-[#DCD6C8]"
                    />
                  </label>
                  <label className="text-[11px] text-[#575B63] space-y-1">
                    <span>Gaya Huruf</span>
                    <select
                      value={customization.fontTheme}
                      onChange={(e) =>
                        setCustomization((p) => ({
                          ...p,
                          fontTheme: e.target.value as BookCustomization['fontTheme'],
                        }))
                      }
                      className="w-full h-8 px-1.5 text-[11px] bg-[#FAF8F4] border border-[#DCD6C8] rounded"
                    >
                      <option value="editorial">Editorial Serif</option>
                      <option value="modern-sans">Modern Sans</option>
                      <option value="playful-edu">Playful Edu</option>
                    </select>
                  </label>
                </div>
              )}

              {/* Backsound + Click SFX + Page Transition */}
              <div className="space-y-2.5 pt-2 border-t border-[#141619]/10">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[#575B63] mb-1">
                    <Music className="w-3.5 h-3.5 text-[#D9482B]" /> Backsound Buku
                  </label>
                  <select
                    value={customization.backsoundPreset}
                    onChange={(e) =>
                      setCustomization((p) => ({
                        ...p,
                        backsoundPreset: e.target.value as BacksoundPreset,
                      }))
                    }
                    className="w-full px-2.5 py-2 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  >
                    <option value="none">Tanpa Backsound</option>
                    <option value="batavia-noir">Batavia Noir (Misteri Kalem)</option>
                    <option value="sky-adventure">Sky Adventure (Petualangan)</option>
                    <option value="stem-focus">STEM Focus (Belajar & Fokus)</option>
                    <option value="playful-sd">Playful SD (Ceria Anak)</option>
                    <option value="custom-url">Audio Kustom (Upload ke CDN)</option>
                  </select>
                </div>

                {customization.backsoundPreset === 'custom-url' && (
                  <div className="space-y-1.5">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={customization.backsoundUrl || ''}
                        onChange={(e) =>
                          setCustomization((p) => ({ ...p, backsoundUrl: e.target.value }))
                        }
                        placeholder="URL MP3/OGG atau klik Upload CDN..."
                        className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                      />
                      <label className="px-2.5 py-1.5 rounded-lg bg-[#141619] text-white text-[11px] font-semibold cursor-pointer">
                        Upload Audio
                        <input
                          type="file"
                          accept="audio/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              void pushFileToCdn(f, (url) =>
                                setCustomization((p) => ({ ...p, backsoundUrl: url })),
                              );
                            }
                          }}
                        />
                      </label>
                    </div>
                    {audioAssetsOnly.length > 0 && (
                      <select
                        value=""
                        onChange={(e) =>
                          e.target.value &&
                          setCustomization((p) => ({ ...p, backsoundUrl: e.target.value }))
                        }
                        className="w-full px-2 py-1 text-[11px] bg-white border border-[#DCD6C8] rounded"
                      >
                        <option value="">Pilih Audio dari CDN Vault ({audioAssetsOnly.length})...</option>
                        {audioAssetsOnly.map((a) => (
                          <option key={a.assetKey} value={a.proxyUrl}>
                            {a.fileName} ({a.provider})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#575B63] mb-1">Suara Klik / Flip</label>
                    <select
                      value={customization.clickSfx}
                      onChange={(e) =>
                        setCustomization((p) => ({
                          ...p,
                          clickSfx: e.target.value as ClickSfxPreset,
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    >
                      <option value="paper-crisp">Kertas Klasik</option>
                      <option value="wood-tap">Ketuk Kayu</option>
                      <option value="chime-soft">Lonceng Lembut</option>
                      <option value="arcade-pop">Pop Edukatif</option>
                      <option value="silent">Bisu</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#575B63] mb-1">Animasi Transisi</label>
                    <select
                      value={customization.transitionStyle}
                      onChange={(e) =>
                        setCustomization((p) => ({
                          ...p,
                          transitionStyle: e.target.value as TransitionStyle,
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    >
                      <option value="curl-classic">Lengkung Klasik 3D</option>
                      <option value="fade-cinematic">Fade Sinematik</option>
                      <option value="zoom-focus">Zoom Dinamis</option>
                      <option value="slide-snap">Geser Cepat</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* Automated Push & Fetch CDN Destination Selector */}
            <div className="bg-[#141619] text-[#FAF8F4] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#F59E0B] uppercase tracking-wider">
                  Push & Fetch CDN Target
                </span>
                <span className="text-[11px] font-mono text-[#9CA3AF]">
                  Edge Hits: {cdnCacheHitCount}
                </span>
              </div>
              <select
                value={selectedCdnTargetId}
                onChange={(e) => setSelectedCdnTargetId(Number(e.target.value) || '')}
                className="w-full px-2.5 py-2 text-xs bg-[#202228] border border-white/15 rounded-lg text-white"
              >
                <option value="">Default Local CDN + Edge Cache</option>
                {cdnTargets.map((tgt) => (
                  <option key={tgt.id} value={tgt.id}>
                    {tgt.name} ({tgt.provider})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#D1D5DB] leading-relaxed">
                Media ke Google Drive CDN otomatis diset <strong>Public View (Anyone with link)</strong> & disajikan melalui Edge Cache terpadu agar bebas limit harian.
              </p>
            </div>
          </div>

          {/* Right Main Visual Canvas + Drag-and-Drop Panels + TextBox WYSIWYG + EduBlocks */}
          <div className="lg:col-span-8 space-y-5">
            {/* Page Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {pages.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActivePageIdx(idx)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-mono-tabular whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                    idx === activePageIdx
                      ? 'bg-[#141619] text-[#FAF8F4] border-[#141619]'
                      : 'bg-[#F2EFE9] text-[#141619] border-[#141619]/15 hover:bg-[#E7E2D8]'
                  }`}
                >
                  Hal. {p.pageNumber}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  const nextNum = pages.length + 1;
                  setPages((prev) => [...prev, createBlankPage(nextNum)]);
                  setActivePageIdx(pages.length);
                }}
                className="px-3 py-2 rounded-lg text-xs font-medium bg-[#FAF8F4] border border-dashed border-[#141619]/30 hover:border-[#D9482B] text-[#D9482B] whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Halaman</span>
              </button>
            </div>

            {activePage && (
              <div className="bg-[#F2EFE9] border border-[#141619]/10 rounded-xl p-5 space-y-5">
                {capabilities.aiMasterEnabled && (
                  <div className="flex flex-col sm:flex-row gap-2 pb-4 border-b border-[#141619]/10">
                    <input
                      type="text"
                      value={draftPrompt}
                      onChange={(e) => setDraftPrompt(e.target.value)}
                      placeholder="Ide adegan cepat untuk halaman ini (Gemini 3.1 Flash Lite)..."
                      className="flex-1 px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAiDraftPage()}
                      className="px-4 py-2 text-xs font-medium bg-[#141619] text-white rounded-lg hover:bg-[#2A2D33] flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#D9482B]" />
                      <span>Susun Halaman AI</span>
                    </button>
                  </div>
                )}

                {/* Chapter Header, Multi-Grid Mode & Page Transition */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6">
                    <label className="block text-xs text-[#575B63] mb-1">Judul Bab / Halaman</label>
                    <input
                      type="text"
                      value={activePage.chapterTitle}
                      onChange={(e) =>
                        updateActivePage((p) => ({ ...p, chapterTitle: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs text-[#575B63] mb-1">Mode Grid Gambar</label>
                    <select
                      value={activePage.layoutType}
                      onChange={(e) => handleApplyGridPreset(e.target.value as PageLayoutType)}
                      className="w-full px-3 py-2 text-xs font-semibold bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    >
                      <option value="single">1 Gambar (Full)</option>
                      <option value="split-2">2 Gambar (Split)</option>
                      <option value="grid-3">3 Gambar (Grid)</option>
                      <option value="comic-4">4 Gambar (2×2)</option>
                      <option value="grid-6">6 Gambar (2×3)</option>
                      {editorMode === 'advanced' && (
                        <option value="custom-dnd">Bebas Drag & Posisi (Custom)</option>
                      )}
                    </select>
                  </div>
                  {editorMode === 'advanced' && (
                    <div className="sm:col-span-3">
                      <label className="block text-xs text-[#575B63] mb-1">Transisi Halaman</label>
                      <select
                        value={activePage.transitionStyle || customization.transitionStyle}
                        onChange={(e) =>
                          updateActivePage((p) => ({
                            ...p,
                            transitionStyle: e.target.value as TransitionStyle,
                          }))
                        }
                        className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                      >
                        <option value="curl-classic">Lengkung 3D</option>
                        <option value="fade-cinematic">Fade Sinematik</option>
                        <option value="zoom-focus">Zoom Dinamis</option>
                        <option value="slide-snap">Geser Cepat</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* VISUAL DRAG & DROP MINIATURE GRID CANVAS */}
                <div className="bg-white rounded-xl border border-[#DCD6C8] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-bold text-[#141619] flex items-center gap-1.5">
                      <Grid className="w-4 h-4 text-[#D9482B]" />
                      Kanvas Visual Drag & Drop (Seret kartu panel untuk menukar urutan)
                    </span>
                    <span className="text-[11px] font-mono text-[#575B63]">
                      {activePage.panels.length} Panel · {(activePage.textBoxes || []).length} TextBox ·{' '}
                      {(activePage.eduBlocks || []).length} Modul APE
                    </span>
                  </div>

                  <div
                    className={`grid gap-2 ${
                      activePage.layoutType === 'single'
                        ? 'grid-cols-1'
                        : activePage.layoutType === 'grid-6'
                          ? 'grid-cols-2 sm:grid-cols-3'
                          : 'grid-cols-2'
                    }`}
                  >
                    {activePage.panels.map((pan, idx) => (
                      <div
                        key={pan.id}
                        draggable
                        onDragStart={() => setDragPanelIdx(idx)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => handlePanelDrop(idx)}
                        className={`relative rounded-lg border-2 overflow-hidden h-28 bg-[#141619] cursor-grab active:cursor-grabbing transition-all ${
                          dragPanelIdx === idx
                            ? 'border-[#D9482B] opacity-60 scale-95'
                            : 'border-[#141619]/20 hover:border-[#D9482B]'
                        }`}
                      >
                        {pan.imageUrl && (
                          <img
                            src={pan.imageUrl}
                            alt={pan.caption}
                            className="w-full h-full object-cover opacity-85"
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40 p-2 flex flex-col justify-between">
                          <div className="flex items-center justify-between text-[10px] font-mono text-white">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/60">
                              <GripVertical className="w-3 h-3" /> #{idx + 1}
                            </span>
                            <label className="px-1.5 py-0.5 rounded bg-[#D9482B] text-white cursor-pointer hover:bg-[#b83b22]">
                              + CDN
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) {
                                    void pushFileToCdn(f, (url) =>
                                      updateActivePage((p) => ({
                                        ...p,
                                        panels: p.panels.map((item, pi) =>
                                          pi === idx ? { ...item, imageUrl: url } : item,
                                        ),
                                      })),
                                    );
                                  }
                                }}
                              />
                            </label>
                          </div>
                          <p className="text-[11px] text-white font-medium line-clamp-1">
                            {pan.caption || 'Tanpa keterangan'}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Panel Details + Direct CDN Upload / Picker */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Detail Panel Gambar</h3>
                    <div className="flex items-center gap-2">
                      <select
                        value={artAspect}
                        onChange={(e) => setArtAspect(e.target.value as AspectRatioOption)}
                        className="px-2.5 py-1.5 text-xs font-mono-tabular bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                      >
                        {ASPECT_RATIOS.map((ar) => (
                          <option key={ar} value={ar}>
                            Rasio {ar}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          updateActivePage((p) => ({
                            ...p,
                            panels: [
                              ...p.panels,
                              {
                                id: `pan-${Date.now()}`,
                                caption: 'Panel baru',
                                speaker: 'Narator',
                                dialogue: '...',
                                aspectRatio: artAspect,
                                sceneTheme: 'custom',
                                x: 4,
                                y: 4,
                                w: 46,
                                h: 40,
                              },
                            ],
                          }))
                        }
                        className="px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Tambah Panel
                      </button>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={artPrompt}
                    onChange={(e) => setArtPrompt(e.target.value)}
                    placeholder="Prompt ilustrasi panel (untuk tombol Buat Ilustrasi di panel)..."
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                  />

                  <div className="space-y-3">
                    {activePage.panels.map((panel, pIdx) => (
                      <div
                        key={panel.id}
                        className="p-3.5 bg-[#FAF8F4] border border-[#141619]/12 rounded-xl space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-mono-tabular font-semibold text-[#575B63]">
                            Panel {pIdx + 1} · {panel.aspectRatio || '4:3'}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="px-2.5 py-1 text-xs font-semibold bg-[#141619] text-white rounded-md cursor-pointer flex items-center gap-1">
                              <Upload className="w-3 h-3" /> Push CDN
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) {
                                    void pushFileToCdn(f, (url) =>
                                      updateActivePage((p) => ({
                                        ...p,
                                        panels: p.panels.map((pan, i) =>
                                          i === pIdx ? { ...pan, imageUrl: url } : pan,
                                        ),
                                      })),
                                    );
                                  }
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => void handleComposePanelArt(pIdx)}
                              className="px-2.5 py-1 text-xs font-medium bg-[#F2EFE9] border border-[#141619]/15 rounded-md hover:bg-[#E7E2D8] flex items-center gap-1 cursor-pointer"
                            >
                              <ImageIcon className="w-3.5 h-3.5 text-[#D9482B]" />
                              <span>Ilustrasi Prosedural</span>
                            </button>
                            {activePage.panels.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateActivePage((p) => ({
                                    ...p,
                                    panels: p.panels.filter((_, i) => i !== pIdx),
                                  }))
                                }
                                className="p-1 text-[#B91C1C] hover:bg-[#FEE2E2] rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={panel.caption}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                panels: p.panels.map((pan, i) =>
                                  i === pIdx ? { ...pan, caption: e.target.value } : pan,
                                ),
                              }))
                            }
                            placeholder="Narasi / Keterangan"
                            className="sm:col-span-3 px-2.5 py-1.5 text-sm bg-[#F2EFE9] border border-[#141619]/10 rounded-lg"
                          />
                          <input
                            type="text"
                            value={panel.speaker || ''}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                panels: p.panels.map((pan, i) =>
                                  i === pIdx ? { ...pan, speaker: e.target.value } : pan,
                                ),
                              }))
                            }
                            placeholder="Tokoh"
                            className="px-2.5 py-1.5 text-sm bg-[#F2EFE9] border border-[#141619]/10 rounded-lg"
                          />
                          <input
                            type="text"
                            value={panel.dialogue || ''}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                panels: p.panels.map((pan, i) =>
                                  i === pIdx ? { ...pan, dialogue: e.target.value } : pan,
                                ),
                              }))
                            }
                            placeholder="Dialog balon kata"
                            className="sm:col-span-2 px-2.5 py-1.5 text-sm bg-[#F2EFE9] border border-[#141619]/10 rounded-lg"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <select
                            value={panel.imageUrl?.startsWith('data:') ? '' : panel.imageUrl || ''}
                            onChange={(e) =>
                              e.target.value &&
                              updateActivePage((p) => ({
                                ...p,
                                panels: p.panels.map((pan, i) =>
                                  i === pIdx ? { ...pan, imageUrl: e.target.value } : pan,
                                ),
                              }))
                            }
                            className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs bg-[#F2EFE9] border border-[#141619]/10 rounded-lg"
                          >
                            <option value="">Pilih Preset Studio atau Aset CDN Tersimpan...</option>
                            {STUDIO_PRESET_ART.map((art) => (
                              <option key={art.url} value={art.url}>
                                {art.label}
                              </option>
                            ))}
                            {imageAssetsOnly.map((asset) => (
                              <option key={asset.assetKey} value={asset.proxyUrl}>
                                [CDN · {asset.provider}] {asset.fileName}
                              </option>
                            ))}
                          </select>
                        </div>

                        {editorMode === 'advanced' && activePage.layoutType === 'custom-dnd' && (
                          <div className="grid grid-cols-4 gap-2 pt-1 border-t border-[#DCD6C8] text-[11px] font-mono">
                            <label>
                              X% ({panel.x ?? 0})
                              <input
                                type="range"
                                min={0}
                                max={80}
                                value={panel.x ?? 0}
                                onChange={(e) =>
                                  updateActivePage((p) => ({
                                    ...p,
                                    panels: p.panels.map((pan, i) =>
                                      i === pIdx ? { ...pan, x: Number(e.target.value) } : pan,
                                    ),
                                  }))
                                }
                                className="w-full"
                              />
                            </label>
                            <label>
                              Y% ({panel.y ?? 0})
                              <input
                                type="range"
                                min={0}
                                max={80}
                                value={panel.y ?? 0}
                                onChange={(e) =>
                                  updateActivePage((p) => ({
                                    ...p,
                                    panels: p.panels.map((pan, i) =>
                                      i === pIdx ? { ...pan, y: Number(e.target.value) } : pan,
                                    ),
                                  }))
                                }
                                className="w-full"
                              />
                            </label>
                            <label>
                              Lebar% ({panel.w ?? 48})
                              <input
                                type="range"
                                min={20}
                                max={100}
                                value={panel.w ?? 48}
                                onChange={(e) =>
                                  updateActivePage((p) => ({
                                    ...p,
                                    panels: p.panels.map((pan, i) =>
                                      i === pIdx ? { ...pan, w: Number(e.target.value) } : pan,
                                    ),
                                  }))
                                }
                                className="w-full"
                              />
                            </label>
                            <label>
                              Tinggi% ({panel.h ?? 40})
                              <input
                                type="range"
                                min={20}
                                max={100}
                                value={panel.h ?? 40}
                                onChange={(e) =>
                                  updateActivePage((p) => ({
                                    ...p,
                                    panels: p.panels.map((pan, i) =>
                                      i === pIdx ? { ...pan, h: Number(e.target.value) } : pan,
                                    ),
                                  }))
                                }
                                className="w-full"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* MANUAL WYSIWYG TEXT BOXES SECTION */}
                <div className="pt-4 border-t border-[#141619]/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold flex items-center gap-1.5">
                      <Type className="w-4 h-4 text-[#D9482B]" />
                      <span>Kotak Teks Manual (WYSIWYG Text Box)</span>
                    </h3>
                    <button
                      type="button"
                      onClick={addTextBox}
                      className="px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Tambah Text Box
                    </button>
                  </div>

                  {(activePage.textBoxes || []).map((tb, tbIdx) => (
                    <div
                      key={tb.id}
                      className="p-3.5 bg-[#FAF8F4] border border-[#DCD6C8] rounded-xl space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-[#575B63]">
                          Text Box #{tbIdx + 1} (X:{tb.x}% · Y:{tb.y}% · W:{tb.width}%)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePage((p) => ({
                              ...p,
                              textBoxes: (p.textBoxes || []).filter((_, i) => i !== tbIdx),
                            }))
                          }
                          className="p-1 text-[#B91C1C] hover:bg-[#FEE2E2] rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <RichTextEditor
                        value={tb.htmlContent}
                        onChange={(html) =>
                          updateActivePage((p) => ({
                            ...p,
                            textBoxes: (p.textBoxes || []).map((item, i) =>
                              i === tbIdx ? { ...item, htmlContent: html } : item,
                            ),
                          }))
                        }
                        minHeightClass="min-h-[85px]"
                      />

                      {editorMode === 'advanced' && (
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                          <label>
                            Posisi X% ({tb.x})
                            <input
                              type="range"
                              min={0}
                              max={75}
                              value={tb.x}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  textBoxes: (p.textBoxes || []).map((item, i) =>
                                    i === tbIdx ? { ...item, x: Number(e.target.value) } : item,
                                  ),
                                }))
                              }
                              className="w-full"
                            />
                          </label>
                          <label>
                            Posisi Y% ({tb.y})
                            <input
                              type="range"
                              min={0}
                              max={82}
                              value={tb.y}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  textBoxes: (p.textBoxes || []).map((item, i) =>
                                    i === tbIdx ? { ...item, y: Number(e.target.value) } : item,
                                  ),
                                }))
                              }
                              className="w-full"
                            />
                          </label>
                          <label>
                            Lebar% ({tb.width})
                            <input
                              type="range"
                              min={25}
                              max={98}
                              value={tb.width}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  textBoxes: (p.textBoxes || []).map((item, i) =>
                                    i === tbIdx ? { ...item, width: Number(e.target.value) } : item,
                                  ),
                                }))
                              }
                              className="w-full"
                            />
                          </label>
                          <label>
                            Latar Kotak
                            <input
                              type="color"
                              value={tb.bgColor || '#FFFAEB'}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  textBoxes: (p.textBoxes || []).map((item, i) =>
                                    i === tbIdx ? { ...item, bgColor: e.target.value } : item,
                                  ),
                                }))
                              }
                              className="w-full h-7 rounded border border-[#DCD6C8]"
                            />
                          </label>
                          <label>
                            Garis Tepi
                            <select
                              value={tb.borderStyle || 'solid'}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  textBoxes: (p.textBoxes || []).map((item, i) =>
                                    i === tbIdx
                                      ? {
                                          ...item,
                                          borderStyle: e.target.value as PageTextBox['borderStyle'],
                                        }
                                      : item,
                                  ),
                                }))
                              }
                              className="w-full h-7 px-1.5 bg-white border border-[#DCD6C8] rounded"
                            >
                              <option value="solid">Solid</option>
                              <option value="dashed">Putus-putus</option>
                              <option value="none">Tanpa Garis</option>
                            </select>
                          </label>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* EDTECH APE BLOCKS BUILDER (MATH BASIC & ADVANCED, QUIZ, CODING SD) */}
                <div className="pt-4 border-t border-[#141619]/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold flex items-center gap-1.5">
                      <Bot className="w-4 h-4 text-[#0EA5E9]" />
                      <span>Modul APE Edukatif (Matematika · Kuis · Coding SD)</span>
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => addEduBlock('math')}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#DCD6C8] rounded-lg hover:border-[#0EA5E9] flex items-center gap-1 cursor-pointer"
                      >
                        <Calculator className="w-3.5 h-3.5 text-[#0EA5E9]" /> + Matematika
                      </button>
                      <button
                        type="button"
                        onClick={() => addEduBlock('quiz')}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#DCD6C8] rounded-lg hover:border-[#D9482B] flex items-center gap-1 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-[#D9482B]" /> + Kuis
                      </button>
                      <button
                        type="button"
                        onClick={() => addEduBlock('coding_sd')}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#DCD6C8] rounded-lg hover:border-[#10B981] flex items-center gap-1 cursor-pointer"
                      >
                        <Code2 className="w-3.5 h-3.5 text-[#10B981]" /> + Coding SD
                      </button>
                    </div>
                  </div>

                  {(activePage.eduBlocks || []).map((eb, ebIdx) => (
                    <div
                      key={eb.id}
                      className="p-4 bg-white border border-[#DCD6C8] rounded-xl space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-[#0EA5E9] uppercase">
                          {eb.type === 'math'
                            ? 'Operasi Matematika'
                            : eb.type === 'coding_sd'
                              ? 'Coding Blok SD'
                              : 'Kuis Interaktif'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePage((p) => ({
                              ...p,
                              eduBlocks: (p.eduBlocks || []).filter((_, i) => i !== ebIdx),
                            }))
                          }
                          className="p-1 text-[#B91C1C] hover:bg-[#FEE2E2] rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={eb.title}
                          onChange={(e) =>
                            updateActivePage((p) => ({
                              ...p,
                              eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                i === ebIdx ? { ...item, title: e.target.value } : item,
                              ),
                            }))
                          }
                          placeholder="Judul Tantangan"
                          className="sm:col-span-2 px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                        />
                        <select
                          value={eb.difficulty}
                          onChange={(e) =>
                            updateActivePage((p) => ({
                              ...p,
                              eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                i === ebIdx
                                  ? { ...item, difficulty: e.target.value as 'dasar' | 'lanjutan' }
                                  : item,
                              ),
                            }))
                          }
                          className="px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                        >
                          <option value="dasar">Tingkat Dasar (SD)</option>
                          <option value="lanjutan">Tingkat Lanjutan (SMP/SMA)</option>
                        </select>
                      </div>

                      {eb.type === 'math' && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={eb.formula || ''}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                  i === ebIdx ? { ...item, formula: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="Rumus (mis. ∫ 2x dx atau 24×3)"
                            className="sm:col-span-2 px-2.5 py-1.5 text-xs font-mono bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                          />
                          <input
                            type="text"
                            value={eb.expectedAnswer || ''}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                  i === ebIdx ? { ...item, expectedAnswer: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="Kunci Jawaban"
                            className="px-2.5 py-1.5 text-xs font-mono bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                          />
                          <input
                            type="text"
                            value={eb.promptText || ''}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                  i === ebIdx ? { ...item, promptText: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="Soal cerita matematika..."
                            className="sm:col-span-3 px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                          />
                        </div>
                      )}

                      {eb.type === 'quiz' && (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={eb.question || ''}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                  i === ebIdx ? { ...item, question: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="Pertanyaan Kuis..."
                            className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={(eb.options || []).join(' | ')}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                    i === ebIdx
                                      ? {
                                          ...item,
                                          options: e.target.value.split('|').map((s) => s.trim()),
                                        }
                                      : item,
                                  ),
                                }))
                              }
                              placeholder="Opsi dipisah | (A | B | C)"
                              className="px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                            />
                            <input
                              type="number"
                              min={0}
                              value={eb.correctIndex ?? 0}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                    i === ebIdx
                                      ? { ...item, correctIndex: Number(e.target.value) || 0 }
                                      : item,
                                  ),
                                }))
                              }
                              placeholder="Indeks Benar (0 = pertama)"
                              className="px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                            />
                          </div>
                        </div>
                      )}

                      {eb.type === 'coding_sd' && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={eb.storyMission || ''}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                  i === ebIdx ? { ...item, storyMission: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="Cerita Misi Robot Lumi..."
                            className="sm:col-span-3 px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded-lg"
                          />
                          <label className="text-[11px] text-[#575B63]">
                            Target X (0-3)
                            <input
                              type="number"
                              min={0}
                              max={4}
                              value={eb.goalPos?.x ?? 2}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                    i === ebIdx
                                      ? {
                                          ...item,
                                          goalPos: {
                                            x: Number(e.target.value) || 0,
                                            y: item.goalPos?.y ?? 1,
                                          },
                                        }
                                      : item,
                                  ),
                                }))
                              }
                              className="w-full px-2 py-1 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded"
                            />
                          </label>
                          <label className="text-[11px] text-[#575B63]">
                            Target Y (0-3)
                            <input
                              type="number"
                              min={0}
                              max={4}
                              value={eb.goalPos?.y ?? 1}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                    i === ebIdx
                                      ? {
                                          ...item,
                                          goalPos: {
                                            x: item.goalPos?.x ?? 2,
                                            y: Number(e.target.value) || 0,
                                          },
                                        }
                                      : item,
                                  ),
                                }))
                              }
                              className="w-full px-2 py-1 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded"
                            />
                          </label>
                          <label className="text-[11px] text-[#575B63]">
                            Hadiah XP
                            <input
                              type="number"
                              min={5}
                              max={200}
                              value={eb.xpReward ?? 40}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  eduBlocks: (p.eduBlocks || []).map((item, i) =>
                                    i === ebIdx
                                      ? { ...item, xpReward: Number(e.target.value) || 25 }
                                      : item,
                                  ),
                                }))
                              }
                              className="w-full px-2 py-1 text-xs bg-[#FAF8F4] border border-[#DCD6C8] rounded"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Branching Choices & Ending Toggle */}
                <div className="pt-3 border-t border-[#141619]/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activePage.isEnding}
                        onChange={(e) =>
                          updateActivePage((p) => ({ ...p, isEnding: e.target.checked }))
                        }
                        className="accent-[#D9482B]"
                      />
                      <span>Tandai sebagai Halaman Akhir (Ending)</span>
                    </label>
                    {!activePage.isEnding && (
                      <button
                        type="button"
                        onClick={() =>
                          updateActivePage((p) => ({
                            ...p,
                            choices: [
                              ...p.choices,
                              {
                                id: `ch-${Date.now()}`,
                                label: 'Pilihan baru',
                                targetPageNumber: Math.min(pages.length, p.pageNumber + 1),
                                effectVar: 'petunjuk',
                                effectDelta: 1,
                              },
                            ],
                          }))
                        }
                        className="px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah Pilihan Cabang</span>
                      </button>
                    )}
                  </div>

                  {activePage.isEnding ? (
                    <input
                      type="text"
                      value={activePage.endingLabel || ''}
                      onChange={(e) =>
                        updateActivePage((p) => ({ ...p, endingLabel: e.target.value }))
                      }
                      placeholder="Label Ending (mis. Akhir Bab · Lencana Peneliti)"
                      className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                    />
                  ) : (
                    <div className="space-y-2">
                      {activePage.choices.map((ch, cIdx) => (
                        <div
                          key={ch.id}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[#FAF8F4] p-2.5 rounded-lg border border-[#141619]/10"
                        >
                          <input
                            type="text"
                            value={ch.label}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                choices: p.choices.map((item, i) =>
                                  i === cIdx ? { ...item, label: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="Teks pilihan"
                            className="sm:col-span-6 px-2.5 py-1.5 text-xs bg-[#F2EFE9] border border-[#141619]/10 rounded"
                          />
                          <div className="sm:col-span-3 flex items-center gap-1">
                            <span className="text-[11px] text-[#575B63] shrink-0">Ke Hal.</span>
                            <input
                              type="number"
                              min={1}
                              max={Math.max(1, pages.length)}
                              value={ch.targetPageNumber}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  choices: p.choices.map((item, i) =>
                                    i === cIdx
                                      ? { ...item, targetPageNumber: Number(e.target.value) || 1 }
                                      : item,
                                  ),
                                }))
                              }
                              className="w-full px-2 py-1.5 text-xs font-mono-tabular bg-[#F2EFE9] border border-[#141619]/10 rounded"
                            />
                          </div>
                          <input
                            type="text"
                            value={ch.effectVar || ''}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                choices: p.choices.map((item, i) =>
                                  i === cIdx ? { ...item, effectVar: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="Variabel"
                            className="sm:col-span-2 px-2 py-1.5 text-xs font-mono-tabular bg-[#F2EFE9] border border-[#141619]/10 rounded"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateActivePage((p) => ({
                                ...p,
                                choices: p.choices.filter((_, i) => i !== cIdx),
                              }))
                            }
                            className="sm:col-span-1 p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2] rounded flex justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
