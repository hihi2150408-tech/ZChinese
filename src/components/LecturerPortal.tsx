import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Headphones,
  Loader2,
  Pause,
  Play,
  PlusCircle,
  Presentation,
  Search,
  Send,
  Sparkles,
  Target,
  Trash2,
} from "lucide-react";
import type {
  AiPronunciationReport,
  AssignmentItem,
  ErrorGroupId,
  LecturerTab,
  StudentRecord,
  TeacherMessage,
} from "../types";
import {
  COURSES,
  ERROR_GROUP_MAP,
  ERROR_GROUPS,
  scoreColorInfo,
} from "../data/seedData";
import {
  analyzeStudentStrengthsWeaknesses,
  computeClassAverageByGroup,
} from "../utils/phonetics";
import { speakChinese } from "../utils/speech";
import {
  DEFAULT_AI_ENGINE_CONFIG,
  evaluatePronunciationHybrid,
} from "../utils/pronunciationEvaluator";
import { F0ContourSvg } from "./F0ContourSvg";
import { ThreeToneStage } from "./ThreeToneStage";
import { HybridReportView } from "./HybridReportView";

const WAVE_HEIGHTS = [
  26, 48, 70, 42, 85, 62, 34, 78, 92, 54, 40, 88, 66, 30, 74, 82, 48, 60, 38,
  72, 52, 44, 66, 36,
];

interface LecturerPortalProps {
  activeTab: LecturerTab;
  onChangeTab: (tab: LecturerTab) => void;
  students: StudentRecord[];
  selectedStudentId: string;
  onSelectStudent: (id: string) => void;
  assignments: AssignmentItem[];
  messages: TeacherMessage[];
  onOpenAssignModal: (preStudentId?: string, preGroupId?: ErrorGroupId) => void;
  onDeleteAssignment: (id: string) => void;
  onSendFeedback: (studentId: string, text: string) => void;
  onApplyDeepAiReport: (studentId: string, report: AiPronunciationReport) => void;
  onToast: (msg: string, type?: "success" | "info" | "error") => void;
}

