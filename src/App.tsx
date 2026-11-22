import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Feather,
  Globe,
  GraduationCap,
  Maximize2,
  Menu,
  MessageSquare,
  Minimize2,
  Newspaper,
  RotateCcw,
  Search,
  Share2,
  Star,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './lib/authContext';
import { t } from './lib/i18n';
import { soundFx } from './lib/soundFx';
import { Flipbook3DViewport } from './components/Flipbook3DViewport';
import { GemmaGuideDrawer } from './components/GemmaGuideDrawer';
import { StoryForkModal } from './components/StoryForkModal';
import { DeveloperStudio } from './components/DeveloperStudio';
import { AdminConsole } from './components/AdminConsole';
import { BlogNewsView } from './components/BlogNewsView';
import { ReaderProfileLeaderboard } from './components/ReaderProfileLeaderboard';
import { BookReviewsDrawer } from './components/BookReviewsDrawer';
import { InteractiveEduModal } from './components/InteractiveEduModal';
import type {
  ComicBookData,
  ComicChoice,
  ComicPageData,
  UserStoryForkData,
} from './types/comic';

type ViewMode = 'TITLE' | 'CATALOG' | 'PLAYING' | 'BLOG' | 'PROFILE' | 'DEVELOPER' | 'ADMIN';

