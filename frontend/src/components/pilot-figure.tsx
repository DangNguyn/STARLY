"use client";

import type { PilotOutfit } from "@/components/pilot-wear";
import { coverColors } from "@/components/pilot-wear";

/*
 * Hình vẽ Pilot dùng chung cho mọi chỗ (màn chờ, game, Nhà của Pilot, Pilot bay ở Tổng quan…).
 * Vẽ lại theo "Mascot mạnh nhất lịch sử" (27/11/2026): thân bo tròn bóng, gáy 4 nút vàng, quai xanh,
 * mắt to có ánh sáng, cánh trắng, tay đeo găng, chân ngắn đi giày.
 * Hệ toạ độ viewBox 0 0 220 220. Chuyển động nằm ở globals.css (.spf[data-pose], .spf[data-face]).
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
const SCARF: Record<string, string> = { pink: "#e0457b", blue: "#5b7fe3", yellow: "#f6c343" };
/* Tư thế cần cả hai tay: không cầm đồ */
const BUSY_HANDS = new Set<FigurePose>(["jump", "cheer", "run", "read", "sleep", "fly", "sign"]);
const DEFAULT_FACE: Partial<Record<FigurePose, FigureFace>> = { cheer: "star", jump: "star", sleep: "closed", surprised: "surprised" };

