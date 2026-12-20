import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === "production";

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY chưa được cấu hình trên máy chủ.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  // Hybrid Acoustic DSP + Multimodal AI CAPT Analysis (Gemini 2.5 Flash Audio)
  app.post("/api/ai/pronunciation-analysis", async (req, res) => {
    try {
      const {
        hanzi,
        pinyin,
        originalPinyin,
        expectedPinyinAfterSandhi,
        sandhiRules,
        meaning,
        errorGroup,
        studentName,
        spokenTranscript,
        audioBase64,
        audioMimeType,
        telemetry,
        nativeF0,
        currentScores,
      } = req.body ?? {};

      if (!hanzi || typeof hanzi !== "string" || hanzi.trim().length === 0) {
        res.status(400).json({ error: "Thiếu nội dung chữ Hán (hanzi) cần phân tích." });
        return;
      }

      const ai = getGeminiClient();

      const targetOriginalPinyin =
        typeof originalPinyin === "string" && originalPinyin.trim()
          ? originalPinyin.trim()
          : typeof pinyin === "string"
            ? pinyin.trim()
            : "";

      const targetSandhiPinyin =
        typeof expectedPinyinAfterSandhi === "string" &&
        expectedPinyinAfterSandhi.trim()
          ? expectedPinyinAfterSandhi.trim()
          : targetOriginalPinyin;

      const groupGuide: Record<string, string> = {
        g1: "Nhóm 1 (g1): Âm quặt lưỡi & đầu lưỡi trước (zh, ch, sh, r ↔ z, c, s) — chú trọng độ cong đầu lưỡi và Spectral Centroid (zh/ch/sh ~ 2500–4500 Hz vs z/c/s ~ 5500–8000 Hz).",
        g2: "Nhóm 2 (g2): Âm bật hơi & không bật hơi (p, t, k, q, ch, c ↔ b, d, g, j, zh, z) — chú trọng thời gian bật hơi VOT (âm bật hơi yêu cầu VOT ≥ 35–60 ms).",
        g3: "Nhóm 3 (g3): Vận mẫu tròn môi ü (yu, j/q/x+u) & phụ âm mũi cuối (-n ↔ -ng) — chú trọng độ tròn môi không bẹt sang i/u và độ vang cuống lưỡi -ng.",
        g4: "Nhóm 4 (g4): Thanh điệu 1–4 (55, 35, 214, 51) & Biến điệu (3+3→2+3, nửa thanh 3 [21], 不→bú, 一→yí/yì) — đối chiếu đường cong cao độ F0 thang 5 bậc Chao T-value và điểm DDTW.",
      };

      const systemInstruction = `Bạn là chuyên gia ngữ âm học tiếng Hán (CAPT Phonetician) chấm phát âm cho sinh viên Việt Nam (dự án NCKH Đại học Thủ Dầu Một — Z-Chinese).
Nhiệm vụ bắt buộc:
1. Nghe TRỰC TIẾP file âm thanh WAV 16 kHz Mono (nếu có kèm theo) và đối chiếu chéo với các chỉ số vật lý đã đo bằng DSP (SNR dB, VOT ms, Spectral Centroid Hz, đường cong F0 Chao 5 bậc, điểm DDTW, cờ lỗi aspiration_deficit / flat_tongue_error).
2. KHÔNG chấm bằng cơ chế nhận diện tự sửa lỗi ngữ cảnh của ASR thông thường. Hãy ghi lại ĐÚNG những gì tai bạn thực sự nghe thấy ở trường heard_hanzi và heard_pinyin (kể cả lỗi sai phát âm).
3. Đối chiếu với Pinyin chuẩn SAU BIẾN ĐIỆU (expected_pinyin_after_sandhi) để KHÔNG chấm oan sinh viên đọc đúng biến điệu (3+3→2+3, nửa thanh 3 [21], 不→bú, 一→yí/yì).
4. CẤM CHẤM NƯƠNG TAY:
   - Nếu sinh viên đọc sai từ/thiếu âm tiết, đọc sai thanh điệu (thanh 4 nghe như dấu nặng tiếng Việt, thanh 1 tụt giọng, quên biến điệu 3+3), phẳng lưỡi zh→z (đặc biệt khi có cờ flat_tongue_error hoặc centroid > 5200 Hz), thiếu bật hơi p→b / q→j (đặc biệt khi có cờ aspiration_deficit hoặc VOT < 35 ms), bẹt môi ü→i/u, nhầm -n/-ng: BẮT BUỘC trừ điểm mạnh (< 60) ở đúng thành phần sai (initial, final, hoặc tone) và gắn status = "red".
   - Nếu trong file âm thanh KHÔNG nghe thấy tiếng người đọc đúng câu tiếng Trung mục tiêu (nói tiếng Việt, im lặng, đọc nhầm sang câu khác, chỉ có tạp âm): bắt buộc đặt is_valid_speech = false, overall_score <= 25, các sub_scores <= 25 và nêu rõ thực tế nghe được trong heard_hanzi / heard_pinyin.
5. Công thức điểm tổng hợp bắt buộc: overall_score = Math.round(0.30 * initial + 0.25 * final + 0.30 * tone + 0.15 * fluency).
6. Mọi nhận xét (short_note, articulatory_diagnosis_vi) phải viết bằng tiếng Việt học thuật rõ ràng, đi thẳng vào nguyên nhân giao thoa Việt–Trung và 3 bước sửa khẩu hình lưỡi / môi-VOT / thanh điệu thang 5 bậc.`;

      const telemetryBlock =
        telemetry && typeof telemetry === "object"
          ? JSON.stringify(
              {
                snr_db: telemetry.snr_db,
                duration_sec: telemetry.duration_sec,
                vot_ms: telemetry.vot_ms,
                spectral_centroid_hz: telemetry.spectral_centroid_hz,
                speaking_rate_sps: telemetry.speaking_rate_sps,
                pause_ratio: telemetry.pause_ratio,
                student_f0_chao_5level: telemetry.student_f0_chao_5level,
                native_f0_chao_5level: telemetry.native_f0_chao_5level,
                ddtw_tone_score: telemetry.ddtw_tone_score,
                acoustic_flags: telemetry.acoustic_flags,
              },
              null,
              2
            )
          : "Không có dữ liệu thu âm Micro trực tiếp (chế độ phân tích hồ sơ học thuật cho giảng viên).";

      const sandhiRulesText =
        Array.isArray(sandhiRules) && sandhiRules.length > 0
          ? sandhiRules.join("; ")
          : "Không có biến điệu đặc biệt.";

      const promptText = `HỒ SƠ BÀI CHẤM PHÁT ÂM CAPT:
- Sinh viên: ${typeof studentName === "string" ? studentName : "Sinh viên Ngôn ngữ Trung"}
- Câu/Từ chữ Hán mục tiêu: ${hanzi.trim()}
- Pinyin gốc: ${targetOriginalPinyin}
- Pinyin chuẩn SAU BIẾN ĐIỆU (dùng để đối chiếu chấm): ${targetSandhiPinyin}
- Quy tắc biến điệu đã áp dụng: ${sandhiRulesText}
- Nghĩa tiếng Việt: ${typeof meaning === "string" ? meaning : ""}
- Nhóm lỗi trọng tâm: ${groupGuide[String(errorGroup)] || "Tổng hợp 4 nhóm lỗi Việt–Trung"}
- Đường cong F0 mẫu bản ngữ (Chao 5 bậc): ${JSON.stringify(Array.isArray(nativeF0) ? nativeF0 : [])}
- Bộ chỉ số vật lý đo thật từ Client-side DSP (Web Audio API):
${telemetryBlock}
${typeof spokenTranscript === "string" && spokenTranscript.trim() ? `- Ghi chú bài nộp hiện tại: ${spokenTranscript.trim()}` : ""}
${currentScores ? `- Điểm hiện tại từ hồ sơ: Tổng ${currentScores.overall}, Thanh điệu ${currentScores.tone}, Lưu loát ${currentScores.fluency}, Chính xác ${currentScores.accuracy}` : ""}

Hãy trả về đúng JSON theo schema bắt buộc với đầy đủ đánh giá từng âm tiết (syllables) và chẩn đoán cấu âm tiếng Việt 3 bước (articulatory_diagnosis_vi).`;

      const inputBlocks: Array<
        | { type: "audio"; mime_type: string; data: string }
        | { type: "text"; text: string }
      > = [];

      if (typeof audioBase64 === "string" && audioBase64.length > 50) {
        inputBlocks.push({
          type: "audio",
          mime_type:
            typeof audioMimeType === "string" && audioMimeType.startsWith("audio/")
              ? audioMimeType
              : "audio/wav",
          data: audioBase64,
        });
      }
      inputBlocks.push({ type: "text", text: promptText });

      const responseSchema = {
        type: "object",
        properties: {
          is_valid_speech: { type: "boolean" },
          heard_hanzi: { type: "string" },
          heard_pinyin: { type: "string" },
          expected_pinyin_after_sandhi: { type: "string" },
          sub_scores: {
            type: "object",
            properties: {
              initial: { type: "number" },
              final: { type: "number" },
              tone: { type: "number" },
              fluency: { type: "number" },
            },
            required: ["initial", "final", "tone", "fluency"],
          },
          overall_score: { type: "number" },
          syllables: {
            type: "array",
            items: {
              type: "object",
              properties: {
                hanzi: { type: "string" },
                expected_pinyin: { type: "string" },
                heard_pinyin: { type: "string" },
                initial_score: { type: "number" },
                final_score: { type: "number" },
                tone_score: { type: "number" },
                status: { type: "string", enum: ["green", "amber", "red"] },
                error_type: {
                  type: "string",
                  enum: [
                    "flat_tongue",
                    "low_aspiration",
                    "unrounded_u",
                    "nasal_coda",
                    "tone_contour",
                    "tone_sandhi",
                    "none",
                  ],
                },
                short_note: { type: "string" },
              },
              required: [
                "hanzi",
                "expected_pinyin",
                "heard_pinyin",
                "initial_score",
                "final_score",
                "tone_score",
                "status",
                "error_type",
                "short_note",
              ],
            },
          },
          primary_error_group: {
            type: "string",
            enum: ["g1", "g2", "g3", "g4", "none"],
          },
          articulatory_diagnosis_vi: {
            type: "object",
            properties: {
              strength: { type: "string" },
              root_cause: { type: "string" },
              step_by_step_fix: {
                type: "array",
                items: { type: "string" },
              },
            },
            required: ["strength", "root_cause", "step_by_step_fix"],
          },
        },
        required: [
          "is_valid_speech",
          "heard_hanzi",
          "heard_pinyin",
          "expected_pinyin_after_sandhi",
          "sub_scores",
          "overall_score",
          "syllables",
          "primary_error_group",
          "articulatory_diagnosis_vi",
        ],
      };

      const interaction = await ai.interactions.create({
        model: "gemini-2.5-flash",
        input: inputBlocks.length === 1 ? promptText : inputBlocks,
        system_instruction: systemInstruction,
        generation_config: { temperature: 0.1 },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: responseSchema,
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: "Gemini 2.5 Flash không trả về dữ liệu phân tích." });
        return;
      }

      const parsed = JSON.parse(raw) as Record<string, unknown>;

      // Enforce Module 4 formula on server as well
      const subs = (parsed.sub_scores ?? {}) as Record<string, number>;
      const initial = Math.max(0, Math.min(100, Math.round(Number(subs.initial) || 0)));
      const finalScore = Math.max(0, Math.min(100, Math.round(Number(subs.final) || 0)));
      const tone = Math.max(0, Math.min(100, Math.round(Number(subs.tone) || 0)));
      const fluency = Math.max(0, Math.min(100, Math.round(Number(subs.fluency) || 0)));
      const isValidSpeech =
        typeof parsed.is_valid_speech === "boolean" ? parsed.is_valid_speech : true;
      const verifiedOverall = Math.round(
        0.3 * initial + 0.25 * finalScore + 0.3 * tone + 0.15 * fluency
      );

      parsed.sub_scores = {
        initial,
        final: finalScore,
        tone,
        fluency,
      };
      parsed.overall_score = isValidSpeech
        ? verifiedOverall
        : Math.min(25, verifiedOverall);
      if (!parsed.expected_pinyin_after_sandhi) {
        parsed.expected_pinyin_after_sandhi = targetSandhiPinyin;
      }

      res.json(parsed);
    } catch (error) {
      console.error("Pronunciation AI error:", error);
      const message =
        error instanceof Error
          ? error.message
          : "Lỗi kết nối dịch vụ AI phân tích phát âm.";
      res.status(500).json({ error: message });
    }
  });

  // Bilingual AI Chinese Tutor & Lecturer Co-Pilot Chat
  app.post("/api/ai/chat", async (req, res) => {
    try {
      const { messages, role, studentContext } = req.body ?? {};
      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: "Vui lòng nhập nội dung câu hỏi." });
        return;
      }

      const ai = getGeminiClient();
      const roleMode = role === "lecturer" ? "lecturer" : "student";

      const systemInstruction =
        roleMode === "lecturer"
          ? `Bạn là Trợ lý AI học thuật dành cho Giảng viên Ngôn ngữ Trung Quốc trong hệ thống Z-Chinese 3D.
Hỗ trợ giảng viên: phân tích điểm mạnh/yếu phát âm của sinh viên Việt Nam (4 nhóm lỗi: quặt lưỡi zh/ch/sh/r, bật hơi p/t/k/q, tròn môi ü và -n/-ng, thanh điệu F0), thiết kế bài tập cặp tối thiểu, nhận xét bài đọc và đề xuất lộ trình kèm cặp cá nhân hóa.
Trả lời súc tích, chuẩn học thuật bằng tiếng Việt kèm chữ Hán + Pinyin có dấu thanh điệu rõ ràng.`
          : `Bạn là Gia sư AI Tiếng Trung (Z-Chinese AI Tutor) thân thiện, chuyên nghiệp, đồng hành cùng sinh viên đại học ngành Ngôn ngữ Trung.
Khi giải thích từ vựng, ngữ pháp, hội thoại hay cách phát âm:
- Luôn kèm chữ Hán (简体), Pinyin đầy đủ dấu thanh, âm Hán Việt (nếu hữu ích) và nghĩa tiếng Việt.
- Nếu sinh viên hỏi về phát âm, hãy chỉ rõ vị trí đặt lưỡi, khẩu hình môi, luồng bật hơi và mẹo tránh lỗi giao thoa tiếng Việt.
- Trình bày ngắn gọn, rõ ràng, dễ đọc trên cả máy tính và Zalo Mini App.
${studentContext ? `\nHồ sơ học tập hiện tại của sinh viên: ${String(studentContext).slice(0, 500)}` : ""}`;

      const recentMessages = messages.slice(-10);
      const formattedConversation = recentMessages
        .map((m: { sender?: string; text?: string }) => {
          const speaker = m.sender === "user" ? "Người dùng" : "Trợ lý Z-Chinese";
          return `${speaker}: ${String(m.text ?? "").slice(0, 1200)}`;
        })
        .join("\n\n");

      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: `${formattedConversation}\n\nHãy trả lời câu hỏi mới nhất của người dùng.`,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({ error: "Trợ lý AI chưa thể phản hồi lúc này." });
        return;
      }

      res.json({ reply });
    } catch (error) {
      console.error("Chat AI error:", error);
      const message =
        error instanceof Error ? error.message : "Lỗi khi gọi trợ lý AI tiếng Trung.";
      res.status(500).json({ error: message });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Z-Chinese 3D server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Z-Chinese 3D server:", err);
  process.exit(1);
});
