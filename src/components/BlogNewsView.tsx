import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Eye,
  Globe,
  MessageSquare,
  Newspaper,
  PenSquare,
  Search,
  Send,
  Sparkles,
  Upload,
  User,
  X,
} from 'lucide-react';
import { RichTextEditor, SafeHtmlView } from './RichTextEditor';
import type { BlogPostEntry, SystemCapabilities, UserRole } from '../types/comic';

interface BlogNewsViewProps {
  userRole: UserRole | null;
  isLoggedIn: boolean;
  capabilities: SystemCapabilities;
  authHeaders: () => Promise<Record<string, string>>;
}

const CATEGORIES = ['Semua', 'Berita', 'Edukasi & APE', 'Teknologi & Rilis', 'Cerita Kreator'];

export function BlogNewsView({
  userRole,
  isLoggedIn,
  capabilities,
  authHeaders,
}: BlogNewsViewProps) {
  const [posts, setPosts] = useState<BlogPostEntry[]>([]);
  const [selectedPost, setSelectedPost] = useState<BlogPostEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Comment composer
  const [commentBody, setCommentBody] = useState('');
  const [replyTargetId, setReplyTargetId] = useState<number | null>(null);
  const [commentMsg, setCommentMsg] = useState<string | null>(null);

  // Article composer modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Berita');
  const [newCoverUrl, setNewCoverUrl] = useState(
    '/src/assets/images/panel_secret_archive_1795317507268.jpg',
  );
  const [newContentHtml, setNewContentHtml] = useState('');
  const [composerBusy, setComposerBusy] = useState(false);
  const [composerStatus, setComposerStatus] = useState<string | null>(null);

  // Google Search Grounding assistant inside Blog composer
  const [researchQuery, setResearchQuery] = useState('');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchSources, setResearchSources] = useState<Array<{ title: string; uri: string }>>([]);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    try {
      const headers = isLoggedIn ? await authHeaders() : {};
      const res = await fetch('/api/blog', { headers });
      if (res.ok) {
        const data = await res.json();
        setPosts(data.posts || []);
      }
    } finally {
      setLoading(false);
    }
  }, [isLoggedIn, authHeaders]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const openArticle = async (slugOrId: string | number) => {
    setCommentMsg(null);
    const headers = isLoggedIn ? await authHeaders() : {};
    const res = await fetch(`/api/blog/${slugOrId}`, { headers });
    if (res.ok) {
      const data = await res.json();
      setSelectedPost(data.post);
    }
  };

  const canCreateBlog = (() => {
    if (!isLoggedIn || !userRole) return false;
    if (userRole === 'admin') return true;
    if (capabilities.blogCreatePolicy === 'admin_only') return false;
    if (capabilities.blogCreatePolicy === 'admin_dev') return userRole === 'developer';
    return true;
  })();

  const canComment =
    isLoggedIn &&
    capabilities.commentPolicy !== 'disabled' &&
    (capabilities.commentPolicy !== 'admin_dev_only' ||
      userRole === 'admin' ||
      userRole === 'developer');

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      const matchCat = category === 'Semua' || p.category === category;
      const matchQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.excerpt.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [posts, category, searchQuery]);

  const handleUploadCover = async (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = String(reader.result || '');
      try {
        const headers = await authHeaders();
        const res = await fetch('/api/cdn/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type || 'image/jpeg',
            base64,
          }),
        });
        const data = await res.json();
        if (res.ok && data.asset?.proxyUrl) {
          setNewCoverUrl(data.asset.proxyUrl);
        }
      } catch {
        // ignore upload error
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunSearchGrounding = async () => {
    if (!researchQuery.trim() || researchLoading) return;
    setResearchLoading(true);
    setResearchSources([]);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/ai/search-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ query: researchQuery }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal riset web.');
      const block = `<p>${String(data.summary || '').replace(/\n/g, '</p><p>')}</p>`;
      setNewContentHtml((prev) => `${prev}${block}`);
      setResearchSources(data.sources || []);
    } catch (err: unknown) {
      setComposerStatus(err instanceof Error ? err.message : 'Gagal riset Search Grounding.');
    } finally {
      setResearchLoading(false);
    }
  };

  const handlePublishArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContentHtml.trim()) return;
    setComposerBusy(true);
    setComposerStatus(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/blog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          title: newTitle,
          category: newCategory,
          coverImageUrl: newCoverUrl,
          contentHtml: newContentHtml,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan artikel.');
      setComposerOpen(false);
      setNewTitle('');
      setNewContentHtml('');
      setResearchSources([]);
      await loadPosts();
      if (data.post?.slug) {
        await openArticle(data.post.slug);
      }
    } catch (err: unknown) {
      setComposerStatus(err instanceof Error ? err.message : 'Gagal menerbitkan artikel.');
    } finally {
      setComposerBusy(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost || commentBody.trim().length < 2) return;
    const headers = await authHeaders();
    const res = await fetch(`/api/blog/${selectedPost.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        body: commentBody,
        parentCommentId: replyTargetId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setCommentMsg(data.error || 'Gagal mengirim komentar.');
      return;
    }
    setCommentBody('');
    setReplyTargetId(null);
    setCommentMsg(
      data.comment?.status === 'pending_moderation'
        ? 'Komentar masuk ke antrean moderasi Admin.'
        : 'Komentar ditambahkan!',
    );
    await openArticle(selectedPost.slug);
  };

  // ARTICLE DETAIL VIEW
  if (selectedPost) {
    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <button
          type="button"
          onClick={() => setSelectedPost(null)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#DCD6C8] text-xs font-semibold text-[#141619] hover:border-[#D9482B] mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke Blog & Berita
        </button>

        <article className="bg-white rounded-2xl border border-[#DCD6C8] overflow-hidden shadow-sm">
          {selectedPost.coverImageUrl && (
            <div className="h-56 sm:h-72 w-full bg-[#141619] overflow-hidden">
              <img
                src={selectedPost.coverImageUrl}
                alt={selectedPost.title}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          <div className="p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="px-3 py-1 rounded-md bg-[#D9482B]/10 text-[#D9482B] font-semibold">
                {selectedPost.category}
              </span>
              {selectedPost.status !== 'published' && (
                <span className="px-2.5 py-1 rounded-md bg-[#FEF3C7] text-[#92400E] font-semibold">
                  {selectedPost.status === 'pending_review' ? 'Menunggu Moderasi' : selectedPost.status}
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-[#575B63]">
                <User className="w-3.5 h-3.5" /> {selectedPost.authorName} ({selectedPost.authorRole})
              </span>
              <span className="inline-flex items-center gap-1 text-[#575B63] font-mono">
                <Calendar className="w-3.5 h-3.5" />{' '}
                {new Date(selectedPost.createdAt).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
              <span className="inline-flex items-center gap-1 text-[#575B63] font-mono">
                <Eye className="w-3.5 h-3.5" /> {selectedPost.viewsCount} dibaca
              </span>
            </div>

            <h1 className="font-serif text-2xl sm:text-4xl font-bold text-[#141619] leading-tight">
              {selectedPost.title}
            </h1>

            <div className="pt-2 border-t border-[#EAE5DA] text-[#1F2937]">
              <SafeHtmlView html={selectedPost.contentHtml} />
            </div>
          </div>
        </article>

        {/* Comments Section */}
        <div className="mt-8 bg-white rounded-2xl border border-[#DCD6C8] p-6 space-y-5">
          <h3 className="font-serif text-xl font-bold text-[#141619] flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#D9482B]" />
            Komentar & Diskusi ({selectedPost.comments?.length || 0})
          </h3>

          {canComment ? (
            <form onSubmit={handleSubmitComment} className="space-y-3">
              {replyTargetId && (
                <div className="flex items-center justify-between text-xs px-3 py-1.5 rounded-lg bg-[#EFF6FF] text-[#1E40AF]">
                  <span>Membalas komentar #{replyTargetId}</span>
                  <button
                    type="button"
                    onClick={() => setReplyTargetId(null)}
                    className="underline cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              )}
              <textarea
                rows={3}
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder="Tulis tanggapan atau pertanyaan Anda tentang artikel ini..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD6C8] bg-[#FAF8F4] text-sm focus:outline-none focus:border-[#D9482B]"
              />
              <button
                type="submit"
                disabled={commentBody.trim().length < 2}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#141619] hover:bg-[#262930] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Kirim Komentar
              </button>
            </form>
          ) : (
            <p className="text-xs text-[#575B63] bg-[#F2EFE9] p-3 rounded-xl">
              {isLoggedIn
                ? 'Komentar dibatasi oleh kebijakan Admin Server saat ini.'
                : 'Masuk dengan Google untuk berdiskusi di kolom komentar.'}
            </p>
          )}

          {commentMsg && (
            <p className="text-xs font-medium text-[#1E40AF] bg-[#EFF6FF] px-3 py-2 rounded-lg">
              {commentMsg}
            </p>
          )}

          <div className="space-y-3">
            {(selectedPost.comments || []).map((c) => (
              <div
                key={c.id}
                className={`p-3.5 rounded-xl border ${
                  c.parentCommentId
                    ? 'ml-6 bg-[#FAF8F4] border-[#DCD6C8]'
                    : 'bg-[#FAF8F4] border-[#DCD6C8]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-[#141619]">{c.authorName}</span>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-[#DCD6C8] text-[10px] font-mono">
                      {c.authorRole}
                    </span>
                    <span className="text-[11px] font-mono text-[#6B7280]">
                      {new Date(c.createdAt).toLocaleString('id-ID')}
                    </span>
                  </div>
                  {canComment && (
                    <button
                      type="button"
                      onClick={() => setReplyTargetId(c.id)}
                      className="text-[11px] font-semibold text-[#D9482B] hover:underline cursor-pointer"
                    >
                      Balas
                    </button>
                  )}
                </div>
                <p className="text-sm text-[#374151]">{c.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#D9482B] font-semibold">
            <Newspaper className="w-3.5 h-3.5" /> Portal Editorial & Rilis
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#141619] mt-1">
            Blog & Berita InkFrame
          </h2>
          <p className="text-sm text-[#575B63] mt-1">
            Pembaruan platform, panduan APE Matematika & Coding SD untuk guru, serta kisah kreator komik.
          </p>
        </div>

        {canCreateBlog && (
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#D9482B] hover:bg-[#b83b22] text-white text-sm font-bold shadow-sm cursor-pointer shrink-0"
          >
            <PenSquare className="w-4 h-4" /> Tulis Artikel / Berita
          </button>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-2xl border border-[#DCD6C8] p-3.5 mb-8 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                category === cat
                  ? 'bg-[#141619] text-white'
                  : 'bg-[#FAF8F4] text-[#575B63] hover:text-[#141619]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul artikel atau penulis..."
            className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[#FAF8F4] border border-[#DCD6C8] text-xs focus:outline-none focus:border-[#D9482B]"
          />
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-[#575B63] text-center py-12">Memuat artikel...</p>
      ) : filteredPosts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#DCD6C8] p-10 text-center text-sm text-[#575B63]">
          Belum ada artikel yang cocok dengan kategori atau pencarian Anda.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredPosts.map((post) => (
            <article
              key={post.id}
              onClick={() => openArticle(post.slug)}
              className="group bg-white rounded-2xl border border-[#DCD6C8] overflow-hidden shadow-sm hover:shadow-md hover:border-[#D9482B] transition-all cursor-pointer flex flex-col"
            >
              <div className="h-44 bg-[#141619] overflow-hidden relative">
                <img
                  src={
                    post.coverImageUrl ||
                    '/src/assets/images/panel_secret_archive_1795317507268.jpg'
                  }
                  alt={post.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#141619]/85 text-[#FAF8F4] text-[11px] font-semibold">
                  {post.category}
                </span>
              </div>
              <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <h3 className="font-serif text-lg font-bold text-[#141619] group-hover:text-[#D9482B] transition-colors line-clamp-2">
                    {post.title}
                  </h3>
                  <p className="text-xs text-[#575B63] mt-2 line-clamp-3 leading-relaxed">
                    {post.excerpt}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#EAE5DA] flex items-center justify-between text-[11px] text-[#6B7280]">
                  <span className="font-semibold text-[#141619] truncate max-w-[140px]">
                    {post.authorName}
                  </span>
                  <div className="flex items-center gap-3 font-mono shrink-0">
                    <span>{new Date(post.createdAt).toLocaleDateString('id-ID')}</span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="w-3 h-3" /> {post.commentCount ?? 0}
                    </span>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* ARTICLE COMPOSER MODAL */}
      {composerOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-[#FAF8F4] text-[#141619] rounded-2xl border border-[#DCD6C8] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 bg-[#141619] text-[#FAF8F4]">
              <h3 className="font-serif text-lg font-bold">Tulis Artikel Blog / Berita</h3>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePublishArticle} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">Judul Artikel</label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Contoh: Panduan APE Matematika & Coding SD untuk Guru..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DCD6C8] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Kategori</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#DCD6C8] text-sm"
                  >
                    {CATEGORIES.filter((c) => c !== 'Semua').map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Gambar Sampul (URL atau Unggah ke CDN)</label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newCoverUrl}
                    onChange={(e) => setNewCoverUrl(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#DCD6C8] text-xs font-mono"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#141619] text-white text-xs font-semibold cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" /> Unggah CDN
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadCover(f);
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Optional Gemini Google Search Grounding Helper */}
              {capabilities.aiMasterEnabled &&
                (userRole === 'admin' || userRole === 'developer') && (
                  <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] space-y-2">
                    <p className="text-xs font-bold text-[#1E3A8A] flex items-center gap-1.5">
                      <Globe className="w-4 h-4" /> Riset Fakta Cepat (Gemini Google Search Grounding)
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={researchQuery}
                        onChange={(e) => setResearchQuery(e.target.value)}
                        placeholder="Topik riset berita/edukasi terkini..."
                        className="flex-1 px-3 py-1.5 rounded-lg bg-white border border-[#BFDBFE] text-xs"
                      />
                      <button
                        type="button"
                        disabled={researchLoading}
                        onClick={handleRunSearchGrounding}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {researchLoading ? 'Mencari...' : 'Sisipkan Rangkuman'}
                      </button>
                    </div>
                    {researchSources.length > 0 && (
                      <div className="text-[11px] text-[#1E40AF] flex flex-wrap gap-2">
                        <span>Sumber:</span>
                        {researchSources.map((s, idx) => (
                          <a
                            key={idx}
                            href={s.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline"
                          >
                            {s.title || s.uri}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}

              <div>
                <label className="block text-xs font-bold mb-1">Isi Artikel (Editor WYSIWYG)</label>
                <RichTextEditor
                  value={newContentHtml}
                  onChange={setNewContentHtml}
                  placeholder="Tulis isi berita atau artikel edukasi di sini..."
                  minHeightClass="min-h-[200px]"
                />
              </div>

              {composerStatus && (
                <p className="text-xs text-[#991B1B] bg-[#FEF2F2] p-2.5 rounded-lg">
                  {composerStatus}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#EFECE6] text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={composerBusy}
                  className="px-5 py-2.5 rounded-xl bg-[#D9482B] hover:bg-[#b83b22] text-white text-xs font-bold cursor-pointer"
                >
                  {composerBusy ? 'Menyimpan...' : 'Terbitkan Artikel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
