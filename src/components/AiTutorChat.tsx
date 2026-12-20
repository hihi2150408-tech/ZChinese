import React, { useEffect, useRef, useState } from "react";
import { Bot, Loader2, Send, Volume2, X } from "lucide-react";
import type { ChatMessage, RoleMode } from "../types";
import { speakChinese } from "../utils/speech";

interface AiTutorChatProps {
  open: boolean;
  onClose: () => void;
  role: RoleMode;
  contextBadge: string;
  studentContext: string;
  messages: ChatMessage[];
  onSendMessage: (text: string) => Promise<void>;
  isLoading: boolean;
}

const QUICK_CHIPS = [
  {
    label: "Phân tích lỗi của mình",
    prompt: "Phân tích điểm yếu phát âm của mình hiện tại",
    cls: "bg-[#FFF3DC] text-[#9A530B] border-[#F2D399] hover:bg-[#FDE6C0]",
  },
  {
    label: "Phân biệt zh/z",
    prompt: "Cách phân biệt zh/ch/sh và z/c/s cho người Việt",
    cls: "bg-[#FBEAE8] text-[#8C3B3E] border-[#ECC8C4] hover:bg-[#F5D6D2]",
  },
  {
    label: "Biến điệu thanh 3",
    prompt: "Quy tắc biến điệu thanh 3 và chữ 不, 一",
    cls: "bg-[#EAF6EE] text-[#1E7A48] border-[#C6E6D0] hover:bg-[#D7EEDF]",
  },
  {
    label: "Ví dụ từ đang học",
    prompt: "Đặt 2 câu ví dụ với từ flashcard hiện tại",
    cls: "bg-[#EEF2FF] text-[#3730A3] border-[#C7D2FE] hover:bg-[#E0E7FF]",
  },
];

function extractChineseSample(text: string): string | null {
  const matches = text.match(/[\u4e00-\u9fff][^\n*`()（）]{1,22}[\u4e00-\u9fff]/g);
  if (!matches || matches.length === 0) return null;
  return matches[0].replace(/[•\-—:：]/g, "").trim();
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split("\n");
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*.*?\*\*)/g);
    return (
      <React.Fragment key={lineIdx}>
        {parts.map((part, pIdx) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return <strong key={pIdx}>{part.slice(2, -2)}</strong>;
          }
          return <React.Fragment key={pIdx}>{part}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export const AiTutorChat: React.FC<AiTutorChatProps> = ({
  open,
  onClose,
  contextBadge,
  messages,
  onSendMessage,
  isLoading,
}) => {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, isLoading]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;
    setInput("");
    await onSendMessage(trimmed);
  };

  return (
    <div
      id="ai-chat-drawer"
      className="fixed bottom-4 right-4 z-[60] w-[calc(100vw-2rem)] sm:w-[400px] h-[540px] max-h-[82vh] rounded-3xl bg-[#FFFDF9] border-2 border-[#E5D4B7] shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Chat Header */}
      <div className="crimson-gradient text-white px-4 py-3.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-amber-200" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight truncate">
              Tiểu Mặc AI — Gia sư Tiếng Trung
            </div>
            <div className="text-[11px] text-amber-100/90 truncate">
              {contextBadge}
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-white/15 transition cursor-pointer"
          aria-label="Đóng trợ lý AI"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Chat Messages */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#FAF6F0]/80"
      >
        {messages.map((m) => {
          const isUser = m.sender === "user";
          const sample =
            m.zhSample || (!isUser ? extractChineseSample(m.text) : null);
          return (
            <div
              key={m.id}
              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs ${
                  isUser
                    ? "amber-gradient text-white rounded-br-sm"
                    : "bg-white border border-[#EAE0D2] text-ink rounded-bl-sm"
                }`}
              >
                <div>{renderFormattedText(m.text)}</div>
                {sample && (
                  <button
                    onClick={() => speakChinese(sample, 0.85)}
                    className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF3E8] text-[#8C3B3E] font-bold text-[11px] hover:bg-[#F2E3CD] cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-hanzi truncate max-w-[210px]">
                      Nghe mẫu: {sample}
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {isLoading && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-sm bg-white border border-[#EAE0D2] px-3.5 py-2.5 text-xs text-inkMuted flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C95B0C]" />
              <span>Tiểu Mặc AI đang suy nghĩ...</span>
            </div>
          </div>
        )}
      </div>

      {/* Quick Prompt Chips */}
      <div className="px-3 py-2 bg-[#FFFDF9] border-t border-[#EFE6D8] flex gap-1.5 overflow-x-auto shrink-0">
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip.label}
            disabled={isLoading}
            onClick={() => void onSendMessage(chip.prompt)}
            className={`shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-full border transition cursor-pointer disabled:opacity-50 ${chip.cls}`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Chat Input */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="p-3 bg-white border-t border-[#EAE0D2] flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Hỏi ngữ pháp, phát âm, đặt câu tiếng Trung..."
          className="flex-1 text-xs sm:text-sm px-3.5 py-2.5 rounded-xl bg-[#FAF6F0] border border-[#E5D4B7] focus:outline-none focus:border-[#C95B0C]"
        />
        <button
          type="submit"
          disabled={isLoading || !input.trim()}
          className="amber-gradient text-white p-2.5 rounded-xl shadow hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
          aria-label="Gửi tin nhắn"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
