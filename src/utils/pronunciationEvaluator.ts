import type {
  AiEngineConfig,
  AiPronunciationReport,
  ErrorGroupId,
  HybridPronunciationJson,
  HybridSyllableScore,
  PhoneticDrillItem,
  SyllableErrorType,
  TranscriptSegment,
} from "../types";
import type { AcousticTelemetry } from "./acousticEngine";
import { computeDdtwScore } from "./acousticEngine";
import { preprocessMandarinSandhi, type ToneSandhiReport } from "./toneSandhi";

const ENGINE_CONFIG_KEY = "zchinese_ai_engine_config_v1";

export const DEFAULT_AI_ENGINE_CONFIG: AiEngineConfig = {
  mode: "gemini-hybrid",
  customEndpointUrl: "",
  customApiKey: "",
};

export function loadAiEngineConfig(): AiEngineConfig {
  if (typeof localStorage === "undefined") return { ...DEFAULT_AI_ENGINE_CONFIG };
  try {
    const raw = localStorage.getItem(ENGINE_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AI_ENGINE_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiEngineConfig>;
    return {
      mode: parsed.mode === "custom-api" ? "custom-api" : "gemini-hybrid",
      customEndpointUrl:
        typeof parsed.customEndpointUrl === "string" ? parsed.customEndpointUrl : "",
      customApiKey: typeof parsed.customApiKey === "string" ? parsed.customApiKey : "",
    };
  } catch {
    return { ...DEFAULT_AI_ENGINE_CONFIG };
  }
}

export function saveAiEngineConfig(config: AiEngineConfig): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(ENGINE_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore quota errors
  }
}

function clampScore(v: unknown, fallback = 0): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Module 4 strict formula verification:
 * overall_score = Math.round(0.30 * initial + 0.25 * final + 0.30 * tone + 0.15 * fluency)
 * If is_valid_speech is false, caps overall_score <= 25.
 */
export function computeHybridOverallScore(
  subScores: {
    initial: number;
    final: number;
    tone: number;
    fluency: number;
  },
  isValidSpeech = true
): number {
  const initial = clampScore(subScores.initial, 0);
  const finalScore = clampScore(subScores.final, 0);
  const tone = clampScore(subScores.tone, 0);
  const fluency = clampScore(subScores.fluency, 0);
  const weighted = Math.round(
    0.3 * initial + 0.25 * finalScore + 0.3 * tone + 0.15 * fluency
  );
  if (!isValidSpeech) {
    return Math.min(25, weighted);
  }
  return weighted;
}

const VALID_ERROR_TYPES = new Set<SyllableErrorType>([
  "flat_tongue",
  "low_aspiration",
  "unrounded_u",
  "nasal_coda",
  "tone_contour",
  "tone_sandhi",
  "none",
]);

/**
 * Strictly normalize and verify any JSON returned from Gemini 2.5 Flash or Custom Backend API
 * against the Module 4 schema and weighted formula.
 */
