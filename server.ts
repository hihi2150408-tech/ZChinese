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

  // Deep AI Chinese Pronunciation Analysis (Audio + Text Phonetic Breakdown)
  app.post("/api/ai/pronunciation-analysis", async (req, res) => {
    try {
      const {
        hanzi,
        pinyin,
        meaning,
        errorGroup,
        studentName,
        spokenTranscript,
        audioBase64,
        audioMimeType,
        currentScores,
      } = req.body ?? {};

      if (!hanzi || typeof hanzi !== "string" || hanzi.trim().length === 0) {
        res.status(400).json({ error: "Thiếu nội dung chữ Hán (hanzi) cần phân tích." });
        return;
      }

      const ai = getGeminiClient();

      const groupGuide: Record<string, string> = {
        g1: "Nhóm 1: Âm quặt lưỡi & đầu lưỡi trước (zh, ch, sh, r ↔ z, c, s) — chú trọng vị trí uốn đầu lưỡi sát ngạc cứng và điểm GOP thanh mẫu.",
        g2: "Nhóm 2: Âm bật hơi & không bật hơi (p, t, k, q, ch, c ↔ b, d, g, j, zh, z) — chú trọng thời gian bật hơi VOT (Voice Onset Time) và lực đẩy luồng khí.",
        g3: "Nhóm 3: Vận mẫu tròn môi ü (yu, j/q/x+u) & vần mũi cuối (-n ↔ -ng) — chú trọng formant F1/F2, độ tròn môi và vị trí đóng lưỡi cuối âm tiết.",
        g4: "Nhóm 4: Thanh điệu (55, 35, 214, 51) & biến điệu (T3+T3, 一, 不) — chú trọng đường cong cao độ F0 chuẩn hóa thang 5 bậc Chao T-value và đối sánh DDTW.",
      };

      const systemInstruction = `Bạn là Tiến sĩ Ngữ âm học Tiếng Trung (chuyên sâu về giao thoa ngôn ngữ Việt - Trung cho đề tài nghiên cứu khoa học Z-Chinese tại đại học).
Nhiệm vụ: Phân tích CỰC KỲ KỸ LƯỠNG lỗi phát âm tiếng Trung của sinh viên người Việt Nam theo 4 trụ cột âm học:
1) Thanh mẫu (Initials & GOP)
2) Vận mẫu (Finals & Formant khẩu hình)
3) Thanh điệu & Biến điệu (Tone contour F0 theo thang 5 bậc Triệu Nguyên Nhậm: 55, 35, 214, 51)
4) Độ lưu loát & Bật hơi (Fluency & VOT ms).

Hãy trả về JSON đúng schema được yêu cầu, văn phong học thuật dễ hiểu, thiết thực bằng tiếng Việt (kèm chữ Hán và Pinyin chính xác). Nếu có file âm thanh kèm theo, hãy nghe kỹ giọng đọc thực tế của sinh viên để chấm điểm công tâm; nếu sinh viên chưa đọc hoặc âm thanh im lặng, hãy nêu rõ và chấm điểm thấp tương ứng.`;

      const promptText = `Thông tin bài luyện phát âm:
- Sinh viên: ${typeof studentName === "string" ? studentName : "Sinh viên ngôn ngữ Trung"}
- Câu/Từ mẫu (Hán tự): ${hanzi.trim()}
- Pinyin chuẩn: ${typeof pinyin === "string" ? pinyin : ""}
- Nghĩa tiếng Việt: ${typeof meaning === "string" ? meaning : ""}
- Nhóm lỗi mục tiêu: ${groupGuide[String(errorGroup)] || "Tổng hợp 4 nhóm lỗi phát âm Việt - Trung"}
- Bản ghi nhận dạng lời nói / ghi chú thực hành: ${typeof spokenTranscript === "string" && spokenTranscript.trim() ? spokenTranscript.trim() : "Phân tích theo bản thu âm và hồ sơ âm học hiện tại"}
${currentScores ? `- Điểm hiện tại từ lần chấm trước: Tổng ${currentScores.overall}, Thanh điệu ${currentScores.tone}, Lưu loát ${currentScores.fluency}, Chính xác ${currentScores.accuracy}` : ""}

Hãy phân tích sâu lỗi sai cụ thể trên từng âm tiết (syllables), ước lượng đường cong F0 của sinh viên gồm đúng 6 điểm số thực từ 1.0 đến 5.0 (studentF0), điểm mạnh (strengths), điểm yếu cần khắc phục (weaknesses), hướng dẫn khẩu hình lưỡi/môi chi tiết (articulationTip) và 2 bài tập bổ trợ cá nhân hóa (practiceDrills).`;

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
              : "audio/webm",
          data: audioBase64,
        });
      }
      inputBlocks.push({ type: "text", text: promptText });

      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: inputBlocks.length === 1 ? promptText : inputBlocks,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: "low" },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              overallScore: { type: "number" },
              toneScore: { type: "number" },
              fluencyScore: { type: "number" },
              accuracyScore: { type: "number" },
              gopInitial: { type: "number" },
              gopFinal: { type: "number" },
              votMs: { type: "number" },
              summaryVerdict: { type: "string" },
              detailedFeedback: { type: "string" },
              articulationTip: { type: "string" },
              strengths: { type: "array", items: { type: "string" } },
              weaknesses: { type: "array", items: { type: "string" } },
              practiceDrills: { type: "array", items: { type: "string" } },
              studentF0: { type: "array", items: { type: "number" } },
              syllables: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    char: { type: "string" },
                    pinyin: { type: "string" },
                    status: { type: "string", enum: ["good", "warn", "error"] },
                    issue: { type: "string" },
                  },
                  required: ["char", "pinyin", "status", "issue"],
                },
              },
            },
            required: [
              "overallScore",
              "toneScore",
              "fluencyScore",
              "accuracyScore",
              "gopInitial",
              "gopFinal",
              "votMs",
              "summaryVerdict",
              "detailedFeedback",
              "articulationTip",
              "strengths",
              "weaknesses",
              "practiceDrills",
              "studentF0",
              "syllables",
            ],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: "AI không trả về dữ liệu phân tích." });
        return;
      }

      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch (error) {
      console.error("Pronunciation AI error:", error);
      const message =
        error instanceof Error ? error.message : "Lỗi kết nối dịch vụ AI phân tích phát âm.";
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
