import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookMarked,
  BookOpen,
  Flame,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserCheck,
  Zap,
} from 'lucide-react';
import type {
  ComicBookData,
  DeveloperAccessRequest,
  LeaderboardEntry,
  UserGamificationStats,
  UserRole,
} from '../types/comic';

interface ReaderProfileLeaderboardProps {
  isLoggedIn: boolean;
  userRole: UserRole | null;
  comics: ComicBookData[];
  authHeaders: () => Promise<Record<string, string>>;
  onOpenComic: (comicId: number) => void;
  onLoginClick: () => void;
}

interface ReadProgressItem {
  comicId: number;
  comicTitle: string;
  genre: string;
  coverImageUrl: string;
  currentPageNumber: number;
  totalPages: number;
  updatedAt: string;
}

export function ReaderProfileLeaderboard({
  isLoggedIn,
  userRole,
  comics,
  authHeaders,
  onOpenComic,
  onLoginClick,
}: ReaderProfileLeaderboardProps) {
  const [tab, setTab] = useState<'profile' | 'leaderboard'>(isLoggedIn ? 'profile' : 'leaderboard');
  const [stats, setStats] = useState<UserGamificationStats | null>(null);
  const [bookmarkIds, setBookmarkIds] = useState<number[]>([]);
  const [readProgress, setReadProgress] = useState<ReadProgressItem[]>([]);
  const [devRequests, setDevRequests] = useState<DeveloperAccessRequest[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Request developer access form
  const [reason, setReason] = useState('');
  const [portfolioNote, setPortfolioNote] = useState('');
  const [reqMsg, setReqMsg] = useState<string | null>(null);
  const [submittingReq, setSubmittingReq] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const lbRes = await fetch('/api/leaderboard');
      if (lbRes.ok) {
        const lbData = await lbRes.json();
        setLeaderboard(lbData.leaderboard || []);
      }
      if (isLoggedIn) {
        const headers = await authHeaders();
        const dashRes = await fetch('/api/reader/dashboard', { headers });
        if (dashRes.ok) {
          const d = await dashRes.json();
          setStats(d.stats || null);
          setBookmarkIds(d.bookmarkIds || []);
          setReadProgress(d.readProgress || []);
          setDevRequests(d.developerRequests || []);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [isLoggedIn, authHeaders]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const savedBooks = useMemo(
    () => comics.filter((c) => bookmarkIds.includes(c.id)),
    [comics, bookmarkIds],
  );

  // Build genre breakdown for inline SVG chart
  const genreMastery = useMemo(() => {
    const map = new Map<string, number>();
    readProgress.forEach((rp) => {
      const pct = Math.min(100, Math.round((rp.currentPageNumber / Math.max(1, rp.totalPages)) * 100));
      map.set(rp.genre || 'Umum', Math.max(map.get(rp.genre || 'Umum') || 0, pct));
    });
    savedBooks.forEach((b) => {
      if (!map.has(b.genre)) map.set(b.genre, 25);
    });
    if (map.size === 0) {
      map.set('Petualangan', 35);
      map.set('Edukasi STEM & Coding SD', 20);
    }
    return Array.from(map.entries()).slice(0, 5);
  }, [readProgress, savedBooks]);

  const handleSubmitDevRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 10) return;
    setSubmittingReq(true);
    setReqMsg(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/reader/request-developer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ reason, portfolioNote }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim permohonan.');
      setReason('');
      setPortfolioNote('');
      setReqMsg('Permohonan Akses Developer berhasil dikirim ke Admin Server!');
      await loadAll();
    } catch (err: unknown) {
      setReqMsg(err instanceof Error ? err.message : 'Gagal mengirim permohonan.');
    } finally {
      setSubmittingReq(false);
    }
  };

  const weekly = stats?.weeklyActivity || [];
  const maxXpDay = Math.max(20, ...weekly.map((w) => w.xpEarned));
  const latestDevReq = devRequests[0] || null;
  const xpIntoLevel = stats ? stats.xp % 100 : 0;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#D9482B] font-semibold">
            <Trophy className="w-3.5 h-3.5" /> Gamifikasi & Progres Pembaca
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#141619] mt-1">
            Peringkat, Koleksi & Profil Pembaca
          </h2>
        </div>

        <div className="inline-flex bg-[#EFECE6] p-1 rounded-xl border border-[#DCD6C8]">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              tab === 'profile' ? 'bg-[#141619] text-white' : 'text-[#575B63] hover:text-[#141619]'
            }`}
          >
            Profil & Koleksi Saya
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              tab === 'leaderboard'
                ? 'bg-[#141619] text-white'
                : 'text-[#575B63] hover:text-[#141619]'
            }`}
          >
            Papan Peringkat Global
          </button>
        </div>
      </div>

      {tab === 'profile' ? (
        !isLoggedIn ? (
          <div className="bg-white rounded-2xl border border-[#DCD6C8] p-10 text-center space-y-4">
            <Trophy className="w-12 h-12 text-[#D9482B] mx-auto" />
            <h3 className="font-serif text-2xl font-bold text-[#141619]">
              Simpan Buku, Kumpulkan XP & Naiki Peringkat!
            </h3>
            <p className="text-sm text-[#575B63] max-w-md mx-auto">
              Masuk dengan Google untuk melacak halaman bacaan terakhir, menyimpan komik favorit, grafik aktivitas mingguan, dan mengajukan akses Developer.
            </p>
            <button
              type="button"
              onClick={onLoginClick}
              className="px-6 py-3 rounded-xl bg-[#D9482B] hover:bg-[#b83b22] text-white text-sm font-bold cursor-pointer"
            >
              Masuk dengan Google
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Top Gamification Stats Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#141619] text-[#FAF8F4] rounded-2xl p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
                  <span>Level Pembaca</span>
                  <Zap className="w-4 h-4 text-[#F59E0B]" />
                </div>
                <p className="font-serif text-3xl font-bold">Lv. {stats?.level || 1}</p>
                <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-[#F59E0B]"
                    style={{ width: `${Math.max(8, xpIntoLevel)}%` }}
                  />
                </div>
                <p className="text-[11px] font-mono text-[#D1D5DB]">{stats?.xp || 0} Total XP</p>
              </div>

              <div className="bg-white rounded-2xl border border-[#DCD6C8] p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-[#575B63]">
                  <span>Streak Harian</span>
                  <Flame className="w-4 h-4 text-[#D9482B]" />
                </div>
                <p className="font-serif text-3xl font-bold text-[#141619]">
                  {stats?.streakDays || 1} Hari
                </p>
                <p className="text-xs text-[#575B63]">
                  {stats?.pagesRead || 0} halaman selesai dibaca
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-[#DCD6C8] p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-[#575B63]">
                  <span>Tantangan Edu / Coding</span>
                  <Sparkles className="w-4 h-4 text-[#0EA5E9]" />
                </div>
                <p className="font-serif text-3xl font-bold text-[#141619]">
                  {stats?.quizzesSolved || 0}
                </p>
                <p className="text-xs text-[#575B63]">Kuis, Matematika & Coding SD lulus</p>
              </div>

              <div className="bg-white rounded-2xl border border-[#DCD6C8] p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-[#575B63]">
                  <span>Buku Tersimpan</span>
                  <BookMarked className="w-4 h-4 text-[#10B981]" />
                </div>
                <p className="font-serif text-3xl font-bold text-[#141619]">
                  {savedBooks.length}
                </p>
                <p className="text-xs text-[#575B63]">
                  {stats?.booksCompleted || 0} tamat hingga akhir bab
                </p>
              </div>
            </div>

            {/* Inline SVG Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-[#DCD6C8] p-5 space-y-3">
                <h3 className="font-serif text-lg font-bold text-[#141619]">
                  Grafik XP & Aktivitas Mingguan
                </h3>
                <svg viewBox="0 0 420 155" className="w-full h-40">
                  {weekly.map((day, idx) => {
                    const barW = 34;
                    const x = 18 + idx * 56;
                    const barH = Math.max(8, Math.round((day.xpEarned / maxXpDay) * 98));
                    const y = 118 - barH;
                    return (
                      <g key={day.date}>
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={6}
                          fill={day.xpEarned > 0 ? '#D9482B' : '#E5E7EB'}
                        />
                        <text
                          x={x + barW / 2}
                          y={y - 6}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#141619"
                          fontWeight="700"
                        >
                          {day.xpEarned}
                        </text>
                        <text
                          x={x + barW / 2}
                          y={138}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#575B63"
                        >
                          {day.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              <div className="bg-white rounded-2xl border border-[#DCD6C8] p-5 space-y-3">
                <h3 className="font-serif text-lg font-bold text-[#141619]">
                  Penguasaan Genre & Koleksi Lencana
                </h3>
                <div className="space-y-2.5">
                  {genreMastery.map(([genreName, pct]) => (
                    <div key={genreName} className="space-y-1">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-[#141619]">{genreName}</span>
                        <span className="font-mono text-[#575B63]">{pct}%</span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-[#EFECE6] overflow-hidden">
                        <div className="h-full bg-[#141619] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                {stats?.badges && stats.badges.length > 0 && (
                  <div className="pt-2 flex flex-wrap gap-2">
                    {stats.badges.map((b) => (
                      <span
                        key={b}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FEF3C7] text-[#92400E] text-xs font-semibold"
                      >
                        <Award className="w-3.5 h-3.5" /> {b}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Saved Bookmarks + Reading Progress */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-[#DCD6C8] p-5 space-y-3">
                <h3 className="font-serif text-lg font-bold text-[#141619] flex items-center gap-2">
                  <BookMarked className="w-4 h-4 text-[#D9482B]" /> Daftar Buku Tersimpan (Bookmarks)
                </h3>
                {savedBooks.length === 0 ? (
                  <p className="text-xs text-[#575B63] py-4">
                    Belum ada buku yang disimpan. Klik ikon Bookmark pada kartu katalog atau saat membaca buku 3D.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {savedBooks.map((book) => (
                      <div
                        key={book.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FAF8F4] border border-[#DCD6C8]"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#141619] truncate">{book.title}</p>
                          <p className="text-xs text-[#575B63]">{book.genre}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenComic(book.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#141619] text-white text-xs font-semibold cursor-pointer shrink-0"
                        >
                          Buka 3D
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-[#DCD6C8] p-5 space-y-3">
                <h3 className="font-serif text-lg font-bold text-[#141619] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#D9482B]" /> Riwayat Progres Baca
                </h3>
                {readProgress.length === 0 ? (
                  <p className="text-xs text-[#575B63] py-4">
                    Mulai baca komik interaktif untuk merekam posisi halaman terakhir Anda secara otomatis.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {readProgress.map((rp) => {
                      const pct = Math.min(
                        100,
                        Math.round((rp.currentPageNumber / Math.max(1, rp.totalPages)) * 100),
                      );
                      return (
                        <div
                          key={rp.comicId}
                          className="p-3 rounded-xl bg-[#FAF8F4] border border-[#DCD6C8] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[#141619] truncate">
                              {rp.comicTitle}
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenComic(rp.comicId)}
                              className="text-xs font-semibold text-[#D9482B] hover:underline cursor-pointer shrink-0"
                            >
                              Lanjut Hal. {rp.currentPageNumber}
                            </button>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#E5E0D5] overflow-hidden">
                            <div className="h-full bg-[#D9482B]" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Request Developer Access Card (only for standard reader role) */}
            {userRole === 'user' && (
              <div className="bg-[#141619] text-[#FAF8F4] rounded-2xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-xs font-mono uppercase tracking-wider text-[#F59E0B] flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4" /> Tingkatkan Akun Menjadi Kreator / Guru
                    </p>
                    <h3 className="font-serif text-xl font-bold mt-1">
                      Ajukan Akses Developer & Unggah Buku
                    </h3>
                    <p className="text-xs text-[#D1D5DB] mt-1">
                      Setelah disetujui Admin Server, Anda dapat membuka Developer Studio, membuat komik visual, modul Matematika/Kuis/Coding SD, dan mengunggah file buku.
                    </p>
                  </div>
                  {latestDevReq && (
                    <span
                      className={`px-3 py-1 rounded-lg text-xs font-bold ${
                        latestDevReq.status === 'approved'
                          ? 'bg-[#10B981]/20 text-[#6EE7B7]'
                          : latestDevReq.status === 'rejected'
                            ? 'bg-[#EF4444]/20 text-[#FCA5A5]'
                            : 'bg-[#F59E0B]/20 text-[#FCD34D]'
                      }`}
                    >
                      Status Pengajuan: {latestDevReq.status.toUpperCase()}
                    </span>
                  )}
                </div>

                {(!latestDevReq || latestDevReq.status === 'rejected') && (
                  <form onSubmit={handleSubmitDevRequest} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Tujuan & jenis komik / bahan ajar STEM yang ingin dibuat..."
                      className="px-3.5 py-2.5 rounded-xl bg-[#1D1F24] border border-[#31343D] text-sm text-white"
                    />
                    <input
                      type="text"
                      value={portfolioNote}
                      onChange={(e) => setPortfolioNote(e.target.value)}
                      placeholder="Link portofolio / nama sekolah / pengalaman (opsional)"
                      className="px-3.5 py-2.5 rounded-xl bg-[#1D1F24] border border-[#31343D] text-sm text-white"
                    />
                    <div className="sm:col-span-2 flex items-center justify-between gap-3">
                      <span className="text-xs text-[#9CA3AF]">
                        Admin akan meninjau permohonan Anda di Konsol Admin Server.
                      </span>
                      <button
                        type="submit"
                        disabled={submittingReq || reason.trim().length < 10}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#D9482B] hover:bg-[#b83b22] disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" /> Kirim Permohonan
                      </button>
                    </div>
                  </form>
                )}

                {reqMsg && (
                  <p className="text-xs text-[#6EE7B7] bg-[#10B981]/10 px-3 py-2 rounded-lg">
                    {reqMsg}
                  </p>
                )}
              </div>
            )}
          </div>
        )
      ) : (
        /* GLOBAL LEADERBOARD TAB */
        <div className="bg-white rounded-2xl border border-[#DCD6C8] overflow-hidden shadow-sm">
          <div className="px-5 py-4 bg-[#141619] text-[#FAF8F4] flex items-center justify-between">
            <h3 className="font-serif text-lg font-bold flex items-center gap-2">
              <Trophy className="w-5 h-5 text-[#F59E0B]" /> Klasemen Pembaca & Pelajar Aktif
            </h3>
            <span className="text-xs font-mono text-[#9CA3AF]">Top {leaderboard.length} Pemain</span>
          </div>

          {loading ? (
            <p className="text-sm text-[#575B63] text-center py-10">Memuat papan peringkat...</p>
          ) : leaderboard.length === 0 ? (
            <p className="text-sm text-[#575B63] text-center py-10">
              Belum ada skor tercatat. Mulai membaca atau selesaikan tantangan kuis!
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#FAF8F4] border-b border-[#DCD6C8] text-xs font-mono uppercase text-[#575B63]">
                  <tr>
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-4 py-3">Nama Pemain</th>
                    <th className="px-4 py-3">Level</th>
                    <th className="px-4 py-3">XP</th>
                    <th className="px-4 py-3">Halaman</th>
                    <th className="px-4 py-3">Kuis/Coding</th>
                    <th className="px-4 py-3">Streak</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE5DA]">
                  {leaderboard.map((row) => (
                    <tr key={row.userUid} className="hover:bg-[#FAF8F4]">
                      <td className="px-4 py-3 font-mono font-bold">
                        {row.rank === 1 ? '🥇 #1' : row.rank === 2 ? '🥈 #2' : row.rank === 3 ? '🥉 #3' : `#${row.rank}`}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#141619]">{row.displayName}</span>
                          {row.role !== 'user' && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#EFECE6] text-[10px] font-semibold">
                              <ShieldCheck className="w-3 h-3 text-[#D9482B]" /> {row.role}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#D9482B]">
                        Lv. {row.level}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold">{row.xp}</td>
                      <td className="px-4 py-3 font-mono text-[#575B63]">{row.pagesRead}</td>
                      <td className="px-4 py-3 font-mono text-[#575B63]">{row.quizzesSolved}</td>
                      <td className="px-4 py-3 font-mono text-[#575B63]">{row.streakDays}h 🔥</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