export function normalizeAndVerifyHybridJson(
  raw: Record<string, unknown>,
  fallbackSandhiPinyin: string,
  fallbackGroup: ErrorGroupId
): HybridPronunciationJson {
  const isValidSpeech =
    typeof raw.is_valid_speech === "boolean" ? raw.is_valid_speech : true;

  const rawSubs = (raw.sub_scores ?? {}) as Record<string, unknown>;
  const sub_scores = {
    initial: clampScore(rawSubs.initial ?? raw.gopInitial, isValidSpeech ? 60 : 15),
    final: clampScore(rawSubs.final ?? raw.gopFinal, isValidSpeech ? 60 : 15),
    tone: clampScore(rawSubs.tone ?? raw.toneScore, isValidSpeech ? 60 : 15),
    fluency: clampScore(rawSubs.fluency ?? raw.fluencyScore, isValidSpeech ? 60 : 15),
  };

  const overall_score = computeHybridOverallScore(sub_scores, isValidSpeech);

  const rawSyllables = Array.isArray(raw.syllables) ? raw.syllables : [];
  const syllables: HybridSyllableScore[] = rawSyllables.map((item) => {
    const s = (item ?? {}) as Record<string, unknown>;
    const initial_score = clampScore(s.initial_score, sub_scores.initial);
    const final_score = clampScore(s.final_score, sub_scores.final);
    const tone_score = clampScore(s.tone_score, sub_scores.tone);
    const minScore = Math.min(initial_score, final_score, tone_score);
    const computedStatus: "green" | "amber" | "red" =
      minScore >= 80 ? "green" : minScore >= 60 ? "amber" : "red";

    const rawStatus = String(s.status ?? "").toLowerCase();
    const status: "green" | "amber" | "red" =
      rawStatus === "green" || rawStatus === "amber" || rawStatus === "red"
        ? rawStatus
        : computedStatus;

    const rawErr = String(s.error_type ?? "none") as SyllableErrorType;
    const error_type: SyllableErrorType = VALID_ERROR_TYPES.has(rawErr)
      ? rawErr
      : "none";

    return {
      hanzi: String(s.hanzi ?? s.char ?? ""),
      expected_pinyin: String(s.expected_pinyin ?? s.pinyin ?? ""),
      heard_pinyin: String(s.heard_pinyin ?? s.expected_pinyin ?? s.pinyin ?? ""),
      initial_score,
      final_score,
      tone_score,
      status,
      error_type,
      short_note: String(s.short_note ?? s.issue ?? ""),
    };
  });

  const rawGroup = String(raw.primary_error_group ?? "");
  const primary_error_group: ErrorGroupId | "none" =
    rawGroup === "g1" ||
    rawGroup === "g2" ||
    rawGroup === "g3" ||
    rawGroup === "g4" ||
    rawGroup === "none"
      ? rawGroup
      : overall_score >= 85
        ? "none"
        : fallbackGroup;

  const rawDiag = (raw.articulatory_diagnosis_vi ?? {}) as Record<string, unknown>;
  const rawSteps = Array.isArray(rawDiag.step_by_step_fix)
    ? rawDiag.step_by_step_fix.map((x) => String(x)).filter(Boolean)
    : [];

  return {
    is_valid_speech: isValidSpeech,
    heard_hanzi: String(raw.heard_hanzi ?? ""),
    heard_pinyin: String(raw.heard_pinyin ?? ""),
    expected_pinyin_after_sandhi: String(
      raw.expected_pinyin_after_sandhi || fallbackSandhiPinyin
    ),
    sub_scores,
    overall_score,
    syllables,
    primary_error_group,
    articulatory_diagnosis_vi: {
      strength:
        String(rawDiag.strength ?? "").trim() ||
        (isValidSpeech
          ? "Đã hoàn thành bản thu âm rõ ràng qua cổng kiểm soát âm học."
          : "Không nhận diện được câu tiếng Trung mục tiêu trong bản thu."),
      root_cause:
        String(rawDiag.root_cause ?? "").trim() ||
        (isValidSpeech
          ? "Cần đối chiếu sát khẩu hình lưỡi, độ bật hơi VOT và đường cong F0 5 bậc."
          : "Giọng đọc không khớp câu mục tiêu hoặc chứa tạp âm/tiếng Việt."),
      step_by_step_fix:
        rawSteps.length > 0
          ? rawSteps.slice(0, 3)
          : [
              "Bước 1: Đặt đúng vị trí đầu lưỡi/mặt lưỡi theo thanh mẫu mục tiêu.",
              "Bước 2: Kiểm soát khẩu hình môi và lực đẩy luồng hơi bật (VOT).",
              "Bước 3: Đọc bám sát cao độ thanh điệu theo thang 5 bậc Triệu Nguyên Nhiệm.",
            ],
    },
  };
}

export function mapSyllablesToSegments(
  syllables: HybridSyllableScore[],
  fallbackHanzi: string,
  overallScore: number
): TranscriptSegment[] {
  if (syllables.length > 0) {
    return syllables.map((s) => ({
      t: s.hanzi || s.expected_pinyin,
      c:
        s.status === "green"
          ? "tok-ok"
          : s.status === "amber"
            ? "tok-warn"
            : "tok-err",
    }));
  }
  return Array.from(fallbackHanzi).map((ch) => ({
    t: ch,
    c: overallScore >= 80 ? "tok-ok" : overallScore >= 60 ? "tok-warn" : "tok-err",
  }));
}

