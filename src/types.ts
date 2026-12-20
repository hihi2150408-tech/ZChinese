import type { AcousticTelemetry } from "./utils/acousticEngine";

export type RoleMode = "student" | "lecturer";

export type ErrorGroupId = "g1" | "g2" | "g3" | "g4";

export type StudentTab = "home" | "practice" | "flashcard" | "pairs";
export type LecturerTab = "eval" | "overview" | "assignments" | "messages";

export type CardFinish = "lacquer" | "jade" | "sandalwood";

export interface ErrorGroupInfo {
  id: ErrorGroupId;
  code: string;
  shortName: string;
  fullName: string;
  rule: string;
  desc: string;
  mechanism: string;
  accentHex: string;
  badgeClass: string;
}

export type AiEngineMode = "gemini-hybrid" | "custom-api";

export interface AiEngineConfig {
  mode: AiEngineMode;
  customEndpointUrl: string;
  customApiKey: string;
}

export type SyllableErrorType =
  | "flat_tongue"
  | "low_aspiration"
  | "unrounded_u"
  | "nasal_coda"
  | "tone_contour"
  | "tone_sandhi"
  | "none";

export interface HybridSyllableScore {
  hanzi: string;
  expected_pinyin: string;
  heard_pinyin: string;
  initial_score: number;
  final_score: number;
  tone_score: number;
  status: "green" | "amber" | "red";
  error_type: SyllableErrorType;
  short_note: string;
}

export interface ArticulatoryDiagnosisVi {
  strength: string;
  root_cause: string;
  step_by_step_fix: string[];
}

/**
 * Exact Module 4 Hybrid CAPT JSON Output Schema
 */
export interface HybridPronunciationJson {
  is_valid_speech: boolean;
  heard_hanzi: string;
  heard_pinyin: string;
  expected_pinyin_after_sandhi: string;
  sub_scores: {
    initial: number;
    final: number;
    tone: number;
    fluency: number;
  };
  overall_score: number;
  syllables: HybridSyllableScore[];
  primary_error_group: ErrorGroupId | "none";
  articulatory_diagnosis_vi: ArticulatoryDiagnosisVi;
}

export interface SyllableDiagnostic {
  char: string;
  pinyin: string;
  heardPinyin?: string;
  initialScore?: number;
  finalScore?: number;
  toneScore?: number;
  status: "good" | "warn" | "error";
  errorType?: SyllableErrorType;
  issue: string;
}

export interface TranscriptSegment {
  t: string;
  c: "tok-ok" | "tok-warn" | "tok-err" | "tok-neu";
}

export interface AiPronunciationReport {
  overallScore: number;
  toneScore: number;
  fluencyScore: number;
  accuracyScore: number;
  gopInitial: number;
  gopFinal: number;
  votMs: number;
  summaryVerdict: string;
  detailedFeedback: string;
  articulationTip: string;
  strengths: string[];
  weaknesses: string[];
  practiceDrills: string[];
  studentF0: number[];
  syllables: SyllableDiagnostic[];
  analyzedAt?: string;
  engineLabel?: string;
  hybrid?: HybridPronunciationJson;
  telemetry?: AcousticTelemetry;
}

export interface StudentLatestSentence {
  zh: string;
  py: string;
  expectedPinyinAfterSandhi?: string;
  heardHanzi?: string;
  heardPinyin?: string;
  hv: string;
  vi: string;
  duration: number;
  segments: TranscriptSegment[];
  nativeF0: number[];
  studentF0: number[];
  aiSummary: string;
  errorGroup: ErrorGroupId;
  recordedAudioUrl?: string;
  telemetry?: AcousticTelemetry;
  hybrid?: HybridPronunciationJson;
}

export interface StudentRecord {
  id: string;
  name: string;
  mssv: string;
  classCode: string;
  initials: string;
  avatarColor: string;
  overall: number;
  initialScore: number;
  finalScore: number;
  toneScore: number;
  fluencyScore: number;
  groupScores: Record<ErrorGroupId, number>;
  xp: number;
  streak: number;
  masteredCardIds: string[];
  status: string;
  statusColor: string;
  latestSentence: StudentLatestSentence;
  aiReport?: AiPronunciationReport;
}

export interface CourseItem {
  id: string;
  code: string;
  name: string;
  lecturer: string;
  department: string;
  avatarInitials: string;
  tag: string;
  accent: string;
  totalLessons: number;
  completedLessons: number;
  focusGroups: ErrorGroupId[];
}

export interface AssignmentItem {
  id: string;
  title: string;
  courseId: string;
  groupId: ErrorGroupId;
  target: string; // 'ALL' or student.id
  deadline: string;
  sentence: string;
  completedBy: string[];
}

export interface FlashcardItem {
  id: string;
  courseId: string;
  hanzi: string;
  pinyin: string;
  hanViet: string;
  meaning: string;
  exampleZh: string;
  examplePinyin: string;
  exampleVi: string;
  errorGroup: ErrorGroupId;
  toneCode: string;
  strokes: number;
  vietTrap: string;
  nativeF0: number[];
}

export interface PhoneticDrillItem {
  id: string;
  group: ErrorGroupId;
  courseId: string;
  hanzi: string;
  pinyin: string;
  hanViet: string;
  pairHanzi: string;
  pairPinyin: string;
  meaning: string;
  toneCode: string;
  vietTrap: string;
  tipGood: string;
  tipMid: string;
  tipLow: string;
  nativeF0: number[];
}

export interface ShadowingItem {
  id: string;
  level: string;
  group: ErrorGroupId;
  zh: string;
  py: string;
  vi: string;
  focus: string;
}

export interface TeacherMessage {
  id: string;
  from: string;
  toStudentId: string;
  time: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  sender: "user" | "ai";
  text: string;
  zhSample?: string;
  timestamp: string;
}
