"use client";

import type { PilotOutfit } from "@/components/pilot-wear";

/*
 * Linh vật dùng chung cho mọi chỗ (màn chờ, game, Nhà, linh vật bay ở Tổng quan…).
 * Từ 01/12/2026 là STARLY (khỉ 3D của nhóm): mỗi tư thế / biểu cảm là một ảnh dựng sẵn từ
 * frontend/public/mascot/starly.glb (thư mục /mascot/starly/*.png), đặt trong hệ toạ độ cũ
 * viewBox 0 0 220 220 nên mọi chỗ đang dùng Starly không phải đổi bố cục.
 * Chuyển động cả người (nhún, nghiêng, bật nhảy, chạy…) vẫn lấy từ globals.css (.spf[data-pose] .spf-whole),
 * hiệu ứng quanh linh vật (sao, tim, z z…) giữ như cũ. Mũ trong tủ đồ đội lên đầu Starly theo mốc đầu của từng ảnh;
 * kính, khăn, găng, giày, đồ cầm tay của Starly cũ không áp cho Starly (chờ phụ kiện 3D).
 */

export type FigurePose =
  | "idle"
  | "wave"
  | "fly"
  | "read"
  | "gift"
  | "jump"
  | "cheer"
  | "run"
  | "surprised"
  | "sleep"
  | "sign"
  | "point";
export type FigureFace = "open" | "star" | "closed" | "happy" | "wink" | "dizzy" | "worried" | "shy" | "pout" | "surprised";

export const PILOT_VIEWBOX = "0 0 220 220";