export function hybridJsonToAiReport(
  hybrid: HybridPronunciationJson,
  studentF0: number[],
  telemetry?: AcousticTelemetry,
  engineLabel = "Gemini 2.5 Flash Audio + Client DSP"
): AiPronunciationReport {
  const diag = hybrid.articulatory_diagnosis_vi;
  return {
    overallScore: hybrid.overall_score,
    toneScore: hybrid.sub_scores.tone,
    fluencyScore: hybrid.sub_scores.fluency,
    accuracyScore: Math.round(
      (hybrid.sub_scores.initial + hybrid.sub_scores.final) / 2
    ),
    gopInitial: hybrid.sub_scores.initial,
    gopFinal: hybrid.sub_scores.final,
    votMs: telemetry?.vot_ms ?? 42,
    summaryVerdict: hybrid.is_valid_speech
      ? `${diag.strength} ${diag.root_cause}`
      : `Không hợp lệ (${hybrid.overall_score}/100): AI nghe được "${hybrid.heard_hanzi || hybrid.heard_pinyin || "không rõ lời"}". ${diag.root_cause}`,
    detailedFeedback: diag.root_cause,
    articulationTip: diag.step_by_step_fix.join(" • "),
    strengths: [diag.strength],
    weaknesses: [diag.root_cause],
    practiceDrills: diag.step_by_step_fix,
    studentF0,
    syllables: hybrid.syllables.map((s) => ({
      char: s.hanzi,
      pinyin: s.expected_pinyin,
      heardPinyin: s.heard_pinyin,
      initialScore: s.initial_score,
      finalScore: s.final_score,
      toneScore: s.tone_score,
      status: s.status === "green" ? "good" : s.status === "amber" ? "warn" : "error",
      errorType: s.error_type,
      issue: s.short_note,
    })),
    analyzedAt: new Date().toLocaleTimeString("vi-VN"),
    engineLabel,
    hybrid,
    telemetry,
  };
}

export interface EvaluateHybridInput {
  hanzi: string;
  originalPinyin: string;
  meaning: string;
  errorGroup: ErrorGroupId;
  studentName: string;
  nativeF0: number[];
  wavBlob?: Blob | null;
  wavBase64?: string | null;
  telemetry?: AcousticTelemetry | null;
  config: AiEngineConfig;
}

export interface EvaluateHybridOutput {
  hybrid: HybridPronunciationJson;
  sandhi: ToneSandhiReport;
  report: AiPronunciationReport;
  studentF0: number[];
  engineLabel: string;
}

/**
 * Dual-Engine CAPT PronunciationEvaluator:
 * - Mode 1 (Default): Gemini 2.5 Flash Native Audio + Client DSP Telemetry (/api/ai/pronunciation-analysis)
 * - Mode 2 (Optional Production/NCKH): Custom Backend API (FastAPI Wav2Vec2/Parselmouth or Azure Speech) via multipart/form-data
 */