export const LecturerPortal: React.FC<LecturerPortalProps> = ({
  activeTab,
  onChangeTab,
  students,
  selectedStudentId,
  onSelectStudent,
  assignments,
  messages,
  onOpenAssignModal,
  onDeleteAssignment,
  onSendFeedback,
  onApplyDeepAiReport,
  onToast,
}) => {
  const [classFilter, setClassFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [quickFeedback, setQuickFeedback] = useState<string>("");
  const [msgTargetId, setMsgTargetId] = useState<string>(students[0]?.id || "s1");
  const [msgText, setMsgText] = useState<string>("");

  const [isPlaying, setIsPlaying] = useState(false);
  const [playPos, setPlayPos] = useState(0);
  const [isRunningDeepAi, setIsRunningDeepAi] = useState(false);
  const playTimerRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const selectedStudent =
    students.find((s) => s.id === selectedStudentId) || students[0];

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      const matchClass = classFilter === "ALL" || s.classCode === classFilter;
      const matchQ =
        !q || s.name.toLowerCase().includes(q) || s.mssv.includes(q);
      return matchClass && matchQ;
    });
  }, [students, classFilter, searchQuery]);

  const stopAudio = () => {
    setIsPlaying(false);
    if (playTimerRef.current) {
      window.clearInterval(playTimerRef.current);
      playTimerRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }
  };

  useEffect(() => {
    stopAudio();
    setPlayPos(0);
  }, [selectedStudent.id, activeTab]);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, []);

  const handleToggleAudio = () => {
    if (isPlaying) {
      stopAudio();
      return;
    }
    const sent = selectedStudent.latestSentence;
    setIsPlaying(true);
    setPlayPos(0);

    // Play actual student WAV recording when available from Hybrid CAPT session
    if (sent.recordedAudioUrl) {
      const audio = new Audio(sent.recordedAudioUrl);
      audioElRef.current = audio;
      audio.ontimeupdate = () => setPlayPos(audio.currentTime);
      audio.onended = () => {
        stopAudio();
        setPlayPos(0);
      };
      audio.onerror = () => {
        stopAudio();
        speakChinese(sent.zh, 0.85);
      };
      void audio.play().catch(() => {
        stopAudio();
        speakChinese(sent.zh, 0.85);
      });
      onToast(
        `Đang phát bản thu WAV 16 kHz thật của ${selectedStudent.name}`,
        "info"
      );
      return;
    }

    speakChinese(sent.zh, 0.85);
    onToast(`Đang phát mẫu câu nộp của ${selectedStudent.name}`, "info");
    playTimerRef.current = window.setInterval(() => {
      setPlayPos((prev) => {
        if (prev + 0.5 >= sent.duration) {
          stopAudio();
          return 0;
        }
        return prev + 0.5;
      });
    }, 500);
  };

  const handleRunDeepGeminiAnalysis = async () => {
    setIsRunningDeepAi(true);
    const sent = selectedStudent.latestSentence;
    try {
      const evalOut = await evaluatePronunciationHybrid({
        hanzi: sent.zh,
        originalPinyin: sent.py,
        meaning: sent.vi,
        errorGroup: sent.errorGroup,
        studentName: selectedStudent.name,
        nativeF0: sent.nativeF0,
        telemetry: sent.telemetry ?? null,
        config: DEFAULT_AI_ENGINE_CONFIG,
      });

      onApplyDeepAiReport(selectedStudent.id, evalOut.report);
      onToast(
        `Gemini 2.5 Flash đã hoàn tất chẩn đoán chi tiết cho ${selectedStudent.name}!`,
        "success"
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "Lỗi gọi AI phân tích sâu.",
        "error"
      );
    } finally {
      setIsRunningDeepAi(false);
    }
  };

  const totalStudents = students.length;
  const classAvg = Math.round(
    students.reduce((sum, s) => sum + s.overall, 0) / Math.max(1, totalStudents)
  );
  const needHelpCount = students.filter((s) => s.overall < 75).length;

  const lecturerHeroBanner = (
    /* TDMU Ancient Town Hero Banner (Lecturer Mode) */
    <section className="hero-tdmu-bg rounded-3xl p-5 sm:p-7 text-white shadow-lg relative overflow-hidden border border-[#8C3B3E]/30 flex flex-col justify-between">
      <div className="relative z-10 flex flex-col md:flex-row md:items-end justify-between gap-4 zalo-col">
        <div className="max-w-lg">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-bold text-amber-200 mb-2.5">
            <Presentation className="w-3.5 h-3.5" />
            <span>Hệ thống Quản lý Giảng viên • Khoa Ngoại ngữ</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight drop-shadow-sm">
            Cổng Giảng viên Z-Chinese — Chấm Phát Âm AI
          </h2>
          <p className="text-xs sm:text-sm text-white/90 mt-1.5 leading-relaxed">
            Theo dõi điểm mạnh, điểm yếu phát âm của từng sinh viên theo 4 nhóm giao thoa Việt–Trung và giao bài tập khắc phục cá nhân hóa.
          </p>
          <div className="flex flex-wrap gap-2 mt-4">
            <button
              onClick={() => onOpenAssignModal("ALL", "g1")}
              className="amber-gradient px-4 py-2 rounded-xl text-xs sm:text-sm font-bold shadow-md hover:opacity-95 flex items-center gap-1.5 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Giao bài tập mới</span>
            </button>
            <button
              onClick={() => onChangeTab("overview")}
              className="bg-black/35 hover:bg-black/45 border border-white/30 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <BarChart3 className="w-4 h-4" />
              <span>Xem thống kê lớp</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 shrink-0 md:mt-20 zalo-no-mt">
          <div className="bg-black/45 border border-white/20 rounded-2xl px-3 py-2 text-center">
            <div className="text-base sm:text-lg font-extrabold text-amber-300 font-mono-num">
              {totalStudents}
            </div>
            <div className="text-[10px] text-white/85 font-semibold">
              Sinh viên
            </div>
          </div>
          <div className="bg-black/45 border border-white/20 rounded-2xl px-3 py-2 text-center">
            <div className="text-base sm:text-lg font-extrabold text-emerald-300 font-mono-num">
              {classAvg}đ
            </div>
            <div className="text-[10px] text-white/85 font-semibold">
              TB Phát âm
            </div>
          </div>
          <div className="bg-black/45 border border-white/20 rounded-2xl px-3 py-2 text-center">
            <div className="text-base sm:text-lg font-extrabold text-rose-300 font-mono-num">
              {needHelpCount} SV
            </div>
            <div className="text-[10px] text-white/85 font-semibold">
              Cần kèm
            </div>
          </div>
        </div>
      </div>
    </section>
  );

  // =========================================================================
  // TAB 1: EVAL — CHẤM PHÁT ÂM AI CÁ NHÂN + 3D STAGE
  // =========================================================================
  if (activeTab === "eval") {
    const diag = analyzeStudentStrengthsWeaknesses(selectedStudent.groupScores);
    const weak = ERROR_GROUP_MAP[diag.weakest.groupId];
    const strong = ERROR_GROUP_MAP[diag.strongest.groupId];
    const sent = selectedStudent.latestSentence;

    return (
      <div className="space-y-5">
        {lecturerHeroBanner}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 zalo-stack">
        {/* Left: Student Roster & Filters */}
        <section className="lg:col-span-4 card-warm rounded-3xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-ink">
              Danh sách Sinh viên ({filteredStudents.length})
            </h2>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="text-xs font-bold px-2.5 py-1 rounded-lg bg-[#FAF6F0] border border-[#E5D4B7] focus:outline-none cursor-pointer"
            >
              <option value="ALL">Tất cả lớp</option>
              <option value="D26NNTQ03">D26NNTQ03</option>
              <option value="D26NNTQ02">D26NNTQ02</option>
            </select>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-inkMuted absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên hoặc MSSV..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#E5D4B7] text-xs focus:outline-none focus:border-[#8C3B3E]"
            />
          </div>

          <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
            {filteredStudents.map((s) => {
              const active = s.id === selectedStudent.id;
              const sDiag = analyzeStudentStrengthsWeaknesses(s.groupScores);
              const wk = ERROR_GROUP_MAP[sDiag.weakest.groupId];
              const ci = scoreColorInfo(s.overall);
              return (
                <button
                  key={s.id}
                  onClick={() => onSelectStudent(s.id)}
                  className={`w-full text-left p-3 rounded-2xl border-2 transition-all cursor-pointer ${
                    active
                      ? "border-[#8C3B3E] bg-[#FDF6F5] shadow-sm"
                      : "border-[#EFE6D8] bg-white hover:border-[#D9C5A8]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl ${s.avatarColor} text-white text-xs font-extrabold flex items-center justify-center shrink-0`}
                      >
                        {s.initials}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-ink truncate">
                          {s.name}
                        </div>
                        <div className="text-[10px] text-inkMuted">
                          {s.classCode} • {s.mssv.slice(-6)}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-base font-extrabold font-mono-num ${ci.text}`}>
                        {s.overall}đ
                      </div>
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${s.statusColor}`}
                      >
                        {s.status}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 pt-2 border-t border-[#F2EAE0] flex items-center justify-between text-[10px]">
                    <span className="text-inkMuted">
                      Yếu nhất:{" "}
                      <strong className="text-[#8C3B3E]">{wk.shortName}</strong>
                    </span>
                    <span className="font-bold font-mono-num text-[#B91C1C]">
                      {sDiag.weakest.score}đ
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Deep Individual AI Pronunciation Diagnostic */}
        <section className="lg:col-span-8 space-y-4">
          <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-[#EAE0D2] shadow-[0_6px_24px_rgba(92,42,44,0.06)]">
            {/* Student Header & Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFE6D8]">
              <div className="flex items-center gap-3">
                <div
                  className={`w-12 h-12 rounded-2xl ${selectedStudent.avatarColor} text-white font-extrabold flex items-center justify-center shadow shrink-0`}
                >
                  {selectedStudent.initials}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-extrabold text-ink">
                      {selectedStudent.name}
                    </h2>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${selectedStudent.statusColor}`}
                    >
                      {selectedStudent.status}
                    </span>
                  </div>
                  <div className="text-xs text-inkMuted">
                    Lớp {selectedStudent.classCode} • MSSV: {selectedStudent.mssv} •
                    Chuỗi học: {selectedStudent.streak} ngày
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => void handleRunDeepGeminiAnalysis()}
                  disabled={isRunningDeepAi}
                  className="px-3 py-2 rounded-xl bg-[#FAF3E8] hover:bg-[#F3E5D0] border border-[#E5D4B7] text-[#8C3B3E] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                >
                  {isRunningDeepAi ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isRunningDeepAi ? "Đang phân tích..." : "Chẩn đoán Gemini AI"}
                  </span>
                </button>
                <button
                  onClick={() => onOpenAssignModal(selectedStudent.id, weak.id)}
                  className="px-3.5 py-2 rounded-xl crimson-gradient text-white text-xs font-bold shadow hover:opacity-95 flex items-center gap-1.5 cursor-pointer"
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Giao bài khắc phục ({weak.shortName})</span>
                </button>
              </div>
            </div>

            {/* Audio Submission Player & Color-Coded Transcript */}
            <div className="mt-4 p-4 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-extrabold text-[#8C3B3E] flex items-center gap-1.5">
                  <Headphones className="w-4 h-4" />
                  <span>Bản thu bài nộp gần nhất &amp; Bóc tách lỗi AI</span>
                </span>
                <div className="flex items-center gap-2 text-[10px] font-bold">
                  <span className="text-[#1E7A48]">● Chuẩn (≥80)</span>
                  <span className="text-[#B45309]">● Lệch nhẹ</span>
                  <span className="text-[#B91C1C]">● Sai âm/thanh</span>
                </div>
              </div>

              {/* Interactive Waveform & Controls */}
              <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-[#EAE0D2] mb-3">
                <button
                  onClick={handleToggleAudio}
                  className="w-10 h-10 rounded-full crimson-gradient text-white flex items-center justify-center shrink-0 shadow hover:opacity-95 cursor-pointer"
                  title={isPlaying ? "Tạm dừng" : "Nghe bài nộp"}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5" />
                  )}
                </button>
                <div className="flex-1 flex items-center gap-1 h-9">
                  {WAVE_HEIGHTS.map((h, i) => {
                    const played =
                      i / WAVE_HEIGHTS.length <= playPos / sent.duration;
                    return (
                      <div
                        key={i}
                        className={`wave-bar flex-1 rounded-full ${
                          played ? "bg-[#C95B0C]" : "bg-[#E5D4B7]"
                        }`}
                        style={{ height: `${h}%` }}
                      />
                    );
                  })}
                </div>
                <span className="text-[11px] font-bold text-inkMuted font-mono-num shrink-0">
                  0:{String(Math.floor(playPos)).padStart(2, "0")} / 0:
                  {String(sent.duration).padStart(2, "0")}
                </span>
              </div>

              {/* Color-coded Hanzi Transcript */}
              <div className="bg-white rounded-xl p-3.5 border border-[#EAE0D2]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <div className="font-hanzi text-xl sm:text-2xl font-bold tracking-wide flex flex-wrap gap-1">
                    {sent.segments.map((seg, idx) => (
                      <span key={idx} className={`px-1.5 py-0.5 rounded-lg ${seg.c}`}>
                        {seg.t}
                      </span>
                    ))}
                  </div>
                  {sent.recordedAudioUrl && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EAF6EE] text-[#1E7A48] border border-[#B7E4C7]">
                      ● WAV 16 kHz thật
                    </span>
                  )}
                </div>
                <div className="text-xs font-bold text-[#C95B0C] mt-2">
                  {sent.expectedPinyinAfterSandhi || sent.py}
                </div>
                <div className="text-[11px] text-inkMuted mt-0.5">
                  Hán Việt: {sent.hv} — <em>{sent.vi}</em>
                </div>
              </div>
            </div>

            {/* Synced Hybrid CAPT DSP Telemetry + Per-Syllable + 3-Step Diagnosis */}
            {(sent.hybrid || selectedStudent.aiReport?.hybrid) && (
              <div className="mt-4">
                <HybridReportView
                  hybrid={(sent.hybrid || selectedStudent.aiReport?.hybrid)!}
                  telemetry={sent.telemetry || selectedStudent.aiReport?.telemetry}
                  compact
                />
              </div>
            )}

            {/* Strengths/Weaknesses + F0 2D Chart */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              {/* Left: Strengths & Weaknesses */}
              <div className="p-4 rounded-2xl bg-white border border-[#EAE0D2]">
                <h3 className="text-xs font-extrabold text-ink uppercase tracking-wider mb-3">
                  Điểm mạnh &amp; Điểm yếu (4 nhóm giao thoa)
                </h3>
                <div className="space-y-2.5">
                  {ERROR_GROUPS.map((g) => {
                    const sc = selectedStudent.groupScores[g.id];
                    const ci = scoreColorInfo(sc);
                    return (
                      <div key={g.id}>
                        <div className="flex justify-between text-xs font-bold mb-1">
                          <span className="text-ink">{g.shortName}</span>
                          <span className={`font-mono-num ${ci.text}`}>
                            {sc}/100
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[#EFE6D8] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${sc}%`, backgroundColor: ci.hex }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 pt-3 border-t border-[#EFE6D8] grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2 rounded-xl bg-[#EAF6EE] text-[#1E7A48]">
                    <div className="font-extrabold">Điểm mạnh</div>
                    <div>
                      {strong.shortName} ({diag.strongest.score}đ)
                    </div>
                  </div>
                  <div className="p-2 rounded-xl bg-[#FEF2F2] text-[#B91C1C]">
                    <div className="font-extrabold">Cần cải thiện</div>
                    <div>
                      {weak.shortName} ({diag.weakest.score}đ)
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: F0 Curve + AI Diagnostic Summary */}
              <div className="p-4 rounded-2xl bg-white border border-[#EAE0D2] flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <h3 className="text-xs font-extrabold text-ink uppercase tracking-wider">
                      Đường cong thanh điệu F0
                    </h3>
                    <span className="text-[10px] font-bold text-[#1E7A48]">
                      Chuẩn vs. Sinh viên
                    </span>
                  </div>
                  <F0ContourSvg
                    nativeArr={sent.nativeF0}
                    studentArr={sent.studentF0}
                    height={120}
                  />
                </div>
                <div className="mt-2 p-2.5 rounded-xl bg-[#FFF8EC] border border-[#F2D399] text-xs text-ink leading-relaxed">
                  <strong className="text-[#9A530B]">Nhận định AI:</strong>{" "}
                  {selectedStudent.aiReport?.detailedFeedback || sent.aiSummary}
                  {selectedStudent.aiReport?.articulationTip && (
                    <div className="mt-1.5 pt-1.5 border-t border-[#F2D399]/60 text-[11px] text-[#8C3B3E]">
                      <strong>Khẩu hình gợi ý:</strong>{" "}
                      {selectedStudent.aiReport.articulationTip}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Real 3D WebGL F0 & Articulation Stage for Lecturer Inspection */}
            <div className="mt-4">
              <ThreeToneStage
                nativeF0={sent.nativeF0}
                studentF0={sent.studentF0}
                errorGroup={weak.id}
                labelHanzi={sent.zh.slice(0, 12)}
                labelPinyin={sent.py.slice(0, 28)}
                heightClass="h-[220px]"
              />
            </div>

            {/* Quick Teacher Feedback Box */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const txt = quickFeedback.trim();
                if (!txt) return;
                onSendFeedback(selectedStudent.id, txt);
                setQuickFeedback("");
              }}
              className="mt-4 flex gap-2"
            >
              <input
                type="text"
                value={quickFeedback}
                onChange={(e) => setQuickFeedback(e.target.value)}
                placeholder={`Nhập nhận xét nhanh gửi trực tiếp tới ${selectedStudent.name}...`}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#E5D4B7] text-xs sm:text-sm focus:outline-none focus:border-[#8C3B3E]"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl amber-gradient text-white text-xs font-bold shadow hover:opacity-95 shrink-0 cursor-pointer"
              >
                Gửi nhận xét
              </button>
            </form>
          </div>
        </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TAB 2: OVERVIEW — THỐNG KÊ LỖI LỚP
  // =========================================================================
  if (activeTab === "overview") {
    const total = students.length;
    const avg = Math.round(
      students.reduce((a, s) => a + s.overall, 0) / Math.max(1, total)
    );
    const weakStudents = students.filter((s) => s.overall < 75);
    const classAvgs = computeClassAverageByGroup(students);
    const groupAvgs = ERROR_GROUPS.map((g) => ({
      ...g,
      avg: classAvgs[g.id],
    }));
    const hardestGroup = [...groupAvgs].sort((a, b) => a.avg - b.avg)[0];
    const barColors = ["#C95B0C", "#B91C1C", "#7C3AED", "#2C8A56"];

    return (
      <div className="space-y-5">
        {lecturerHeroBanner}
        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="card-warm rounded-2xl p-4">
            <div className="text-xs font-bold text-inkMuted">
              Tổng sinh viên quản lý
            </div>
            <div className="text-2xl font-extrabold text-ink mt-1 font-mono-num">
              {total}{" "}
              <span className="text-xs font-semibold text-inkMuted font-sans">
                SV (2 lớp)
              </span>
            </div>
          </div>
          <div className="card-warm rounded-2xl p-4">
            <div className="text-xs font-bold text-inkMuted">
              Điểm phát âm AI trung bình
            </div>
            <div className="text-2xl font-extrabold text-[#1E7A48] mt-1 font-mono-num">
              {avg}
              <span className="text-sm">/100</span>
            </div>
          </div>
          <div className="card-warm rounded-2xl p-4">
            <div className="text-xs font-bold text-inkMuted">
              Nhóm lỗi yếu nhất lớp
            </div>
            <div className="text-sm font-extrabold text-[#B91C1C] mt-1.5">
              {hardestGroup.shortName} ({hardestGroup.avg}đ)
            </div>
          </div>
          <div className="card-warm rounded-2xl p-4">
            <div className="text-xs font-bold text-inkMuted">
              Bài tập đang triển khai
            </div>
            <div className="text-2xl font-extrabold text-[#C95B0C] mt-1 font-mono-num">
              {assignments.length}{" "}
              <span className="text-xs font-semibold text-inkMuted font-sans">
                bài
              </span>
            </div>
          </div>
        </div>

        {/* Charts & Attention List */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 zalo-stack">
          <section className="lg:col-span-7 card-warm rounded-3xl p-5">
            <h3 className="text-base font-extrabold text-ink mb-1">
              Phân bố điểm trung bình theo 4 Nhóm lỗi Việt–Trung
            </h3>
            <p className="text-xs text-inkMuted mb-5">
              Dữ liệu tổng hợp tự động từ bài luyện AI của toàn bộ sinh viên.
            </p>

            {/* Clean Responsive Bar Chart */}
            <div className="h-[240px] flex flex-col justify-between pt-2">
              <div className="relative flex-1 flex items-end justify-around gap-4 border-b border-[#EAE0D2] pb-2 px-3">
                {/* Horizontal gridlines */}
                {[100, 75, 50, 25].map((lv) => (
                  <div
                    key={lv}
                    className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-[#EAE0D2] flex items-center"
                    style={{ bottom: `${lv}%` }}
                  >
                    <span className="text-[10px] font-semibold text-inkMuted -mt-4 bg-[#FFFDF9] pr-1">
                      {lv}
                    </span>
                  </div>
                ))}

                {groupAvgs.map((g, idx) => (
                  <div
                    key={g.id}
                    className="relative z-10 flex flex-col items-center justify-end h-full flex-1 max-w-[90px]"
                  >
                    <span className="text-xs font-extrabold text-ink font-mono-num mb-1.5">
                      {g.avg}đ
                    </span>
                    <div
                      className="w-11 sm:w-14 rounded-t-xl shadow-sm transition-all duration-500"
                      style={{
                        height: `${Math.max(12, g.avg)}%`,
                        backgroundColor: barColors[idx],
                      }}
                    />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-4 gap-2 pt-2.5 text-center">
                {groupAvgs.map((g) => (
                  <div
                    key={g.id}
                    className="text-[11px] font-bold text-inkMuted leading-tight"
                  >
                    {g.shortName}
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="lg:col-span-5 card-warm rounded-3xl p-5">
            <h3 className="text-base font-extrabold text-ink mb-3 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#C94E3F]" />
              <span>Sinh viên cần kèm phát âm ({weakStudents.length})</span>
            </h3>
            <div className="space-y-3">
              {(weakStudents.length ? weakStudents : students.slice(0, 2)).map(
                (s) => {
                  const sDiag = analyzeStudentStrengthsWeaknesses(s.groupScores);
                  const wk = ERROR_GROUP_MAP[sDiag.weakest.groupId];
                  return (
                    <div
                      key={s.id}
                      className="p-3.5 rounded-2xl bg-[#FEF8F7] border border-[#F2CFCB] flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-sm font-bold text-ink">
                          {s.name}{" "}
                          <span className="text-xs text-inkMuted">
                            ({s.classCode})
                          </span>
                        </div>
                        <div className="text-xs text-[#B91C1C] font-semibold mt-0.5">
                          Yếu nhất: {wk.shortName} ({sDiag.weakest.score}đ)
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          onSelectStudent(s.id);
                          onChangeTab("eval");
                        }}
                        className="px-3 py-1.5 rounded-xl crimson-gradient text-white text-xs font-bold shrink-0 cursor-pointer"
                      >
                        Xem AI
                      </button>
                    </div>
                  );
                }
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TAB 3: ASSIGNMENTS — QUẢN LÝ & GIAO BÀI
  // =========================================================================
  if (activeTab === "assignments") {
    return (
      <div className="space-y-5">
        {lecturerHeroBanner}
        <section className="card-warm rounded-3xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-extrabold text-ink">
              Quản lý &amp; Giao bài tập Phát âm
            </h2>
            <p className="text-xs text-inkMuted">
              Bài tập tạo mới sẽ đồng bộ tức thì sang Cổng Sinh viên để luyện thu âm AI.
            </p>
          </div>
          <button
            onClick={() => onOpenAssignModal("ALL", "g1")}
            className="px-4 py-2.5 rounded-xl crimson-gradient text-white text-xs font-bold shadow flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Giao bài tập mới</span>
          </button>
        </div>

        <div className="space-y-3">
          {assignments.map((a) => {
            const grp = ERROR_GROUP_MAP[a.groupId];
            const crs = COURSES.find((c) => c.id === a.courseId) || COURSES[0];
            const targetStudent = students.find((s) => s.id === a.target);
            const targetLabel =
              a.target === "ALL"
                ? `Toàn lớp (${students.length} SV)`
                : `Cá nhân: ${targetStudent?.name || ""}`;
            const targetCount = a.target === "ALL" ? students.length : 1;

            return (
              <div
                key={a.id}
                className="p-4 rounded-2xl bg-white border border-[#EAE0D2] flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${grp.badgeClass}`}
                    >
                      {grp.shortName}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FAF3E8] text-[#8C3B3E]">
                      {targetLabel}
                    </span>
                    <span className="text-[10px] text-inkMuted font-semibold">
                      {crs.name}
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-ink">{a.title}</h3>
                  <div className="font-hanzi text-sm text-inkMuted">
                    Câu mẫu:{" "}
                    <span className="text-ink font-semibold">{a.sentence}</span>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <div className="text-xs font-extrabold text-[#1E7A48] font-mono-num">
                      Đã nộp: {a.completedBy.length}/{targetCount}
                    </div>
                    <div className="text-[11px] text-inkMuted">
                      Hạn: {a.deadline}
                    </div>
                  </div>
                  <button
                    onClick={() => onDeleteAssignment(a.id)}
                    className="p-2 rounded-xl border border-[#EAE0D2] hover:bg-[#FEF2F2] hover:text-[#B91C1C] text-inkMuted transition cursor-pointer"
                    title="Xóa bài tập"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      </div>
    );
  }

  // =========================================================================
  // TAB 4: MESSAGES — NHẬN XÉT SINH VIÊN
  // =========================================================================
  return (
    <div className="space-y-5">
      {lecturerHeroBanner}
      <section className="card-warm rounded-3xl p-5 space-y-4">
      <div>
        <h2 className="text-lg font-extrabold text-ink mb-1">
          Nhận xét &amp; Nhắc nhở đã gửi sinh viên
        </h2>
        <p className="text-xs text-inkMuted">
          Mọi lời nhắn tại đây hiển thị ngay trên trang chủ cá nhân của từng sinh viên.
        </p>
      </div>

      {/* Compose Message Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const txt = msgText.trim();
          if (!txt) return;
          onSendFeedback(msgTargetId, txt);
          setMsgText("");
        }}
        className="p-4 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] flex flex-col sm:flex-row gap-2"
      >
        <select
          value={msgTargetId}
          onChange={(e) => setMsgTargetId(e.target.value)}
          className="px-3 py-2.5 rounded-xl bg-white border border-[#E5D4B7] text-xs font-bold text-ink focus:outline-none cursor-pointer"
        >
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.classCode})
            </option>
          ))}
        </select>
        <input
          type="text"
          value={msgText}
          onChange={(e) => setMsgText(e.target.value)}
          placeholder="Nhập lời nhắn hướng dẫn phát âm gửi sinh viên..."
          className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#E5D4B7] text-xs sm:text-sm focus:outline-none focus:border-[#8C3B3E]"
        />
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl crimson-gradient text-white text-xs font-bold shadow flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Gửi ngay</span>
        </button>
      </form>

      <div className="space-y-3">
        {messages.map((m) => {
          const st = students.find((s) => s.id === m.toStudentId);
          return (
            <div
              key={m.id}
              className="p-4 rounded-2xl bg-white border border-[#EAE0D2]"
            >
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-extrabold text-[#8C3B3E]">
                  Gửi tới:{" "}
                  {st ? `${st.name} (${st.classCode})` : "Sinh viên"}
                </span>
                <span className="text-inkMuted">{m.time}</span>
              </div>
              <p className="text-sm text-ink leading-relaxed">{m.text}</p>
            </div>
          );
        })}
      </div>
    </section>
    </div>
  );
};
