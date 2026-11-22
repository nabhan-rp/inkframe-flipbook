import { useEffect, useState } from 'react';
import {
  Award,
  Bot,
  Calculator,
  CheckCircle2,
  Code2,
  HelpCircle,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { soundFx } from '../lib/soundFx';
import type { AppLang, CodingCommandBlock, PageEduBlock } from '../types/comic';

interface InteractiveEduModalProps {
  open: boolean;
  onClose: () => void;
  comicId: number;
  pageNumber: number;
  eduBlocks: PageEduBlock[];
  solvedBlockIds: string[];
  isLoggedIn: boolean;
  lang: AppLang;
  authHeaders: () => Promise<Record<string, string>>;
  onSolved: (blockId: string, xpEarned: number) => void;
}

const HEADING_DIRS = [
  { dx: 1, dy: 0, arrow: '→' }, // East
  { dx: 0, dy: 1, arrow: '↓' }, // South
  { dx: -1, dy: 0, arrow: '←' }, // West
  { dx: 0, dy: -1, arrow: '↑' }, // North
];

function expandCommands(program: CodingCommandBlock[]): CodingCommandBlock[] {
  const flat: CodingCommandBlock[] = [];
  for (let i = 0; i < program.length; i++) {
    const cmd = program[i];
    if (cmd === 'ULANGI_2X' && i + 1 < program.length) {
      const next = program[i + 1];
      flat.push(next, next);
      i += 1;
    } else if (cmd !== 'ULANGI_2X') {
      flat.push(cmd);
    }
  }
  return flat;
}

export function InteractiveEduModal({
  open,
  onClose,
  comicId,
  pageNumber,
  eduBlocks,
  solvedBlockIds,
  isLoggedIn,
  lang,
  authHeaders,
  onSolved,
}: InteractiveEduModalProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [numericAnswer, setNumericAnswer] = useState('');
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Coding SD robot simulation state
  const [program, setProgram] = useState<CodingCommandBlock[]>([]);
  const [robotPos, setRobotPos] = useState({ x: 0, y: 0 });
  const [robotDirIdx, setRobotDirIdx] = useState(0); // 0 = East
  const [runningCode, setRunningCode] = useState(false);

  const block = eduBlocks[activeIdx] || eduBlocks[0];

  useEffect(() => {
    if (!open || !block) return;
    setNumericAnswer('');
    setSelectedChoice(null);
    setShowHint(false);
    setFeedback(null);
    setProgram([]);
    setRobotPos(block.startPos || { x: 0, y: 0 });
    setRobotDirIdx(0);
    setRunningCode(false);
  }, [open, activeIdx, block?.id]);

  if (!open || !block) return null;

  const isSolved = solvedBlockIds.includes(`${comicId}:${block.id}`);

  const recordSolve = async (b: PageEduBlock) => {
    soundFx.playStoryStamp();
    if (!isLoggedIn) {
      setFeedback({
        ok: true,
        msg:
          lang === 'en'
            ? `Correct! (+${b.xpReward} XP preview — sign in with Google to save leaderboard XP!)`
            : `Tepat sekali! (+${b.xpReward} XP — masuk dengan Google agar poin tersimpan di papan peringkat!)`,
      });
      onSolved(b.id, 0);
      return;
    }

    setSubmitting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/reader/edu-solve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          comicId,
          pageNumber,
          blockId: b.id,
          xpAwarded: b.xpReward || 25,
        }),
      });
      const data = await res.json();
      const gained = Number(data.xpEarned || 0);
      setFeedback({
        ok: true,
        msg:
          gained > 0
            ? `Berhasil! +${gained} XP ditambahkan ke profil & papan peringkat Anda.`
            : 'Jawaban benar! Tantangan ini sudah terselesaikan sebelumnya.',
      });
      onSolved(b.id, gained);
    } catch {
      setFeedback({ ok: true, msg: 'Jawaban benar!' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckMath = async () => {
    const cleanInput = numericAnswer.trim().replace(',', '.').toLowerCase();
    const expected = String(block.expectedAnswer || '')
      .trim()
      .replace(',', '.')
      .toLowerCase();
    if (!cleanInput) return;

    const numIn = Number(cleanInput);
    const numExp = Number(expected);
    const isCorrect =
      cleanInput === expected || (!Number.isNaN(numIn) && !Number.isNaN(numExp) && Math.abs(numIn - numExp) < 0.001);

    if (isCorrect) {
      await recordSolve(block);
    } else {
      soundFx.playErrorBuzz();
      setFeedback({
        ok: false,
        msg: 'Belum tepat. Coba periksa langkah perhitungan atau buka Petunjuk!',
      });
    }
  };

  const handleCheckQuiz = async () => {
    if (block.quizMode === 'numeric_input') {
      const cleanIn = numericAnswer.trim().toLowerCase();
      const expected = String(block.correctAnswerText || block.expectedAnswer || '').trim().toLowerCase();
      if (cleanIn === expected) await recordSolve(block);
      else {
        soundFx.playErrorBuzz();
        setFeedback({ ok: false, msg: 'Jawaban belum cocok, coba sekali lagi.' });
      }
      return;
    }

    if (selectedChoice === null) return;
    if (selectedChoice === block.correctIndex) {
      await recordSolve(block);
    } else {
      soundFx.playErrorBuzz();
      setFeedback({
        ok: false,
        msg: 'Pilihan kurang tepat. Coba baca kembali konteks ceritanya.',
      });
    }
  };

  const handleRunCodingSd = async () => {
    if (runningCode || program.length === 0) return;
    const gridSize = block.gridSize || 4;
    const start = block.startPos || { x: 0, y: 0 };
    const goal = block.goalPos || { x: gridSize - 1, y: gridSize - 1 };
    const obstacles = block.obstacles || [];

    setRunningCode(true);
    setFeedback(null);
    let pos = { ...start };
    let dirIdx = 0;
    setRobotPos(pos);
    setRobotDirIdx(dirIdx);

    const steps = expandCommands(program);
    for (const cmd of steps) {
      await new Promise((r) => setTimeout(r, 380));
      if (cmd === 'BELOK_KANAN') {
        dirIdx = (dirIdx + 1) % 4;
        soundFx.playChoiceClick();
      } else if (cmd === 'BELOK_KIRI') {
        dirIdx = (dirIdx + 3) % 4;
        soundFx.playChoiceClick();
      } else if (cmd === 'MAJU' || cmd === 'LOMPAT') {
        const stepLen = cmd === 'LOMPAT' ? 2 : 1;
        const delta = HEADING_DIRS[dirIdx];
        const nx = pos.x + delta.dx * stepLen;
        const ny = pos.y + delta.dy * stepLen;
        if (nx < 0 || ny < 0 || nx >= gridSize || ny >= gridSize) {
          soundFx.playErrorBuzz();
          setFeedback({
            ok: false,
            msg: 'Ups! Robot keluar dari peta grid. Tekan Reset lalu atur ulang blok perintahnya.',
          });
          setRunningCode(false);
          return;
        }
        const hitObstacle = obstacles.some((o) => o.x === nx && o.y === ny);
        if (hitObstacle) {
          soundFx.playErrorBuzz();
          setFeedback({
            ok: false,
            msg: 'Robot menabrak rintangan! Gunakan BELOK atau LOMPAT untuk melewatinya.',
          });
          setRunningCode(false);
          return;
        }
        pos = { x: nx, y: ny };
        soundFx.playChoiceClick();
      }
      setRobotPos(pos);
      setRobotDirIdx(dirIdx);
    }

    setRunningCode(false);
    if (pos.x === goal.x && pos.y === goal.y) {
      await recordSolve(block);
    } else {
      soundFx.playErrorBuzz();
      setFeedback({
        ok: false,
        msg: `Robot berhenti di (${pos.x + 1}, ${pos.y + 1}), tujuan kapsul ada di (${goal.x + 1}, ${goal.y + 1}).`,
      });
    }
  };

  const resetCodingGrid = () => {
    setRobotPos(block.startPos || { x: 0, y: 0 });
    setRobotDirIdx(0);
    setFeedback(null);
  };

  const availableBlocks: CodingCommandBlock[] = block.availableBlocks || [
    'MAJU',
    'BELOK_KANAN',
    'BELOK_KIRI',
    'ULANGI_2X',
    'LOMPAT',
  ];

  const gridSize = block.gridSize || 4;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-[#FAF8F4] text-[#141619] rounded-2xl border border-[#DCD6C8] shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-[#141619] text-[#FAF8F4] border-b border-[#31343D]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-lg bg-[#D9482B] flex items-center justify-center">
              {block.type === 'math' ? (
                <Calculator className="w-5 h-5 text-white" />
              ) : block.type === 'coding_sd' ? (
                <Code2 className="w-5 h-5 text-white" />
              ) : (
                <HelpCircle className="w-5 h-5 text-white" />
              )}
            </span>
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-[#F59E0B]">
                APE Edukatif Interaktif · +{block.xpReward || 25} XP
              </p>
              <h3 className="font-serif text-base sm:text-lg font-bold leading-tight">
                {block.title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Multi-block tabs if > 1 */}
        {eduBlocks.length > 1 && (
          <div className="flex gap-2 px-5 pt-4 overflow-x-auto">
            {eduBlocks.map((b, i) => {
              const solved = solvedBlockIds.includes(`${comicId}:${b.id}`);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setActiveIdx(i)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors shrink-0 cursor-pointer flex items-center gap-1.5 ${
                    i === activeIdx
                      ? 'bg-[#141619] text-white border-[#141619]'
                      : 'bg-white text-[#575B63] border-[#DCD6C8] hover:border-[#141619]'
                  }`}
                >
                  {solved && <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />}
                  <span>
                    {i + 1}. {b.type === 'math' ? 'Matematika' : b.type === 'coding_sd' ? 'Coding SD' : 'Kuis'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-md font-mono font-semibold bg-[#E8E2D5] text-[#141619]">
              Tingkat: {block.difficulty === 'lanjutan' ? 'Lanjutan (SMP/SMA)' : 'Dasar (SD)'}
            </span>
            {isSolved && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold bg-[#D1FAE5] text-[#065F46]">
                <Award className="w-3.5 h-3.5" /> Sudah Diselesaikan
              </span>
            )}
          </div>

          {/* MATH MODE */}
          {block.type === 'math' && (
            <div className="space-y-4">
              {block.formula && (
                <div className="p-4 rounded-xl bg-[#141619] text-[#FAF8F4] font-mono text-base sm:text-lg text-center tracking-wide border border-[#31343D]">
                  {block.formula}
                </div>
              )}
              <p className="text-sm leading-relaxed text-[#141619] font-medium">
                {block.promptText}
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="flex-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={numericAnswer}
                    onChange={(e) => setNumericAnswer(e.target.value)}
                    placeholder="Ketik jawaban angka Anda..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DCD6C8] text-sm font-mono focus:outline-none focus:border-[#D9482B]"
                  />
                  {block.unit && (
                    <span className="px-3 py-2.5 rounded-xl bg-[#EFECE6] text-xs font-mono font-semibold text-[#575B63] shrink-0">
                      {block.unit}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCheckMath}
                  className="px-5 py-2.5 rounded-xl bg-[#D9482B] hover:bg-[#b83b22] text-white text-sm font-semibold cursor-pointer shrink-0"
                >
                  Periksa Jawaban
                </button>
              </div>

              {block.steps && block.steps.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowHint((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D9482B] hover:underline cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {showHint ? 'Sembunyikan Langkah Penyelesaian' : 'Lihat Langkah Penyelesaian'}
                  </button>
                  {showHint && (
                    <ol className="mt-2 p-3.5 rounded-xl bg-white border border-[#DCD6C8] space-y-1.5 text-xs text-[#374151] list-decimal pl-7">
                      {block.steps.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </div>
          )}

          {/* QUIZ MODE */}
          {block.type === 'quiz' && (
            <div className="space-y-4">
              <p className="text-sm sm:text-base font-semibold text-[#141619] leading-relaxed">
                {block.question}
              </p>

              {block.quizMode === 'numeric_input' ? (
                <input
                  type="text"
                  value={numericAnswer}
                  onChange={(e) => setNumericAnswer(e.target.value)}
                  placeholder="Ketik jawaban singkat Anda..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DCD6C8] text-sm"
                />
              ) : (
                <div className="space-y-2">
                  {(block.options || []).map((opt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        soundFx.playChoiceClick();
                        setSelectedChoice(idx);
                      }}
                      className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-all cursor-pointer flex items-center gap-3 ${
                        selectedChoice === idx
                          ? 'bg-[#141619] text-white border-[#141619]'
                          : 'bg-white text-[#141619] border-[#DCD6C8] hover:border-[#D9482B]'
                      }`}
                    >
                      <span className="w-6 h-6 rounded-full border border-current flex items-center justify-center text-xs font-mono shrink-0">
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span>{opt}</span>
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={handleCheckQuiz}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#D9482B] hover:bg-[#b83b22] text-white text-sm font-semibold cursor-pointer"
              >
                Kunci Jawaban Kuis
              </button>

              {feedback?.ok && block.explanation && (
                <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46]">
                  <strong>Pembahasan:</strong> {block.explanation}
                </div>
              )}
            </div>
          )}

          {/* CODING SD STORY MODE */}
          {block.type === 'coding_sd' && (
            <div className="space-y-4">
              {block.storyMission && (
                <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs sm:text-sm text-[#1E3A8A] leading-relaxed">
                  <strong>Misi Cerita Robot Lumi:</strong> {block.storyMission}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                {/* Visual Grid */}
                <div className="p-3 rounded-xl bg-[#141619] border border-[#31343D]">
                  <div
                    className="grid gap-1.5"
                    style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))` }}
                  >
                    {Array.from({ length: gridSize * gridSize }).map((_, idx) => {
                      const gx = idx % gridSize;
                      const gy = Math.floor(idx / gridSize);
                      const isRobot = robotPos.x === gx && robotPos.y === gy;
                      const isGoal = (block.goalPos?.x ?? gridSize - 1) === gx && (block.goalPos?.y ?? gridSize - 1) === gy;
                      const isObstacle = (block.obstacles || []).some((o) => o.x === gx && o.y === gy);

                      return (
                        <div
                          key={`${gx}-${gy}`}
                          className={`aspect-square rounded-lg flex flex-col items-center justify-center text-xs font-mono border ${
                            isRobot
                              ? 'bg-[#D9482B] text-white border-[#F59E0B]'
                              : isGoal
                                ? 'bg-[#10B981]/25 text-[#6EE7B7] border-[#10B981]'
                                : isObstacle
                                  ? 'bg-[#374151] text-[#9CA3AF] border-[#4B5563]'
                                  : 'bg-[#1D1F24] text-[#6B7280] border-[#2C2F38]'
                          }`}
                        >
                          {isRobot ? (
                            <div className="flex flex-col items-center">
                              <Bot className="w-5 h-5" />
                              <span className="text-[11px] font-bold leading-none">
                                {HEADING_DIRS[robotDirIdx].arrow}
                              </span>
                            </div>
                          ) : isGoal ? (
                            <span className="text-sm font-bold">★</span>
                          ) : isObstacle ? (
                            <span>🪨</span>
                          ) : (
                            <span className="text-[10px] opacity-40">
                              {gx + 1},{gy + 1}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-[11px] text-[#9CA3AF] text-center font-mono">
                    Lumi menghadap: {HEADING_DIRS[robotDirIdx].arrow} · Target: ★ (
                    {(block.goalPos?.x ?? gridSize - 1) + 1},{' '}
                    {(block.goalPos?.y ?? gridSize - 1) + 1})
                  </p>
                </div>

                {/* Block Coding Palette & Program Stack */}
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[#575B63] mb-1.5">
                      1. Klik Blok Perintah untuk Menyusun Algoritma:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {availableBlocks.map((cmd) => (
                        <button
                          key={cmd}
                          type="button"
                          disabled={runningCode || program.length >= (block.maxBlocks || 10)}
                          onClick={() => {
                            soundFx.playChoiceClick();
                            setProgram((prev) => [...prev, cmd]);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#141619] hover:bg-[#262930] disabled:opacity-40 text-white text-[11px] font-mono font-semibold cursor-pointer"
                        >
                          + {cmd}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-xs font-semibold text-[#575B63]">
                        2. Urutan Program ({program.length}/{block.maxBlocks || 10}):
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setProgram([]);
                          resetCodingGrid();
                        }}
                        className="text-[11px] text-[#D9482B] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Kosongkan
                      </button>
                    </div>
                    <div className="min-h-[88px] p-2.5 rounded-xl bg-white border border-[#DCD6C8] flex flex-wrap gap-1.5 content-start">
                      {program.length === 0 ? (
                        <span className="text-xs text-[#9CA3AF]">
                          Belum ada blok. Tambahkan blok dari atas...
                        </span>
                      ) : (
                        program.map((cmd, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setProgram((prev) => prev.filter((_, i) => i !== idx))}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#F2EFE9] border border-[#DCD6C8] text-[11px] font-mono font-semibold text-[#141619] hover:border-[#D9482B] cursor-pointer"
                            title="Klik untuk hapus blok ini"
                          >
                            <span>
                              {idx + 1}. {cmd}
                            </span>
                            <X className="w-3 h-3 text-[#575B63]" />
                          </button>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={runningCode || program.length === 0}
                      onClick={handleRunCodingSd}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      <Play className="w-4 h-4" /> Jalankan Kode
                    </button>
                    <button
                      type="button"
                      disabled={runningCode}
                      onClick={resetCodingGrid}
                      className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-xl bg-[#EFECE6] hover:bg-[#E5DFD3] text-[#141619] text-xs font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reset
                    </button>
                  </div>

                  {block.solutionHint && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowHint((v) => !v)}
                        className="text-xs text-[#D9482B] hover:underline font-medium cursor-pointer"
                      >
                        {showHint ? 'Tutup Petunjuk Algoritma' : 'Butuh Petunjuk?'}
                      </button>
                      {showHint && (
                        <p className="mt-1.5 p-2.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E]">
                          {block.solutionHint}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs sm:text-sm font-medium ${
                feedback.ok
                  ? 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]'
                  : 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.msg}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
