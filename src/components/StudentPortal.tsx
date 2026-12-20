import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  GitCompare,
  Layers,
  Loader2,
  MessageCircleHeart,
  Mic,
  Settings2,
  Sparkles,
  Square,
  Turtle,
  Volume2,
} from "lucide-react";
import type {
  AiEngineConfig,
  AiPronunciationReport,
  AssignmentItem,
  ErrorGroupId,
  HybridPronunciationJson,
  PhoneticDrillItem,
  StudentRecord,
  StudentTab,
  TeacherMessage,
  TranscriptSegment,
} from "../types";
import {
  COURSES,
  ERROR_GROUP_MAP,
  ERROR_GROUPS,
  FLASHCARDS_SEED,
  PRACTICE_ITEMS,
  SHADOWING_LIST,
  scoreColorInfo,
} from "../data/seedData";
import { analyzeStudentStrengthsWeaknesses } from "../utils/phonetics";
import { speakChinese } from "../utils/speech";
import {
  AcousticEngine,
  type AcousticTelemetry,
  type VadSnrQualityGate,
} from "../utils/acousticEngine";
import { preprocessMandarinSandhi } from "../utils/toneSandhi";
import {
  buildDeterministicDemoEvaluation,
  evaluatePronunciationHybrid,
  loadAiEngineConfig,
  mapSyllablesToSegments,
  saveAiEngineConfig,
} from "../utils/pronunciationEvaluator";
import { F0ContourSvg } from "./F0ContourSvg";
import { ThreeFlashcardStage } from "./ThreeFlashcardStage";
import { ThreeToneStage } from "./ThreeToneStage";
import { StrokeCanvas } from "./StrokeCanvas";
import { AiEngineConfigModal } from "./AiEngineConfigModal";
import { HybridReportView } from "./HybridReportView";

interface EvalResultState {
  total: number;
  initial: number;
  finalScore: number;
  tone: number;
  fluency: number;
  feedback: string;
  articulationTip?: string;
  studentF0: number[];
  xpGain: number;
  source: "hybrid" | "demo";
  engineLabel: string;
  hybrid: HybridPronunciationJson;
  telemetry?: AcousticTelemetry;
  recordedAudioUrl?: string;
}

