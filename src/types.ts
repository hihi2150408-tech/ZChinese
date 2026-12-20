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

export interface SyllableDiagnostic {
  char: string;
  pinyin: string;
  status: "good" | "warn" | "error";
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
}

export interface StudentLatestSentence {
  zh: string;
  py: string;
  hv: string;
  vi: string;
  duration: number;
  segments: TranscriptSegment[];
  nativeF0: number[];
  studentF0: number[];
  aiSummary: string;
  errorGroup: ErrorGroupId;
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
