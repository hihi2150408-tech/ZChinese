import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertCircle,
  AudioLines,
  BarChart3,
  Bot,
  CheckCircle2,
  ClipboardList,
  ClipboardPlus,
  Cloud,
  Compass,
  GraduationCap,
  Layers,
  LogOut,
  MessageSquareText,
  Mic,
  Minimize2,
  PlusCircle,
  Presentation,
  ScanSearch,
  Send,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import type {
  AiPronunciationReport,
  AssignmentItem,
  ChatMessage,
  ErrorGroupId,
  HybridPronunciationJson,
  LecturerTab,
  RoleMode,
  StudentRecord,
  StudentTab,
  TeacherMessage,
  TranscriptSegment,
} from "./types";
import type { AcousticTelemetry } from "./utils/acousticEngine";
import {
  ASSIGNMENTS_SEED,
  COURSES,
  ERROR_GROUP_MAP,
  ERROR_GROUPS,
  FLASHCARDS_SEED,
  INITIAL_CHAT_MESSAGES,
  LECTURER_PROFILE,
  MESSAGES_SEED,
  PRACTICE_ITEMS,
  STUDENTS_SEED,
} from "./data/seedData";
import { analyzeStudentStrengthsWeaknesses } from "./utils/phonetics";
import { StudentPortal } from "./components/StudentPortal";
import { LecturerPortal } from "./components/LecturerPortal";
import { AiTutorChat } from "./components/AiTutorChat";
import {
  loadUserProgressFromCloud,
  saveAssignmentToCloud,
  saveSubmissionToCloud,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  syncUserProgressToCloud,
  testFirestoreConnection,
} from "./firebase";

const STORAGE_KEY = "zchinese_3d_tdmu_v2";

interface PersistedAppState {
  role: RoleMode;
  studentTab: StudentTab;
  lecturerTab: LecturerTab;
  activeStudentId: string;
  selectedLecturerStudentId: string;
  activeCourseId: string;
  activePracticeGroup: ErrorGroupId;
  activePracticeItemId: string;
  flashcardCourseFilter: string;
  flashcardIndex: number;
  students: StudentRecord[];
  assignments: AssignmentItem[];
  messages: TeacherMessage[];
  chatMessages: ChatMessage[];
}

interface ToastItem {
  id: string;
  msg: string;
  type: "success" | "info" | "error";
}

function getDefaultState(): PersistedAppState {
  return {
    role: "student",
    studentTab: "home",
    lecturerTab: "eval",
    activeStudentId: "s1",
    selectedLecturerStudentId: "s1",
    activeCourseId: "c1",
    activePracticeGroup: "g1",
    activePracticeItemId: "p1",
    flashcardCourseFilter: "ALL",
    flashcardIndex: 0,
    students: STUDENTS_SEED,
    assignments: ASSIGNMENTS_SEED,
    messages: MESSAGES_SEED,
    chatMessages: INITIAL_CHAT_MESSAGES,
  };
}

function loadPersistedState(): PersistedAppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedAppState>;
      if (parsed && Array.isArray(parsed.students) && parsed.students.length > 0) {
        return { ...getDefaultState(), ...parsed };
      }
    }
  } catch {
    // Ignore storage parse failures
  }
  return getDefaultState();
}