const stroke = { stroke: D, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const WING = "M66 92 C44 66 14 70 10 90 C2 100 8 112 20 112 C12 122 22 134 36 128 C40 138 56 134 64 120 Z";
const SCARF_BAND = "M56 128 Q112 140 168 128 L168 142 Q112 154 56 142 Z";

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
  uid,
  pose = "idle",
  face,
  sign,
  look,
  pupilRef,
}: {
  outfit: PilotOutfit;
  /* id riêng cho gradient/pattern (useId) */
  uid: string;
  pose?: FigurePose;
  face?: FigureFace;
  /* chữ trên biển (pose "sign") */
  sign?: string;
  /* mắt nhìn theo (đơn vị toạ độ SVG, khoảng -3..3) */
  look?: { x: number; y: number };
  /* gắn ref vào 2 con ngươi để tự đặt transform (Pilot ở Tổng quan) */
  pupilRef?: (index: number, el: SVGGElement | null) => void;
}) {
  const cover = coverColors(outfit);
  const mood = face ?? DEFAULT_FACE[pose] ?? "open";
  const id = (name: string) => `${name}-${uid}`;
  const handsFree = !BUSY_HANDS.has(pose);
  const scarfFill = outfit.scarf === "stripe" ? `url(#${id("stripe")})` : SCARF[outfit.scarf];
  const lookAt = look ? `translate(${look.x} ${look.y})` : undefined;
  const glove = outfit.gloves === "noel" ? "#e23b4e" : "#fff";

  const eyeWhite = (
    <>
      <ellipse cx="100" cy="96" rx="15" ry="17" fill="#fff" strokeWidth="3.5" {...stroke} />
      <ellipse cx="140" cy="96" rx="15" ry="17" fill="#fff" strokeWidth="3.5" {...stroke} />
    </>
  );
  const pupil = (cx: number, index: number) => (
    <g ref={pupilRef ? (el) => pupilRef(index, el) : undefined} transform={lookAt} className="spf-pupil">
      <circle cx={cx + 2} cy="99" r="10" fill={`url(#${id("eye")})`} />
      <circle cx={cx - 1.5} cy="95" r="3.8" fill="#fff" />
      <circle cx={cx + 6} cy="103" r="1.8" fill="#fff" />
    </g>
  );

  let eyes: React.ReactNode;
  switch (mood) {
    case "star":
      eyes = (
        <>
          {eyeWhite}
          <circle cx="101" cy="98" r="10" fill={`url(#${id("eye")})`} />
          <circle cx="141" cy="98" r="10" fill={`url(#${id("eye")})`} />
          <polygon points={star(101, 98, 7)} fill="#fff" />
          <polygon points={star(141, 98, 7)} fill="#fff" />
        </>
      );
      break;
    case "closed":
      eyes = <path d="M88 100 Q100 108 112 100 M128 100 Q140 108 152 100" fill="none" strokeWidth="4" {...stroke} />;
      break;
    case "happy":
      eyes = <path d="M88 102 Q100 86 112 102 M128 102 Q140 86 152 102" fill="none" strokeWidth="4.5" {...stroke} />;
      break;
    case "wink":
      eyes = (
        <>
          <path d="M88 102 Q100 88 112 102" fill="none" strokeWidth="4.5" {...stroke} />
          <ellipse cx="140" cy="96" rx="15" ry="17" fill="#fff" strokeWidth="3.5" {...stroke} />
          {pupil(140, 1)}
        </>
      );
      break;
    case "dizzy":
      eyes = (
        <g fill="none" strokeWidth="3.5" {...stroke}>
          <path className="spf-spiral" d="M100 96 a3 3 0 1 1 3 3 a6 6 0 1 1 -6 -6 a9 9 0 1 1 9 9" />
          <path className="spf-spiral" d="M140 96 a3 3 0 1 1 3 3 a6 6 0 1 1 -6 -6 a9 9 0 1 1 9 9" />
        </g>
      );
      break;
    default:
      eyes = (
        <g className="spf-lids">
          {eyeWhite}
          {pupil(100, 0)}
          {pupil(140, 1)}
        </g>
      );
  }

  let mouth: React.ReactNode;
  if (mood === "closed") mouth = <ellipse cx="120" cy="121" rx="4" ry="3" fill="#4a0d2c" />;
  else if (mood === "surprised") mouth = <ellipse cx="120" cy="122" rx="7" ry="9" fill="#4a0d2c" strokeWidth="3" {...stroke} />;
  else if (mood === "shy" || mood === "worried" || mood === "dizzy")
    mouth = <path d="M110 120 q5 -5 10 0 q5 5 10 0" fill="none" strokeWidth="3.5" {...stroke} />;
  else if (mood === "pout") mouth = <path d="M118 114 q7 3 0 6 q7 3 0 6" fill="none" strokeWidth="3.5" {...stroke} />;
  else if (mood === "wink")
    mouth = (
      <>
        <path d="M110 116 Q120 124 130 116" fill="none" strokeWidth="3.5" {...stroke} />
        <path d="M116 120 q4 12 9 0" fill="#ff7fae" stroke={D} strokeWidth="2.5" />
      </>
    );
  else if (pose === "read" || pose === "point") mouth = <path d="M112 118 Q120 125 128 118" fill="none" strokeWidth="3.5" {...stroke} />;
  else
    mouth = (
      <>
        <path d="M108 114 Q120 134 132 114 Z" fill="#4a0d2c" strokeWidth="3" {...stroke} />
        <path d="M113 124 Q120 130 127 124 Q120 120 113 124Z" fill="#ff7fae" />
      </>
    );

  const hand = (cx: number, thumb: number) => (
    <>
      <circle cx={cx} cy="160" r="11.5" fill={glove} strokeWidth="4" {...stroke} />
      <circle cx={thumb} cy="154" r="5" fill={glove} strokeWidth="3.5" {...stroke} />
      {outfit.gloves === "noel" && <path d={`M${cx - 10} 167 Q${cx} 174 ${cx + 10} 167`} fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />}
    </>
  );
  const leg = (left: boolean) => {
    const x = left ? 90 : 115;
    return (
      <g className={left ? "spf-leg-l" : "spf-leg-r"}>
        <rect x={x} y="162" width="15" height="22" rx="7" fill={cover.main} strokeWidth="4" {...stroke} />
        <path
          d={left ? "M84 192 C84 182 92 178 100 179 C108 180 110 186 109 192 Z" : "M111 192 C110 186 112 180 120 179 C128 178 136 182 136 192 Z"}
          fill={cover.shoe}
          strokeWidth="4"
          {...stroke}
        />
        <path d={left ? "M85 191 H108" : "M112 191 H135"} strokeWidth="4" {...stroke} />
        <path d={left ? "M89 186 Q92 182 97 182" : "M123 182 Q128 182 131 186"} fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".55" />
        {outfit.shoes === "noel" && <rect x={left ? 86 : 112} y="174" width="22" height="7" rx="3.5" fill="#fff" strokeWidth="3" {...stroke} />}
      </g>
    );
  };

  return (
    <g className="spf" data-pose={pose} data-face={mood}>
      <defs>
        <linearGradient id={id("body")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={cover.light} />
          <stop offset="1" stopColor={cover.main} />
        </linearGradient>
        <radialGradient id={id("eye")} cx=".45" cy=".4" r=".6">
          <stop offset="0" stopColor="#6a3aa0" />
          <stop offset="1" stopColor="#26093f" />
        </radialGradient>
        <pattern id={id("flake")} width="22" height="14" patternUnits="userSpaceOnUse">
          <path d="M8 3 v8 M4 7 h8 M5 4 l6 6 M11 4 l-6 6" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="18" cy="7" r="1.2" fill="#fff" />
        </pattern>
        <pattern id={id("stripe")} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="10" height="10" fill="#e0457b" />
          <rect width="5" height="10" fill="#fff" />
        </pattern>
      </defs>
      <ellipse className="spf-shadow" cx="110" cy="206" rx="52" ry="7" fill="#33094a" opacity=".13" />
      <g className="spf-whole">
        {pose === "run" && (
          <g className="spf-fx-speed" stroke="#a98be0" strokeWidth="4" strokeLinecap="round">
            <line x1="10" y1="120" x2="34" y2="120" />
            <line x1="4" y1="140" x2="30" y2="140" />
            <line x1="14" y1="160" x2="36" y2="160" />
          </g>
        )}
        {leg(true)}
        {leg(false)}
        <g className="spf-wing-l">
          <path d={WING} fill="#fff" strokeWidth="4" {...stroke} />
          <path d="M22 98 Q42 100 58 104 M30 116 Q44 114 58 112" fill="none" stroke="#c9b8ef" strokeWidth="3" strokeLinecap="round" />
        </g>
        <g transform="translate(220 0) scale(-1 1)">
          <g className="spf-wing-r">
            <path d={WING} fill="#fff" strokeWidth="4" {...stroke} />
            <path d="M22 98 Q42 100 58 104 M30 116 Q44 114 58 112" fill="none" stroke="#c9b8ef" strokeWidth="3" strokeLinecap="round" />
          </g>
        </g>

        <g className="spf-body">
          <rect x="92" y="34" width="40" height="18" rx="8" fill="#8fd0f5" strokeWidth="4" {...stroke} />
          <rect x="98" y="38" width="22" height="4" rx="2" fill="#fff" opacity=".7" />
          <rect x="58" y="46" width="108" height="124" rx="28" fill={`url(#${id("body")})`} strokeWidth="4" {...stroke} />
          <rect x="76" y="54" width="52" height="12" rx="6" fill="#fff" opacity=".18" />
          <rect x="50" y="52" width="24" height="114" rx="12" fill={cover.spine} strokeWidth="4" {...stroke} />
          <g fill="#f6c343" stroke={D} strokeWidth="2">
            {[76, 102, 128, 152].map((y) => (
              <circle key={y} cx="62" cy={y} r="4.5" />
            ))}
          </g>

          {eyes}
          {mood === "worried" && (
            <>
              <path d="M86 74 l22 6 M154 74 l-22 6" strokeWidth="4" {...stroke} />
              <path d="M160 70 q6 10 0 14 q-6 -4 0 -14z" fill="#bfe3ff" stroke={D} strokeWidth="2" />
            </>
          )}
          <ellipse className="spf-cheek" cx="88" cy="118" rx="9" ry="5.5" fill="#ff7fae" opacity=".75" />
          <ellipse className="spf-cheek" cx="152" cy="118" rx="9" ry="5.5" fill="#ff7fae" opacity=".75" />
          {mouth}

          <rect x="98" y="142" width="46" height="24" rx="4" fill="#fff" strokeWidth="3" {...stroke} />
          <path d="M105 150 h32 M105 158 h26" stroke="#a9cdf2" strokeWidth="3" strokeLinecap="round" />

          <Glasses id={outfit.glasses} />

          {outfit.scarf === "noel" ? (
            <>
              <path d={SCARF_BAND} fill="#e23b4e" strokeWidth="3.5" {...stroke} />
              <path d={SCARF_BAND} fill={`url(#${id("flake")})`} />
              <g className="spf-tail">
                <path d="M146 136 L164 134 L166 170 L148 172 Z" fill="#e23b4e" strokeWidth="3.5" {...stroke} />
                <path d="M156 146 v10 M151 151 h10 M152.5 147.5 l7 7 M159.5 147.5 l-7 7" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M150 172 v5 M155 172 v5 M160 171 v5 M165 171 v5" strokeWidth="2.5" {...stroke} />
              </g>
              <circle cx="112" cy="148" r="6.5" fill="#f6c343" strokeWidth="3" {...stroke} />
              <circle cx="112" cy="151" r="1.6" fill={D} />
            </>
          ) : scarfFill ? (
            <>
              <path d={SCARF_BAND} fill={scarfFill} strokeWidth="3.5" {...stroke} />
              <g className="spf-tail">
                <path d="M146 136 L164 134 L166 170 L148 172 Z" fill={scarfFill} strokeWidth="3.5" {...stroke} />
                <path d="M150 172 v5 M155 172 v5 M160 171 v5 M165 171 v5" strokeWidth="2.5" {...stroke} />
              </g>
            </>
          ) : null}

          <Hat id={outfit.hat} />

          {pose === "read" && (
            <g>
              <rect x="82" y="124" width="76" height="44" rx="5" fill="#2fa65a" strokeWidth="4" {...stroke} />
              <path d="M120 126 v40" strokeWidth="3" {...stroke} />
              <rect x="88" y="129" width="30" height="34" rx="2" fill="#fff" strokeWidth="2.5" {...stroke} />
              <rect className="spf-page" x="122" y="129" width="30" height="34" rx="2" fill="#fff" strokeWidth="2.5" {...stroke} />
              <path d="M93 137 h20 M93 145 h16 M93 153 h18" stroke="#e23b4e" strokeWidth="2.5" strokeLinecap="round" />
            </g>
          )}
          {pose === "sign" && (
            <g>
              <rect x="52" y="140" width="136" height="44" rx="10" fill="#f6c343" strokeWidth="4" {...stroke} />
              <text x="120" y="169" textAnchor="middle" fontWeight="800" fontSize="20" fill={D} style={{ fontFamily: "inherit" }}>
                {sign}
              </text>
            </g>
          )}
        </g>

        <g className="spf-arm-l">
          <path d="M64 128 Q50 140 44 156" fill="none" stroke={D} strokeWidth="17" strokeLinecap="round" />
          <path d="M64 128 Q50 140 44 156" fill="none" stroke={cover.main} strokeWidth="10" strokeLinecap="round" />
          {hand(42, 33)}
        </g>
        <g className="spf-arm-r">
          {handsFree && (
            <g className="spf-held">
              <Held id={outfit.held} />
            </g>
          )}
          <path d="M156 128 Q170 140 176 156" fill="none" stroke={D} strokeWidth="17" strokeLinecap="round" />
          <path d="M156 128 Q170 140 176 156" fill="none" stroke={cover.main} strokeWidth="10" strokeLinecap="round" />
          {hand(178, 187)}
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
          <rect x="84" y="36" width="56" height="18" rx="4" fill="#24123a" strokeWidth="3" {...stroke} />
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

function Glasses({ id }: { id: PilotOutfit["glasses"] }) {
  switch (id) {
    case "round":
      return (
        <g>
          <circle cx="100" cy="96" r="19" fill="rgba(255,255,255,.15)" strokeWidth="3.5" {...stroke} />
          <circle cx="140" cy="96" r="19" fill="rgba(255,255,255,.15)" strokeWidth="3.5" {...stroke} />
          <path d="M118 94 Q120 90 122 94" fill="none" strokeWidth="3" {...stroke} />
        </g>
      );
    case "sun":
      return (
        <g>
          <rect x="81" y="83" width="36" height="25" rx="9" fill="#24123a" strokeWidth="3" {...stroke} />
          <rect x="123" y="83" width="36" height="25" rx="9" fill="#24123a" strokeWidth="3" {...stroke} />
          <path d="M117 92 h6" strokeWidth="3" {...stroke} />
          <path d="M87 89 l10 0 M129 89 l10 0" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".6" />
        </g>
      );
    case "star":
      return (
        <g fill="#ff8fb6" fillOpacity=".85" strokeWidth="3" {...stroke}>
          <polygon points={star(100, 96, 21)} />
          <polygon points={star(140, 96, 21)} />
        </g>
      );
    default:
      return null;
  }
}

function Held({ id }: { id: PilotOutfit["held"] }) {
  switch (id) {
    case "page":
      return (
        <g className="spf-flip">
          <rect x="176" y="128" width="30" height="38" rx="3" fill="#fff" strokeWidth="3" {...stroke} />
          <path d="M181 137 h20 M181 145 h16 M181 153 h18" stroke="#d5ddf8" strokeWidth="3" strokeLinecap="round" />
        </g>
      );
    case "pencil":
      return (
        <g transform="rotate(-50 186 150)">
          <rect x="160" y="143" width="52" height="13" rx="3" fill="#f6c343" strokeWidth="3" {...stroke} />
          <path d="M212 143 L227 149.5 L212 156 Z" fill="#fde2b8" strokeWidth="3" {...stroke} />
          <rect x="152" y="143" width="10" height="13" rx="2" fill="#ff8fb6" strokeWidth="3" {...stroke} />
        </g>
      );
    case "mug":
      return (
        <g>
          <rect x="172" y="136" width="30" height="28" rx="5" fill="#fff" strokeWidth="3" {...stroke} />
          <path d="M202 142 q10 0 10 8 q0 8 -10 8" fill="none" strokeWidth="3" {...stroke} />
          <rect x="176" y="140" width="22" height="6" fill="#a0673c" />
          <path className="spf-steam" d="M181 130 q-4 -6 0 -10 M191 130 q-4 -6 0 -10" fill="none" stroke="#a39db3" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );
    case "trophy":
      return (
        <g>
          <path d="M172 130 h30 v11 q0 15 -15 15 q-15 0 -15 -15 Z" fill="#f6c343" strokeWidth="3" {...stroke} />
          <path d="M172 134 q-9 0 -9 7 q0 6 9 6 M202 134 q9 0 9 7 q0 6 -9 6" fill="none" strokeWidth="3" {...stroke} />
          <rect x="179" y="156" width="16" height="8" rx="2" fill="#c98d4f" strokeWidth="3" {...stroke} />
        </g>
      );
    case "gift":
      return (
        <g>
          <rect x="168" y="132" width="36" height="32" rx="4" fill="#2fa65a" strokeWidth="4" {...stroke} />
          <rect x="165" y="126" width="42" height="11" rx="3" fill="#3cbf6c" strokeWidth="4" {...stroke} />
          <rect x="183" y="126" width="7" height="38" fill="#e23b4e" stroke={D} strokeWidth="2.5" />
          <path d="M186 126 C172 112 170 124 186 126 C200 112 202 124 186 126Z" fill="#e23b4e" strokeWidth="3" {...stroke} />
        </g>
      );
    case "cane":
      return (
        <g fill="none">
          <path d="M182 186 L182 136 Q182 120 194 120 Q206 120 206 134" stroke={D} strokeWidth="12" strokeLinecap="round" />
          <path d="M182 186 L182 136 Q182 120 194 120 Q206 120 206 134" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
          <path d="M182 186 L182 136 Q182 120 194 120 Q206 120 206 134" stroke="#e23b4e" strokeWidth="6" strokeDasharray="6 6" />
        </g>
      );
    default:
      return null;
  }
}
