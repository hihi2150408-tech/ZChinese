import type { ErrorGroupId, StudentRecord } from "../types";

export interface GroupStrengthSummary {
  groupId: ErrorGroupId;
  score: number;
  level: "strong" | "moderate" | "weak";
}

export interface StudentDiagnosisSummary {
  strongest: GroupStrengthSummary;
  weakest: GroupStrengthSummary;
  ordered: GroupStrengthSummary[];
  recommendedFocusLabel: string;
}

const GROUP_LABELS: Record<ErrorGroupId, string> = {
  g1: "Âm quặt lưỡi (zh/ch/sh/r ↔ z/c/s)",
  g2: "Âm bật hơi VOT (p/t/k/q ↔ b/d/g/j)",
  g3: "Tròn môi ü & vần mũi (-n ↔ -ng)",
  g4: "Thanh điệu F0 & Biến điệu (T1–T4)",
};

export function classifyPhoneticScore(score: number): "strong" | "moderate" | "weak" {
  if (score >= 85) return "strong";
  if (score >= 72) return "moderate";
  return "weak";
}

export function computeOverallPronunciationScore(
  tone: number,
  fluency: number,
  accuracy: number
): number {
  const clampedTone = Math.max(0, Math.min(100, tone));
  const clampedFluency = Math.max(0, Math.min(100, fluency));
  const clampedAccuracy = Math.max(0, Math.min(100, accuracy));
  // Research weighting for Vietnamese learners: Accuracy 40%, Tone 35%, Fluency 25%
  return Math.round(clampedAccuracy * 0.4 + clampedTone * 0.35 + clampedFluency * 0.25);
}

export function analyzeStudentStrengthsWeaknesses(
  groupScores: Record<ErrorGroupId, number>
): StudentDiagnosisSummary {
  const ids: ErrorGroupId[] = ["g1", "g2", "g3", "g4"];
  const ordered: GroupStrengthSummary[] = ids
    .map((groupId) => ({
      groupId,
      score: Math.max(0, Math.min(100, Math.round(groupScores[groupId] ?? 0))),
      level: classifyPhoneticScore(groupScores[groupId] ?? 0),
    }))
    .sort((a, b) => b.score - a.score);

  const strongest = ordered[0];
  const weakest = ordered[ordered.length - 1];

  return {
    strongest,
    weakest,
    ordered,
    recommendedFocusLabel: GROUP_LABELS[weakest.groupId],
  };
}

export function computeContourDeviation(nativeF0: number[], studentF0: number[]): number {
  const len = Math.min(nativeF0.length, studentF0.length);
  if (len === 0) return 0;
  let sumAbs = 0;
  for (let i = 0; i < len; i++) {
    sumAbs += Math.abs(nativeF0[i] - studentF0[i]);
  }
  return Number((sumAbs / len).toFixed(2));
}

export function computeLevelAndProgress(xp: number): {
  level: number;
  xpInLevel: number;
  xpPerLevel: number;
  percent: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  const xpPerLevel = 120;
  const level = Math.floor(safeXp / xpPerLevel) + 1;
  const xpInLevel = safeXp % xpPerLevel;
  const percent = Math.round((xpInLevel / xpPerLevel) * 100);
  return { level, xpInLevel, xpPerLevel, percent };
}

export function computeClassAverageByGroup(
  students: StudentRecord[]
): Record<ErrorGroupId, number> {
  const totals: Record<ErrorGroupId, number> = { g1: 0, g2: 0, g3: 0, g4: 0 };
  if (students.length === 0) return totals;
  for (const s of students) {
    totals.g1 += s.groupScores.g1;
    totals.g2 += s.groupScores.g2;
    totals.g3 += s.groupScores.g3;
    totals.g4 += s.groupScores.g4;
  }
  return {
    g1: Math.round(totals.g1 / students.length),
    g2: Math.round(totals.g2 / students.length),
    g3: Math.round(totals.g3 / students.length),
    g4: Math.round(totals.g4 / students.length),
  };
}

export function validateAssignmentInput(input: {
  title: string;
  targetHanzi: string;
  targetPinyin: string;
  dueDate: string;
}): string | null {
  if (input.title.trim().length < 3) {
    return "Tên bài tập cần ít nhất 3 ký tự.";
  }
  if (input.targetHanzi.trim().length < 1) {
    return "Vui lòng nhập câu hoặc từ chữ Hán mẫu.";
  }
  if (input.targetPinyin.trim().length < 1) {
    return "Vui lòng nhập phiên âm Pinyin tương ứng.";
  }
  if (input.dueDate.trim().length < 2) {
    return "Vui lòng chọn hoặc nhập hạn nộp bài.";
  }
  return null;
}