export async function evaluatePronunciationHybrid(
  input: EvaluateHybridInput
): Promise<EvaluateHybridOutput> {
  const sandhi = preprocessMandarinSandhi(input.hanzi, input.originalPinyin);

  // Mode 2: Custom Backend API via multipart/form-data
  if (input.config.mode === "custom-api") {
    const endpoint = input.config.customEndpointUrl.trim();
    if (!endpoint) {
      throw new Error(
        "Chưa nhập Endpoint URL trong Cấu hình AI Engine (Custom Backend API)."
      );
    }
    if (!input.wavBlob) {
      throw new Error(
        "Chế độ Custom Backend API yêu cầu bản thu âm Micro thật (WAV 16 kHz Mono)."
      );
    }

    const formData = new FormData();
    formData.append("audio", input.wavBlob, "recording_16k_mono.wav");
    formData.append("target_hanzi", input.hanzi);
    formData.append("target_pinyin", sandhi.originalPinyin);
    formData.append(
      "expected_pinyin_after_sandhi",
      sandhi.expectedPinyinAfterSandhi
    );
    formData.append("error_group", input.errorGroup);
    if (input.telemetry) {
      formData.append("telemetry_json", JSON.stringify(input.telemetry));
    }

    const headers: Record<string, string> = {};
    const apiKey = input.config.customApiKey.trim();
    if (apiKey) {
      if (endpoint.toLowerCase().includes("speech.microsoft.com")) {
        headers["Ocp-Apim-Subscription-Key"] = apiKey;
      } else {
        headers["Authorization"] = `Bearer ${apiKey}`;
      }
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: formData,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `Custom Backend API trả lỗi HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ""}`
      );
    }

    const rawJson = (await res.json()) as Record<string, unknown>;
    const hybrid = normalizeAndVerifyHybridJson(
      rawJson,
      sandhi.expectedPinyinAfterSandhi,
      input.errorGroup
    );
    const studentF0 =
      input.telemetry?.student_f0_chao_5level?.length
        ? input.telemetry.student_f0_chao_5level
        : input.nativeF0;
    const engineLabel = "Custom Backend API + Client DSP";

    return {
      hybrid,
      sandhi,
      report: hybridJsonToAiReport(
        hybrid,
        studentF0,
        input.telemetry ?? undefined,
        engineLabel
      ),
      studentF0,
      engineLabel,
    };
  }

  // Mode 1 (Default): Gemini 2.5 Flash Native Audio + Acoustic Telemetry
  const res = await fetch("/api/ai/pronunciation-analysis", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      hanzi: input.hanzi,
      originalPinyin: sandhi.originalPinyin,
      expectedPinyinAfterSandhi: sandhi.expectedPinyinAfterSandhi,
      sandhiRules: sandhi.appliedRulesVi,
      meaning: input.meaning,
      errorGroup: input.errorGroup,
      studentName: input.studentName,
      audioBase64: input.wavBase64 || undefined,
      audioMimeType: input.wavBase64 ? "audio/wav" : undefined,
      telemetry: input.telemetry || undefined,
      nativeF0: input.nativeF0,
    }),
  });

  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof data.error === "string"
        ? data.error
        : "Không thể kết nối dịch vụ chấm phát âm Gemini 2.5 Flash."
    );
  }

  const hybrid = normalizeAndVerifyHybridJson(
    data,
    sandhi.expectedPinyinAfterSandhi,
    input.errorGroup
  );
  const studentF0 =
    input.telemetry?.student_f0_chao_5level &&
    input.telemetry.student_f0_chao_5level.length >= 4
      ? input.telemetry.student_f0_chao_5level
      : Array.isArray(data.student_f0_chao_5level) &&
          (data.student_f0_chao_5level as number[]).length >= 4
        ? (data.student_f0_chao_5level as number[])
        : input.nativeF0;

  const engineLabel = input.wavBase64
    ? "Gemini 2.5 Flash Audio + Client DSP"
    : "Gemini 2.5 Flash CAPT";

  return {
    hybrid,
    sandhi,
    report: hybridJsonToAiReport(
      hybrid,
      studentF0,
      input.telemetry ?? undefined,
      engineLabel
    ),
    studentF0,
    engineLabel,
  };
}

/**
 * Deterministic NCKH Presentation Demo Evaluator (zero Math.random()).
 * Preserves the 3 quick demo buttons ("Đọc chuẩn / Lỗi nhẹ / Lỗi nặng") for classroom demos without a mic.
 */