function InkFrameApp() {
  const {
    profile,
    authError,
    clearAuthError,
    lang,
    setLang,
    loginWithGoogle,
    logout,
    authFetch,
    getAuthHeaders,
    capabilities,
  } = useAuth();
  const copy = t(lang);

  const [view, setView] = useState<ViewMode>('TITLE');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [comics, setComics] = useState<ComicBookData[]>([]);
  const [loadingComics, setLoadingComics] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [openingComicId, setOpeningComicId] = useState<string | null>(null);
  const [activeComic, setActiveComic] = useState<ComicBookData | null>(null);

  // Reader bookmarks & solved interactive edu blocks
  const [bookmarkIds, setBookmarkIds] = useState<number[]>([]);
  const [solvedBlockIds, setSolvedBlockIds] = useState<string[]>([]);

  // Catalog Search & Genre Filtering
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'pages' | 'forks'>('newest');

  // Gameplay state
  const [currentPageNum, setCurrentPageNum] = useState(1);
  const [storyVars, setStoryVars] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<number[]>([1]);
  const [activeForkPage, setActiveForkPage] = useState<ComicPageData | null>(null);
  const [flipTrigger, setFlipTrigger] = useState<{ dir: 'next' | 'prev'; seq: number } | null>(null);

  // Overlays & HUD
  const playerStageRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreenZoom, setIsFullscreenZoom] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [gemmaOpen, setGemmaOpen] = useState(false);
  const [forkOpen, setForkOpen] = useState(false);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [eduOpen, setEduOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [muted, setMuted] = useState(false);
  const [endingDismissed, setEndingDismissed] = useState(false);

  const fetchComics = useCallback(async () => {
    setLoadingComics(true);
    setCatalogError('');
    try {
      const res = await authFetch('/api/comics');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCatalogError(
          data.error ||
            (lang === 'en' ? 'Unable to load comic catalog.' : 'Gagal memuat katalog komik.'),
        );
        return;
      }
      setComics(data.comics || []);
    } catch (err) {
      console.error('Failed to load comics:', err);
      setCatalogError(
        lang === 'en'
          ? 'Connection interrupted while loading catalog. Please try again.'
          : 'Koneksi terputus saat memuat katalog. Silakan coba lagi.',
      );
    } finally {
      setLoadingComics(false);
    }
  }, [authFetch, lang]);

  useEffect(() => {
    void fetchComics();
  }, [fetchComics, profile?.role]);

  const fetchReaderState = useCallback(async () => {
    if (!profile) {
      setBookmarkIds([]);
      setSolvedBlockIds([]);
      return;
    }
    try {
      const res = await authFetch('/api/reader/dashboard');
      if (res.ok) {
        const data = await res.json();
        setBookmarkIds(Array.isArray(data.bookmarkIds) ? data.bookmarkIds : []);
        setSolvedBlockIds(Array.isArray(data.solvedBlockIds) ? data.solvedBlockIds : []);
      }
    } catch {
      // Non-fatal
    }
  }, [authFetch, profile]);

  useEffect(() => {
    void fetchReaderState();
  }, [fetchReaderState]);

  const toggleBookmark = useCallback(
    async (comicId: number) => {
      if (!profile) {
        await loginWithGoogle();
        return;
      }
      soundFx.playChoiceClick();
      try {
        const res = await authFetch(`/api/reader/bookmarks/${comicId}`, { method: 'POST' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.bookmarkIds)) {
            setBookmarkIds(data.bookmarkIds);
          } else {
            setBookmarkIds((prev) =>
              prev.includes(comicId) ? prev.filter((id) => id !== comicId) : [...prev, comicId],
            );
          }
        }
      } catch {
        // ignore network hiccup
      }
    },
    [authFetch, loginWithGoogle, profile],
  );

  const openComicBook = useCallback(
    async (slugOrId: string) => {
      setOpeningComicId(slugOrId);
      setCatalogError('');
      try {
        const res = await authFetch(`/api/comics/${slugOrId}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.comic) {
          setCatalogError(
            data.error ||
              (lang === 'en' ? 'Unable to open selected comic.' : 'Gagal membuka komik yang dipilih.'),
          );
          return;
        }
        const book: ComicBookData = data.comic;
        setActiveComic(book);
        setActiveForkPage(null);
        setEndingDismissed(false);

        let startPage = 1;
        let startVars = { ...(book.initialState || {}) };
        let startHistory = [1];

        if (profile) {
          try {
            const sRes = await authFetch(`/api/sessions/${book.id}`);
            if (sRes.ok) {
              const sData = await sRes.json();
              if (sData.session) {
                startPage = sData.session.currentPageNumber || 1;
                startVars = sData.session.variables || startVars;
                startHistory = sData.session.history || [1];
              }
            }
          } catch {
            // Keep default starting page if session restore fails
          }
        }

        setCurrentPageNum(startPage);
        setStoryVars(startVars);
        setHistory(startHistory);
        setView('PLAYING');
      } catch (err) {
        console.error('Failed to open comic:', err);
        setCatalogError(
          lang === 'en'
            ? 'Failed to connect to the server while opening this comic. Please retry.'
            : 'Gagal terhubung ke server saat membuka komik ini. Silakan coba lagi.',
        );
      } finally {
        setOpeningComicId(null);
      }
    },
    [authFetch, profile, lang],
  );

  // Resolve current spread pages for 3D book
  const sortedPages = useMemo(() => {
    return [...(activeComic?.pages || [])].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [activeComic]);

  const currentPageObj = useMemo<ComicPageData | null>(() => {
    if (activeForkPage) return activeForkPage;
    return sortedPages.find((p) => p.pageNumber === currentPageNum) || sortedPages[0] || null;
  }, [activeForkPage, sortedPages, currentPageNum]);

  const leftSpreadPage = useMemo<ComicPageData | null>(() => {
    if (!currentPageObj) return null;
    if (activeForkPage) {
      return sortedPages.find((p) => p.pageNumber === currentPageNum) || null;
    }
    const idx = sortedPages.findIndex((p) => p.pageNumber === currentPageObj.pageNumber);
    return idx > 0 ? sortedPages[idx - 1] : null;
  }, [activeForkPage, currentPageObj, sortedPages, currentPageNum]);

  const persistSession = useCallback(
    (comicId: number, pageNum: number, vars: Record<string, number>, hist: number[], isEnding?: boolean) => {
      if (!profile) return;
      void authFetch(`/api/sessions/${comicId}`, {
        method: 'POST',
        body: JSON.stringify({
          currentPageNumber: pageNum,
          variables: vars,
          history: hist,
        }),
      });
      void authFetch('/api/reader/progress', {
        method: 'POST',
        body: JSON.stringify({
          comicId,
          pageNumber: pageNum,
          isEnding: Boolean(isEnding),
        }),
      });
    },
    [authFetch, profile],
  );

  const flipToPage = useCallback(
    (targetPage: number, dir: 'next' | 'prev') => {
      if (!activeComic) return;
      const targetPageObj = sortedPages.find((p) => p.pageNumber === targetPage);
      if (!targetPageObj) return;

      soundFx.playPageFlip();
      setActiveForkPage(null);
      setEndingDismissed(false);
      setShareOpen(false);
      setCurrentPageNum(targetPage);
      setFlipTrigger((prev) => ({ dir, seq: (prev?.seq ?? 0) + 1 }));

      const nextHist = [...history, targetPage].slice(-25);
      setHistory(nextHist);
      persistSession(activeComic.id, targetPage, storyVars, nextHist, targetPageObj.isEnding);
    },
    [activeComic, sortedPages, history, storyVars, persistSession],
  );

  const handleFlipNext = useCallback(() => {
    if (!currentPageObj) return;
    if (activeForkPage) {
      setActiveForkPage(null);
      return;
    }
    const idx = sortedPages.findIndex((p) => p.pageNumber === currentPageObj.pageNumber);
    if (idx >= 0 && idx < sortedPages.length - 1) {
      flipToPage(sortedPages[idx + 1].pageNumber, 'next');
    }
  }, [currentPageObj, activeForkPage, sortedPages, flipToPage]);

  const handleFlipPrev = useCallback(() => {
    if (activeForkPage) {
      soundFx.playPageFlip();
      setActiveForkPage(null);
      setFlipTrigger((prev) => ({ dir: 'prev', seq: (prev?.seq ?? 0) + 1 }));
      return;
    }
    if (!currentPageObj) return;
    const idx = sortedPages.findIndex((p) => p.pageNumber === currentPageObj.pageNumber);
    if (idx > 0) {
      flipToPage(sortedPages[idx - 1].pageNumber, 'prev');
    }
  }, [activeForkPage, currentPageObj, sortedPages, flipToPage]);

  const handleSelectChoice = (choice: ComicChoice) => {
    if (!activeComic) return;
    soundFx.playChoiceClick();
    const nextVars = { ...storyVars };
    if (choice.effectVar) {
      nextVars[choice.effectVar] = (nextVars[choice.effectVar] ?? 0) + (choice.effectDelta ?? 1);
    }
    setStoryVars(nextVars);

    const targetPageObj = sortedPages.find((p) => p.pageNumber === choice.targetPageNumber);
    if (targetPageObj) {
      soundFx.playPageFlip();
      setActiveForkPage(null);
      setEndingDismissed(false);
      setShareOpen(false);
      setCurrentPageNum(choice.targetPageNumber);
      setFlipTrigger((prev) => ({ dir: 'next', seq: (prev?.seq ?? 0) + 1 }));
      const nextHist = [...history, choice.targetPageNumber].slice(-25);
      setHistory(nextHist);
      persistSession(
        activeComic.id,
        choice.targetPageNumber,
        nextVars,
        nextHist,
        targetPageObj.isEnding,
      );
    }
  };

  const handleRestartBook = () => {
    if (!activeComic) return;
    soundFx.playPageFlip();
    const initVars = { ...(activeComic.initialState || {}) };
    setStoryVars(initVars);
    setActiveForkPage(null);
    setEndingDismissed(false);
    setCurrentPageNum(1);
    setHistory([1]);
    setFlipTrigger((prev) => ({ dir: 'prev', seq: (prev?.seq ?? 0) + 1 }));
    persistSession(activeComic.id, 1, initVars, [1], false);
  };

  const handleForkCreated = (fork: UserStoryForkData) => {
    soundFx.playStoryStamp();
    setForkOpen(false);
    const customPage: ComicPageData = {
      pageNumber: currentPageNum + 1,
      chapterTitle: `${fork.branchTitle} (Karya ${fork.authorName})`,
      layoutType: fork.panels.length >= 2 ? 'split-2' : 'single',
      panels: fork.panels,
      choices: fork.choices,
      isEnding: false,
    };
    setActiveComic((prev) =>
      prev ? { ...prev, forks: [fork, ...(prev.forks || [])], forkCount: (prev.forkCount ?? 0) + 1 } : prev,
    );
    setActiveForkPage(customPage);
    setEndingDismissed(false);
    setFlipTrigger((prev) => ({ dir: 'next', seq: (prev?.seq ?? 0) + 1 }));
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    soundFx.setMuted(nextMuted);
    setMuted(nextMuted);
  };

  // Sync per-book Backsound & Click SFX with active book in 3D Player
  useEffect(() => {
    if (view === 'PLAYING' && activeComic) {
      const cust = activeComic.customization;
      soundFx.clickPreset = cust?.clickSfx || 'paper-crisp';
      const bgPreset = cust?.backsoundPreset || 'none';
      soundFx.startBacksound(bgPreset, cust?.backsoundUrl, cust?.backsoundVolume ?? 0.25);
      return () => {
        soundFx.stopBacksound();
      };
    }
    soundFx.stopBacksound();
  }, [view, activeComic]);

  const toggleFullscreenZoom = useCallback(async () => {
    if (!isFullscreenZoom) {
      setIsFullscreenZoom(true);
      setGemmaOpen(false);
      try {
        await playerStageRef.current?.requestFullscreen?.();
      } catch {
        // Fallback smoothly to viewport zoom mode if iframe blocks native fullscreen
      }
    } else {
      setIsFullscreenZoom(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
    }
  }, [isFullscreenZoom]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreenZoom(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!capabilities.aiMasterEnabled && gemmaOpen) {
      setGemmaOpen(false);
    }
  }, [capabilities.aiMasterEnabled, gemmaOpen]);

  // Catalog genres + filtered list
  const availableGenres = useMemo(() => {
    const set = new Set<string>();
    for (const c of comics) {
      if (c.genre?.trim()) set.add(c.genre.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [comics]);

  const filteredComics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = comics.filter((c) => {
      if (selectedGenre !== 'ALL' && c.genre !== selectedGenre) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.titleEn || '').toLowerCase().includes(q) ||
        c.synopsis.toLowerCase().includes(q) ||
        (c.synopsisEn || '').toLowerCase().includes(q) ||
        c.authorName.toLowerCase().includes(q) ||
        c.genre.toLowerCase().includes(q)
      );
    });
    if (sortBy === 'pages') {
      return [...list].sort((a, b) => (b.pageCount ?? 0) - (a.pageCount ?? 0));
    }
    if (sortBy === 'forks') {
      return [...list].sort((a, b) => (b.forkCount ?? 0) - (a.forkCount ?? 0));
    }
    return list;
  }, [comics, searchQuery, selectedGenre, sortBy]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (view === 'TITLE' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (comics.length > 0) void openComicBook(String(comics[0].id));
        else setView('CATALOG');
      } else if (view === 'PLAYING') {
        if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') handleFlipNext();
        else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') handleFlipPrev();
        else if (e.key === 'f' || e.key === 'F') void toggleFullscreenZoom();
        else if (e.key === 'Escape' && isFullscreenZoom) setIsFullscreenZoom(false);
        else if (e.key === 'h' || e.key === 'H') setDockCollapsed((c) => !c);
        else if ((e.key === 'g' || e.key === 'G') && capabilities.aiMasterEnabled) {
          setGemmaOpen((o) => !o);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    view,
    comics,
    openComicBook,
    handleFlipNext,
    handleFlipPrev,
    toggleFullscreenZoom,
    isFullscreenZoom,
    capabilities.aiMasterEnabled,
  ]);

  const titlePreviewBook = comics[0];
  const titlePreviewPage: ComicPageData = useMemo(
    () => ({
      pageNumber: 1,
      chapterTitle: titlePreviewBook?.title || 'Misteri Menara Jam Batavia',
      layoutType: 'single',
      isEnding: false,
      panels: [
        {
          id: 'title-hero',
          caption:
            lang === 'en'
              ? 'An interactive 3D graphic novel where every turn shapes the story.'
              : 'Novel grafis interaktif 3D tempat setiap halaman membuka takdir baru.',
          speaker: 'InkFrame Studio',
          dialogue:
            lang === 'en'
              ? 'Ready to read, choose, and write your own branch?'
              : 'Siap membaca, memilih cabang, dan menulis alur ceritamu?',
          imageUrl:
            titlePreviewBook?.coverImageUrl ||
            '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg',
          aspectRatio: '3:4',
        },
      ],
      choices: [],
    }),
    [titlePreviewBook, lang],
  );

  // 1. FULL-VIEWPORT 3D GAME TITLE SCREEN
  if (view === 'TITLE') {
    return (
      <div className="relative w-screen h-screen overflow-hidden bg-[#17181C] text-[#FAF8F4]">
        <div className="absolute inset-0">
          <Flipbook3DViewport
            bookTitle={titlePreviewBook?.title || 'InkFrame Flipbook'}
            leftPage={null}
            rightPage={titlePreviewPage}
            lang={lang}
            flipTrigger={null}
            customization={titlePreviewBook?.customization}
            isTitleShowcase={true}
          />
        </div>

        {/* Scrim on left negative space for readable editorial title lockup */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#17181C]/92 via-[#17181C]/55 to-transparent" />

        {/* Top right minimal language & account entry */}
        <div className="absolute top-4 right-4 left-4 z-20 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setView('BLOG')}
            className="px-3 py-2 min-h-[40px] text-xs font-medium bg-[#202228]/90 text-[#FAF8F4] border border-white/15 rounded-lg hover:bg-[#2C2F37] transition-colors flex items-center gap-1.5"
          >
            <Newspaper className="w-3.5 h-3.5 text-[#E8846B]" />
            <span>{copy.navBlog}</span>
          </button>
          <button
            type="button"
            onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
            className="px-3 py-2 min-h-[40px] text-xs font-mono-tabular bg-[#202228]/90 text-[#FAF8F4] border border-white/15 rounded-lg hover:bg-[#2C2F37] transition-colors flex items-center gap-1.5"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang.toUpperCase()}</span>
          </button>
          {profile ? (
            <button
              type="button"
              onClick={() => setView('CATALOG')}
              className="px-3.5 py-2 min-h-[40px] text-xs font-medium bg-[#202228]/90 text-[#FAF8F4] border border-white/15 rounded-lg hover:bg-[#2C2F37] transition-colors max-w-[180px] truncate"
            >
              {profile.displayName} ({profile.role})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void loginWithGoogle()}
              className="px-3.5 py-2 min-h-[40px] text-xs font-medium bg-[#202228]/90 text-[#FAF8F4] border border-white/15 rounded-lg hover:bg-[#2C2F37] transition-colors"
            >
              {copy.signInGoogle}
            </button>
          )}
        </div>

        {authError && (
          <div className="fixed top-16 right-4 z-30 max-w-md bg-[#202228]/95 border border-[#D9482B]/60 text-[#FAF8F4] rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs shadow-2xl">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="px-1.5 py-0.5 font-semibold text-[#D1CEC7] hover:text-white shrink-0"
            >
              ×
            </button>
          </div>
        )}

        <div className="relative z-10 h-full max-w-2xl px-6 sm:px-8 md:px-14 flex flex-col justify-center items-start gap-5">
          {/* Bespoke SVG Title Lockup */}
          <svg
            viewBox="0 0 420 76"
            className="w-72 md:w-96 h-auto"
            aria-label="InkFrame Flipbook"
          >
            <rect x="2" y="10" width="52" height="56" rx="4" fill="#D9482B" />
            <path d="M14 22 H42 M14 34 H36 M14 46 H40" stroke="#FAF8F4" strokeWidth="3.5" strokeLinecap="round" />
            <text
              x="70"
              y="43"
              fill="#FAF8F4"
              fontFamily="Fraunces, Georgia, serif"
              fontSize="34"
              fontWeight="700"
              letterSpacing="-0.5"
            >
              InkFrame
            </text>
            <text
              x="72"
              y="64"
              fill="#C7C2B8"
              fontFamily="JetBrains Mono, monospace"
              fontSize="12"
              letterSpacing="3"
            >
              3D COMIC FLIPBOOK
            </text>
          </svg>

          <div className="space-y-3">
            <p className="text-xs font-mono-tabular text-[#E8846B] tracking-wide">
              {copy.heroSubtitle}
            </p>
            <h1 className="font-display text-4xl md:text-5xl font-semibold leading-tight text-balance">
              {copy.heroTitle}
            </h1>
            <p className="text-sm md:text-base text-[#D1CEC7] max-w-lg leading-relaxed">
              {copy.heroDesc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setView('CATALOG')}
              className="px-6 py-3 text-sm font-semibold bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4" />
              <span>{copy.startPlaying}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('DEVELOPER')}
              className="px-5 py-3 text-sm font-medium bg-[#202228] text-[#FAF8F4] border border-white/15 rounded-lg hover:bg-[#2C2F37] transition-colors whitespace-nowrap"
            >
              {copy.openStudio}
            </button>
          </div>

          <p className="text-xs font-mono-tabular text-[#9A968E] pt-4">
            {copy.controlHint}
          </p>
        </div>
      </div>
    );
  }

  // 2. FULL-VIEWPORT 3D FLIPBOOK PLAYING MODE
  if (view === 'PLAYING' && activeComic) {
    const forkMatches = (activeComic.forks || []).filter(
      (f) => f.parentPageNumber === currentPageNum,
    );
    const activeEduBlocks = currentPageObj?.eduBlocks || [];
    const isBookmarked = bookmarkIds.includes(activeComic.id);
    const shareTitle = lang === 'en' && activeComic.titleEn ? activeComic.titleEn : activeComic.title;
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?comic=${encodeURIComponent(activeComic.slug)}&page=${currentPageObj?.pageNumber ?? 1}`
        : '';
    const shareMessage =
      lang === 'en'
        ? `Reading "${shareTitle}" (Page ${currentPageObj?.pageNumber ?? 1}/${sortedPages.length}) on InkFrame Flipbook 3D!`
        : `Sedang membaca "${shareTitle}" (Halaman ${currentPageObj?.pageNumber ?? 1}/${sortedPages.length}) di InkFrame Flipbook 3D!`;

    const handleCopyShareLink = async () => {
      try {
        await navigator.clipboard.writeText(`${shareMessage} ${shareUrl}`);
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 2000);
      } catch {
        // Fallback ignored cleanly
      }
    };

    return (
      <div
        ref={playerStageRef}
        className="relative w-screen h-screen overflow-hidden bg-[#17181C] text-[#FAF8F4]"
      >
        {/* Isolated 3D WebGL Canvas */}
        <div className="absolute inset-0">
          <Flipbook3DViewport
            bookTitle={shareTitle}
            leftPage={leftSpreadPage}
            rightPage={currentPageObj}
            lang={lang}
            flipTrigger={flipTrigger}
            customization={activeComic.customization}
            isFullscreenZoom={isFullscreenZoom}
            onFlipNext={handleFlipNext}
            onFlipPrev={handleFlipPrev}
          />
        </div>

        {/* Low-occlusion Top Status Cluster (hidden during Fullscreen 3D Book Zoom) */}
        {!isFullscreenZoom && (
          <div className="pointer-events-none fixed top-3 left-3 right-3 z-20 flex flex-wrap items-start justify-between gap-2">
            <div className="pointer-events-auto bg-[#202228]/95 border border-white/12 rounded-xl px-3 sm:px-4 py-2 flex items-center gap-3 max-w-full">
              <button
                type="button"
                onClick={() => setView('CATALOG')}
                className="text-xs font-medium text-[#D1CEC7] hover:text-white flex items-center gap-1 whitespace-nowrap min-h-[32px]"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{copy.backToCatalog}</span>
              </button>
              <span className="text-white/20">|</span>
              <div className="min-w-0">
                <div className="font-display text-xs sm:text-sm font-semibold truncate max-w-[160px] sm:max-w-[260px]">
                  {shareTitle}
                </div>
                <div className="text-[11px] font-mono-tabular text-[#B6B2A9] truncate">
                  Hal. {currentPageObj?.pageNumber ?? 1} / {sortedPages.length}
                  {Object.entries(storyVars).map(([k, v]) => (
                    <span key={k} className="ml-2 hidden md:inline">
                      · {k}: {v}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="pointer-events-auto relative flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => void toggleBookmark(activeComic.id)}
                className={`px-2.5 py-2 text-xs font-medium border rounded-lg flex items-center gap-1.5 whitespace-nowrap ${
                  isBookmarked
                    ? 'bg-[#D9482B] border-[#D9482B] text-white'
                    : 'bg-[#202228]/95 border-white/12 hover:bg-[#2C2F37]'
                }`}
                title={isBookmarked ? copy.bookmarkSaved : copy.bookmarkSave}
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span className="hidden md:inline">
                  {isBookmarked ? copy.bookmarkSaved : copy.bookmarkSave}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setReviewsOpen(true)}
                className="px-2.5 py-2 text-xs font-medium bg-[#202228]/95 border border-white/12 rounded-lg hover:bg-[#2C2F37] flex items-center gap-1.5 whitespace-nowrap"
                title={copy.reviewsBtn}
              >
                <Star className="w-3.5 h-3.5 text-[#EAB308]" />
                <span className="hidden md:inline">
                  {copy.reviewsBtn}
                  {typeof activeComic.avgRating === 'number' && activeComic.avgRating > 0
                    ? ` (${activeComic.avgRating.toFixed(1)})`
                    : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShareOpen((s) => !s)}
                className="px-2.5 py-2 text-xs font-medium bg-[#202228]/95 border border-white/12 rounded-lg hover:bg-[#2C2F37] flex items-center gap-1.5 whitespace-nowrap"
                title={copy.shareBtn}
              >
                <Share2 className="w-3.5 h-3.5 text-[#E8846B]" />
                <span className="hidden lg:inline">{copy.shareBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => void toggleFullscreenZoom()}
                className="px-2.5 sm:px-3 py-2 text-xs font-medium bg-[#202228]/95 border border-white/12 rounded-lg hover:bg-[#2C2F37] flex items-center gap-1.5 whitespace-nowrap"
                title={copy.fullscreenEnter}
              >
                <Maximize2 className="w-3.5 h-3.5 text-[#D9482B]" />
                <span className="hidden sm:inline">{copy.fullscreenEnter}</span>
              </button>

              <button
                type="button"
                onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
                className="px-2.5 py-2 text-xs font-mono-tabular bg-[#202228]/95 border border-white/12 rounded-lg hover:bg-[#2C2F37] whitespace-nowrap"
              >
                {lang.toUpperCase()}
              </button>

              <button
                type="button"
                onClick={toggleMute}
                className="p-2 bg-[#202228]/95 border border-white/12 rounded-lg hover:bg-[#2C2F37]"
                title={muted ? copy.soundOff : copy.soundOn}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              {/* Social Media Share Popover (X, WhatsApp, Copy Link) */}
              {shareOpen && (
                <div className="absolute right-0 top-12 w-60 bg-[#202228] border border-white/15 rounded-xl p-3 shadow-2xl space-y-2 z-30">
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#B6B2A9]">
                    <span>{lang === 'en' ? 'Share Current Page' : 'Bagikan Halaman Ini'}</span>
                    <button
                      type="button"
                      onClick={() => setShareOpen(false)}
                      className="text-white/60 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <a
                    href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMessage)}&url=${encodeURIComponent(shareUrl)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full px-3 py-2 text-xs font-medium bg-[#2C2F37] hover:bg-[#383C46] rounded-lg flex items-center justify-between"
                  >
                    <span>Bagikan ke X (Twitter)</span>
                    <span>↗</span>
                  </a>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`${shareMessage} ${shareUrl}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full px-3 py-2 text-xs font-medium bg-[#2C2F37] hover:bg-[#383C46] rounded-lg flex items-center justify-between"
                  >
                    <span>Bagikan ke WhatsApp</span>
                    <span>↗</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyShareLink()}
                    className="w-full px-3 py-2 text-xs font-medium bg-[#D9482B] hover:bg-[#BD3B21] text-white rounded-lg flex items-center justify-center gap-1.5"
                  >
                    {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>
                      {copiedShare
                        ? lang === 'en'
                          ? 'Copied!'
                          : 'Tautan Disalin!'
                        : lang === 'en'
                          ? 'Copy Link'
                          : 'Salin Tautan'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Gemma 3 Game Guide Assistant Drawer (Only mounted when Master AI is enabled) */}
        {capabilities.aiMasterEnabled && (
          <GemmaGuideDrawer
            open={gemmaOpen}
            onClose={() => setGemmaOpen(false)}
            lang={lang}
            comicTitle={activeComic.title}
            activePage={currentPageObj}
            variables={storyVars}
          />
        )}

        {/* Book Reviews & Public Nested Replies Drawer */}
        <BookReviewsDrawer
          open={reviewsOpen}
          onClose={() => setReviewsOpen(false)}
          comicId={activeComic.id}
          comicTitle={shareTitle}
          userRole={profile?.role ?? null}
          isLoggedIn={Boolean(profile)}
          capabilities={capabilities}
          authHeaders={getAuthHeaders}
          onRatingUpdated={() => void fetchComics()}
        />

        {/* Interactive Math / Quiz / Elementary Coding (APE) Modal */}
        <InteractiveEduModal
          open={eduOpen}
          onClose={() => setEduOpen(false)}
          comicId={activeComic.id}
          pageNumber={currentPageObj?.pageNumber ?? currentPageNum}
          eduBlocks={activeEduBlocks}
          solvedBlockIds={solvedBlockIds}
          isLoggedIn={Boolean(profile)}
          lang={lang}
          authHeaders={getAuthHeaders}
          onSolved={(blockId) => {
            const key = `${activeComic.id}:${blockId}`;
            setSolvedBlockIds((prev) => (prev.includes(key) ? prev : [...prev, key]));
          }}
        />

        {/* Player Story Fork Input Modal */}
        <StoryForkModal
          open={forkOpen}
          onClose={() => setForkOpen(false)}
          comicId={activeComic.id}
          comicTitle={activeComic.title}
          parentPageNumber={currentPageNum}
          lang={lang}
          onForkCreated={handleForkCreated}
        />

        {/* Ending Summary Modal */}
        {currentPageObj?.isEnding && !endingDismissed && (
          <div className="fixed inset-0 z-30 bg-[#141619]/70 flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-[#FAF8F4] text-[#141619] border border-[#141619]/20 rounded-xl p-6 space-y-4 shadow-2xl">
              <p className="text-xs font-mono-tabular text-[#D9482B]">{copy.endingReached}</p>
              <h2 className="font-display text-2xl font-semibold">
                {currentPageObj.endingLabel || currentPageObj.chapterTitle}
              </h2>
              <p className="text-sm text-[#575B63] leading-relaxed">
                {lang === 'en'
                  ? 'You reached an ending branch. Replay to explore other routes or write your own next chapter.'
                  : 'Anda telah mencapai akhir cabang ini. Ulangi untuk mengeksplorasi jalur lain atau tulis kelanjutan alur cerita versimu sendiri.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {activeComic.allowUserStoryFork && (
                  <button
                    type="button"
                    onClick={() => {
                      setEndingDismissed(true);
                      setForkOpen(true);
                    }}
                    className="px-4 py-2 text-xs font-semibold bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21]"
                  >
                    {copy.writeStoryFork}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRestartBook}
                  className="px-4 py-2 text-xs font-medium bg-[#141619] text-white rounded-lg hover:bg-[#2A2D33]"
                >
                  {copy.resetStory}
                </button>
                <button
                  type="button"
                  onClick={() => setEndingDismissed(true)}
                  className="px-3 py-2 text-xs font-medium text-[#575B63] hover:text-[#141619]"
                >
                  {lang === 'en' ? 'Keep Reading' : 'Tutup'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Minimalist Floating Bar in Fullscreen 3D Book Zoom vs Standard Dock */}
        {isFullscreenZoom ? (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 bg-[#202228]/95 border border-white/15 rounded-xl px-3 py-2 flex items-center gap-2.5 shadow-2xl">
            <button
              type="button"
              onClick={handleFlipPrev}
              className="px-3 py-1.5 text-xs font-medium bg-[#2C2F37] text-[#FAF8F4] rounded-lg hover:bg-[#383C46] flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <span className="px-2 text-xs font-mono-tabular text-[#D1CEC7] whitespace-nowrap">
              Hal. {currentPageObj?.pageNumber ?? 1} / {sortedPages.length}
            </span>
            <button
              type="button"
              onClick={handleFlipNext}
              className="px-3 py-1.5 text-xs font-medium bg-[#2C2F37] text-[#FAF8F4] rounded-lg hover:bg-[#383C46] flex items-center gap-1"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <span className="text-white/20">|</span>
            <button
              type="button"
              onClick={() => void toggleFullscreenZoom()}
              className="px-3 py-1.5 text-xs font-medium bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>{copy.fullscreenExit}</span>
            </button>
          </div>
        ) : (
        <div
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(960px,95vw)] transition-transform duration-200 ${
            dockCollapsed ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'
          }`}
        >
          <div className="flex justify-center mb-1.5">
            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="px-3.5 py-1 text-[11px] font-mono-tabular bg-[#202228] text-[#D1CEC7] border border-white/15 rounded-t-lg hover:text-white flex items-center gap-1"
            >
              {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>{dockCollapsed ? copy.showControls : copy.hideControls}</span>
            </button>
          </div>

          <div className="bg-[#202228] border border-white/15 rounded-xl p-3 space-y-2.5 shadow-2xl">
            {/* Branching choices + community player forks */}
            {((currentPageObj?.choices && currentPageObj.choices.length > 0) || forkMatches.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 pb-2.5 border-b border-white/10">
                {currentPageObj?.choices.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => handleSelectChoice(ch)}
                    className="px-3.5 py-2 text-xs font-medium bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] transition-colors text-left"
                  >
                    {lang === 'en' && ch.labelEn ? ch.labelEn : ch.label}
                  </button>
                ))}
                {forkMatches.map((fk) => (
                  <button
                    key={fk.id}
                    type="button"
                    onClick={() => {
                      soundFx.playPageFlip();
                      setActiveForkPage({
                        pageNumber: currentPageNum + 1,
                        chapterTitle: `${fk.branchTitle} (${fk.authorName})`,
                        layoutType: fk.panels.length >= 2 ? 'split-2' : 'single',
                        panels: fk.panels,
                        choices: fk.choices,
                        isEnding: false,
                      });
                      setFlipTrigger((prev) => ({ dir: 'next', seq: (prev?.seq ?? 0) + 1 }));
                    }}
                    className="px-3 py-2 text-xs font-medium bg-[#2C2F37] text-[#FAF8F4] border border-white/15 rounded-lg hover:bg-[#383C46] transition-colors"
                  >
                    Cabang Pemain: {fk.branchTitle}
                  </button>
                ))}
              </div>
            )}

            {/* Primary Navigation & Tools Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleFlipPrev}
                  className="px-3 py-2 text-xs font-medium bg-[#2C2F37] text-[#FAF8F4] rounded-lg hover:bg-[#383C46] flex items-center gap-1 whitespace-nowrap"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>{copy.prevPage}</span>
                </button>
                <button
                  type="button"
                  onClick={handleFlipNext}
                  className="px-3 py-2 text-xs font-medium bg-[#2C2F37] text-[#FAF8F4] rounded-lg hover:bg-[#383C46] flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{copy.nextPage}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRestartBook}
                  className="p-2 text-xs bg-[#2C2F37] text-[#D1CEC7] rounded-lg hover:text-white"
                  title={copy.resetStory}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeEduBlocks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setEduOpen(true)}
                    className="px-3.5 py-2 text-xs font-semibold bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8] flex items-center gap-1.5 whitespace-nowrap shadow-md"
                  >
                    <GraduationCap className="w-3.5 h-3.5" />
                    <span>
                      {copy.eduChallengesBtn} ({activeEduBlocks.length})
                    </span>
                  </button>
                )}
                {activeComic.allowUserStoryFork && (
                  <button
                    type="button"
                    onClick={() => setForkOpen(true)}
                    className="px-3.5 py-2 text-xs font-medium bg-[#FAF8F4] text-[#141619] rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Feather className="w-3.5 h-3.5 text-[#D9482B]" />
                    <span>{copy.writeStoryFork}</span>
                  </button>
                )}
                {capabilities.aiMasterEnabled && (
                  <button
                    type="button"
                    onClick={() => setGemmaOpen((o) => !o)}
                    className={`px-3.5 py-2 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                      gemmaOpen
                        ? 'bg-[#D9482B] text-white'
                        : 'bg-[#2C2F37] text-[#FAF8F4] border border-white/15 hover:bg-[#383C46]'
                    }`}
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>{copy.gemmaGuide}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        )}
      </div>
    );
  }

  // 3. TOP BAR & MOBILE HAMBURGER DRAWER (Catalog / Blog / Profile / Developer / Admin)
  const navigateTo = (nextView: ViewMode) => {
    setMobileMenuOpen(false);
    if (nextView === 'PLAYING') {
      if (activeComic) setView('PLAYING');
      else if (comics[0]) void openComicBook(String(comics[0].id));
      return;
    }
    setView(nextView);
  };

  return (
    <div className="min-h-screen ink-paper-texture text-[#141619] flex flex-col overflow-x-hidden">
      <header className="sticky top-0 z-30 bg-[#FAF8F4]/95 backdrop-blur border-b border-[#141619]/10">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-3">
          {/* Left: Hamburger (Mobile) + Brand Wordmark */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menu Navigasi"
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#F2EFE9] border border-[#141619]/12 text-[#141619] hover:bg-[#E7E2D8] shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => navigateTo('TITLE')}
              className="font-display text-base sm:text-lg font-bold tracking-tight text-[#141619] truncate"
            >
              {copy.brandTitle}
            </button>
          </div>

          {/* Center: Desktop Single-Line Navigation Links */}
          <nav className="hidden lg:flex items-center gap-5 text-sm font-medium text-[#575B63]">
            <button
              type="button"
              onClick={() => navigateTo('CATALOG')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#141619] ${
                view === 'CATALOG' ? 'text-[#141619] underline underline-offset-8 decoration-[#D9482B] decoration-2' : ''
              }`}
            >
              {copy.navCatalog}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('PLAYING')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#141619]"
            >
              {copy.navPlay}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('BLOG')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#141619] ${
                view === 'BLOG' ? 'text-[#141619] underline underline-offset-8 decoration-[#D9482B] decoration-2' : ''
              }`}
            >
              {copy.navBlog}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('PROFILE')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#141619] ${
                view === 'PROFILE' ? 'text-[#141619] underline underline-offset-8 decoration-[#D9482B] decoration-2' : ''
              }`}
            >
              {copy.navRankProfile}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('DEVELOPER')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#141619] ${
                view === 'DEVELOPER' ? 'text-[#141619] underline underline-offset-8 decoration-[#D9482B] decoration-2' : ''
              }`}
            >
              {copy.navDeveloper}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('ADMIN')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#141619] ${
                view === 'ADMIN' ? 'text-[#141619] underline underline-offset-8 decoration-[#D9482B] decoration-2' : ''
              }`}
            >
              {copy.navAdmin}
            </button>
          </nav>

          {/* Right: Language + Auth Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
              className="hidden sm:flex px-2.5 py-2 text-xs font-mono-tabular bg-[#F2EFE9] border border-[#141619]/12 rounded-lg hover:bg-[#E7E2D8] items-center gap-1"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang.toUpperCase()}</span>
            </button>
            {profile ? (
              <button
                type="button"
                onClick={() => void logout()}
                className="px-3 sm:px-4 py-2 min-h-[40px] text-xs font-medium bg-[#141619] text-[#FAF8F4] rounded-lg hover:bg-[#2A2D33] transition-colors whitespace-nowrap max-w-[155px] sm:max-w-none truncate"
              >
                {profile.displayName} · {copy.signOut}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void loginWithGoogle()}
                className="px-3 sm:px-4 py-2 min-h-[40px] text-xs font-medium bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] transition-colors whitespace-nowrap"
              >
                {copy.signInGoogle}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Slide-Over Hamburger Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#141619]/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[min(300px,85vw)] bg-[#FAF8F4] h-full border-r border-[#141619]/15 p-5 flex flex-col justify-between shadow-2xl">
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-[#141619]/10 pb-3">
                <span className="font-display text-lg font-bold text-[#141619]">
                  {copy.brandTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Tutup Menu"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#F2EFE9] text-[#141619]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {profile && (
                <div className="bg-[#F2EFE9] border border-[#141619]/10 rounded-xl p-3 text-xs space-y-1">
                  <div className="font-semibold text-[#141619] truncate">{profile.displayName}</div>
                  <div className="text-[#575B63] truncate">{profile.email}</div>
                  <span className="inline-block px-2 py-0.5 text-[10px] font-mono-tabular uppercase bg-[#141619] text-[#FAF8F4] rounded">
                    {profile.role}
                  </span>
                </div>
              )}

              <nav className="space-y-1.5">
                {[
                  { id: 'CATALOG' as ViewMode, label: copy.navCatalog, icon: BookOpen },
                  { id: 'PLAYING' as ViewMode, label: copy.navPlay, icon: Maximize2 },
                  { id: 'BLOG' as ViewMode, label: copy.navBlog, icon: Newspaper },
                  { id: 'PROFILE' as ViewMode, label: copy.navRankProfile, icon: Trophy },
                  { id: 'DEVELOPER' as ViewMode, label: copy.navDeveloper, icon: Feather },
                  { id: 'ADMIN' as ViewMode, label: copy.navAdmin, icon: MessageSquare },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = view === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 text-left transition-colors ${
                        active
                          ? 'bg-[#D9482B] text-white'
                          : 'text-[#141619] hover:bg-[#F2EFE9]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => navigateTo('TITLE')}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#575B63] hover:bg-[#F2EFE9] flex items-center gap-3 text-left"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>{lang === 'en' ? '3D Showcase Home' : 'Layar Utama 3D'}</span>
                </button>
              </nav>
            </div>

            <div className="space-y-2.5 border-t border-[#141619]/10 pt-4">
              <button
                type="button"
                onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
                className="w-full min-h-[44px] px-3.5 py-2 text-xs font-mono-tabular bg-[#F2EFE9] border border-[#141619]/12 rounded-lg flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <Globe className="w-4 h-4" />
                  <span>{lang === 'id' ? 'Bahasa Indonesia' : 'English'}</span>
                </span>
                <span className="font-bold">{lang.toUpperCase()}</span>
              </button>
              {profile ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void logout();
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-xs font-semibold bg-[#141619] text-[#FAF8F4] rounded-lg"
                >
                  {copy.signOut}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void loginWithGoogle();
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-xs font-semibold bg-[#D9482B] text-white rounded-lg"
                >
                  {copy.signInGoogle}
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      <main className="flex-1">
        {authError && (
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-4">
            <div className="bg-[#FDF1EE] border border-[#D9482B]/30 text-[#8F2814] rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs">
              <span>{authError}</span>
              <button
                type="button"
                onClick={clearAuthError}
                className="px-2 py-1 font-semibold hover:text-[#141619]"
              >
                ×
              </button>
            </div>
          </div>
        )}
        {view === 'CATALOG' && (
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#141619]/10">
              <div>
                <h1 className="font-display text-3xl md:text-4xl font-semibold text-balance">
                  {copy.catalogTitle}
                </h1>
                <p className="text-sm text-[#575B63] mt-1">{copy.catalogSubtitle}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setView('PROFILE')}
                  className="px-3 py-2 text-xs font-medium bg-[#F2EFE9] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5"
                >
                  <Trophy className="w-3.5 h-3.5 text-[#D9482B]" />
                  <span>{copy.navRankProfile}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
                  className="px-3 py-2 text-xs font-mono-tabular bg-[#F2EFE9] border border-[#141619]/15 rounded-lg hover:bg-[#E7E2D8] flex items-center gap-1.5"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Bahasa: ID' : 'Language: EN'}</span>
                </button>
              </div>
            </div>

            {/* Search Bar & Genre Category Filter */}
            <div className="bg-[#F2EFE9] border border-[#141619]/10 rounded-xl p-4 space-y-3">
              <div className="flex flex-col md:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#575B63] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={copy.searchPlaceholder}
                    className="w-full pl-10 pr-4 py-2 text-sm bg-[#FAF8F4] border border-[#141619]/15 rounded-lg focus:outline-none focus:border-[#D9482B]"
                  />
                </div>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'newest' | 'pages' | 'forks')}
                  className="px-3.5 py-2 text-xs font-medium bg-[#FAF8F4] border border-[#141619]/15 rounded-lg"
                >
                  <option value="newest">{lang === 'en' ? 'Sort: Latest' : 'Urutkan: Terbaru'}</option>
                  <option value="pages">{lang === 'en' ? 'Sort: Most Pages' : 'Urutkan: Halaman Terbanyak'}</option>
                  <option value="forks">{lang === 'en' ? 'Sort: Most Forks' : 'Urutkan: Cabang Pemain Terbanyak'}</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedGenre('ALL')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                    selectedGenre === 'ALL'
                      ? 'bg-[#141619] text-[#FAF8F4]'
                      : 'bg-[#FAF8F4] text-[#575B63] border border-[#141619]/12 hover:text-[#141619]'
                  }`}
                >
                  {copy.allGenres} ({comics.length})
                </button>
                {availableGenres.map((genreName) => (
                  <button
                    key={genreName}
                    type="button"
                    onClick={() => setSelectedGenre(genreName)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                      selectedGenre === genreName
                        ? 'bg-[#D9482B] text-white'
                        : 'bg-[#FAF8F4] text-[#575B63] border border-[#141619]/12 hover:text-[#141619]'
                    }`}
                  >
                    {genreName}
                  </button>
                ))}
              </div>
            </div>

            {catalogError && (
              <div className="bg-[#FDF1EE] border border-[#D9482B]/30 text-[#8F2814] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span>{catalogError}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void fetchComics()}
                    className="px-3 py-1.5 font-semibold bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21]"
                  >
                    {lang === 'en' ? 'Retry' : 'Coba Lagi'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogError('')}
                    className="px-2 py-1 text-[#575B63] hover:text-[#141619]"
                  >
                    ×
                  </button>
                </div>
              </div>
            )}

            {loadingComics ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-96 bg-[#F2EFE9] border border-[#141619]/10 rounded-xl animate-pulse"
                  />
                ))}
              </div>
            ) : filteredComics.length === 0 ? (
              <div className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl p-10 text-center space-y-3">
                <p className="text-sm text-[#575B63]">{copy.noCatalogMatch}</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedGenre('ALL');
                  }}
                  className="px-4 py-2 text-xs font-semibold bg-[#141619] text-[#FAF8F4] rounded-lg hover:bg-[#2A2D33]"
                >
                  {copy.resetFilters}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredComics.map((book) => {
                  const isSaved = bookmarkIds.includes(book.id);
                  return (
                    <article
                      key={book.id}
                      className="bg-[#F2EFE9] border border-[#141619]/12 rounded-xl overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5"
                    >
                      <div>
                        <div className="relative aspect-[4/3] bg-[#202228] overflow-hidden border-b border-[#141619]/10">
                          {book.coverImageUrl ? (
                            <img
                              src={book.coverImageUrl}
                              alt={book.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#FAF8F4] font-display text-xl">
                              {book.title}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => void toggleBookmark(book.id)}
                            aria-label={isSaved ? copy.bookmarkSaved : copy.bookmarkSave}
                            className={`absolute top-2.5 right-2.5 min-w-[36px] min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 shadow-md transition-colors ${
                              isSaved
                                ? 'bg-[#D9482B] text-white'
                                : 'bg-[#141619]/80 text-[#FAF8F4] hover:bg-[#141619]'
                            }`}
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                            <span>{isSaved ? copy.bookmarkSaved : copy.bookmarkSave}</span>
                          </button>
                          {book.status !== 'published' && (
                            <span className="absolute top-2.5 left-2.5 px-2 py-1 text-[10px] font-mono-tabular uppercase bg-[#141619]/85 text-[#FCD34D] rounded">
                              {book.status === 'pending_review' ? 'Menunggu Moderasi' : book.status}
                            </span>
                          )}
                        </div>
                        <div className="p-5 space-y-2.5">
                          <div className="text-xs text-[#575B63] flex flex-wrap items-center gap-2 font-mono-tabular">
                            <span>{book.genre}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {book.pageCount ?? 0} {copy.pagesLabel}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {book.forkCount ?? 0} {copy.forksLabel}
                            </span>
                            {typeof book.avgRating === 'number' && book.avgRating > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#B45309] font-semibold">
                                  <Star className="w-3 h-3 fill-[#F59E0B] text-[#F59E0B]" />
                                  {book.avgRating.toFixed(1)} ({book.ratingCount ?? 0})
                                </span>
                              </>
                            )}
                          </div>
                          <h2 className="font-display text-xl font-semibold text-[#141619]">
                            {lang === 'en' && book.titleEn ? book.titleEn : book.title}
                          </h2>
                          <p className="text-sm text-[#575B63] line-clamp-3 leading-relaxed">
                            {lang === 'en' && book.synopsisEn ? book.synopsisEn : book.synopsis}
                          </p>
                        </div>
                      </div>
                      <div className="px-5 pb-5 pt-2 flex items-center justify-between gap-3">
                        <span className="text-xs text-[#575B63] truncate">{book.authorName}</span>
                        <button
                          type="button"
                          disabled={openingComicId === String(book.id)}
                          onClick={() => void openComicBook(String(book.id))}
                          className="px-4 py-2 text-xs font-semibold bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                        >
                          {openingComicId === String(book.id)
                            ? lang === 'en'
                              ? 'Opening...'
                              : 'Membuka...'
                            : copy.playBook}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {view === 'BLOG' && (
          <BlogNewsView
            userRole={profile?.role ?? null}
            isLoggedIn={Boolean(profile)}
            capabilities={capabilities}
            authHeaders={getAuthHeaders}
          />
        )}

        {view === 'PROFILE' && (
          <ReaderProfileLeaderboard
            isLoggedIn={Boolean(profile)}
            userRole={profile?.role ?? null}
            comics={comics}
            authHeaders={getAuthHeaders}
            onOpenComic={(comicId) => void openComicBook(String(comicId))}
            onLoginClick={() => void loginWithGoogle()}
          />
        )}

        {view === 'DEVELOPER' && (
          <DeveloperStudio
            comics={comics}
            lang={lang}
            onRefreshComics={fetchComics}
            onPreviewComic={(id) => void openComicBook(id)}
          />
        )}

        {view === 'ADMIN' && (
          <AdminConsole lang={lang} comics={comics} onRefreshComics={fetchComics} />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <InkFrameApp />
    </AuthProvider>
  );
}