export default function App() {
  const [appState, setAppState] = useState<PersistedAppState>(() =>
    loadPersistedState()
  );
  const [zaloMode, setZaloMode] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [aiChatLoading, setAiChatLoading] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Firebase Auth user
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Assign Homework Modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignTitle, setAssignTitle] = useState("");
  const [assignCourseId, setAssignCourseId] = useState("c1");
  const [assignGroupId, setAssignGroupId] = useState<ErrorGroupId>("g1");
  const [assignTarget, setAssignTarget] = useState<string>("ALL");
  const [assignDeadline, setAssignDeadline] = useState("22/12/2026");
  const [assignSentence, setAssignSentence] = useState(
    "请大家注意发音，练习翘舌音和声调。"
  );

  // Save state to localStorage (strip transient blob: URLs)
  useEffect(() => {
    try {
      const serializable: PersistedAppState = {
        ...appState,
        students: appState.students.map((st) => ({
          ...st,
          latestSentence: {
            ...st.latestSentence,
            recordedAudioUrl: undefined,
          },
        })),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      // Ignore quota errors
    }
  }, [appState]);

  // Toggle body.zalo-mode class
  useEffect(() => {
    document.body.classList.toggle("zalo-mode", zaloMode);
    return () => {
      document.body.classList.remove("zalo-mode");
    };
  }, [zaloMode]);

  const showToast = useCallback(
    (msg: string, type: "success" | "info" | "error" = "success") => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, msg, type }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3200);
    },
    []
  );

  // Firebase Auth listener + initial connection check
  useEffect(() => {
    void testFirestoreConnection();
    const unsub = subscribeAuth(async (user) => {
      setAuthUser(user);
      if (user) {
        try {
          const cloud = await loadUserProgressFromCloud(user);
          if (cloud) {
            setAppState((prev) => ({
              ...prev,
              students: prev.students.map((s) =>
                s.id === prev.activeStudentId
                  ? {
                      ...s,
                      xp: Math.max(s.xp, cloud.xp),
                      streak: Math.max(s.streak, cloud.streak),
                      masteredCardIds: Array.from(
                        new Set([...s.masteredCardIds, ...cloud.masteredIds])
                      ),
                    }
                  : s
              ),
            }));
          }
        } catch {
          // Graceful fallback to local state
        }
      }
    });
    return () => unsub();
  }, []);

  const activeStudent = useMemo(
    () =>
      appState.students.find((s) => s.id === appState.activeStudentId) ||
      appState.students[0],
    [appState.students, appState.activeStudentId]
  );

  const activeStudentDiag = useMemo(
    () => analyzeStudentStrengthsWeaknesses(activeStudent.groupScores),
    [activeStudent.groupScores]
  );

  const activeStudentWeakGroup = ERROR_GROUP_MAP[activeStudentDiag.weakest.groupId];

  const classAvgScore = useMemo(
    () =>
      Math.round(
        appState.students.reduce((sum, s) => sum + s.overall, 0) /
          Math.max(1, appState.students.length)
      ),
    [appState.students]
  );

  const needHelpCount = useMemo(
    () => appState.students.filter((s) => s.overall < 75).length,
    [appState.students]
  );

  const handleGoogleSync = async () => {
    setAuthBusy(true);
    try {
      if (authUser) {
        await signOutUser();
        showToast("Đã đăng xuất khỏi tài khoản đồng bộ đám mây.", "info");
      } else {
        const user = await signInWithGoogle();
        if (user) {
          await syncUserProgressToCloud(user, {
            xp: activeStudent.xp,
            streak: activeStudent.streak,
            masteredIds: activeStudent.masteredCardIds,
            enrolledCourseIds: [appState.activeCourseId],
          });
          showToast(
            `Đã đồng bộ đám mây với ${user.displayName || user.email}`,
            "success"
          );
        }
      }
    } catch {
      showToast("Chưa hoàn tất đăng nhập Google — dữ liệu vẫn lưu cục bộ.", "info");
    } finally {
      setAuthBusy(false);
    }
  };

  // Update student progress when completing Hybrid CAPT drill (2-way sync to Lecturer Portal)
  const handleApplyPracticeResult = (payload: {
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
  }) => {
    setAppState((prev) => {
      const updatedStudents = prev.students.map((st) => {
        if (st.id !== prev.activeStudentId) return st;
        const newGroupScores = {
          ...st.groupScores,
          [payload.group]: Math.round(
            st.groupScores[payload.group] * 0.55 + payload.total * 0.45
          ),
        };
        const newOverall = Math.round(
          (newGroupScores.g1 +
            newGroupScores.g2 +
            newGroupScores.g3 +
            newGroupScores.g4) /
            4
        );
        const status =
          newOverall >= 85
            ? "Đạt chuẩn tốt"
            : newOverall >= 72
              ? "Đang tiến bộ"
              : "Cần hỗ trợ thêm";
        const statusColor =
          newOverall >= 85
            ? "bg-[#EAF6EE] text-[#1E7A48]"
            : newOverall >= 72
              ? "bg-[#FFF3DC] text-[#9A530B]"
              : "bg-[#FEF2F2] text-[#B91C1C]";

        return {
          ...st,
          xp: st.xp + payload.xpGain,
          groupScores: newGroupScores,
          initialScore: Math.round(st.initialScore * 0.6 + payload.initial * 0.4),
          finalScore: Math.round(st.finalScore * 0.6 + payload.finalScore * 0.4),
          toneScore: Math.round(st.toneScore * 0.6 + payload.tone * 0.4),
          fluencyScore: Math.round(st.fluencyScore * 0.6 + payload.fluency * 0.4),
          overall: newOverall,
          status,
          statusColor,
          aiReport: payload.aiReport || st.aiReport,
          latestSentence: {
            zh: payload.hanzi,
            py: payload.pinyin,
            expectedPinyinAfterSandhi: payload.expectedPinyinAfterSandhi,
            heardHanzi: payload.heardHanzi,
            heardPinyin: payload.heardPinyin,
            hv: payload.hanViet,
            vi: payload.meaning,
            duration: Math.max(
              2,
              Math.round(payload.durationSec ?? payload.hanzi.length * 1.5)
            ),
            errorGroup: payload.group,
            segments:
              payload.segments && payload.segments.length > 0
                ? payload.segments
                : Array.from(payload.hanzi).map((ch) => ({
                    t: ch,
                    c:
                      payload.total >= 80
                        ? ("tok-ok" as const)
                        : payload.total >= 65
                          ? ("tok-warn" as const)
                          : ("tok-err" as const),
                  })),
            nativeF0: payload.nativeF0 || st.latestSentence.nativeF0,
            studentF0: payload.studentF0,
            aiSummary: payload.feedback,
            recordedAudioUrl: payload.recordedAudioUrl,
            telemetry: payload.telemetry,
            hybrid: payload.hybrid,
          },
        };
      });

      const updatedAssignments =
        payload.total >= 70
          ? prev.assignments.map((a) => {
              if (
                a.groupId === payload.group &&
                (a.target === "ALL" || a.target === prev.activeStudentId) &&
                !a.completedBy.includes(prev.activeStudentId)
              ) {
                return {
                  ...a,
                  completedBy: [...a.completedBy, prev.activeStudentId],
                };
              }
              return a;
            })
          : prev.assignments;

      return {
        ...prev,
        students: updatedStudents,
        assignments: updatedAssignments,
      };
    });

    if (authUser) {
      void saveSubmissionToCloud(authUser, {
        studentName: activeStudent.name,
        hanzi: payload.hanzi,
        pinyin: payload.pinyin,
        errorGroup: payload.group,
        overallScore: payload.total,
        toneScore: payload.tone,
        fluencyScore: payload.fluency,
        accuracyScore: payload.initial,
        aiFeedback: payload.feedback,
      }).catch(() => undefined);
    }
  };

  const handleMarkFlashcard = (cardId: string, mastered: boolean) => {
    setAppState((prev) => ({
      ...prev,
      students: prev.students.map((st) => {
        if (st.id !== prev.activeStudentId) return st;
        if (mastered) {
          const already = st.masteredCardIds.includes(cardId);
          return {
            ...st,
            masteredCardIds: already
              ? st.masteredCardIds
              : [...st.masteredCardIds, cardId],
            xp: already ? st.xp : st.xp + 10,
          };
        }
        return {
          ...st,
          masteredCardIds: st.masteredCardIds.filter((id) => id !== cardId),
        };
      }),
    }));

    if (mastered) {
      showToast("Đã đánh dấu thuộc thẻ (+10 XP)!", "success");
    } else {
      showToast("Đã đưa thẻ vào danh sách cần ôn lại.", "info");
    }

    if (authUser) {
      const nextMastered = mastered
        ? Array.from(new Set([...activeStudent.masteredCardIds, cardId]))
        : activeStudent.masteredCardIds.filter((id) => id !== cardId);
      void syncUserProgressToCloud(authUser, {
        xp: activeStudent.xp + (mastered ? 10 : 0),
        streak: activeStudent.streak,
        masteredIds: nextMastered,
        enrolledCourseIds: [appState.activeCourseId],
      }).catch(() => undefined);
    }
  };

  const handleOpenAssignModal = (
    preStudentId = "ALL",
    preGroupId: ErrorGroupId = "g1"
  ) => {
    setAssignTarget(preStudentId);
    setAssignGroupId(preGroupId);
    setAssignCourseId(appState.activeCourseId || "c1");
    if (preStudentId !== "ALL") {
      const grp = ERROR_GROUP_MAP[preGroupId];
      setAssignTitle(`Khắc phục ${grp.shortName} (Cá nhân hóa)`);
    } else {
      setAssignTitle("");
    }
    setAssignModalOpen(true);
  };

  const handleSubmitNewAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    const title = assignTitle.trim();
    if (!title) return;
    const sentence = assignSentence.trim() || "请大家练习发音。";
    const newItem: AssignmentItem = {
      id: `a_${Date.now()}`,
      title,
      courseId: assignCourseId,
      groupId: assignGroupId,
      target: assignTarget,
      deadline: assignDeadline.trim() || "22/12/2026",
      sentence,
      completedBy: [],
    };
    setAppState((prev) => ({
      ...prev,
      assignments: [newItem, ...prev.assignments],
    }));
    setAssignModalOpen(false);
    showToast("Đã giao bài tập mới và đồng bộ sang Cổng Sinh viên!", "success");

    if (authUser) {
      void saveAssignmentToCloud(authUser, {
        classId: assignTarget === "ALL" ? "D26NNTQ03" : assignTarget,
        title,
        targetHanzi: sentence,
        targetPinyin: "",
        errorGroup: assignGroupId,
        dueDate: newItem.deadline,
      }).catch(() => undefined);
    }
  };

  const handleDeleteAssignment = (id: string) => {
    setAppState((prev) => ({
      ...prev,
      assignments: prev.assignments.filter((a) => a.id !== id),
    }));
    showToast("Đã xóa bài tập khỏi danh sách.", "info");
  };

  const handleSendFeedback = (studentId: string, text: string) => {
    const newMsg: TeacherMessage = {
      id: `m_${Date.now()}`,
      from: LECTURER_PROFILE.name,
      toStudentId: studentId,
      time: "Vừa xong",
      text,
    };
    setAppState((prev) => ({
      ...prev,
      messages: [newMsg, ...prev.messages],
    }));
    showToast("Đã gửi nhận xét trực tiếp tới sinh viên!", "success");
  };

  const handleApplyDeepAiReport = (
    studentId: string,
    report: AiPronunciationReport
  ) => {
    setAppState((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === studentId
          ? {
              ...s,
              aiReport: report,
              latestSentence: {
                ...s.latestSentence,
                expectedPinyinAfterSandhi:
                  report.hybrid?.expected_pinyin_after_sandhi ||
                  s.latestSentence.expectedPinyinAfterSandhi,
                heardHanzi: report.hybrid?.heard_hanzi || s.latestSentence.heardHanzi,
                heardPinyin:
                  report.hybrid?.heard_pinyin || s.latestSentence.heardPinyin,
                studentF0:
                  Array.isArray(report.studentF0) && report.studentF0.length >= 4
                    ? report.studentF0
                    : s.latestSentence.studentF0,
                aiSummary: report.detailedFeedback || s.latestSentence.aiSummary,
                hybrid: report.hybrid || s.latestSentence.hybrid,
                telemetry: report.telemetry || s.latestSentence.telemetry,
              },
            }
          : s
      ),
    }));
  };

  // Real Gemini AI Tutor Chat
  const handleSendAiChat = async (userText: string) => {
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      sender: "user",
      text: userText,
      timestamp: new Date().toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    const nextHistory = [...appState.chatMessages, userMsg];
    setAppState((prev) => ({ ...prev, chatMessages: nextHistory }));
    setAiChatLoading(true);

    const activeCourse =
      COURSES.find((c) => c.id === appState.activeCourseId) || COURSES[0];
    const currentCard =
      FLASHCARDS_SEED[appState.flashcardIndex % FLASHCARDS_SEED.length] ||
      FLASHCARDS_SEED[0];

    const studentContext = `Sinh viên: ${activeStudent.name} (${activeStudent.classCode}), Điểm AI TB: ${activeStudent.overall}/100, Điểm mạnh nhất: ${ERROR_GROUP_MAP[activeStudentDiag.strongest.groupId].fullName} (${activeStudentDiag.strongest.score}đ), Điểm yếu cần cải thiện: ${activeStudentWeakGroup.fullName} (${activeStudentDiag.weakest.score}đ), Học phần đang học: ${activeCourse.name} (${activeCourse.lecturer}), Thẻ Flashcard hiện tại: ${currentCard.hanzi} (${currentCard.pinyin} — ${currentCard.meaning}).`;

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ sender: m.sender, text: m.text })),
          role: appState.role,
          studentContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi phản hồi AI");

      const aiMsg: ChatMessage = {
        id: `ai_${Date.now()}`,
        sender: "ai",
        text: data.reply,
        timestamp: new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setAppState((prev) => ({
        ...prev,
        chatMessages: [...prev.chatMessages, aiMsg],
      }));
    } catch {
      const fallbackMsg: ChatMessage = {
        id: `ai_${Date.now()}`,
        sender: "ai",
        text: `Mình đã ghi nhận câu hỏi của **${activeStudent.name}**! Dựa trên hồ sơ hiện tại (${activeStudent.overall}/100), bạn nên ưu tiên luyện **${activeStudentWeakGroup.fullName}** (${activeStudentDiag.weakest.score}đ) tại Phòng Lab Phát Âm AI và đối chiếu đường cong F0 3D nhé.`,
        zhSample: currentCard.exampleZh,
        timestamp: new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setAppState((prev) => ({
        ...prev,
        chatMessages: [...prev.chatMessages, fallbackMsg],
      }));
    } finally {
      setAiChatLoading(false);
    }
  };

  const handleAskAiPrompt = (prompt: string) => {
    setAiChatOpen(true);
    void handleSendAiChat(prompt);
  };

  const studentNavItems: Array<{
    id: StudentTab;
    label: string;
    mobileLabel: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: "home", label: "Hành trình & Môn học", mobileLabel: "Hành trình", icon: Compass },
    { id: "practice", label: "Luyện Phát Âm AI", mobileLabel: "Luyện AI", icon: Mic },
    { id: "flashcard", label: "Flashcard 3D", mobileLabel: "Flashcard", icon: Layers },
    { id: "pairs", label: "Cặp âm & Shadowing", mobileLabel: "Cặp âm", icon: AudioLines },
  ];

  const lecturerNavItems: Array<{
    id: LecturerTab;
    label: string;
    mobileLabel: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: "eval", label: "Chấm Phát Âm AI", mobileLabel: "Chấm AI", icon: ScanSearch },
    { id: "overview", label: "Thống kê Lỗi Lớp", mobileLabel: "Thống kê", icon: BarChart3 },
    { id: "assignments", label: "Quản lý & Giao bài", mobileLabel: "Giao bài", icon: ClipboardList },
    { id: "messages", label: "Nhận xét Sinh viên", mobileLabel: "Nhận xét", icon: MessageSquareText },
  ];

  const studentLevel = Math.floor(activeStudent.xp / 150) + 1;
  const studentXpPct = Math.min(100, Math.round(((activeStudent.xp % 150) / 150) * 100));

  return (
    <div className="min-h-screen flex flex-col">
      {/* Toast Notifications */}
      <div className="fixed top-4 right-4 z-[90] flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => {
          const styles =
            t.type === "error"
              ? "bg-[#8C3B3E] text-white border-[#63262A]"
              : t.type === "info"
                ? "bg-[#241E1F] text-white border-[#443839]"
                : "bg-[#1E7A48] text-white border-[#145832]";
          return (
            <div
              key={t.id}
              className={`pointer-events-auto px-4 py-2.5 rounded-2xl border shadow-xl text-xs sm:text-sm font-semibold flex items-center gap-2 ${styles}`}
            >
              {t.type === "error" ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{t.msg}</span>
            </div>
          );
        })}
      </div>

      {/* Top Global Control Bar */}
      <header
        id="global-topbar"
        className="sticky top-0 z-40 border-b border-[#E5D4B7] bg-[#FFFDF9]/95"
      >
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
          {/* Brand */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl crimson-gradient flex items-center justify-center text-white shadow-md shrink-0 relative">
              <span className="font-hanzi text-lg sm:text-xl font-bold leading-none">中</span>
              <span className="absolute -bottom-1 -right-1 text-[9px] font-extrabold bg-[#E8821A] text-white px-1 rounded">
                AI
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-ink whitespace-nowrap">
                  Z-Chinese
                </h1>
                <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#8C3B3E]/10 text-[#8C3B3E] border border-[#8C3B3E]/20">
                  TDMU NCKH
                </span>
              </div>
              <p className="text-[11px] text-inkMuted truncate hidden sm:block">
                Zalo Mini App • Quản lý Giảng viên &amp; Chuẩn hóa Phát âm AI 3D
              </p>
            </div>
          </div>

          {/* Center: Role Switcher */}
          <div className="flex items-center bg-[#F2EAE0] p-1 rounded-xl border border-[#E5D4B7] shrink-0">
            <button
              onClick={() =>
                setAppState((prev) => ({ ...prev, role: "student" }))
              }
              className={`px-2.5 sm:px-4 py-1.5 rounded-lg text-[11px] sm:text-sm font-bold flex items-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
                appState.role === "student"
                  ? "amber-gradient text-white shadow"
                  : "text-inkMuted hover:text-ink"
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Sinh viên</span>
            </button>
            <button
              onClick={() => {
                setAiChatOpen(false);
                setAppState((prev) => ({ ...prev, role: "lecturer" }));
              }}
              className={`px-2.5 sm:px-4 py-1.5 rounded-lg text-[11px] sm:text-sm font-bold flex items-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
                appState.role === "lecturer"
                  ? "crimson-gradient text-white shadow"
                  : "text-inkMuted hover:text-ink"
              }`}
            >
              <Presentation className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Giảng viên</span>
            </button>
          </div>

          {/* Right Controls: Active Profile + Cloud Sync + Zalo Mini App Mode */}
          <div className="flex items-center gap-2 shrink-0">
            {appState.role === "student" && (
              <div className="hidden md:flex items-center gap-1.5 bg-white border border-[#E5D4B7] rounded-xl px-2.5 py-1.5">
                <span className="text-[11px] font-semibold text-inkMuted">
                  Học viên:
                </span>
                <select
                  value={appState.activeStudentId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextSt = appState.students.find((s) => s.id === nextId);
                    setAppState((prev) => ({ ...prev, activeStudentId: nextId }));
                    if (nextSt) {
                      showToast(`Đã chuyển hồ sơ học viên: ${nextSt.name}`, "info");
                    }
                  }}
                  className="text-xs font-bold text-ink bg-transparent focus:outline-none cursor-pointer"
                >
                  {appState.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.classCode})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              onClick={() => void handleGoogleSync()}
              disabled={authBusy}
              className="hidden xl:flex px-2.5 py-1.5 rounded-xl border border-[#E5D4B7] bg-white hover:bg-[#FAF3EA] text-xs font-bold text-ink items-center gap-1.5 transition shadow-xs cursor-pointer"
              title={
                authUser
                  ? `Đang đồng bộ: ${authUser.email}`
                  : "Đăng nhập Google để đồng bộ dữ liệu đám mây"
              }
            >
              {authUser ? (
                <>
                  <LogOut className="w-3.5 h-3.5 text-[#2C8A56]" />
                  <span>{authUser.displayName?.split(" ")[0] || "Đã đồng bộ"}</span>
                </>
              ) : (
                <>
                  <Cloud className="w-3.5 h-3.5 text-[#8C3B3E]" />
                  <span>Đồng bộ</span>
                </>
              )}
            </button>

            <button
              onClick={() => setZaloMode((z) => !z)}
              className="hidden sm:flex px-3 py-1.5 rounded-xl border border-[#E5D4B7] bg-white hover:bg-[#FAF3EA] text-xs font-bold text-ink items-center gap-1.5 transition shadow-sm cursor-pointer"
              title="Chuyển chế độ xem thử Zalo Mini App"
            >
              <Smartphone className="w-4 h-4 text-[#0068FF]" />
              <span>{zaloMode ? "Xem Desktop" : "Zalo Mini App"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main App Shell */}
      <div className="zalo-shell-wrapper flex-1">
        <div
          id="app-shell"
          className="max-w-[1440px] mx-auto flex min-h-[calc(100vh-4rem)] relative"
        >
          {/* Simulated Zalo Mini App Top Bar (Only shown in Zalo Mode) */}
          <div
            id="zalo-top-bar"
            className="hidden items-center justify-between px-4 py-2.5 crimson-gradient text-white shrink-0"
          >
            <div className="flex items-center gap-2">
              <span className="font-hanzi font-bold text-base bg-white/20 w-7 h-7 rounded-lg flex items-center justify-center">
                中
              </span>
              <div>
                <div className="text-xs font-bold leading-tight">
                  Z-Chinese Mini App
                </div>
                <div className="text-[10px] text-white/80">
                  {appState.role === "lecturer"
                    ? "Cổng Giảng viên • TDMU"
                    : `Sinh viên: ${activeStudent.name}`}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 bg-black/25 px-2.5 py-1 rounded-full border border-white/20">
              {appState.role === "student" && (
                <>
                  <button
                    onClick={() => setAiChatOpen((o) => !o)}
                    className="p-0.5 hover:text-amber-200 cursor-pointer"
                    title="Trợ lý AI"
                  >
                    <Bot className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-white/30">|</span>
                </>
              )}
              <button
                onClick={() => setZaloMode(false)}
                className="p-0.5 hover:text-amber-200 cursor-pointer"
                title="Thoát xem Zalo"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Desktop Sidebar */}
          <aside
            id="desktop-sidebar"
            className="hidden lg:flex flex-col w-68 xl:w-72 shrink-0 border-r border-[#EAE0D2] bg-[#FFFDF9]/90 p-4 gap-4"
          >
            {/* Role Profile Card */}
            {appState.role === "student" ? (
              <div className="rounded-2xl p-4 profile-scroll-bg text-ink border border-[#DEC8A4] shadow-md relative overflow-hidden">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl crimson-gradient text-white border border-white/60 shadow-sm flex items-center justify-center font-extrabold text-sm shrink-0">
                    {activeStudent.initials}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-ink truncate">
                      {activeStudent.name}
                    </div>
                    <div className="text-[11px] font-semibold text-[#6E4D45]">
                      {activeStudent.classCode} • MSSV{" "}
                      {activeStudent.mssv.slice(-6)}
                    </div>
                  </div>
                </div>
                <div className="mt-3.5 bg-white/65 rounded-xl p-2.5 border border-[#E5D4B7]/80">
                  <div className="flex justify-between text-[11px] font-bold text-ink mb-1">
                    <span>
                      Cấp độ {studentLevel} • {activeStudent.xp} XP
                    </span>
                    <span className="text-[#C95B0C]">
                      🔥 {activeStudent.streak} ngày
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#E6D7C3] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#C95B0C] to-[#E8821A] rounded-full transition-all"
                      style={{ width: `${studentXpPct}%` }}
                    />
                  </div>
                </div>
                <div className="mt-2.5 px-2.5 py-1.5 rounded-xl bg-white/75 border border-[#E5D4B7]/80 flex items-center justify-between text-[11px]">
                  <span className="font-bold text-inkMuted">Điểm AI TB:</span>
                  <span className="font-extrabold text-[#8C3B3E] font-mono-num">
                    {activeStudent.overall}/100
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl p-4 profile-scroll-bg text-ink border border-[#DEC8A4] shadow-md relative overflow-hidden">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl crimson-gradient text-white border border-white/60 shadow-sm flex items-center justify-center font-extrabold text-sm shrink-0">
                    {LECTURER_PROFILE.initials}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-ink truncate">
                      {LECTURER_PROFILE.name}
                    </div>
                    <div className="text-[11px] font-semibold text-[#6E4D45]">
                      {LECTURER_PROFILE.title}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3.5 text-center">
                  <div className="bg-white/75 border border-[#E5D4B7]/85 rounded-xl py-1.5">
                    <div className="text-sm font-extrabold text-[#1E7A48] font-mono-num">
                      {classAvgScore}đ
                    </div>
                    <div className="text-[10px] font-bold text-inkMuted">
                      TB Lớp
                    </div>
                  </div>
                  <div className="bg-white/75 border border-[#E5D4B7]/85 rounded-xl py-1.5">
                    <div className="text-sm font-extrabold text-[#8C3B3E] font-mono-num">
                      {needHelpCount} SV
                    </div>
                    <div className="text-[10px] font-bold text-inkMuted">
                      Cần kèm thêm
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Navigation Links */}
            <nav className="flex flex-col gap-1.5 flex-1">
              {appState.role === "student"
                ? studentNavItems.map((it) => {
                    const active = appState.studentTab === it.id;
                    const Icon = it.icon;
                    return (
                      <button
                        key={it.id}
                        onClick={() =>
                          setAppState((prev) => ({ ...prev, studentTab: it.id }))
                        }
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                          active
                            ? "amber-gradient text-white shadow-md"
                            : "text-inkMuted hover:bg-[#F5ECE0] hover:text-ink"
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{it.label}</span>
                      </button>
                    );
                  })
                : lecturerNavItems.map((it) => {
                    const active = appState.lecturerTab === it.id;
                    const Icon = it.icon;
                    return (
                      <button
                        key={it.id}
                        onClick={() =>
                          setAppState((prev) => ({
                            ...prev,
                            lecturerTab: it.id,
                          }))
                        }
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                          active
                            ? "crimson-gradient text-white shadow-md"
                            : "text-inkMuted hover:bg-[#F5ECE0] hover:text-ink"
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{it.label}</span>
                      </button>
                    );
                  })}
            </nav>

            {/* Bottom Quick Action Card */}
            {appState.role === "student" ? (
              <div className="rounded-2xl p-3.5 bg-[#FAF3E8] border border-[#E5D4B7]">
                <div className="text-[11px] font-bold text-[#8C3B3E] uppercase tracking-wider mb-1">
                  AI Gợi ý ưu tiên
                </div>
                <p className="text-xs text-ink font-semibold leading-snug">
                  Cần cải thiện: {activeStudentWeakGroup.shortName} (
                  {activeStudentDiag.weakest.score}đ)
                </p>
                <button
                  onClick={() => {
                    const first =
                      PRACTICE_ITEMS.find(
                        (p) => p.group === activeStudentWeakGroup.id
                      ) || PRACTICE_ITEMS[0];
                    setAppState((prev) => ({
                      ...prev,
                      activePracticeGroup: activeStudentWeakGroup.id,
                      activePracticeItemId: first.id,
                      studentTab: "practice",
                    }));
                  }}
                  className="mt-2.5 w-full py-2 rounded-xl bg-white border border-[#E5D4B7] hover:border-[#C95B0C] text-xs font-bold text-[#C95B0C] transition cursor-pointer"
                >
                  Luyện khắc phục ngay →
                </button>
              </div>
            ) : (
              <div className="rounded-2xl p-3.5 bg-[#FAF3E8] border border-[#E5D4B7]">
                <div className="text-[11px] font-bold text-[#8C3B3E] uppercase tracking-wider mb-1">
                  Thao tác nhanh
                </div>
                <p className="text-xs text-inkMuted mb-2.5">
                  Giao bài tập luyện phát âm cá nhân hóa đồng bộ ngay sang Zalo Mini App.
                </p>
                <button
                  onClick={() => handleOpenAssignModal("ALL", "g1")}
                  className="w-full py-2 rounded-xl crimson-gradient text-white text-xs font-bold shadow hover:opacity-95 transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Tạo bài tập mới</span>
                </button>
              </div>
            )}
          </aside>

          {/* Main Content Viewport */}
          <main
            id="main-scroll"
            className="flex-1 min-w-0 p-4 sm:p-6 pb-24 lg:pb-10 overflow-x-hidden"
          >
            <div className="max-w-6xl mx-auto">
              {appState.role === "student" ? (
                <StudentPortal
                  student={activeStudent}
                  activeTab={appState.studentTab}
                  onChangeTab={(tab) =>
                    setAppState((prev) => ({ ...prev, studentTab: tab }))
                  }
                  activeCourseId={appState.activeCourseId}
                  onSelectCourse={(courseId) => {
                    const crs = COURSES.find((c) => c.id === courseId);
                    setAppState((prev) => ({
                      ...prev,
                      activeCourseId: courseId,
                      flashcardCourseFilter: courseId,
                      flashcardIndex: 0,
                    }));
                    if (crs) showToast(`Đã chọn học phần: ${crs.name}`, "info");
                  }}
                  activePracticeGroup={appState.activePracticeGroup}
                  activePracticeItemId={appState.activePracticeItemId}
                  onSelectPracticeGroup={(groupId) => {
                    const first =
                      PRACTICE_ITEMS.find((p) => p.group === groupId) ||
                      PRACTICE_ITEMS[0];
                    setAppState((prev) => ({
                      ...prev,
                      activePracticeGroup: groupId,
                      activePracticeItemId: first.id,
                    }));
                  }}
                  onSelectPracticeItem={(itemId) =>
                    setAppState((prev) => ({
                      ...prev,
                      activePracticeItemId: itemId,
                    }))
                  }
                  flashcardCourseFilter={appState.flashcardCourseFilter}
                  onChangeFlashcardFilter={(val) =>
                    setAppState((prev) => ({
                      ...prev,
                      flashcardCourseFilter: val,
                      flashcardIndex: 0,
                    }))
                  }
                  flashcardIndex={appState.flashcardIndex}
                  onChangeFlashcardIndex={(idx) =>
                    setAppState((prev) => ({ ...prev, flashcardIndex: idx }))
                  }
                  assignments={appState.assignments}
                  messages={appState.messages}
                  zaloMode={zaloMode}
                  onApplyPracticeResult={handleApplyPracticeResult}
                  onMarkFlashcard={handleMarkFlashcard}
                  onAskAiPrompt={handleAskAiPrompt}
                  onSwitchToLecturer={() => {
                    setAiChatOpen(false);
                    setAppState((prev) => ({
                      ...prev,
                      role: "lecturer",
                      selectedLecturerStudentId: prev.activeStudentId,
                      lecturerTab: "eval",
                    }));
                  }}
                  onToast={showToast}
                />
              ) : (
                <LecturerPortal
                  activeTab={appState.lecturerTab}
                  onChangeTab={(tab) =>
                    setAppState((prev) => ({ ...prev, lecturerTab: tab }))
                  }
                  students={appState.students}
                  selectedStudentId={appState.selectedLecturerStudentId}
                  onSelectStudent={(id) =>
                    setAppState((prev) => ({
                      ...prev,
                      selectedLecturerStudentId: id,
                    }))
                  }
                  assignments={appState.assignments}
                  messages={appState.messages}
                  onOpenAssignModal={handleOpenAssignModal}
                  onDeleteAssignment={handleDeleteAssignment}
                  onSendFeedback={handleSendFeedback}
                  onApplyDeepAiReport={handleApplyDeepAiReport}
                  onToast={showToast}
                />
              )}
            </div>
          </main>

          {/* Mobile / Zalo Bottom Navigation */}
          <nav
            id="mobile-bottom-nav"
            className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#FFFDF9]/95 border-t border-[#E5D4B7] px-2 py-1.5 flex items-center justify-around shadow-lg"
          >
            {appState.role === "student"
              ? studentNavItems.map((it) => {
                  const active = appState.studentTab === it.id;
                  const Icon = it.icon;
                  return (
                    <button
                      key={it.id}
                      onClick={() =>
                        setAppState((prev) => ({ ...prev, studentTab: it.id }))
                      }
                      className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl cursor-pointer ${
                        active ? "text-[#C95B0C]" : "text-inkMuted"
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                      <span className="text-[10px] font-bold">
                        {it.mobileLabel}
                      </span>
                    </button>
                  );
                })
              : lecturerNavItems.map((it) => {
                  const active = appState.lecturerTab === it.id;
                  const Icon = it.icon;
                  return (
                    <button
                      key={it.id}
                      onClick={() =>
                        setAppState((prev) => ({ ...prev, lecturerTab: it.id }))
                      }
                      className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl cursor-pointer ${
                        active ? "text-[#8C3B3E]" : "text-inkMuted"
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                      <span className="text-[10px] font-bold">
                        {it.mobileLabel}
                      </span>
                    </button>
                  );
                })}
          </nav>
        </div>
      </div>

      {/* Floating AI Chinese Tutor Button (Student Portal) */}
      {appState.role === "student" && !aiChatOpen && (
        <button
          id="ai-chat-fab"
          onClick={() => setAiChatOpen(true)}
          className="fixed bottom-20 lg:bottom-6 right-5 z-50 amber-gradient text-white rounded-full px-4 py-3 shadow-xl hover:scale-105 active:scale-95 transition-all flex items-center gap-2 border-2 border-white cursor-pointer"
        >
          <Sparkles className="w-5 h-5" />
          <span className="text-xs sm:text-sm font-bold">
            Trợ lý AI Tiếng Trung
          </span>
          <span className="w-2.5 h-2.5 rounded-full bg-[#53C77C] ring-2 ring-white" />
        </button>
      )}

      {/* AI Chinese Tutor Drawer */}
      <AiTutorChat
        open={aiChatOpen && appState.role === "student"}
        onClose={() => setAiChatOpen(false)}
        role={appState.role}
        contextBadge={`${activeStudent.name} • Ưu tiên: ${activeStudentWeakGroup.shortName}`}
        studentContext=""
        messages={appState.chatMessages}
        onSendMessage={handleSendAiChat}
        isLoading={aiChatLoading}
      />

      {/* Modal: Create & Assign Homework (Lecturer) */}
      {assignModalOpen && (
        <div className="fixed inset-0 z-[70] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl border border-[#E5D4B7] shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="crimson-gradient text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardPlus className="w-5 h-5 text-amber-200" />
                <h3 className="font-bold text-base">
                  Giao bài tập mới cho sinh viên
                </h3>
              </div>
              <button
                onClick={() => setAssignModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
                aria-label="Đóng hộp thoại"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitNewAssignment} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-inkMuted mb-1">
                  Tên bài tập / Nội dung luyện phát âm
                </label>
                <input
                  required
                  type="text"
                  value={assignTitle}
                  onChange={(e) => setAssignTitle(e.target.value)}
                  placeholder="VD: Khắc phục âm bật hơi p/t/k/q & Thanh 3"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5D4B7] bg-white text-sm focus:outline-none focus:border-[#8C3B3E]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-inkMuted mb-1">
                    Học phần
                  </label>
                  <select
                    value={assignCourseId}
                    onChange={(e) => setAssignCourseId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E5D4B7] bg-white text-sm focus:outline-none"
                  >
                    {COURSES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-inkMuted mb-1">
                    Nhóm lỗi phát âm AI trọng tâm
                  </label>
                  <select
                    value={assignGroupId}
                    onChange={(e) =>
                      setAssignGroupId(e.target.value as ErrorGroupId)
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E5D4B7] bg-white text-sm focus:outline-none"
                  >
                    {ERROR_GROUPS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-inkMuted mb-1">
                    Đối tượng giao
                  </label>
                  <select
                    value={assignTarget}
                    onChange={(e) => setAssignTarget(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E5D4B7] bg-white text-sm focus:outline-none"
                  >
                    <option value="ALL">Toàn bộ sinh viên</option>
                    {appState.students.map((s) => (
                      <option key={s.id} value={s.id}>
                        Cá nhân: {s.name} ({s.classCode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-inkMuted mb-1">
                    Hạn nộp
                  </label>
                  <input
                    required
                    type="text"
                    value={assignDeadline}
                    onChange={(e) => setAssignDeadline(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5D4B7] bg-white text-sm focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-inkMuted mb-1">
                  Câu mẫu yêu cầu thu âm (Chữ Hán)
                </label>
                <input
                  type="text"
                  value={assignSentence}
                  onChange={(e) => setAssignSentence(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5D4B7] bg-white text-sm font-hanzi focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EFE6D8]">
                <button
                  type="button"
                  onClick={() => setAssignModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#E5D4B7] text-xs font-bold text-inkMuted hover:bg-[#FAF6F0] cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl crimson-gradient text-white text-xs font-bold shadow hover:opacity-95 flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Giao bài &amp; Đồng bộ Zalo</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