interface StudentPortalProps {
  student: StudentRecord;
  activeTab: StudentTab;
  onChangeTab: (tab: StudentTab) => void;
  activeCourseId: string;
  onSelectCourse: (courseId: string) => void;
  activePracticeGroup: ErrorGroupId;
  activePracticeItemId: string;
  onSelectPracticeGroup: (groupId: ErrorGroupId) => void;
  onSelectPracticeItem: (itemId: string) => void;
  flashcardCourseFilter: string;
  onChangeFlashcardFilter: (courseId: string) => void;
  flashcardIndex: number;
  onChangeFlashcardIndex: (idx: number) => void;
  assignments: AssignmentItem[];
  messages: TeacherMessage[];
  zaloMode: boolean;
  onApplyPracticeResult: (payload: {
    group: ErrorGroupId;
    total: number;
    initial: number;
    finalScore: number;
    tone: number;
    fluency: number;
    xpGain: number;
    nativeF0?: number[];
    studentF0: number[];
    feedback: string;
    hanzi: string;
    pinyin: string;
    expectedPinyinAfterSandhi?: string;
    heardHanzi?: string;
    heardPinyin?: string;
    hanViet: string;
    meaning: string;
    durationSec?: number;
    segments?: TranscriptSegment[];
    recordedAudioUrl?: string;
    telemetry?: AcousticTelemetry;
    hybrid?: HybridPronunciationJson;
    aiReport?: AiPronunciationReport;
  }) => void;
  onMarkFlashcard: (cardId: string, mastered: boolean) => void;
  onAskAiPrompt: (prompt: string) => void;
  onSwitchToLecturer: () => void;
  onToast: (msg: string, type?: "success" | "info" | "error") => void;
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  student,
  activeTab,
  onChangeTab,
  activeCourseId,
  onSelectCourse,
  activePracticeGroup,
  activePracticeItemId,
  onSelectPracticeGroup,
  onSelectPracticeItem,
  flashcardCourseFilter,
  onChangeFlashcardFilter,
  flashcardIndex,
  onChangeFlashcardIndex,
  assignments,
  messages,
  zaloMode,
  onApplyPracticeResult,
  onMarkFlashcard,
  onAskAiPrompt,
  onSwitchToLecturer,
  onToast,
}) => {
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);
  const [lastEval, setLastEval] = useState<EvalResultState | null>(null);
  const [qualityWarning, setQualityWarning] = useState<VadSnrQualityGate | null>(
    null
  );
  const [liveRmsDb, setLiveRmsDb] = useState<number>(-60);
  const [toneViewMode, setToneViewMode] = useState<"3d" | "2d">("3d");
  const [engineConfig, setEngineConfig] = useState<AiEngineConfig>(() =>
    loadAiEngineConfig()
  );
  const [engineModalOpen, setEngineModalOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const acousticEngineRef = useRef<AcousticEngine | null>(null);
  const rmsHistoryRef = useRef<number[]>(new Array(44).fill(0));
  const waveRafRef = useRef<number | null>(null);

  const activeCourse =
    COURSES.find((c) => c.id === activeCourseId) || COURSES[0];

  const diagnosis = useMemo(
    () => analyzeStudentStrengthsWeaknesses(student.groupScores),
    [student.groupScores]
  );

  const weakGroup = ERROR_GROUP_MAP[diagnosis.weakest.groupId];
  const strongGroup = ERROR_GROUP_MAP[diagnosis.strongest.groupId];

  const myAssignments = useMemo(
    () => assignments.filter((a) => a.target === "ALL" || a.target === student.id),
    [assignments, student.id]
  );

  const myMessages = useMemo(
    () => messages.filter((m) => m.toStudentId === student.id),
    [messages, student.id]
  );

  const groupItems = useMemo(
    () => PRACTICE_ITEMS.filter((p) => p.group === activePracticeGroup),
    [activePracticeGroup]
  );

  const currentDrill: PhoneticDrillItem =
    groupItems.find((p) => p.id === activePracticeItemId) ||
    groupItems[0] ||
    PRACTICE_ITEMS[0];

  const currentGroupInfo = ERROR_GROUP_MAP[activePracticeGroup];

  const currentSandhi = useMemo(
    () => preprocessMandarinSandhi(currentDrill.hanzi, currentDrill.pinyin),
    [currentDrill.hanzi, currentDrill.pinyin]
  );

  const filteredDeck = useMemo(() => {
    if (flashcardCourseFilter === "ALL") return FLASHCARDS_SEED;
    const list = FLASHCARDS_SEED.filter((f) => f.courseId === flashcardCourseFilter);
    return list.length ? list : FLASHCARDS_SEED;
  }, [flashcardCourseFilter]);

  const safeCardIndex = Math.min(flashcardIndex, filteredDeck.length - 1);
  const currentCard = filteredDeck[safeCardIndex] || FLASHCARDS_SEED[0];

  // Clear eval result and quality warning when switching student or drill item
  useEffect(() => {
    setLastEval(null);
    setQualityWarning(null);
  }, [student.id, activePracticeItemId, activePracticeGroup]);

  // Reset flip when changing card
  useEffect(() => {
    setFlashcardFlipped(false);
  }, [safeCardIndex, flashcardCourseFilter]);

  // Cleanup Web Audio recorder on unmount
  useEffect(() => {
    return () => {
      if (waveRafRef.current) cancelAnimationFrame(waveRafRef.current);
      if (acousticEngineRef.current) {
        acousticEngineRef.current.cancel();
        acousticEngineRef.current = null;
      }
    };
  }, []);

  // Real-time RMS waveform canvas renderer driven by actual microphone amplitude
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const drawIdle = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const bars = 44;
      const bw = canvas.width / bars;
      ctx.strokeStyle = "rgba(140, 59, 62, 0.14)";
      ctx.beginPath();
      ctx.moveTo(0, canvas.height / 2);
      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();
      for (let i = 0; i < bars; i++) {
        const amp = 4;
        const y = (canvas.height - amp) / 2;
        ctx.fillStyle = "rgba(201, 91, 12, 0.24)";
        ctx.fillRect(i * bw + 1.5, y, Math.max(2, bw - 3), amp);
      }
    };

    if (!isRecording) {
      drawIdle();
      return;
    }

    const renderLiveRms = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const hist = rmsHistoryRef.current;
      const bars = hist.length;
      const bw = canvas.width / bars;
      const maxH = canvas.height - 8;

      for (let i = 0; i < bars; i++) {
        // Real RMS amplitude mapped smoothly (no Math.random())
        const rms = hist[i];
        const normalized = Math.min(1, Math.pow(rms * 4.2, 0.72));
        const barH = Math.max(4, normalized * maxH);
        const y = (canvas.height - barH) / 2;
        ctx.fillStyle =
          rms > 0.35
            ? "#C94E3F"
            : rms > 0.08
              ? "#C95B0C"
              : "#8C3B3E";
        ctx.fillRect(i * bw + 1.5, y, Math.max(2, bw - 3), barH);
      }

      waveRafRef.current = requestAnimationFrame(renderLiveRms);
    };

    renderLiveRms();
    return () => {
      if (waveRafRef.current) cancelAnimationFrame(waveRafRef.current);
    };
  }, [isRecording, activeTab]);

  const handleSaveEngineConfig = (next: AiEngineConfig) => {
    setEngineConfig(next);
    saveAiEngineConfig(next);
    onToast(
      next.mode === "gemini-hybrid"
        ? "Đã chuyển sang Gemini 2.5 Flash Audio + Client DSP."
        : "Đã lưu cấu hình Custom Backend API (FastAPI/Azure).",
      "success"
    );
  };

  const commitEvaluationResult = (
    evalOut: Awaited<ReturnType<typeof evaluatePronunciationHybrid>>,
    source: "hybrid" | "demo",
    telemetry?: AcousticTelemetry,
    recordedAudioUrl?: string
  ) => {
    const { hybrid, report, studentF0, engineLabel } = evalOut;
    const total = hybrid.overall_score;
    const initial = hybrid.sub_scores.initial;
    const finalS = hybrid.sub_scores.final;
    const tone = hybrid.sub_scores.tone;
    const fluency = hybrid.sub_scores.fluency;
    const xpGain = !hybrid.is_valid_speech
      ? 0
      : total >= 85
        ? 25
        : total >= 70
          ? 15
          : 10;

    setLastEval({
      total,
      initial,
      finalScore: finalS,
      tone,
      fluency,
      feedback: report.detailedFeedback || report.summaryVerdict,
      articulationTip: report.articulationTip,
      studentF0,
      xpGain,
      source,
      engineLabel,
      hybrid,
      telemetry,
      recordedAudioUrl,
    });

    const segments = mapSyllablesToSegments(
      hybrid.syllables,
      currentDrill.hanzi,
      total
    );

    onApplyPracticeResult({
      group: currentDrill.group,
      total,
      initial,
      finalScore: finalS,
      tone,
      fluency,
      xpGain,
      nativeF0: currentDrill.nativeF0,
      studentF0,
      feedback: report.summaryVerdict || report.detailedFeedback,
      hanzi: currentDrill.hanzi,
      pinyin: currentDrill.pinyin,
      expectedPinyinAfterSandhi: hybrid.expected_pinyin_after_sandhi,
      heardHanzi: hybrid.heard_hanzi,
      heardPinyin: hybrid.heard_pinyin,
      hanViet: currentDrill.hanViet,
      meaning: currentDrill.meaning,
      durationSec: telemetry?.duration_sec,
      segments,
      recordedAudioUrl,
      telemetry,
      hybrid,
      aiReport: report,
    });

    onToast(
      hybrid.is_valid_speech
        ? `${engineLabel}: ${total}/100 (+${xpGain} XP) — Đã đồng bộ sang Cổng Giảng viên!`
        : `Phát hiện giọng đọc chưa khớp câu mẫu (${total}/100) — Xem chi tiết chẩn đoán.`,
      total >= 80 ? "success" : hybrid.is_valid_speech ? "info" : "error"
    );
  };

  const handleToggleRecording = async () => {
    if (isRecording) {
      setIsRecording(false);
      const engine = acousticEngineRef.current;
      acousticEngineRef.current = null;
      if (!engine) return;

      const syllableCount = Math.max(1, currentSandhi.syllables.length);
      const result = engine.stopAndAnalyze(
        currentDrill.nativeF0,
        currentSandhi.expectedPinyinAfterSandhi,
        syllableCount
      );

      // Module 1: Strict VAD & SNR Quality Gate — STOP grading if failed
      if (!result.qualityGate.passed) {
        setQualityWarning(result.qualityGate);
        onToast(
          result.qualityGate.reasonVi ||
            "Chất lượng âm thanh chưa đạt chuẩn — vui lòng thu lại.",
          "error"
        );
        return;
      }

      setQualityWarning(null);
      setIsAnalyzingAi(true);
      try {
        const evalOut = await evaluatePronunciationHybrid({
          hanzi: currentDrill.hanzi,
          originalPinyin: currentDrill.pinyin,
          meaning: currentDrill.meaning,
          errorGroup: currentDrill.group,
          studentName: student.name,
          nativeF0: currentDrill.nativeF0,
          wavBlob: result.wavBlob,
          wavBase64: result.wavBase64,
          telemetry: result.telemetry,
          config: engineConfig,
        });

        commitEvaluationResult(
          evalOut,
          "hybrid",
          result.telemetry,
          result.wavUrl
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Lỗi khi gửi WAV 16 kHz và chỉ số âm học lên AI.";
        onToast(msg, "error");
      } finally {
        setIsAnalyzingAi(false);
      }
      return;
    }

    // Start real Web Audio 16 kHz Mono PCM recording
    setQualityWarning(null);
    rmsHistoryRef.current = new Array(44).fill(0);
    setLiveRmsDb(-60);

    try {
      const engine = new AcousticEngine();
      await engine.startRecording((rms) => {
        const hist = rmsHistoryRef.current;
        hist.shift();
        hist.push(rms);
        const db = rms > 1e-5 ? Math.round(20 * Math.log10(rms)) : -60;
        setLiveRmsDb(Math.max(-60, Math.min(0, db)));
      });
      acousticEngineRef.current = engine;
      setIsRecording(true);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Không thể truy cập Micro. Hãy cấp quyền Micro hoặc dùng nút Mô phỏng nhanh NCKH.";
      onToast(msg, "error");
    }
  };

  const runQuickDemoEval = (tier: "good" | "mid" | "low") => {
    if (isRecording) {
      setIsRecording(false);
      acousticEngineRef.current?.cancel();
      acousticEngineRef.current = null;
    }
    setQualityWarning(null);
    const evalOut = buildDeterministicDemoEvaluation(currentDrill, tier);
    commitEvaluationResult(evalOut, "demo", evalOut.report.telemetry);
  };

  const handlePlayTts = (text: string, rate = 0.85) => {
    speakChinese(text, rate);
    onToast(
      `Đang phát âm mẫu: ${text.slice(0, 20)}${text.length > 20 ? "…" : ""}`,
      "info"
    );
  };

  // =========================================================================
  // VIEW 1: HOME — HÀNH TRÌNH & MÔN HỌC
  // =========================================================================
  if (activeTab === "home") {
    return (
      <div className="space-y-5">
        {/* TDMU Ancient Town Hero Banner (Student Mode) */}
        <section className="hero-tdmu-bg rounded-3xl p-5 sm:p-7 text-white shadow-lg relative overflow-hidden border border-[#8C3B3E]/30 flex flex-col justify-between">
          <div className="relative z-10 flex flex-col md:flex-row md:items-end justify-between gap-4 zalo-col">
            <div className="max-w-lg">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-bold text-amber-200 mb-2.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Lộ trình cá nhân hóa • {student.classCode}</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight drop-shadow-sm">
                Chào {student.name}, sẵn sàng chuẩn hóa phát âm hôm nay?
              </h2>
              <p className="text-xs sm:text-sm text-white/90 mt-1.5 leading-relaxed">
                Môn đang học: <strong>{activeCourse.name}</strong> ({activeCourse.lecturer}). AI phát hiện bạn cần ưu tiên nhóm{" "}
                <strong>{weakGroup.shortName}</strong>.
              </p>
              <div className="flex flex-wrap gap-2 mt-4">
                <button
                  onClick={() => {
                    onSelectPracticeGroup(weakGroup.id);
                    onChangeTab("practice");
                  }}
                  className="amber-gradient px-4 py-2 rounded-xl text-xs sm:text-sm font-bold shadow-md hover:opacity-95 flex items-center gap-1.5 cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                  <span>Luyện nhóm yếu ({diagnosis.weakest.score}đ)</span>
                </button>
                <button
                  onClick={() => onChangeTab("flashcard")}
                  className="bg-black/35 hover:bg-black/45 border border-white/30 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Layers className="w-4 h-4" />
                  <span>Ôn Flashcard 3D</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 shrink-0 md:mt-20 zalo-no-mt">
              <div className="bg-black/45 border border-white/20 rounded-2xl px-3 py-2 text-center">
                <div className="text-base sm:text-lg font-extrabold text-amber-300 font-mono-num">
                  {student.overall}
                </div>
                <div className="text-[10px] text-white/85 font-semibold">
                  Điểm AI TB
                </div>
              </div>
              <div className="bg-black/45 border border-white/20 rounded-2xl px-3 py-2 text-center">
                <div className="text-base sm:text-lg font-extrabold text-emerald-300 font-mono-num">
                  {student.masteredCardIds.length}/{FLASHCARDS_SEED.length}
                </div>
                <div className="text-[10px] text-white/85 font-semibold">
                  Thẻ thuộc
                </div>
              </div>
              <div className="bg-black/45 border border-white/20 rounded-2xl px-3 py-2 text-center">
                <div className="text-base sm:text-lg font-extrabold text-orange-300 font-mono-num">
                  {student.streak}d
                </div>
                <div className="text-[10px] text-white/85 font-semibold">
                  Chuỗi học
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Course & Lecturer Selector */}
        <section className="card-warm rounded-3xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-extrabold text-ink flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#C95B0C]" />
                <span>Tùy chọn Môn học &amp; Giảng viên</span>
              </h3>
              <p className="text-xs text-inkMuted">
                Chọn môn học để tự động lọc bộ Flashcard 3D và bài tập phát âm AI tương ứng.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 zalo-stack">
            {COURSES.map((c) => {
              const selected = activeCourseId === c.id;
              const pct = Math.round((c.completedLessons / c.totalLessons) * 100);
              return (
                <button
                  key={c.id}
                  onClick={() => onSelectCourse(c.id)}
                  className={`text-left rounded-2xl p-4 border-2 transition-all cursor-pointer ${
                    selected
                      ? "border-[#C95B0C] bg-[#FFF8EE] shadow-md"
                      : "border-[#EAE0D2] bg-white hover:border-[#D9C5A8]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-gradient-to-r ${c.accent} text-white`}
                    >
                      {c.code}
                    </span>
                    {selected ? (
                      <span className="text-[10px] font-bold text-[#C95B0C] flex items-center gap-0.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Đang học
                      </span>
                    ) : (
                      <span className="text-[10px] text-inkMuted">{c.tag}</span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-ink leading-snug mb-1.5">
                    {c.name}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-inkMuted mb-3">
                    <span
                      className={`w-6 h-6 rounded-full bg-gradient-to-br ${c.accent} text-white text-[10px] font-bold flex items-center justify-center shrink-0`}
                    >
                      {c.avatarInitials}
                    </span>
                    <span className="truncate font-medium">{c.lecturer}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-inkMuted mb-1">
                    <span>Tiến độ học phần</span>
                    <span className="text-ink font-mono-num">
                      {c.completedLessons}/{c.totalLessons} bài ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#EFE6D8] overflow-hidden">
                    <div
                      className={`h-full bg-gradient-to-r ${c.accent} rounded-full`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Two Columns: Personal AI Profile + Lecturer Assignments */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 zalo-stack">
          {/* Personal Phonetic Profile */}
          <section className="lg:col-span-6 card-warm rounded-3xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-base font-extrabold text-ink flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#8C3B3E]" />
                  <span>Bản đồ Phát âm Cá nhân (AI)</span>
                </h3>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#EAF6EE] text-[#1E7A48]">
                  Thế mạnh: {strongGroup.shortName}
                </span>
              </div>

              <div className="space-y-3 mt-3">
                {ERROR_GROUPS.map((g) => {
                  const sc = student.groupScores[g.id];
                  const info = scoreColorInfo(sc);
                  return (
                    <div
                      key={g.id}
                      className="p-3 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2]"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-ink">
                            {g.fullName}
                          </span>
                          <span className="ml-1.5 text-[11px] text-inkMuted">
                            ({g.rule.split("•")[0].trim()})
                          </span>
                        </div>
                        <span
                          className={`text-xs font-extrabold font-mono-num shrink-0 ${info.text}`}
                        >
                          {sc}/100
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#E8DEC8] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${sc}%`, backgroundColor: info.hex }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {myMessages.length > 0 && (
              <div className="mt-4 p-3.5 rounded-2xl bg-[#FFF6EC] border border-[#F2D399]">
                <div className="text-[11px] font-bold text-[#9A530B] flex items-center gap-1.5 mb-1">
                  <MessageCircleHeart className="w-3.5 h-3.5" />
                  <span>
                    Lời nhắn mới từ {myMessages[0].from} ({myMessages[0].time})
                  </span>
                </div>
                <p className="text-xs text-ink leading-relaxed">
                  {myMessages[0].text}
                </p>
              </div>
            )}
          </section>

          {/* Lecturer Assigned Homework */}
          <section className="lg:col-span-6 card-warm rounded-3xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-extrabold text-ink flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#C95B0C]" />
                <span>Bài tập Giảng viên giao ({myAssignments.length})</span>
              </h3>
              <span className="text-[11px] text-inkMuted font-medium">
                Đồng bộ tức thời
              </span>
            </div>

            <div className="space-y-3">
              {myAssignments.map((a) => {
                const done = a.completedBy.includes(student.id);
                const grp = ERROR_GROUP_MAP[a.groupId];
                const crs = COURSES.find((c) => c.id === a.courseId) || COURSES[0];
                return (
                  <div
                    key={a.id}
                    className={`p-4 rounded-2xl border transition ${
                      done
                        ? "bg-[#F4FBF6] border-[#C6E6D0]"
                        : "bg-white border-[#EAE0D2]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${grp.badgeClass}`}
                          >
                            {grp.shortName}
                          </span>
                          {a.target !== "ALL" && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#8C3B3E]/10 text-[#8C3B3E]">
                              Giao riêng cho bạn
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-bold text-ink">{a.title}</h4>
                        <p className="text-[11px] text-inkMuted mt-0.5">
                          {crs.lecturer} • Hạn nộp: <strong>{a.deadline}</strong>
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full ${
                          done
                            ? "bg-[#EAF6EE] text-[#1E7A48]"
                            : "bg-[#FFF3DC] text-[#9A530B]"
                        }`}
                      >
                        {done ? "Đã hoàn thành" : "Chưa nộp"}
                      </span>
                    </div>

                    <div className="mt-2.5 p-2.5 rounded-xl bg-[#FAF6F0] border border-[#EFE6D8] flex items-center justify-between gap-2">
                      <span className="font-hanzi text-sm font-semibold text-ink truncate">
                        {a.sentence}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handlePlayTts(a.sentence, 0.85)}
                          className="p-1.5 rounded-lg bg-white border border-[#E5D4B7] hover:border-[#C95B0C] text-[#C95B0C] cursor-pointer"
                          title="Nghe mẫu"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            onSelectPracticeGroup(a.groupId);
                            onChangeTab("practice");
                            onToast(`Đang mở bài luyện AI cho: ${a.title}`, "info");
                          }}
                          className="px-3 py-1.5 rounded-lg amber-gradient text-white text-[11px] font-bold hover:opacity-95 cursor-pointer"
                        >
                          {done ? "Luyện lại" : "Làm bài AI"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: PRACTICE — PHÒNG LAB CHUẨN HÓA PHÁT ÂM AI (CAPT + 3D STAGE)
  // =========================================================================
  if (activeTab === "practice") {
    const evalScoreInfo = lastEval ? scoreColorInfo(lastEval.total) : null;
    const displayStudentF0 = lastEval
      ? lastEval.studentF0
      : currentDrill.nativeF0.map((v) => Number(Math.max(1.2, v - 0.35).toFixed(2)));

    return (
      <div className="space-y-5">
        {/* Header & 4 L1-L2 Group Pills */}
        <section className="card-warm rounded-3xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3.5 zalo-col">
            <div>
              <h2 className="text-lg font-extrabold text-ink flex items-center gap-2">
                <Mic className="w-5 h-5 text-[#C95B0C] shrink-0" />
                <span>Phòng Lab Chuẩn Hóa Phát Âm AI (Hybrid CAPT 3D)</span>
              </h2>
              <p className="text-xs text-inkMuted">
                Web Audio DSP (16 kHz WAV • VAD/SNR • YIN F0 5 bậc • DDTW • VOT/FFT) +{" "}
                <strong>
                  {engineConfig.mode === "gemini-hybrid"
                    ? "Gemini 2.5 Flash Audio"
                    : "Custom Backend API"}
                </strong>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setEngineModalOpen(true)}
                className="text-xs font-bold px-3 py-1.5 rounded-xl bg-white border border-[#E5D4B7] hover:border-[#8C3B3E] text-ink flex items-center gap-1.5 transition cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-[#8C3B3E]" />
                <span>Cấu hình AI Engine</span>
              </button>
              <div className="text-xs font-bold px-3 py-1.5 rounded-xl bg-[#FAF3E8] border border-[#E5D4B7] text-[#8C3B3E]">
                Điểm nhóm này: {student.groupScores[currentGroupInfo.id]}/100
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 zalo-grid-2">
            {ERROR_GROUPS.map((g) => {
              const active = g.id === activePracticeGroup;
              return (
                <button
                  key={g.id}
                  onClick={() => onSelectPracticeGroup(g.id)}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    active
                      ? "crimson-gradient text-white border-transparent shadow-md"
                      : "bg-white border-[#EAE0D2] hover:border-[#C95B0C] text-ink"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold truncate">
                      {g.shortName}
                    </span>
                    <span
                      className={`text-[11px] font-bold font-mono-num shrink-0 ${
                        active ? "text-amber-200" : "text-inkMuted"
                      }`}
                    >
                      {student.groupScores[g.id]}đ
                    </span>
                  </div>
                  <div
                    className={`text-[10px] mt-1 truncate ${
                      active ? "text-white/80" : "text-inkMuted"
                    }`}
                  >
                    {g.rule}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Main CAPT Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start zalo-stack">
          {/* Left: Target Card + Mic + Demo Controls */}
          <section className="lg:col-span-6 scroll-backdrop rounded-3xl p-5 border border-[#E5D4B7] shadow-md flex flex-col gap-4">
            <div>
              {/* Word Selector Pills */}
              <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1">
                {groupItems.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => onSelectPracticeItem(p.id)}
                    className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      p.id === currentDrill.id
                        ? "amber-gradient text-white border-transparent shadow"
                        : "bg-white/95 text-ink border-[#E5D4B7] hover:border-[#C95B0C]"
                    }`}
                  >
                    <span className="font-hanzi text-sm mr-1">{p.hanzi}</span>{" "}
                    {p.pinyin}
                  </button>
                ))}
              </div>

              {/* Center Target Display */}
              <div className="bg-white/95 rounded-3xl p-5 border border-[#EAE0D2] text-center shadow-sm">
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${currentGroupInfo.badgeClass} mb-2`}
                >
                  <span>{currentGroupInfo.fullName}</span> •{" "}
                  <span>Mã thanh: {currentDrill.toneCode}</span>
                </div>
                <div className="font-hanzi text-5xl sm:text-6xl font-bold text-ink tracking-wide my-2">
                  {currentDrill.hanzi}
                </div>
                <div className="text-xl font-extrabold text-[#C95B0C]">
                  {currentDrill.pinyin}
                </div>
                <div className="text-xs font-semibold text-inkMuted mt-1">
                  Hán Việt:{" "}
                  <span className="text-ink">{currentDrill.hanViet}</span> •
                  Nghĩa: <span className="text-ink">{currentDrill.meaning}</span>
                </div>

                {/* Automatic Mandarin Tone Sandhi Pre-processor Badge */}
                {currentSandhi.hasSandhi && (
                  <div className="mt-2.5 inline-flex flex-wrap items-center justify-center gap-1.5 px-3 py-1 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-[11px] font-bold text-[#047857]">
                    <span>Biến điệu tự động (Tone Sandhi):</span>
                    <span className="font-extrabold">
                      {currentSandhi.expectedPinyinAfterSandhi}
                    </span>
                    <span className="text-[10px] font-medium text-[#065F46]">
                      ({currentSandhi.syllables.map((s) => s.chaoCode).join(" + ")})
                    </span>
                  </div>
                )}

                <div className="mt-3 pt-3 border-t border-[#EFE6D8] flex flex-wrap items-center justify-center gap-2">
                  <button
                    onClick={() => handlePlayTts(currentDrill.hanzi, 0.85)}
                    className="px-3.5 py-2 rounded-xl bg-[#FAF3E8] hover:bg-[#F3E5D0] text-xs font-bold text-[#8C3B3E] flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>Nghe mẫu chuẩn</span>
                  </button>
                  <button
                    onClick={() => handlePlayTts(currentDrill.hanzi, 0.62)}
                    className="px-3.5 py-2 rounded-xl bg-white border border-[#E5D4B7] hover:bg-[#FAF6F0] text-xs font-bold text-ink flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Turtle className="w-4 h-4 text-[#2C8A56]" />
                    <span>Đọc chậm 0.6x</span>
                  </button>
                  <button
                    onClick={() => handlePlayTts(currentDrill.pairHanzi, 0.85)}
                    className="px-3.5 py-2 rounded-xl bg-white border border-[#E5D4B7] hover:bg-[#FAF6F0] text-xs font-bold text-inkMuted flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <GitCompare className="w-4 h-4" />
                    <span>
                      Đối chiếu:{" "}
                      <span className="font-hanzi text-ink">
                        {currentDrill.pairHanzi}
                      </span>{" "}
                      ({currentDrill.pairPinyin})
                    </span>
                  </button>
                </div>
              </div>

              {/* Vietnamese L1-L2 Trap Callout */}
              <div className="mt-3.5 p-3.5 rounded-2xl bg-[#FFF8EC] border border-[#F2D399] text-xs text-ink leading-relaxed">
                <span className="font-extrabold text-[#9A530B]">
                  Bẫy giao thoa Việt–Trung:
                </span>{" "}
                {currentDrill.vietTrap}
              </div>
            </div>

            {/* Mic Recording (16kHz PCM WAV + Real RMS Canvas + VAD/SNR Gate) + Instant Demo Mode */}
            <div className="mt-4 bg-white rounded-2xl p-4 border border-[#EAE0D2]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isRecording
                        ? "bg-[#C94E3F] animate-ping"
                        : isAnalyzingAi
                          ? "bg-[#E8821A] animate-pulse"
                          : "bg-[#2C8A56]"
                    }`}
                  />
                  <span>
                    {isAnalyzingAi
                      ? "Đang phân tích WAV 16 kHz + DSP Telemetry..."
                      : isRecording
                        ? `Đang thu âm thật (${liveRmsDb} dBFS)... Nhấn Dừng để chấm`
                        : "Sẵn sàng thu âm Micro thật (WAV 16 kHz Mono)"}
                  </span>
                </span>
                <span className="text-[10px] font-semibold text-inkMuted font-mono-num">
                  DSP • YIN/DDTW/VOT
                </span>
              </div>

              <canvas
                ref={canvasRef}
                width={420}
                height={52}
                data-testid="live-rms-canvas"
                className="w-full h-[52px] rounded-xl bg-[#FAF6F0] border border-[#EFE6D8] mb-3"
              />

              {/* Strict VAD / SNR / Clipping Quality Gate Alert */}
              {qualityWarning && !qualityWarning.passed && (
                <div
                  role="alert"
                  className="mb-3 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] space-y-1"
                >
                  <div className="font-extrabold flex items-center gap-1.5 text-[#B91C1C]">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Cổng kiểm soát VAD/SNR đã dừng chấm điểm</span>
                  </div>
                  <p className="leading-relaxed">{qualityWarning.reasonVi}</p>
                  <div className="flex flex-wrap gap-2 text-[10px] font-mono-num text-[#7F1D1D] pt-0.5">
                    <span>Thời lượng nói: {qualityWarning.speechDurationSec}s</span>
                    <span>• SNR: {qualityWarning.snrDb} dB</span>
                    <span>
                      • Vỡ tiếng: {(qualityWarning.clippingRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center gap-2">
                <button
                  onClick={() => void handleToggleRecording()}
                  disabled={isAnalyzingAi}
                  className={`w-full py-3 px-4 rounded-2xl font-bold text-sm text-white shadow-md flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60 ${
                    isRecording
                      ? "bg-[#C94E3F] rec-pulse"
                      : "crimson-gradient hover:opacity-95"
                  }`}
                >
                  {isAnalyzingAi ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isRecording ? (
                    <Square className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                  <span>
                    {isAnalyzingAi
                      ? "Đang chấm Hybrid AI..."
                      : isRecording
                        ? "Dừng & Chấm điểm Hybrid AI"
                        : "Nhấn để Thu âm Micro thật"}
                  </span>
                </button>
              </div>

              {/* Quick Demo Buttons for NCKH Presentation */}
              <div className="mt-3 pt-3 border-t border-[#EFE6D8]">
                <div className="text-[10px] font-bold text-inkMuted uppercase tracking-wider mb-1.5">
                  Mô phỏng nhanh NCKH (Demo khi không có Micro):
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    onClick={() => runQuickDemoEval("good")}
                    className="py-1.5 px-2 rounded-xl bg-[#EAF6EE] hover:bg-[#D7EEDF] text-[#1E7A48] text-[11px] font-bold transition cursor-pointer"
                  >
                    Đọc chuẩn (≥85)
                  </button>
                  <button
                    onClick={() => runQuickDemoEval("mid")}
                    className="py-1.5 px-2 rounded-xl bg-[#FFF4E0] hover:bg-[#FDE6C0] text-[#B45309] text-[11px] font-bold transition cursor-pointer"
                  >
                    Lỗi nhẹ (65–78)
                  </button>
                  <button
                    onClick={() => runQuickDemoEval("low")}
                    className="py-1.5 px-2 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[11px] font-bold transition cursor-pointer"
                  >
                    Lỗi nặng (&lt;58)
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Right: Detailed AI CAPT Evaluation Report + 3D WebGL Tone Stage */}
          <section className="lg:col-span-6 bg-[#FFFDF9] rounded-3xl p-5 border border-[#EAE0D2] shadow-[0_6px_24px_rgba(92,42,44,0.06)] flex flex-col justify-between gap-4">
            {lastEval && evalScoreInfo ? (
              <div className="space-y-4">
                {/* Top Score Banner */}
                <div
                  className={`flex items-center justify-between gap-3 p-4 rounded-2xl ${evalScoreInfo.bg} border ${evalScoreInfo.border}`}
                >
                  <div>
                    <div
                      className={`text-[11px] font-bold uppercase tracking-wider ${evalScoreInfo.text}`}
                    >
                      {lastEval.engineLabel} • {evalScoreInfo.label}
                    </div>
                    <div className="text-xs text-inkMuted mt-0.5">
                      0.30 Thanh mẫu + 0.25 Vận mẫu + 0.30 Thanh điệu + 0.15 Lưu loát
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-3xl font-extrabold font-mono-num leading-none ${evalScoreInfo.text}`}
                    >
                      {lastEval.total}
                      <span className="text-sm font-bold">/100</span>
                    </div>
                    <div className="text-[10px] font-bold text-inkMuted mt-0.5">
                      +{lastEval.xpGain} XP • Đồng bộ Giảng viên
                    </div>
                  </div>
                </div>

                {/* 4 Sub-scores */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 zalo-grid-2">
                  {[
                    { label: "Thanh mẫu (30%)", val: lastEval.initial },
                    { label: "Vận mẫu (25%)", val: lastEval.finalScore },
                    { label: "Thanh điệu (30%)", val: lastEval.tone },
                    { label: "Lưu loát (15%)", val: lastEval.fluency },
                  ].map((m) => {
                    const ci = scoreColorInfo(m.val);
                    return (
                      <div
                        key={m.label}
                        className="p-3 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] text-center"
                      >
                        <div
                          className={`text-lg font-extrabold font-mono-num ${ci.text}`}
                        >
                          {m.val}
                        </div>
                        <div className="text-[10px] font-bold text-inkMuted mt-0.5">
                          {m.label}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 3D WebGL F0 Tone & Articulation vs 2D Chao F0 Switcher */}
                <div className="p-3.5 rounded-2xl bg-white border border-[#EAE0D2]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <span className="text-xs font-extrabold text-ink">
                      So khớp cao độ F0 (YIN → Chao 5 bậc) &amp; Khẩu hình 3D
                    </span>
                    <div className="flex items-center bg-[#F2EAE0] p-0.5 rounded-lg border border-[#E5D4B7] text-[11px] font-bold">
                      <button
                        onClick={() => setToneViewMode("3d")}
                        className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                          toneViewMode === "3d"
                            ? "crimson-gradient text-white shadow-xs"
                            : "text-inkMuted hover:text-ink"
                        }`}
                      >
                        Mô hình 3D
                      </button>
                      <button
                        onClick={() => setToneViewMode("2d")}
                        className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                          toneViewMode === "2d"
                            ? "amber-gradient text-white shadow-xs"
                            : "text-inkMuted hover:text-ink"
                        }`}
                      >
                        Biểu đồ F0 2D
                      </button>
                    </div>
                  </div>

                  {toneViewMode === "3d" ? (
                    <ThreeToneStage
                      nativeF0={currentDrill.nativeF0}
                      studentF0={lastEval.studentF0}
                      errorGroup={currentDrill.group}
                      labelHanzi={currentDrill.hanzi}
                      labelPinyin={lastEval.hybrid.expected_pinyin_after_sandhi || currentDrill.pinyin}
                      heightClass="h-[220px]"
                    />
                  ) : (
                    <div>
                      <div className="flex items-center justify-end gap-3 text-[10px] font-bold mb-1">
                        <span className="flex items-center gap-1 text-[#1E7A48]">
                          <span className="w-3 h-0.5 bg-[#2C8A56] inline-block" />
                          Mẫu bản ngữ
                        </span>
                        <span className="flex items-center gap-1 text-[#C95B0C]">
                          <span className="w-3 h-0.5 border-t-2 border-dashed border-[#C95B0C] inline-block" />
                          Giọng của bạn (YIN F0)
                        </span>
                      </div>
                      <F0ContourSvg
                        nativeArr={currentDrill.nativeF0}
                        studentArr={lastEval.studentF0}
                        height={132}
                      />
                    </div>
                  )}
                </div>

                {/* Hybrid Report: Heard vs Sandhi, Physical DSP Telemetry, Syllables, 3-Step Fix */}
                <HybridReportView
                  hybrid={lastEval.hybrid}
                  telemetry={lastEval.telemetry}
                />

                {/* Follow-up actions */}
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() =>
                      onAskAiPrompt(
                        `Hướng dẫn mình cách sửa lỗi phát âm từ ${currentDrill.hanzi} (${currentSandhi.expectedPinyinAfterSandhi}), lỗi AI ghi nhận: ${lastEval.hybrid.articulatory_diagnosis_vi.root_cause}`
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-[#FAF3E8] hover:bg-[#F3E5D0] text-[#8C3B3E] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Hỏi Gia sư AI cách sửa chi tiết</span>
                  </button>
                  <button
                    onClick={onSwitchToLecturer}
                    className="px-3 py-1.5 rounded-xl bg-white border border-[#E5D4B7] hover:bg-[#FAF6F0] text-inkMuted text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Xem điểm đã đồng bộ bên Giảng viên</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-ink">
                      Mô hình 3D Khẩu hình &amp; Đường cong F0 (Chao 5-Level)
                    </h3>
                    <p className="text-xs text-inkMuted mt-0.5 leading-relaxed">
                      Nhấn <strong>Thu âm Micro thật</strong> (WAV 16 kHz + YIN DSP + Gemini 2.5 Flash) hoặc chọn <strong>Mô phỏng nhanh NCKH</strong> bên trái để đối chiếu trực tiếp giọng đọc của bạn.
                    </p>
                  </div>
                </div>

                {/* Live 3D WebGL Stage immediately visible */}
                <ThreeToneStage
                  nativeF0={currentDrill.nativeF0}
                  studentF0={displayStudentF0}
                  errorGroup={currentDrill.group}
                  labelHanzi={currentDrill.hanzi}
                  labelPinyin={currentSandhi.expectedPinyinAfterSandhi}
                  heightClass="h-[245px]"
                />

                {/* 2D Reference Chao F0 Contour */}
                <div className="p-3.5 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2]">
                  <div className="text-[11px] font-bold text-[#1E7A48] mb-1.5 flex items-center justify-between">
                    <span>
                      Đường cong F0 chuẩn bản ngữ — {currentDrill.hanzi} (
                      {currentSandhi.expectedPinyinAfterSandhi})
                    </span>
                    <span className="text-[10px] text-inkMuted">
                      Thang 5 bậc
                    </span>
                  </div>
                  <F0ContourSvg
                    nativeArr={currentDrill.nativeF0}
                    studentArr={null}
                    height={118}
                  />
                </div>
              </div>
            )}
          </section>
        </div>

        {/* AI Engine Configuration Modal */}
        <AiEngineConfigModal
          open={engineModalOpen}
          config={engineConfig}
          onClose={() => setEngineModalOpen(false)}
          onSave={handleSaveEngineConfig}
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: FLASHCARD 3D — REAL THREE.JS WEBGL + BÚT THUẬN
  // =========================================================================
  if (activeTab === "flashcard") {
    const crs =
      COURSES.find((c) => c.id === currentCard.courseId) || COURSES[0];
    const grp = ERROR_GROUP_MAP[currentCard.errorGroup];
    const isMastered = student.masteredCardIds.includes(currentCard.id);
    const deckMasteredCount = filteredDeck.filter((c) =>
      student.masteredCardIds.includes(c.id)
    ).length;
    const pct = Math.round((deckMasteredCount / filteredDeck.length) * 100);

    const handleNav = (dir: number) => {
      const next = (safeCardIndex + dir + filteredDeck.length) % filteredDeck.length;
      onChangeFlashcardIndex(next);
    };

    return (
      <div className="space-y-5">
        {/* Filter & Progress Header */}
        <section className="card-warm rounded-3xl p-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-ink flex items-center gap-2">
                <Layers className="w-5 h-5 text-[#C95B0C]" />
                <span>Flashcard 3D Tương Tác (WebGL 3D &amp; Bút Thuận)</span>
              </h2>
              <p className="text-xs text-inkMuted">
                Xoay thẻ 360°, đổi chất liệu sơn mài/ngọc bích/trầm hương, lật 3D xem Pinyin, Hán Việt, biến điệu và luyện viết nét.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={flashcardCourseFilter}
                onChange={(e) => onChangeFlashcardFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#E5D4B7] bg-white text-xs font-bold text-ink focus:outline-none cursor-pointer"
              >
                <option value="ALL">
                  Tất cả môn học ({FLASHCARDS_SEED.length} thẻ)
                </option>
                {COURSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.lecturer}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3.5 flex items-center gap-3">
            <div className="flex-1 h-2 rounded-full bg-[#EFE6D8] overflow-hidden">
              <div
                className="h-full amber-gradient rounded-full transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-xs font-extrabold text-[#1E7A48] shrink-0 font-mono-num">
              Đã thuộc {deckMasteredCount}/{filteredDeck.length} ({pct}%)
            </span>
          </div>
        </section>

        {/* 3D Flashcard Stage (Scroll Backdrop, NO backdrop-blur over WebGL) */}
        <section className="scroll-backdrop rounded-3xl p-4 sm:p-6 border border-[#E5D4B7] shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-inkMuted mb-3">
            <span>
              Thẻ {safeCardIndex + 1} / {filteredDeck.length} • {crs.code} (
              {crs.lecturer})
            </span>
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded-full border ${grp.badgeClass}`}
              >
                {grp.shortName}
              </span>
              {isMastered ? (
                <span className="px-2.5 py-0.5 rounded-full bg-[#EAF6EE] text-[#1E7A48]">
                  ✓ Đã thuộc
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-[#FFF4E0] text-[#B45309]">
                  Đang ôn
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 zalo-stack">
            {/* Real Three.js WebGL 3D Flashcard Stage */}
            <div className="xl:col-span-8 space-y-4">
              <ThreeFlashcardStage
                card={currentCard}
                flipped={flashcardFlipped}
                onToggleFlip={() => setFlashcardFlipped((f) => !f)}
                compact={zaloMode}
              />

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white/95 rounded-2xl p-3 border border-[#E5D4B7]">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleNav(-1)}
                    className="px-3.5 py-2.5 rounded-xl bg-white border border-[#E5D4B7] hover:bg-[#FAF6F0] text-xs font-bold text-ink flex items-center gap-1 shadow-xs cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Trước</span>
                  </button>
                  <button
                    onClick={() => handleNav(1)}
                    className="px-3.5 py-2.5 rounded-xl bg-white border border-[#E5D4B7] hover:bg-[#FAF6F0] text-xs font-bold text-ink flex items-center gap-1 shadow-xs cursor-pointer"
                  >
                    <span>Tiếp</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      onMarkFlashcard(currentCard.id, false);
                      handleNav(1);
                    }}
                    className="px-3.5 py-2.5 rounded-xl bg-[#FFF4E0] hover:bg-[#FDE6C0] border border-[#F2D399] text-xs font-bold text-[#9A530B] cursor-pointer"
                  >
                    Cần ôn lại
                  </button>
                  <button
                    onClick={() => {
                      onMarkFlashcard(currentCard.id, true);
                      handleNav(1);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#2C8A56] hover:bg-[#237045] text-white text-xs font-bold shadow flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>Đã thuộc (+10 XP)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Column: Stroke Order Canvas + Example & AI Tip */}
            <div className="xl:col-span-4 space-y-4">
              <div className="bg-white/95 rounded-2xl p-4 border border-[#EAE0D2] shadow-xs space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <span className="font-hanzi text-2xl font-bold text-ink mr-2">
                      {currentCard.hanzi}
                    </span>
                    <span className="text-base font-extrabold text-[#C95B0C]">
                      {currentCard.pinyin}
                    </span>
                  </div>
                  <button
                    onClick={() => handlePlayTts(currentCard.hanzi, 0.82)}
                    className="p-2 rounded-xl bg-[#FAF3E8] hover:bg-[#F3E5D0] text-[#8C3B3E] cursor-pointer"
                    title="Nghe từ"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-xs text-inkMuted">
                  Hán Việt:{" "}
                  <strong className="text-ink">{currentCard.hanViet}</strong> •{" "}
                  <strong className="text-ink">{currentCard.meaning}</strong>
                </div>
                <div className="p-2.5 rounded-xl bg-[#FFF8EC] border border-[#F2D399] text-xs text-ink leading-relaxed">
                  <strong className="text-[#9A530B]">Mẹo phát âm AI:</strong>{" "}
                  {currentCard.vietTrap}
                </div>
                <div className="p-3 rounded-xl bg-[#FAF6F0] border border-[#EFE6D8]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-hanzi text-sm font-bold text-ink">
                      {currentCard.exampleZh}
                    </span>
                    <button
                      onClick={() => handlePlayTts(currentCard.exampleZh, 0.88)}
                      className="p-1.5 rounded-lg bg-white border border-[#E5D4B7] text-[#C95B0C] shrink-0 cursor-pointer"
                      title="Nghe câu mẫu"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] font-semibold text-[#C95B0C] mt-0.5">
                    {currentCard.examplePinyin}
                  </div>
                  <div className="text-[11px] text-inkMuted mt-0.5">
                    {currentCard.exampleVi}
                  </div>
                </div>
              </div>

              <StrokeCanvas
                hanzi={currentCard.hanzi.slice(0, 1)}
                strokes={currentCard.strokes}
              />
            </div>
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // VIEW 4: PAIRS — CẶP ÂM TỐI THIỂU & SHADOWING
  // =========================================================================
  return (
    <div className="space-y-5">
      <section className="card-warm rounded-3xl p-5">
        <h2 className="text-lg font-extrabold text-ink flex items-center gap-2 mb-1">
          <GitCompare className="w-5 h-5 text-[#C95B0C]" />
          <span>Cặp Âm Tối Thiểu (Minimal Pairs Việt–Trung)</span>
        </h2>
        <p className="text-xs text-inkMuted mb-4">
          Nghe so sánh trực tiếp hai âm dễ nhầm lẫn nhất để luyện tai phân biệt trước khi nói.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 zalo-stack">
          {PRACTICE_ITEMS.slice(0, 6).map((p) => {
            const grp = ERROR_GROUP_MAP[p.group];
            return (
              <div
                key={p.id}
                className="p-4 rounded-2xl bg-white border border-[#EAE0D2] flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${grp.badgeClass}`}
                  >
                    {grp.shortName}
                  </span>
                  <button
                    onClick={() => {
                      onSelectPracticeGroup(p.group);
                      onSelectPracticeItem(p.id);
                      onChangeTab("practice");
                    }}
                    className="text-[11px] font-bold text-[#C95B0C] hover:underline cursor-pointer"
                  >
                    Luyện AI →
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handlePlayTts(p.hanzi, 0.8)}
                    className="p-3 rounded-xl bg-[#FAF6F0] hover:bg-[#F3E7D7] border border-[#EAE0D2] text-center transition cursor-pointer"
                  >
                    <div className="font-hanzi text-2xl font-bold text-ink">
                      {p.hanzi}
                    </div>
                    <div className="text-xs font-extrabold text-[#C95B0C]">
                      {p.pinyin}
                    </div>
                    <div className="text-[10px] text-inkMuted mt-0.5 flex items-center justify-center gap-1">
                      <Volume2 className="w-3 h-3" />
                      Nghe âm A
                    </div>
                  </button>
                  <button
                    onClick={() => handlePlayTts(p.pairHanzi, 0.8)}
                    className="p-3 rounded-xl bg-[#FAF6F0] hover:bg-[#F3E7D7] border border-[#EAE0D2] text-center transition cursor-pointer"
                  >
                    <div className="font-hanzi text-2xl font-bold text-ink">
                      {p.pairHanzi}
                    </div>
                    <div className="text-xs font-extrabold text-[#8C3B3E]">
                      {p.pairPinyin}
                    </div>
                    <div className="text-[10px] text-inkMuted mt-0.5 flex items-center justify-center gap-1">
                      <Volume2 className="w-3 h-3" />
                      Nghe âm B
                    </div>
                  </button>
                </div>
                <p className="text-[11px] text-inkMuted">{p.vietTrap}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card-warm rounded-3xl p-5">
        <h3 className="text-base font-extrabold text-ink flex items-center gap-2 mb-3">
          <AudioLines className="w-5 h-5 text-[#8C3B3E]" />
          <span>Luyện Đọc Nhại (Shadowing Câu &amp; Líu Lưỡi)</span>
        </h3>
        <div className="space-y-3">
          {SHADOWING_LIST.map((sh) => (
            <div
              key={sh.id}
              className="p-4 rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#8C3B3E]/10 text-[#8C3B3E]">
                  {sh.level}
                </span>
                <div className="font-hanzi text-lg font-bold text-ink mt-1">
                  {sh.zh}
                </div>
                <div className="text-xs font-bold text-[#C95B0C]">{sh.py}</div>
                <div className="text-xs text-inkMuted mt-0.5">{sh.vi}</div>
                <div className="text-[11px] text-[#1E7A48] font-medium mt-1">
                  Trọng tâm: {sh.focus}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handlePlayTts(sh.zh, 0.72)}
                  className="px-3 py-2 rounded-xl bg-[#FAF3E8] hover:bg-[#F2E3CD] text-xs font-bold text-[#8C3B3E] cursor-pointer"
                >
                  Chậm 0.7x
                </button>
                <button
                  onClick={() => handlePlayTts(sh.zh, 0.98)}
                  className="px-3.5 py-2 rounded-xl amber-gradient text-white text-xs font-bold shadow cursor-pointer"
                >
                  Chuẩn 1.0x
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
