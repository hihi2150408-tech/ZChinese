import React, { useState } from "react";
import { CheckCircle2, Cpu, Server, Sparkles, X } from "lucide-react";
import type { AiEngineConfig, AiEngineMode } from "../types";

interface AiEngineConfigModalProps {
  open: boolean;
  config: AiEngineConfig;
  onClose: () => void;
  onSave: (next: AiEngineConfig) => void;
}

export const AiEngineConfigModal: React.FC<AiEngineConfigModalProps> = ({
  open,
  config,
  onClose,
  onSave,
}) => {
  const [mode, setMode] = useState<AiEngineMode>(config.mode);
  const [endpointUrl, setEndpointUrl] = useState(config.customEndpointUrl);
  const [apiKey, setApiKey] = useState(config.customApiKey);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "custom-api") {
      const trimmed = endpointUrl.trim();
      if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
        setError(
          "Vui lòng nhập Endpoint URL hợp lệ bắt đầu bằng http:// hoặc https://."
        );
        return;
      }
    }
    setError(null);
    onSave({
      mode,
      customEndpointUrl: endpointUrl.trim(),
      customApiKey: apiKey.trim(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-engine-config-title"
    >
      <div className="bg-[#FFFDF9] rounded-3xl border border-[#E5D4B7] shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="crimson-gradient text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-amber-200" />
            <h3 id="ai-engine-config-title" className="font-bold text-base">
              Cấu hình AI Engine (Hybrid CAPT)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
            aria-label="Đóng cấu hình AI Engine"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-inkMuted leading-relaxed">
            Mọi bản thu Micro đều chạy qua <strong>Client-side DSP</strong> (WAV 16 kHz Mono, VAD/SNR Gate, YIN F0 Chao 5 bậc, DDTW, VOT &amp; Spectral Centroid) và bộ <strong>Biến điệu (Tone Sandhi)</strong> trước khi chấm điểm đa phương thức.
          </p>

          <div className="space-y-2.5">
            {/* Option 1: Gemini 2.5 Flash Audio + Client DSP */}
            <button
              type="button"
              onClick={() => {
                setMode("gemini-hybrid");
                setError(null);
              }}
              className={`w-full text-left p-3.5 rounded-2xl border-2 transition cursor-pointer ${
                mode === "gemini-hybrid"
                  ? "border-[#C95B0C] bg-[#FFF8EE]"
                  : "border-[#EAE0D2] bg-white hover:border-[#D9C5A8]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#C95B0C]" />
                  <span className="text-sm font-extrabold text-ink">
                    Gemini 2.5 Flash Audio + Client DSP
                  </span>
                </div>
                {mode === "gemini-hybrid" && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EAF6EE] text-[#1E7A48] flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Mặc định
                  </span>
                )}
              </div>
              <p className="text-[11px] text-inkMuted mt-1 leading-relaxed">
                Gửi trực tiếp WAV 16 kHz Mono kèm telemetry vật lý (VOT, Centroid, F0 5 bậc, DDTW) lên Gemini 2.5 Flash qua máy chủ tích hợp. Chạy ngay không cần cấu hình thêm.
              </p>
            </button>

            {/* Option 2: Custom Backend API */}
            <button
              type="button"
              onClick={() => setMode("custom-api")}
              className={`w-full text-left p-3.5 rounded-2xl border-2 transition cursor-pointer ${
                mode === "custom-api"
                  ? "border-[#8C3B3E] bg-[#FDF6F5]"
                  : "border-[#EAE0D2] bg-white hover:border-[#D9C5A8]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#8C3B3E]" />
                  <span className="text-sm font-extrabold text-ink">
                    Custom Backend API (FastAPI / Azure Speech)
                  </span>
                </div>
                {mode === "custom-api" && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#8C3B3E]/15 text-[#8C3B3E]">
                    Mở rộng NCKH
                  </span>
                )}
              </div>
              <p className="text-[11px] text-inkMuted mt-1 leading-relaxed">
                Gửi <code className="font-mono-num">multipart/form-data</code> (file WAV 16 kHz + target text + telemetry) tới máy chủ FastAPI (Wav2Vec2 / Parselmouth) hoặc Azure Speech Pronunciation Assessment.
              </p>
            </button>
          </div>

          {mode === "custom-api" && (
            <div className="p-3.5 rounded-2xl bg-[#FAF6F0] border border-[#E5D4B7] space-y-3">
              <div>
                <label
                  htmlFor="custom-endpoint-url"
                  className="block text-xs font-bold text-ink mb-1"
                >
                  Endpoint URL (FastAPI / Azure Speech)
                </label>
                <input
                  id="custom-endpoint-url"
                  type="url"
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  placeholder="https://your-capt-api.tdmu.edu.vn/v1/assess"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5D4B7] text-xs font-mono-num text-ink focus:outline-none focus:border-[#8C3B3E]"
                />
              </div>
              <div>
                <label
                  htmlFor="custom-api-key"
                  className="block text-xs font-bold text-ink mb-1"
                >
                  API Key / Bearer Token (tùy chọn cho Backend NCKH)
                </label>
                <input
                  id="custom-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Nhập khóa xác thực máy chủ NCKH hoặc Azure..."
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5D4B7] text-xs text-ink focus:outline-none focus:border-[#8C3B3E]"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EFE6D8]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#E5D4B7] bg-white hover:bg-[#FAF6F0] text-xs font-bold text-inkMuted cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl crimson-gradient text-white text-xs font-bold shadow hover:opacity-95 cursor-pointer"
            >
              Lưu cấu hình Engine
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
