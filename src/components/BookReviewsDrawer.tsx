import { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Reply, Send, ShieldCheck, Star, X } from 'lucide-react';
import { soundFx } from '../lib/soundFx';
import type { BookRatingEntry, SystemCapabilities, UserRole } from '../types/comic';

interface BookReviewsDrawerProps {
  open: boolean;
  onClose: () => void;
  comicId: number;
  comicTitle: string;
  userRole: UserRole | null;
  isLoggedIn: boolean;
  capabilities: SystemCapabilities;
  authHeaders: () => Promise<Record<string, string>>;
  onRatingUpdated?: () => void;
}

const ROLE_BADGE: Record<UserRole, { label: string; cls: string }> = {
  admin: { label: 'Admin', cls: 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]' },
  developer: { label: 'Developer', cls: 'bg-[#DBEAFE] text-[#1E40AF] border-[#93C5FD]' },
  user: { label: 'Pembaca', cls: 'bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]' },
};

export function BookReviewsDrawer({
  open,
  onClose,
  comicId,
  comicTitle,
  userRole,
  isLoggedIn,
  capabilities,
  authHeaders,
  onRatingUpdated,
}: BookReviewsDrawerProps) {
  const [ratings, setRatings] = useState<BookRatingEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [stars, setStars] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [replyOpenId, setReplyOpenId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadRatings = useCallback(async () => {
    if (!comicId) return;
    setLoading(true);
    try {
      const headers = isLoggedIn ? await authHeaders() : {};
      const res = await fetch(`/api/comics/${comicId}/ratings`, { headers });
      if (res.ok) {
        const data = await res.json();
        setRatings(data.ratings || []);
      }
    } finally {
      setLoading(false);
    }
  }, [comicId, isLoggedIn, authHeaders]);

  useEffect(() => {
    if (open) {
      setStatusMsg(null);
      void loadRatings();
    }
  }, [open, loadRatings]);

  if (!open) return null;

  const canComment =
    isLoggedIn &&
    capabilities.commentPolicy !== 'disabled' &&
    (capabilities.commentPolicy !== 'admin_dev_only' ||
      userRole === 'admin' ||
      userRole === 'developer');

  const avgStars =
    ratings.length > 0
      ? (ratings.reduce((acc, r) => acc + r.rating, 0) / ratings.length).toFixed(1)
      : '0.0';

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canComment || reviewText.trim().length < 3) return;
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/comics/${comicId}/ratings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ rating: stars, reviewText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim ulasan.');
      soundFx.playStoryStamp();
      setReviewText('');
      setStatusMsg(
        data.rating?.status === 'pending_moderation'
          ? 'Ulasan terkirim dan menunggu persetujuan moderator Admin.'
          : 'Ulasan Anda telah dipublikasikan secara terbuka!',
      );
      await loadRatings();
      onRatingUpdated?.();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Gagal mengirim ulasan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReply = async (ratingId: number) => {
    if (!canComment || replyText.trim().length < 2) return;
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/ratings/${ratingId}/replies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ comicId, body: replyText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim balasan.');
      soundFx.playChoiceClick();
      setReplyText('');
      setReplyOpenId(null);
      setStatusMsg(
        data.reply?.status === 'pending_moderation'
          ? 'Balasan dikirim ke antrean moderasi.'
          : 'Balasan publik ditambahkan.',
      );
      await loadRatings();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Gagal mengirim balasan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-lg h-full bg-[#FAF8F4] text-[#141619] border-l border-[#DCD6C8] shadow-2xl flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 bg-[#141619] text-[#FAF8F4]">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#F59E0B]">
              Rating & Diskusi Publik
            </p>
            <h3 className="font-serif text-lg font-bold line-clamp-1">{comicTitle}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Bar */}
        <div className="px-5 py-3.5 bg-[#F2EFE9] border-b border-[#DCD6C8] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl font-serif font-bold text-[#141619]">{avgStars}</span>
            <div className="flex items-center gap-0.5 text-[#F59E0B]">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star
                  key={n}
                  className="w-4 h-4"
                  fill={Number(avgStars) >= n - 0.3 ? 'currentColor' : 'none'}
                />
              ))}
            </div>
          </div>
          <span className="text-xs font-mono text-[#575B63]">
            {ratings.length} Ulasan Terbuka
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Review Composer */}
          {canComment ? (
            <form
              onSubmit={handleSubmitReview}
              className="p-4 rounded-xl bg-white border border-[#DCD6C8] space-y-3 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#575B63]">
                  Beri Rating Anda
                </span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        soundFx.playChoiceClick();
                        setStars(n);
                      }}
                      className="p-1 text-[#F59E0B] cursor-pointer hover:scale-110 transition-transform"
                    >
                      <Star className="w-5 h-5" fill={stars >= n ? 'currentColor' : 'none'} />
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={3}
                value={reviewText}
                onChange={(e) => setReviewText(e.target.value)}
                placeholder="Tulis pendapat, ulasan, atau pertanyaan Anda agar bisa dibaca & dibalas developer maupun pembaca lain..."
                className="w-full px-3 py-2 rounded-lg border border-[#DCD6C8] bg-[#FAF8F4] text-sm focus:outline-none focus:border-[#D9482B]"
              />
              <button
                type="submit"
                disabled={submitting || reviewText.trim().length < 3}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#D9482B] hover:bg-[#b83b22] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Kirim Ulasan Publik
              </button>
            </form>
          ) : (
            <div className="p-3.5 rounded-xl bg-[#F2EFE9] border border-[#DCD6C8] text-xs text-[#575B63] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#D9482B] shrink-0" />
              <span>
                {capabilities.commentPolicy === 'disabled'
                  ? 'Komentar & ulasan sedang dinonaktifkan oleh Admin Server.'
                  : !isLoggedIn
                    ? 'Masuk dengan Google terlebih dahulu untuk memberi rating bintang & membalas ulasan.'
                    : 'Kebijakan komentar saat ini dibatasi untuk Admin & Developer.'}
              </span>
            </div>
          )}

          {statusMsg && (
            <div className="p-3 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E3A8A]">
              {statusMsg}
            </div>
          )}

          {/* Reviews + Public Nested Replies */}
          {loading ? (
            <p className="text-xs text-[#575B63] text-center py-8">Memuat ulasan & diskusi...</p>
          ) : ratings.length === 0 ? (
            <div className="text-center py-8 text-xs text-[#575B63]">
              <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-40" />
              Belum ada ulasan. Jadilah pembaca pertama yang memberi rating!
            </div>
          ) : (
            <div className="space-y-4">
              {ratings.map((item) => {
                const badge = ROLE_BADGE[item.userRole] || ROLE_BADGE.user;
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-xl bg-white border border-[#DCD6C8] space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#141619]">
                            {item.userName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          {item.status === 'pending_moderation' && (
                            <span className="px-2 py-0.5 rounded text-[10px] bg-[#FEF3C7] text-[#92400E]">
                              Menunggu Moderasi
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-[#6B7280]">
                          {new Date(item.createdAt).toLocaleString('id-ID')}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 text-[#F59E0B] shrink-0">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className="w-3.5 h-3.5"
                            fill={item.rating >= n ? 'currentColor' : 'none'}
                          />
                        ))}
                      </div>
                    </div>

                    <p className="text-sm text-[#1F2937] leading-relaxed">{item.reviewText}</p>

                    {/* Public Replies */}
                    {item.replies && item.replies.length > 0 && (
                      <div className="mt-2.5 pl-3.5 border-l-2 border-[#DCD6C8] space-y-2">
                        {item.replies.map((rep) => {
                          const rBadge = ROLE_BADGE[rep.authorRole] || ROLE_BADGE.user;
                          return (
                            <div key={rep.id} className="p-2.5 rounded-lg bg-[#FAF8F4] text-xs">
                              <div className="flex items-center gap-2 flex-wrap mb-1">
                                <span className="font-bold text-[#141619]">
                                  {rep.authorName}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${rBadge.cls}`}
                                >
                                  {rBadge.label}
                                </span>
                                <span className="text-[10px] font-mono text-[#6B7280]">
                                  {new Date(rep.createdAt).toLocaleDateString('id-ID')}
                                </span>
                              </div>
                              <p className="text-[#374151]">{rep.body}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Reply trigger */}
                    {canComment && (
                      <div className="pt-1">
                        {replyOpenId === item.id ? (
                          <div className="flex gap-2 mt-2">
                            <input
                              type="text"
                              value={replyText}
                              onChange={(e) => setReplyText(e.target.value)}
                              placeholder="Tulis balasan publik (dibaca semua user)..."
                              className="flex-1 px-3 py-1.5 rounded-lg border border-[#DCD6C8] text-xs bg-[#FAF8F4]"
                            />
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleSubmitReply(item.id)}
                              className="px-3 py-1.5 rounded-lg bg-[#141619] text-white text-xs font-semibold cursor-pointer"
                            >
                              Balas
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyOpenId(null)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#F2EFE9] text-xs cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setReplyOpenId(item.id);
                              setReplyText('');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#D9482B] hover:underline cursor-pointer"
                          >
                            <Reply className="w-3.5 h-3.5" /> Balas Ulasan
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