export function buildDeterministicDemoEvaluation(
  drill: PhoneticDrillItem,
  tier: "good" | "mid" | "low"
): EvaluateHybridOutput {
  const sandhi = preprocessMandarinSandhi(drill.hanzi, drill.pinyin);

  const errorTypeByGroup: Record<ErrorGroupId, SyllableErrorType> = {
    g1: "flat_tongue",
    g2: "low_aspiration",
    g3: "unrounded_u",
    g4: sandhi.hasSandhi ? "tone_sandhi" : "tone_contour",
  };

  const preset =
    tier === "good"
      ? {
          initial: 92,
          final: 94,
          tone: 90,
          fluency: 93,
          drift: [-0.08, 0.06, -0.05, 0.07, -0.06, 0.04],
          snr_db: 26.4,
          vot_ms: drill.group === "g2" ? 68 : 42,
          centroid: drill.group === "g1" ? 3420 : 3850,
          flags: [] as AcousticTelemetry["acoustic_flags"],
        }
      : tier === "mid"
        ? {
            initial: 70,
            final: 76,
            tone: 68,
            fluency: 78,
            drift: [0.35, -0.45, 0.4, -0.35, 0.5, -0.3],
            snr_db: 21.8,
            vot_ms: drill.group === "g2" ? 31 : 38,
            centroid: drill.group === "g1" ? 5480 : 4120,
            flags:
              drill.group === "g2"
                ? (["aspiration_deficit"] as AcousticTelemetry["acoustic_flags"])
                : drill.group === "g1"
                  ? (["flat_tongue_error"] as AcousticTelemetry["acoustic_flags"])
                  : ([] as AcousticTelemetry["acoustic_flags"]),
          }
        : {
            initial: 48,
            final: 56,
            tone: 46,
            fluency: 60,
            drift: [-0.95, 1.05, -0.85, 0.9, -1.1, 0.85],
            snr_db: 18.2,
            vot_ms: drill.group === "g2" ? 19 : 26,
            centroid: drill.group === "g1" ? 6420 : 4580,
            flags:
              drill.group === "g2"
                ? (["aspiration_deficit"] as AcousticTelemetry["acoustic_flags"])
                : drill.group === "g1"
                  ? (["flat_tongue_error"] as AcousticTelemetry["acoustic_flags"])
                  : ([] as AcousticTelemetry["acoustic_flags"]),
          };

  const studentF0 = drill.nativeF0.map((v, idx) =>
    Number(
      Math.max(1.05, Math.min(4.95, v + preset.drift[idx % preset.drift.length])).toFixed(
        2
      )
    )
  );
  const ddtwScore = computeDdtwScore(studentF0, drill.nativeF0);

  const telemetry: AcousticTelemetry = {
    sampleRate: 16000,
    snr_db: preset.snr_db,
    duration_sec: Number((sandhi.syllables.length * 0.42).toFixed(2)),
    clipping_pct: 0,
    vot_ms: preset.vot_ms,
    spectral_centroid_hz: preset.centroid,
    speaking_rate_sps: 2.38,
    pause_ratio: tier === "good" ? 0.08 : tier === "mid" ? 0.16 : 0.24,
    student_f0_chao_5level: studentF0,
    native_f0_chao_5level: drill.nativeF0,
    ddtw_tone_score: ddtwScore,
    acoustic_flags: preset.flags,
    voiced_frame_ratio: 0.78,
    f0_min_hz: 132.4,
    f0_max_hz: 268.5,
  };

  const syllables: HybridSyllableScore[] = sandhi.syllables.map((s, idx) => {
    const isTargetFocus = idx === 0 || (drill.group === "g4" && idx === 1);
    const iScore = isTargetFocus
      ? preset.initial
      : Math.min(96, preset.initial + 8);
    const fScore = isTargetFocus ? preset.final : Math.min(97, preset.final + 6);
    const tScore = isTargetFocus ? preset.tone : Math.min(95, preset.tone + 8);
    const status: "green" | "amber" | "red" =
      tier === "good" ? "green" : isTargetFocus ? (tier === "mid" ? "amber" : "red") : "green";

    const heardPinyin =
      tier === "good"
        ? s.expectedPinyin
        : isTargetFocus && drill.group === "g1"
          ? s.expectedPinyin.replace(/^zh/, "z").replace(/^ch/, "c").replace(/^sh/, "s")
          : isTargetFocus && drill.group === "g2"
            ? s.expectedPinyin
                .replace(/^p/, "b")
                .replace(/^t/, "d")
                .replace(/^k/, "g")
                .replace(/^q/, "j")
            : isTargetFocus && drill.group === "g3"
              ? s.expectedPinyin.replace(/ü|ǖ|ǘ|ǚ|ǜ/, "u").replace(/ng$/, "n")
              : s.originalPinyin;

    return {
      hanzi: s.hanzi || drill.hanzi[idx] || "",
      expected_pinyin: s.expectedPinyin,
      heard_pinyin: heardPinyin,
      initial_score: iScore,
      final_score: fScore,
      tone_score: tScore,
      status,
      error_type:
        tier === "good" || !isTargetFocus ? "none" : errorTypeByGroup[drill.group],
      short_note:
        tier === "good"
          ? "Phát âm chuẩn xác, bám sát đường cong bản ngữ."
          : isTargetFocus
            ? tier === "mid"
              ? drill.tipMid
              : drill.tipLow
            : "Âm tiết này đạt mức ổn định.",
    };
  });

  const overall_score = computeHybridOverallScore(
    {
      initial: preset.initial,
      final: preset.final,
      tone: preset.tone,
      fluency: preset.fluency,
    },
    true
  );

  const hybrid: HybridPronunciationJson = {
    is_valid_speech: true,
    heard_hanzi: tier === "low" ? drill.pairHanzi : drill.hanzi,
    heard_pinyin: syllables.map((s) => s.heard_pinyin).join(" "),
    expected_pinyin_after_sandhi: sandhi.expectedPinyinAfterSandhi,
    sub_scores: {
      initial: preset.initial,
      final: preset.final,
      tone: preset.tone,
      fluency: preset.fluency,
    },
    overall_score,
    syllables,
    primary_error_group: tier === "good" ? "none" : drill.group,
    articulatory_diagnosis_vi: {
      strength:
        tier === "good"
          ? drill.tipGood
          : `Nhịp độ nói ổn định (${telemetry.speaking_rate_sps} âm tiết/giây) và tín hiệu sạch (${telemetry.snr_db} dB).`,
      root_cause:
        tier === "good"
          ? "Không ghi nhận giao thoa tiêu cực đáng kể giữa tiếng Việt và tiếng Trung."
          : drill.vietTrap,
      step_by_step_fix:
        drill.group === "g1"
          ? [
              "Bước 1: Cuộn cong đầu lưỡi ngược lên sát phần sau lợi trên (ngạc cứng) trước khi phát âm.",
              "Bước 2: Giữ khe hẹp giữa đầu lưỡi và ngạc cứng để tần số phổ ma sát hạ về vùng 2500–4500 Hz.",
              `Bước 3: Giữ đúng hình dạng thanh điệu (${drill.toneCode}) theo thang 5 bậc Triệu Nguyên Nhiệm.`,
            ]
          : drill.group === "g2"
            ? [
                "Bước 1: Khép chặt vị trí cấu âm đầu lưỡi/môi trước khi mở đột ngột.",
                "Bước 2: Đẩy mạnh luồng hơi bật (VOT ≥ 50 ms) — kiểm chứng bằng tờ giấy mỏng rung rõ trước miệng.",
                `Bước 3: Sau luồng hơi bật, nối mượt vào nguyên âm và giữ chuẩn thanh điệu (${drill.toneCode}).`,
              ]
            : drill.group === "g3"
              ? [
                  "Bước 1: Đặt lưỡi ở vị trí phát âm chữ 'i' nhưng giữ gốc lưỡi đúng chỗ cho vần mũi -n/-ng.",
                  "Bước 2: Chu tròn môi thật nhỏ như khi huýt sáo và giữ cố định suốt âm tiết ü.",
                  `Bước 3: Duy trì cao độ thanh điệu ổn định (${drill.toneCode}) mà không làm trượt khẩu hình môi.`,
                ]
              : [
                  "Bước 1: Áp dụng đúng quy tắc biến điệu trước khi cất giọng (3+3 → 2+3, nửa thanh 3 giữ đáy 21).",
                  "Bước 2: Mở khoang họng thoải mái, tránh khựng thanh hầu kiểu dấu nặng tiếng Việt ở thanh 4.",
                  `Bước 3: Bám sát đường cong F0 mục tiêu (${drill.toneCode}) trên thang 5 bậc từ 1 đến 5.`,
                ],
    },
  };

  const engineLabel = "Mô phỏng chuẩn NCKH (Demo)";

  return {
    hybrid,
    sandhi,
    report: hybridJsonToAiReport(hybrid, studentF0, telemetry, engineLabel),
    studentF0,
    engineLabel,
  };
}
