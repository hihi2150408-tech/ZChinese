import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Stethoscope,
  Waves,
} from "lucide-react";
import type { HybridPronunciationJson, SyllableErrorType } from "../types";
import type { AcousticTelemetry } from "../utils/acousticEngine";

interface HybridReportViewProps {
  hybrid: HybridPronunciationJson;
  telemetry?: AcousticTelemetry;
  compact?: boolean;
}

const ERROR_TYPE_LABELS: Record<SyllableErrorType, string> = {
  flat_tongue: "Phẳng lưỡi (zh→z)",
  low_aspiration: "Thiếu bật hơi (VOT)",
  unrounded_u: "Bẹt môi ü",
  nasal_coda: "Nhầm vần mũi -n/-ng",
  tone_contour: "Lệch cao độ F0",
  tone_sandhi: "Lỗi biến điệu",
  none: "Chuẩn xác",
};

export const HybridReportView: React.FC<HybridReportViewProps> = ({
  hybrid,
  telemetry,
  compact = false,
}) => {
  const diag = hybrid.articulatory_diagnosis_vi;

  return (
    <div className="space-y-3">
      {/* Invalid speech strict alert */}
      {!hybrid.is_valid_speech && (
        <div className="p-3 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-extrabold">
              Cảnh báo: Không khớp câu tiếng Trung mục tiêu (Điểm tối đa ≤ 25)
            </div>
            <div className="mt-0.5 text-[#7F1D1D]">
              AI nghe được thực tế:{" "}
              <strong>
                {hybrid.heard_hanzi || "—"} ({hybrid.heard_pinyin || "không rõ"})
              </strong>
            </div>
          </div>
        </div>
      )}

      {/* Heard vs Expected after Tone Sandhi */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs zalo-stack">
        <div className="p-2.5 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2]">
          <div className="text-[10px] font-bold text-inkMuted uppercase tracking-wider">
            Chuẩn sau biến điệu (Target)
          </div>
          <div className="font-bold text-[#1E7A48] mt-0.5">
            {hybrid.expected_pinyin_after_sandhi || "—"}
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2]">
          <div className="text-[10px] font-bold text-inkMuted uppercase tracking-wider">
            AI thực tế nghe được (Heard)
          </div>
          <div className="font-bold text-[#8C3B3E] mt-0.5">
            <span className="font-hanzi mr-1">{hybrid.heard_hanzi || "—"}</span>
            <span>({hybrid.heard_pinyin || "—"})</span>
          </div>
        </div>
      </div>

      {/* Measured Physical DSP Telemetry Strip */}
      {telemetry && (
        <div className="p-3 rounded-2xl bg-[#FFFBF4] border border-[#E5D4B7]">
          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
            <span className="text-[11px] font-extrabold text-[#8C3B3E] flex items-center gap-1.5">
              <Waves className="w-3.5 h-3.5" />
              <span>Thông số vật lý Client-side DSP (16 kHz PCM)</span>
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {telemetry.acoustic_flags.includes("aspiration_deficit") && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]">
                  ⚑ Thiếu bật hơi (VOT &lt; 35ms)
                </span>
              )}
              {telemetry.acoustic_flags.includes("flat_tongue_error") && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]">
                  ⚑ Phẳng lưỡi (&gt; 5200 Hz)
                </span>
              )}
              {telemetry.acoustic_flags.length === 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EAF6EE] text-[#1E7A48]">
                  ✓ Đạt chuẩn vật lý
                </span>
              )}
            </div>
          </div>

          <div
            className={`grid ${
              compact ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-5"
            } gap-1.5 text-center zalo-grid-2`}
          >
            <div className="bg-white rounded-xl py-1.5 px-2 border border-[#EFE6D8]">
              <div className="text-xs font-extrabold text-ink font-mono-num">
                {telemetry.snr_db} dB
              </div>
              <div className="text-[9px] font-semibold text-inkMuted">SNR</div>
            </div>
            <div className="bg-white rounded-xl py-1.5 px-2 border border-[#EFE6D8]">
              <div className="text-xs font-extrabold text-ink font-mono-num">
                {telemetry.vot_ms} ms
              </div>
              <div className="text-[9px] font-semibold text-inkMuted">VOT bật hơi</div>
            </div>
            <div className="bg-white rounded-xl py-1.5 px-2 border border-[#EFE6D8]">
              <div className="text-xs font-extrabold text-ink font-mono-num">
                {telemetry.spectral_centroid_hz} Hz
              </div>
              <div className="text-[9px] font-semibold text-inkMuted">Centroid</div>
            </div>
            <div className="bg-white rounded-xl py-1.5 px-2 border border-[#EFE6D8]">
              <div className="text-xs font-extrabold text-[#C95B0C] font-mono-num">
                {telemetry.ddtw_tone_score}đ
              </div>
              <div className="text-[9px] font-semibold text-inkMuted">DDTW F0</div>
            </div>
            <div className="bg-white rounded-xl py-1.5 px-2 border border-[#EFE6D8]">
              <div className="text-xs font-extrabold text-ink font-mono-num">
                {telemetry.speaking_rate_sps} ât/s
              </div>
              <div className="text-[9px] font-semibold text-inkMuted">Tốc độ nói</div>
            </div>
          </div>
        </div>
      )}

      {/* Per-Syllable Phoneme Diagnostic Cards */}
      {hybrid.syllables.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-ink flex items-center gap-1.5">
            <Gauge className="w-3.5 h-3.5 text-[#C95B0C]" />
            <span>Bóc tách từng âm tiết (Thanh mẫu • Vận mẫu • Thanh điệu)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 zalo-stack">
            {hybrid.syllables.map((s, idx) => {
              const style =
                s.status === "green"
                  ? "bg-[#F4FBF6] border-[#B7E4C7]"
                  : s.status === "amber"
                    ? "bg-[#FFF9EE] border-[#F7D794]"
                    : "bg-[#FEF5F5] border-[#FECACA]";
              const badgeStyle =
                s.status === "green"
                  ? "bg-[#EAF6EE] text-[#1E7A48]"
                  : s.status === "amber"
                    ? "bg-[#FFF3DC] text-[#9A530B]"
                    : "bg-[#FEE2E2] text-[#B91C1C]";

              return (
                <div key={`${s.hanzi}_${idx}`} className={`p-2.5 rounded-xl border ${style}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-hanzi text-lg font-bold text-ink">
                        {s.hanzi || "—"}
                      </span>
                      <span className="text-xs font-extrabold text-[#C95B0C]">
                        {s.expected_pinyin}
                      </span>
                      {s.heard_pinyin && s.heard_pinyin !== s.expected_pinyin && (
                        <span className="text-[11px] font-semibold text-[#B91C1C]">
                          → {s.heard_pinyin}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${badgeStyle}`}
                    >
                      {ERROR_TYPE_LABELS[s.error_type] || s.error_type}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-[10px] font-mono-num text-inkMuted">
                    <span>TM: <strong className="text-ink">{s.initial_score}</strong></span>
                    <span>VM: <strong className="text-ink">{s.final_score}</strong></span>
                    <span>TĐ: <strong className="text-ink">{s.tone_score}</strong></span>
                  </div>
                  {s.short_note && (
                    <p className="text-[11px] text-ink mt-1 leading-snug">
                      {s.short_note}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3-Step Vietnamese Articulatory Diagnosis */}
      <div className="p-3.5 rounded-2xl bg-[#FFFDF9] border border-[#E5D4B7] space-y-2">
        <div className="text-xs font-extrabold text-[#8C3B3E] flex items-center gap-1.5">
          <Stethoscope className="w-4 h-4" />
          <span>Chẩn đoán cấu âm Việt–Trung &amp; Lộ trình sửa 3 bước</span>
        </div>

        <div className="text-xs text-[#1E7A48] bg-[#F4FBF6] border border-[#C6E6D0] rounded-xl px-3 py-2 flex items-start gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            <strong>Điểm tốt:</strong> {diag.strength}
          </span>
        </div>

        <div className="text-xs text-ink bg-[#FFF8EC] border border-[#F2D399] rounded-xl px-3 py-2 leading-relaxed">
          <strong className="text-[#9A530B]">Nguyên nhân giao thoa:</strong>{" "}
          {diag.root_cause}
        </div>

        <ol className="space-y-1.5 pl-0 list-none">
          {diag.step_by_step_fix.map((step, i) => (
            <li
              key={i}
              className="text-xs text-ink bg-[#FAF6F0] border border-[#EFE6D8] rounded-xl px-3 py-2 leading-relaxed"
            >
              {step}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
};
