import React from "react";

interface F0ContourSvgProps {
  nativeArr: number[];
  studentArr?: number[] | null;
  height?: number;
}

export const F0ContourSvg: React.FC<F0ContourSvgProps> = ({
  nativeArr,
  studentArr,
  height = 132,
}) => {
  const w = 360;
  const h = height;
  const padL = 32;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const toX = (i: number, len: number) =>
    padL + (i / Math.max(1, len - 1)) * plotW;
  const toY = (val: number) =>
    padT + (1 - (Math.max(1, Math.min(5, val)) - 1) / 4) * plotH;

  const makePath = (arr: number[]) =>
    arr
      .map(
        (v, i) =>
          `${i === 0 ? "M" : "L"} ${toX(i, arr.length).toFixed(1)} ${toY(v).toFixed(1)}`
      )
      .join(" ");

  const nativePath = makePath(nativeArr);
  const studentPath = studentArr && studentArr.length ? makePath(studentArr) : "";

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto overflow-visible">
      {[5, 4, 3, 2, 1].map((lv) => {
        const y = toY(lv);
        return (
          <g key={lv}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="#EAE0D2"
              strokeDasharray={lv === 3 ? "0" : "3 3"}
              strokeWidth={1}
            />
            <text
              x={padL - 8}
              y={y + 3.5}
              textAnchor="end"
              fontSize={10}
              fill="#7D6E6F"
              fontWeight={600}
            >
              {lv}
            </text>
          </g>
        );
      })}

      <path
        d={nativePath}
        fill="none"
        stroke="#2C8A56"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.88}
      />

      {studentPath && (
        <path
          d={studentPath}
          fill="none"
          stroke="#C95B0C"
          strokeWidth={2.6}
          strokeDasharray="5 3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {studentArr &&
        studentArr.map((v, i) => (
          <circle
            key={i}
            cx={toX(i, studentArr.length)}
            cy={toY(v)}
            r={3.2}
            fill="#C95B0C"
            stroke="#FFFDF9"
            strokeWidth={1.5}
          />
        ))}

      <text x={padL} y={h - 4} fontSize={9.5} fill="#7D6E6F">
        Bắt đầu âm tiết
      </text>
      <text x={w - padR} y={h - 4} textAnchor="end" fontSize={9.5} fill="#7D6E6F">
        Kết thúc (Thang 5 bậc T-value)
      </text>
    </svg>
  );
};
