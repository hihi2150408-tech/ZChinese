import React, { useEffect, useRef, useState } from "react";
import { Eraser, Play } from "lucide-react";

interface StrokeCanvasProps {
  hanzi: string;
  strokes: number;
}

export const StrokeCanvas: React.FC<StrokeCanvasProps> = ({ hanzi, strokes }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);

  const drawGuideBackground = (ctx: CanvasRenderingContext2D, size: number) => {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = "#FFFDF9";
    ctx.fillRect(0, 0, size, size);

    // Tianzi-ge dotted guidelines
    ctx.save();
    ctx.strokeStyle = "rgba(201, 91, 12, 0.25)";
    ctx.lineWidth = 1.25;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.moveTo(0, 0);
    ctx.lineTo(size, size);
    ctx.moveTo(size, 0);
    ctx.lineTo(0, size);
    ctx.stroke();
    ctx.restore();

    // Ghost character guide
    ctx.save();
    ctx.fillStyle = "rgba(185, 130, 95, 0.22)";
    ctx.font = '700 154px "Noto Serif SC", serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(hanzi, size / 2, size / 2 + 8);
    ctx.restore();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawGuideBackground(ctx, canvas.width);
    setStrokeCount(0);
  }, [hanzi]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const { x, y } = getPoint(e);
    ctx.strokeStyle = "#2A1F1D";
    ctx.lineWidth = 9;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    setStrokeCount((c) => c + 1);
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawGuideBackground(ctx, canvas.width);
    setStrokeCount(0);
  };

  const handlePreviewGuide = () => {
    const canvas = canvasRef.current;
    if (!canvas || isAnimating) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    setIsAnimating(true);
    drawGuideBackground(ctx, canvas.width);

    let progress = 0;
    const timer = window.setInterval(() => {
      progress += 0.14;
      drawGuideBackground(ctx, canvas.width);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, canvas.height * Math.min(1, progress));
      ctx.clip();
      ctx.fillStyle = "#B9382C";
      ctx.font = '700 154px "Noto Serif SC", serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(hanzi, canvas.width / 2, canvas.height / 2 + 8);
      ctx.restore();

      if (progress >= 1.1) {
        window.clearInterval(timer);
        window.setTimeout(() => {
          drawGuideBackground(ctx, canvas.width);
          setIsAnimating(false);
        }, 450);
      }
    }, 85);
  };

  return (
    <div className="rounded-2xl border border-[#E5D8C6] bg-white p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="text-sm font-bold text-[#1F242D]">Luyện viết Bút thuận (Điền Tự Cách)</h4>
          <p className="text-xs text-[#64748B]">
            Số nét chuẩn: <span className="font-mono-num font-semibold text-[#1F242D]">{strokes}</span> · Đã vẽ:{" "}
            <span className="font-mono-num font-semibold text-[#C95B0C]">{strokeCount}</span> nét
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handlePreviewGuide}
            disabled={isAnimating}
            className="inline-flex items-center gap-1 rounded-lg bg-[#FDF3E4] hover:bg-[#FAE6CA] text-[#9A4B0C] px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3 h-3" />
            <span>Mô phỏng nét</span>
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E5D8C6] hover:bg-[#FAF6F0] text-[#574538] px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eraser className="w-3 h-3" />
            <span>Xóa nét</span>
          </button>
        </div>
      </div>

      <div className="flex justify-center">
        <canvas
          ref={canvasRef}
          width={240}
          height={240}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-[220px] h-[220px] rounded-xl border-2 border-[#D8B994] touch-none cursor-crosshair shadow-inner"
        />
      </div>
    </div>
  );
};
