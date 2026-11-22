import React, { useState } from 'react';
import { Feather, Sparkles, X } from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { t } from '../lib/i18n';
import { renderProceduralAspectArtDataUrl } from '../lib/comicRenderer';
import type { AppLang, AspectRatioOption, UserStoryForkData } from '../types/comic';

interface StoryForkModalProps {
  open: boolean;
  onClose: () => void;
  comicId: number;
  comicTitle: string;
  parentPageNumber: number;
  lang: AppLang;
  onForkCreated: (fork: UserStoryForkData) => void;
}

const ASPECT_RATIOS: AspectRatioOption[] = ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9'];

export function StoryForkModal({
  open,
  onClose,
  comicId,
  comicTitle,
  parentPageNumber,
  lang,
  onForkCreated,
}: StoryForkModalProps) {
  const { authFetch, capabilities } = useAuth();
  const copy = t(lang);

  const [mode, setMode] = useState<'ai' | 'manual'>('manual');
  const [branchTitle, setBranchTitle] = useState('');
  const [playerPrompt, setPlayerPrompt] = useState('');
  const [speaker, setSpeaker] = useState('');
  const [dialogue, setDialogue] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('4:3');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const effectiveMode = capabilities.aiMasterEnabled ? mode : 'manual';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerPrompt.trim() || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const generatedArt = renderProceduralAspectArtDataUrl(playerPrompt, aspectRatio);
      const res = await authFetch(`/api/comics/${comicId}/fork`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: effectiveMode,
          lang,
          parentPageNumber,
          branchTitle: branchTitle.trim() || playerPrompt.trim().slice(0, 46),
          playerPrompt: playerPrompt.trim(),
          speaker: speaker.trim() || (lang === 'en' ? 'Traveler' : 'Pengelana'),
          dialogue: dialogue.trim() || playerPrompt.trim(),
          aspectRatio,
          panels:
            effectiveMode === 'manual'
              ? [
                  {
                    id: `fork-p-${Date.now()}`,
                    caption: playerPrompt.trim(),
                    speaker: speaker.trim() || (lang === 'en' ? 'Traveler' : 'Pengelana'),
                    dialogue: dialogue.trim() || playerPrompt.trim(),
                    imageUrl: generatedArt,
                    aspectRatio,
                    sceneTheme: 'custom',
                    moodColor: '#D9482B',
                  },
                ]
              : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan alur cerita.');
      }

      // Attach procedural artwork for AI-compiled panels if missing imageUrl
      const fork: UserStoryForkData = data.fork;
      fork.panels = fork.panels.map((p) => ({
        ...p,
        imageUrl: p.imageUrl || renderProceduralAspectArtDataUrl(p.caption || playerPrompt, aspectRatio),
      }));

      setBranchTitle('');
      setPlayerPrompt('');
      setSpeaker('');
      setDialogue('');
      onForkCreated(fork);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim alur cerita.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#141619]/75 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#FAF8F4] text-[#141619] border border-[#141619]/20 rounded-xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[#F2EFE9] border-b border-[#141619]/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Feather className="w-5 h-5 text-[#D9482B]" />
            <div>
              <h2 className="font-display text-lg font-semibold">{copy.forkPromptTitle}</h2>
              <p className="text-xs text-[#575B63]">
                {comicTitle} · Dari Halaman {parentPageNumber}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#575B63] hover:text-[#141619] hover:bg-[#141619]/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-sm text-[#575B63] leading-relaxed">{copy.forkPromptDesc}</p>

          {capabilities.aiMasterEnabled && (
            <div className="flex items-center gap-1 p-1 bg-[#F2EFE9] rounded-lg">
              <button
                type="button"
                onClick={() => setMode('manual')}
                className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors ${
                  effectiveMode === 'manual' ? 'bg-[#141619] text-[#FAF8F4]' : 'text-[#575B63] hover:text-[#141619]'
                }`}
              >
                {copy.forkModeManual}
              </button>
              <button
                type="button"
                onClick={() => setMode('ai')}
                className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
                  effectiveMode === 'ai' ? 'bg-[#D9482B] text-white' : 'text-[#575B63] hover:text-[#141619]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{copy.forkModeAi}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#575B63] mb-1">
                {lang === 'en' ? 'Chapter / Branch Title' : 'Judul Cabang Cerita'}
              </label>
              <input
                type="text"
                value={branchTitle}
                onChange={(e) => setBranchTitle(e.target.value)}
                placeholder={lang === 'en' ? 'e.g. Secret Rooftop Escape' : 'mis. Pelarian Lewat Atap Menara'}
                className="w-full px-3 py-2 text-sm bg-[#F2EFE9] border border-[#141619]/15 rounded-lg focus:outline-none focus:border-[#D9482B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#575B63] mb-1">
                {lang === 'en' ? 'Panel Aspect Ratio' : 'Rasio Aspek Panel'}
              </label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#F2EFE9] border border-[#141619]/15 rounded-lg focus:outline-none focus:border-[#D9482B]"
              >
                {ASPECT_RATIOS.map((ar) => (
                  <option key={ar} value={ar}>
                    {ar}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#575B63] mb-1">
              {effectiveMode === 'ai'
                ? lang === 'en'
                  ? 'Describe what happens next in your story'
                  : 'Deskripsikan kejadian selanjutnya dalam ceritamu'
                : lang === 'en'
                  ? 'Scene Narration / Caption'
                  : 'Narasi Adegan / Keterangan Panel'}
            </label>
            <textarea
              required
              rows={3}
              value={playerPrompt}
              onChange={(e) => setPlayerPrompt(e.target.value)}
              placeholder={
                lang === 'en'
                  ? 'The detective climbs the spiral stairs and finds a coded brass diary...'
                  : 'Detektif menaiki tangga spiral dan menemukan buku harian kuningan yang terkunci sandi...'
              }
              className="w-full px-3 py-2 text-sm bg-[#F2EFE9] border border-[#141619]/15 rounded-lg focus:outline-none focus:border-[#D9482B]"
            />
          </div>

          {effectiveMode === 'manual' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#575B63] mb-1">
                  {lang === 'en' ? 'Speaker' : 'Tokoh Bicara'}
                </label>
                <input
                  type="text"
                  value={speaker}
                  onChange={(e) => setSpeaker(e.target.value)}
                  placeholder="Inspektur Ardi"
                  className="w-full px-3 py-2 text-sm bg-[#F2EFE9] border border-[#141619]/15 rounded-lg focus:outline-none focus:border-[#D9482B]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#575B63] mb-1">
                  {lang === 'en' ? 'Speech Bubble Dialogue' : 'Dialog Balon Kata'}
                </label>
                <input
                  type="text"
                  value={dialogue}
                  onChange={(e) => setDialogue(e.target.value)}
                  placeholder={
                    lang === 'en'
                      ? 'This cipher matches the pocket watch!'
                      : 'Sandi ini cocok dengan jarum kronometer!'
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F2EFE9] border border-[#141619]/15 rounded-lg focus:outline-none focus:border-[#D9482B]"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="text-xs text-[#B91C1C] bg-[#FEE2E2] border border-[#B91C1C]/20 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#141619]/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[#575B63] hover:text-[#141619]"
            >
              {lang === 'en' ? 'Cancel' : 'Batal'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-medium bg-[#D9482B] text-white rounded-lg hover:bg-[#BD3B21] disabled:opacity-50 transition-colors"
            >
              {submitting
                ? lang === 'en'
                  ? 'Compiling Page...'
                  : 'Menyusun Halaman...'
                : copy.forkSubmit}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
