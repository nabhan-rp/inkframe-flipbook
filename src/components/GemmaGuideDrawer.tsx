import React, { useState } from 'react';
import { Bot, Cpu, Send, X } from 'lucide-react';
import { t } from '../lib/i18n';
import type { AppLang, ComicPageData, GemmaModelVariant } from '../types/comic';

interface GemmaGuideDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: AppLang;
  comicTitle: string;
  activePage: ComicPageData | null;
  variables: Record<string, number>;
}

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  modelUsed?: GemmaModelVariant;
}

export function GemmaGuideDrawer({
  open,
  onClose,
  lang,
  comicTitle,
  activePage,
  variables,
}: GemmaGuideDrawerProps) {
  const copy = t(lang);
  const [modelVariant, setModelVariant] = useState<GemmaModelVariant>('gemma-3-4b-it');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    const nextHistory = [...messages, { role: 'user' as const, text: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setError(null);

    const pageSummary = activePage
      ? activePage.panels
          .map((p) => `${p.caption}${p.dialogue ? ` (${p.speaker || 'Tokoh'}: "${p.dialogue}")` : ''}`)
          .join(' | ')
      : comicTitle;

    const choicesText = activePage
      ? activePage.choices.map((c) => c.label).join(' ; ')
      : '';

    try {
      const res = await fetch('/api/ai/gemma-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelVariant,
          lang,
          comicTitle,
          chapterTitle: activePage?.chapterTitle || 'Bab 1',
          pageNumber: activePage?.pageNumber || 1,
          pageSummary,
          choicesText,
          variables,
          history: nextHistory.slice(0, -1).map((m) => ({ role: m.role, text: m.text })),
          message: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menghubungi asisten Gemma.');
      }
      setMessages((prev) => [
        ...prev,
        { role: 'model', text: data.reply, modelUsed: data.modelUsed },
      ]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Terjadi kendala saat menghubungi Gemma.');
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts =
    lang === 'en'
      ? [
          'Give me a spoiler-free hint for this page',
          'How do current story variables affect endings?',
          'Suggest an unexpected twist for my Story Fork',
        ]
      : [
          'Beri petunjuk tanpa spoiler untuk halaman ini',
          'Bagaimana pengaruh variabel cerita saat ini?',
          'Beri 2 ide kelanjutan alur cerita untuk Story Fork',
        ];

  return (
    <aside
      aria-label={copy.gemmaTitle}
      className="fixed top-4 right-4 bottom-24 z-30 w-[min(410px,92vw)] bg-[#FAF8F4] text-[#141619] border border-[#141619]/15 rounded-xl shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3.5 border-b border-[#141619]/10 bg-[#F2EFE9] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Bot className="w-5 h-5 text-[#D9482B] shrink-0" />
          <div className="min-w-0">
            <h3 className="font-display text-base font-semibold leading-tight truncate">
              {copy.gemmaTitle}
            </h3>
            <p className="text-xs text-[#575B63] truncate">
              {comicTitle} · Hal. {activePage?.pageNumber ?? 1}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-lg text-[#575B63] hover:text-[#141619] hover:bg-[#141619]/5 transition-colors"
          aria-label="Tutup pemandu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Two Gemma 3 Parameter Variants Selector */}
      <div className="px-4 py-2.5 border-b border-[#141619]/10 bg-[#FAF8F4]">
        <div className="flex items-center gap-1 p-1 bg-[#F2EFE9] rounded-lg">
          <button
            type="button"
            onClick={() => setModelVariant('gemma-3-4b-it')}
            className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              modelVariant === 'gemma-3-4b-it'
                ? 'bg-[#141619] text-[#FAF8F4]'
                : 'text-[#575B63] hover:text-[#141619]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>{copy.gemmaModel4b}</span>
          </button>
          <button
            type="button"
            onClick={() => setModelVariant('gemma-3-27b-it')}
            className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              modelVariant === 'gemma-3-27b-it'
                ? 'bg-[#D9482B] text-white'
                : 'text-[#575B63] hover:text-[#141619]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>{copy.gemmaModel27b}</span>
          </button>
        </div>
        <p className="text-[11px] text-[#575B63] mt-1.5 leading-snug">{copy.gemmaDesc}</p>
      </div>

      {/* Chat Thread */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {messages.length === 0 && (
          <div className="space-y-2 pt-2">
            <p className="text-xs text-[#575B63]">
              {lang === 'en'
                ? 'Pick a quick question or type your own:'
                : 'Pilih pertanyaan cepat atau tulis langsung di bawah:'}
            </p>
            <div className="flex flex-col gap-1.5">
              {quickPrompts.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => void sendPrompt(qp)}
                  className="text-left text-xs px-3 py-2 rounded-lg bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#141619] border border-[#141619]/10 transition-colors"
                >
                  {qp}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-[#141619] text-[#FAF8F4]'
                  : 'bg-[#F2EFE9] text-[#141619] border border-[#141619]/10'
              }`}
            >
              {m.text}
            </div>
            {m.modelUsed && (
              <span className="mt-1 text-[10px] font-mono-tabular text-[#575B63]">
                {m.modelUsed}
              </span>
            )}
          </div>
        ))}

        {loading && (
          <div className="text-xs font-mono-tabular text-[#575B63] py-1">
            {modelVariant} {lang === 'en' ? 'thinking...' : 'sedang menyusun panduan...'}
          </div>
        )}

        {error && (
          <div className="text-xs text-[#B91C1C] bg-[#FEE2E2] border border-[#B91C1C]/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendPrompt(input);
        }}
        className="p-3 border-t border-[#141619]/10 bg-[#FAF8F4] flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={copy.gemmaPlaceholder}
          className="flex-1 min-w-0 px-3 py-2 text-sm bg-[#F2EFE9] border border-[#141619]/15 rounded-lg focus:outline-none focus:border-[#D9482B]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="px-3.5 py-2 rounded-lg bg-[#D9482B] text-white text-sm font-medium hover:bg-[#BD3B21] disabled:opacity-40 transition-colors flex items-center gap-1.5 shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{copy.gemmaSend}</span>
        </button>
      </form>
    </aside>
  );
}