const D = "#2a0b45";
const DEFAULT_FACE: Partial<Record<FigurePose, FigureFace>> = { cheer: "star", jump: "star", sleep: "closed", surprised: "surprised" };
const stroke = { stroke: D, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

type StarlyShot =
  | "idle" | "wave" | "read" | "gift" | "jump" | "cheer" | "surprised" | "sleep" | "point"
  | "happy" | "wink" | "dizzy" | "worried" | "shy" | "pout" | "run1" | "run2";
const POSE_SHOT: Record<FigurePose, StarlyShot> = {
  idle: "idle",
  wave: "wave",
  fly: "jump",
  read: "read",
  gift: "gift",
  jump: "jump",
  cheer: "cheer",
  run: "run1",
  surprised: "surprised",
  sleep: "sleep",
  sign: "idle",
  point: "point",
};
const FACE_SHOT: Partial<Record<FigureFace, StarlyShot>> = {
  star: "cheer",
  closed: "sleep",
  happy: "happy",
  wink: "wink",
  dizzy: "dizzy",
  worried: "worried",
  shy: "shy",
  pout: "pout",
  surprised: "surprised",
};
/* Tư thế giữ nguyên dáng (đang chạy, đọc sách, ngủ, cầm biển): biểu cảm không đổi ảnh */
const KEEP_POSE = new Set<FigurePose>(["run", "read", "sleep", "sign"]);
/* Mốc đỉnh đầu của từng ảnh trong viewBox (tâm x, đỉnh y) để đội mũ */
const HEAD: Record<StarlyShot, [number, number]> = {
  idle: [114, 46], wave: [136, 49], read: [116, 47], gift: [129, 46], jump: [116, 19], cheer: [116, 34],
  surprised: [116, 47], sleep: [116, 47], point: [122, 48], happy: [122, 53], wink: [123, 47], dizzy: [130, 47],
  worried: [119, 53], shy: [108, 49], pout: [111, 47], run1: [128, 43], run2: [123, 43],
};
const SHOT_SRC = (shot: StarlyShot) => `/mascot/starly/${shot}.png`;

function star(cx: number, cy: number, r: number) {
  const points: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 ? r * 0.5 : r;
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`);
  }
  return points.join(" ");
}

export function PilotFigure({
  outfit,
  pose = "idle",
  face,
  sign,
}: {
  outfit: PilotOutfit;
  /* id riêng (useId) – giữ cho tương thích, ảnh Starly không cần */
  uid: string;
  pose?: FigurePose;
  face?: FigureFace;
  /* chữ trên biển (pose "sign") */
  sign?: string;
  /* mắt nhìn theo / ref con ngươi: Starly cũ vẽ mắt bằng SVG, ảnh Starly bỏ qua */
  look?: { x: number; y: number };
  pupilRef?: (index: number, el: SVGGElement | null) => void;
}) {
  const mood = face ?? DEFAULT_FACE[pose] ?? "open";
  const byFace = !KEEP_POSE.has(pose) && face && face !== "open" ? FACE_SHOT[face] : undefined;
  const shot: StarlyShot = byFace ?? POSE_SHOT[pose];
  const shots: StarlyShot[] = pose === "run" ? ["run1", "run2"] : [shot];
  const [headX, headY] = HEAD[shot];

  return (
    <g className="spf spf-starly" data-pose={pose} data-face={mood}>
      <ellipse className="spf-shadow" cx="112" cy="201" rx="48" ry="6.5" fill="#3d3f8f" opacity=".13" />
      <g className="spf-whole">
        {pose === "run" && (
          <g className="spf-fx-speed" stroke="#a98be0" strokeWidth="4" strokeLinecap="round">
            <line x1="10" y1="120" x2="34" y2="120" />
            <line x1="4" y1="140" x2="30" y2="140" />
            <line x1="14" y1="160" x2="36" y2="160" />
          </g>
        )}
        <g className="spf-body">
          {shots.map((item, index) => (
            <image
              key={item}
              href={SHOT_SRC(item)}
              x="0"
              y="2"
              width="220"
              height="208"
              className={shots.length > 1 ? `spf-frame spf-frame-${index}` : undefined}
              preserveAspectRatio="xMidYMid meet"
            />
          ))}
          <g transform={`translate(${headX} ${headY + 10}) scale(0.95) translate(-112 -56)`}>
            <Hat id={outfit.hat} />
          </g>
          {pose === "sign" && (
            <g>
              <rect x="52" y="140" width="136" height="44" rx="10" fill="#f6c343" strokeWidth="4" {...stroke} />
              <text x="120" y="169" textAnchor="middle" fontWeight="800" fontSize="20" fill={D} style={{ fontFamily: "inherit" }}>
                {sign}
              </text>
            </g>
          )}
        </g>

        {pose === "surprised" && (
          <g className="spf-fx-blink" fill="#f6c343" strokeWidth="2.5" {...stroke}>
            <path d="M176 30 l6 -16 l5 3 l-7 15z" />
            <path d="M190 46 l15 -8 l2 5 l-15 7z" />
            <path d="M40 30 l-6 -16 l-5 3 l7 15z" />
          </g>
        )}
        {pose === "wave" && (
          <g className="spf-fx-blink" fill="none" stroke="#ff5f97" strokeWidth="4" strokeLinecap="round">
            <path d="M14 64 l10 6 M18 50 l12 10 M30 42 l6 12" />
          </g>
        )}
        {pose === "jump" && (
          <g className="spf-fx-blink" fill="#f6c343" strokeWidth="2.5" {...stroke}>
            <path d="M22 36 l14 6 l-10 8z" />
            <path d="M196 36 l-14 6 l10 8z" />
          </g>
        )}
        {pose === "fly" && (
          <g className="spf-fx-trail" fill="#f6c343" stroke={D} strokeWidth="2">
            <polygon points={star(84, 222, 7)} />
            <polygon points={star(136, 226, 5)} />
          </g>
        )}
        {pose === "cheer" && (
          <g className="spf-fx-confetti">
            <rect x="20" y="40" width="8" height="14" rx="2" fill="#ff7fae" transform="rotate(-20 24 47)" />
            <rect x="190" y="30" width="8" height="14" rx="2" fill="#f6c343" transform="rotate(25 194 37)" />
            <rect x="14" y="110" width="8" height="12" rx="2" fill="#7bd389" />
            <rect x="196" y="96" width="8" height="12" rx="2" fill="#a98be0" transform="rotate(30 200 102)" />
            <polygon points={star(186, 80, 10)} fill="#f6c343" stroke={D} strokeWidth="2" />
            <polygon points={star(30, 84, 10)} fill="#f6c343" stroke={D} strokeWidth="2" />
          </g>
        )}
        {mood === "closed" && pose === "sleep" && (
          <g className="spf-fx-z" fontWeight="800" fill="#7b61c9">
            <text x="168" y="54" fontSize="16">z</text>
            <text x="178" y="40" fontSize="20">z</text>
            <text x="190" y="26" fontSize="24">Z</text>
          </g>
        )}
        {mood === "pout" && (
          <g>
            <path className="spf-heart" d="M178 60 c-6 -8 -16 0 -8 8 l8 7 l8 -7 c8 -8 -2 -16 -8 -8z" fill="#e0457b" stroke={D} strokeWidth="2" />
            <path className="spf-heart" d="M40 52 c-4 -6 -12 0 -6 6 l6 5 l6 -5 c6 -6 -2 -12 -6 -6z" fill="#ff8fb6" stroke={D} strokeWidth="2" />
          </g>
        )}
      </g>
    </g>
  );
}

function Hat({ id }: { id: PilotOutfit["hat"] }) {
  switch (id) {
    case "pilot":
      return (
        <g>
          <path d="M66 54 Q112 4 160 54 Z" fill="#e0457b" strokeWidth="4" {...stroke} />
          <path d="M60 54 Q112 64 166 54" fill="none" strokeWidth="4" {...stroke} />
          <rect x="88" y="30" width="48" height="15" rx="7.5" fill="#bfe3ff" strokeWidth="3.5" {...stroke} />
          <circle cx="100" cy="37.5" r="3" fill="#fff" />
          <circle cx="124" cy="37.5" r="3" fill="#fff" />
        </g>
      );
    case "beanie":
    case "xmasbeanie": {
      const noel = id === "xmasbeanie";
      return (
        <g>
          <path d="M62 56 Q112 -4 162 56 Z" fill={noel ? "#2fa65a" : "#5b7fe3"} strokeWidth="4" {...stroke} />
          {noel && <path d="M80 36 l8 6 l8 -6 l8 6 l8 -6 l8 6 l8 -6 l8 6" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
          <rect x="58" y="46" width="108" height="14" rx="7" fill={noel ? "#e23b4e" : "#fff"} strokeWidth="3.5" {...stroke} />
          <circle cx="112" cy="14" r="10" fill="#fff" strokeWidth="3.5" {...stroke} />
        </g>
      );
    }
    case "bow":
      return (
        <g>
          <path d="M146 48 L168 32 L170 62 Z" fill="#ff8fb6" strokeWidth="3.5" {...stroke} />
          <path d="M146 48 L124 32 L122 62 Z" fill="#ff8fb6" strokeWidth="3.5" {...stroke} />
          <circle cx="146" cy="48" r="7.5" fill="#e0457b" strokeWidth="3" {...stroke} />
        </g>
      );
    case "grad":
      return (
        <g>
          <rect x="84" y="36" width="56" height="18" rx="4" fill="#2f2a4a" strokeWidth="3" {...stroke} />
          <polygon points="112,14 170,30 112,46 54,30" fill="#3a2350" strokeWidth="3.5" {...stroke} />
          <path d="M112 30 L158 36 L158 60" fill="none" stroke="#f6c343" strokeWidth="3" />
          <circle cx="158" cy="62" r="5" fill="#f6c343" stroke={D} strokeWidth="2" />
        </g>
      );
    case "crown":
      return (
        <g>
          <polygon points="74,56 74,22 93,40 112,14 131,40 150,22 150,56" fill="#f6c343" strokeWidth="4" {...stroke} />
          <circle cx="112" cy="44" r="5" fill="#e0457b" stroke={D} strokeWidth="2" />
          <circle cx="90" cy="48" r="3.5" fill="#5b7fe3" />
          <circle cx="134" cy="48" r="3.5" fill="#5b7fe3" />
        </g>
      );
    case "santa":
      return (
        <g>
          <path d="M70 60 C72 22 128 8 158 40 L162 58 Z" fill="#e23b4e" strokeWidth="4" {...stroke} />
          <path d="M96 22 C78 18 64 26 62 44" fill="none" stroke={D} strokeWidth="20" strokeLinecap="round" />
          <path d="M96 22 C78 18 64 26 62 44" fill="none" stroke="#e23b4e" strokeWidth="13" strokeLinecap="round" />
          <path d="M104 22 Q124 18 140 26" fill="none" stroke="#ff8a95" strokeWidth="5" strokeLinecap="round" opacity=".7" />
          <rect x="62" y="48" width="104" height="22" rx="11" fill="#fff" strokeWidth="4" {...stroke} transform="rotate(-6 114 59)" />
          <circle className="spf-pom" cx="60" cy="48" r="12" fill="#fff" strokeWidth="4" {...stroke} />
        </g>
      );
    case "antler":
      return (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M80 52 L74 26 L64 18 M74 30 L84 20 M146 52 L152 26 L162 18 M152 30 L142 20" fill="none" strokeWidth="8" stroke={D} />
          <path d="M80 52 L74 26 L64 18 M74 30 L84 20 M146 52 L152 26 L162 18 M152 30 L142 20" fill="none" strokeWidth="4" stroke="#c98a55" />
          <path d="M68 56 Q113 34 158 56" fill="none" stroke={D} strokeWidth="10" />
          <path d="M68 56 Q113 34 158 56" fill="none" stroke="#e23b4e" strokeWidth="5" />
          <circle cx="113" cy="45" r="6" fill="#f6c343" stroke={D} strokeWidth="2.5" />
        </g>
      );
    default:
      return null;
  }
}

