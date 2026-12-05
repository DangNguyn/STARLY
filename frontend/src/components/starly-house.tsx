"use client";

/*
 * Nhà của Starly trên thanh bên (01/12/2026):
 * - StarlyHouseArt: ngôi nhà theo kiểu Starly (mái nâu như đầu khỉ, tai khỉ, cửa sổ như cặp kính,
 *   ống khói bút chì, sao trên đỉnh, giỏ chuối), tô sáng tối cho có khối 3D.
 * - StarlyPeek: rê chuột vào thẻ thì Starly (khỉ 3D, /mascot/starly.glb) ló đầu từ góc dưới phải,
 *   diễn từng cảnh cách nhau ~6,5 giây (vẫy tay → chuối rơi trúng đầu → ăn chuối → nháy mắt → ngáp → thả tim);
 *   rời chuột thì ở lại 5–8 giây rồi thụp xuống.
 * Khỉ 3D (~5,4 MB) tải ngầm sau khi trang rảnh vài giây. Trong lúc chưa tải xong (mạng chậm) hoặc máy
 *   không chạy được WebGL, các cảnh vẫn diễn bằng ảnh dựng sẵn /mascot/peek/*.png (có ảnh há miệng khi ăn).
 * Động tác PeekWave/Bonk/Eat/Yawn và miệng há nằm sẵn trong file GLB (tạo từ file khỉ của nhóm).
 */
import { useEffect, useRef } from "react";

export function StarlyHouseArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 140 112" aria-hidden="true">
      <defs>
        <radialGradient id="shRoof" cx=".36" cy=".22" r=".95"><stop offset="0" stopColor="#ecc096"/><stop offset=".35" stopColor="#c88a57"/><stop offset=".75" stopColor="#a0623a"/><stop offset="1" stopColor="#7c4724"/></radialGradient>
        <linearGradient id="shRoofEdge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8a5029"/><stop offset="1" stopColor="#5e3216"/></linearGradient>
        <radialGradient id="shEar" cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#e3ae7e"/><stop offset=".6" stopColor="#ad6d3f"/><stop offset="1" stopColor="#7c4724"/></radialGradient>
        <radialGradient id="shEarIn" cx=".6" cy=".65" r=".7"><stop offset="0" stopColor="#ffe2bf"/><stop offset="1" stopColor="#dca476"/></radialGradient>
        <linearGradient id="shWall" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#ead2a8"/><stop offset=".3" stopColor="#fff8ea"/><stop offset=".7" stopColor="#fbeed6"/><stop offset="1" stopColor="#dcbf90"/></linearGradient>
        <linearGradient id="shWallV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6b3a1a" stopOpacity=".35"/><stop offset=".18" stopColor="#6b3a1a" stopOpacity="0"/><stop offset=".85" stopColor="#6b3a1a" stopOpacity="0"/><stop offset="1" stopColor="#6b3a1a" stopOpacity=".18"/></linearGradient>
        <linearGradient id="shDoor" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#6fa3ff"/><stop offset=".45" stopColor="#4b82f0"/><stop offset="1" stopColor="#2c5bc4"/></linearGradient>
        <linearGradient id="shFrame" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffe08a"/><stop offset=".5" stopColor="#f2b92a"/><stop offset="1" stopColor="#c98a00"/></linearGradient>
        <radialGradient id="shWin" cx=".35" cy=".3" r=".85"><stop offset="0" stopColor="#fffdf0"/><stop offset=".4" stopColor="#ffe7a0"/><stop offset=".85" stopColor="#f0b84a"/><stop offset="1" stopColor="#b9781a"/></radialGradient>
        <radialGradient id="shGrass" cx=".5" cy=".25" r=".8"><stop offset="0" stopColor="#b4efbd"/><stop offset=".6" stopColor="#6cc97f"/><stop offset="1" stopColor="#3e9a58"/></radialGradient>
        <radialGradient id="shBush" cx=".35" cy=".3" r=".75"><stop offset="0" stopColor="#c8f5cf"/><stop offset=".6" stopColor="#6cc97f"/><stop offset="1" stopColor="#3e9a58"/></radialGradient>
        <linearGradient id="shLeaf" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#4caa63"/><stop offset=".5" stopColor="#9be08f"/><stop offset="1" stopColor="#3f9f5a"/></linearGradient>
        <linearGradient id="shBan" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff6b0"/><stop offset=".5" stopColor="#ffd43b"/><stop offset="1" stopColor="#e09a00"/></linearGradient>
        <linearGradient id="shPen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#e8a400"/><stop offset=".3" stopColor="#ffe066"/><stop offset=".6" stopColor="#ffc21a"/><stop offset="1" stopColor="#c98500"/></linearGradient>
        <linearGradient id="shMetal" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#9aa0ad"/><stop offset=".35" stopColor="#f1f3f7"/><stop offset="1" stopColor="#8c93a1"/></linearGradient>
        <radialGradient id="shEraser" cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#ffc0d2"/><stop offset="1" stopColor="#e5658e"/></radialGradient>
        <linearGradient id="shBasket" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#a5672f"/><stop offset=".4" stopColor="#d9a066"/><stop offset="1" stopColor="#93582a"/></linearGradient>
        <linearGradient id="shStep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6e6c8"/><stop offset="1" stopColor="#c9a878"/></linearGradient>
        <filter id="shSoft" x="-15%" y="-15%" width="130%" height="140%"><feDropShadow dx="1" dy="3" stdDeviation="2" floodColor="#3d3f8f" floodOpacity=".22"/></filter>
        <filter id="shBlur"><feGaussianBlur stdDeviation="1.6"/></filter>
      </defs>
      {/* lá chuối phía sau */}
      <path d="M14 98 C4 70 10 44 30 30 C26 52 24 74 22 98 Z" fill="url(#shLeaf)" opacity=".9"/>
      <path d="M16 96 C14 74 18 52 28 34" stroke="#2f7d45" strokeWidth="1.2" fill="none" opacity=".6"/>
      <path d="M108 98 C120 78 122 60 114 44 C110 62 106 80 102 98 Z" fill="url(#shLeaf)" opacity=".75"/>
      <ellipse cx="62" cy="104" rx="56" ry="7" fill="url(#shGrass)"/>
      {/* bóng đổ dưới chân nhà */}
      <ellipse cx="64" cy="101.5" rx="42" ry="4.5" fill="#1f5a33" opacity=".35" filter="url(#shBlur)"/>
      <g filter="url(#shSoft)">
        {/* ống khói bút chì (hình trụ) */}
        <g transform="rotate(8 92 30)">
          <rect x="87.5" y="14" width="9" height="26" rx="2" fill="url(#shPen)"/>
          <path d="M90.5 16 V38" stroke="#fff6c0" strokeWidth="1.3" opacity=".75"/>
          <rect x="87.3" y="10" width="9.4" height="5" rx="1" fill="url(#shMetal)"/>
          <path d="M87.5 12.5 h9" stroke="#7d8492" strokeWidth=".5"/>
          <rect x="87.5" y="4.5" width="9" height="6.5" rx="3.5" fill="url(#shEraser)"/>
          <ellipse cx="90.5" cy="6.5" rx="1.6" ry="1" fill="#fff" opacity=".7"/>
        </g>
        {/* tai khỉ (khối cầu) */}
        <circle cx="20" cy="50" r="10" fill="url(#shEar)"/><circle cx="20.6" cy="50.6" r="5.6" fill="url(#shEarIn)"/>
        <circle cx="104" cy="50" r="10" fill="url(#shEar)"/><circle cx="103.4" cy="50.6" r="5.6" fill="url(#shEarIn)"/>
        {/* tường: khối trụ bo tròn, sáng giữa tối hai bên */}
        <rect x="24" y="50" width="76" height="50" rx="14" fill="url(#shWall)"/>
        <rect x="24" y="50" width="76" height="50" rx="14" fill="url(#shWallV)"/>
        {/* bóng mái đổ xuống tường */}
        <path d="M26 58 C34 56 40 60 46 61 C52 57 58 56 62 58 C68 56 74 57 80 61 C86 58 92 56 100 59 V67 C90 64 80 66 62 66 C44 66 34 64 24 67 Z" fill="#7a4520" opacity=".2" filter="url(#shBlur)"/>
        {/* độ dày mép mái */}
        <path d="M18 62.5 C24 58.5 30 56.5 38 58.5 C46 52.5 54 51.5 62 54.5 C70 51.5 78 52.5 86 58.5 C94 56.5 100 58.5 106 62.5 L106 60 C100 56 94 54 86 56 C78 50 70 49 62 52 C54 49 46 50 38 56 C30 54 24 56 18 60 Z" fill="url(#shRoofEdge)"/>
        {/* mái tròn như đầu Starly, tô như khối cầu */}
        <path d="M18 60 C18 30 38 13 62 13 C86 13 106 30 106 60 C100 56 94 54 86 56 C78 50 70 49 62 52 C54 49 46 50 38 56 C30 54 24 56 18 60 Z" fill="url(#shRoof)"/>
        <path d="M28 42 C33 28 44 20 57 18" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".35"/>
        <ellipse cx="44" cy="27" rx="5" ry="2.6" transform="rotate(-30 44 27)" fill="#fff" opacity=".45"/>
        <path d="M96 30 C102 38 105 46 105 56" stroke="#5e3216" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".18"/>
        {/* hai cửa sổ thụt vào, khung vàng nổi như cặp kính */}
        <path d="M46.5 71 Q62 66 77.5 71" stroke="url(#shFrame)" strokeWidth="2.8" fill="none" strokeLinecap="round"/>
        <path d="M47 72.4 Q62 67.6 77 72.4" stroke="#8a5a00" strokeWidth=".8" fill="none" opacity=".35"/>
        <g>
          <circle cx="40" cy="73" r="9.3" fill="url(#shFrame)"/>
          <circle cx="40" cy="73" r="6.8" fill="#9b6414"/>
          <circle cx="40.6" cy="73.7" r="6.4" fill="url(#shWin)"/>
          <path d="M33.5 71 A7 7 0 0 1 40 66" stroke="#fff" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity=".8"/>
          <circle cx="37.8" cy="71" r="1.6" fill="#fff"/>
        </g>
        <g>
          <circle cx="84" cy="73" r="9.3" fill="url(#shFrame)"/>
          <circle cx="84" cy="73" r="6.8" fill="#9b6414"/>
          <circle cx="84.6" cy="73.7" r="6.4" fill="url(#shWin)"/>
          <path d="M77.5 71 A7 7 0 0 1 84 66" stroke="#fff" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity=".8"/>
          <circle cx="81.8" cy="71" r="1.6" fill="#fff"/>
        </g>
        {/* cửa: khung dày + cánh cửa thụt vào */}
        <path d="M51 100 V83.5 Q51 73 62 73 Q73 73 73 83.5 V100 Z" fill="#d8bb8c"/>
        <path d="M53 100 V84 Q53 75 62 75 Q71 75 71 84 V100 Z" fill="#1f418f"/>
        <path d="M54 100 V84.5 Q54 76.5 62.5 76.5 Q71 76.5 71 84.5 V100 Z" fill="url(#shDoor)"/>
        <path d="M57 97 V85.5 Q57 80 62 79.5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" opacity=".45"/>
        <path d="M62.5 79 V99" stroke="#2c5bc4" strokeWidth=".7" opacity=".5"/>
        <circle cx="67" cy="89" r="2.3" fill="url(#shFrame)"/><circle cx="66.3" cy="88.3" r=".7" fill="#fff"/>
        {/* bậc thềm có độ dày */}
        <rect x="48" y="100" width="28" height="3.5" rx="1.75" fill="#b8956a"/>
        <rect x="48" y="97.5" width="28" height="4" rx="2" fill="url(#shStep)"/>
        {/* giỏ chuối */}
        <g transform="translate(29 85)">
          <path d="M3 6 c-2 -5 0 -9 4 -10 c-1 4 -1 7 0 10z" fill="url(#shBan)" stroke="#a46a00" strokeWidth=".7"/>
          <path d="M7 6 c0 -6 3 -9 7 -9 c-2 3 -3 6 -3 9z" fill="url(#shBan)" stroke="#a46a00" strokeWidth=".7"/>
          <path d="M11 6 c2 -5 6 -7 9 -6 c-3 2 -4 4 -5 6z" fill="url(#shBan)" stroke="#a46a00" strokeWidth=".7"/>
          <ellipse cx="10" cy="6" rx="10.5" ry="2" fill="#6e3f17"/>
          <path d="M-.5 6 h21 l-2.2 9 q-8.3 2.2 -16.6 0z" fill="url(#shBasket)"/>
          <path d="M1.5 9 h17 M2.5 12 h15" stroke="#7a461c" strokeWidth=".7" opacity=".7"/>
          <path d="M-.5 6 a10.5 2 0 0 0 21 0" stroke="#e9b77c" strokeWidth="1" fill="none"/>
        </g>
        {/* sao vàng có mặt vát */}
        <path d="M62 0.8 L64.9 6.8 L71.5 7.6 L66.6 12 L68 18.5 L62 15.2 L56 18.5 L57.4 12 L52.5 7.6 L59.1 6.8 Z" fill="#e0a514" stroke="#b07a00" strokeWidth=".7" strokeLinejoin="round"/>
        <path d="M62 0.8 L64.9 6.8 L62 10.5 Z M71.5 7.6 L66.6 12 L62 10.5 Z M52.5 7.6 L59.1 6.8 L62 10.5 Z" fill="#fff0a0"/>
        <path d="M64.9 6.8 L71.5 7.6 L62 10.5 Z M56 18.5 L57.4 12 L62 10.5 Z M59.1 6.8 L62 0.8 L62 10.5 Z" fill="#ffd33f"/>
        <path d="M66.6 12 L68 18.5 L62 15.2 L62 10.5 Z M62 15.2 L56 18.5 L62 10.5 Z" fill="#d6950a"/>
      </g>
      <circle cx="12" cy="99" r="6" fill="url(#shBush)"/><circle cx="20" cy="102" r="4.5" fill="url(#shBush)"/>
      <circle cx="11" cy="96" r="1.5" fill="#ff8fb5"/><circle cx="18" cy="99" r="1.2" fill="#fff"/>
    </svg>
  );
}

/* ?v=2: file đã nén (05/12/2026). Thay file .glb thì tăng số này để trình duyệt tải bản mới */
const MODEL_SRC = "/mascot/starly.glb?v=2";
/* Ảnh tĩnh cùng khung hình với khỉ 3D (dùng khi 3D chưa sẵn sàng) */
type PeekStill = "idle" | "wave" | "dizzy" | "eatopen" | "eatshut" | "wink" | "yawn" | "love";
const PEEK_STILL = (name: PeekStill) => `/mascot/peek/${name}.png`;
const PRELOAD_AFTER_MS = 2500;
const VIEWER_SRC = "/mascot/model-viewer.min.js";

/* Nạp model-viewer (web component) một lần, khi cần */
let viewerScript: Promise<void> | null = null;
export function loadViewer() {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.customElements?.get("model-viewer")) return Promise.resolve();
  if (!viewerScript) {
    viewerScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.type = "module";
      script.src = VIEWER_SRC;
      script.onload = () => resolve();
      script.onerror = () => {
        viewerScript = null;
        reject(new Error("model-viewer"));
      };
      document.head.appendChild(script);
    });
  }
  return viewerScript.then(() => window.customElements.whenDefined("model-viewer").then(() => undefined));
}

type Viewer = HTMLElement & {
  animationName: string;
  currentTime: number;
  duration: number;
  updateComplete: Promise<unknown>;
  play: (options?: { repetitions?: number }) => void;
  pause: () => void;
};

const BANANA =
  '<svg viewBox="0 0 40 40"><defs><linearGradient id="spBnY" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff39a"/><stop offset=".55" stop-color="#ffd43b"/><stop offset="1" stop-color="#f0a500"/></linearGradient></defs><path d="M8 10c-3 12 4 25 21 25 4 0 7-1 8-3-1-1-3-1-6-1C19 31 12 22 12 10z" fill="url(#spBnY)" stroke="#9a5b00" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 16c1 8 7 14 16 16" fill="none" stroke="#fff8c4" stroke-width="2" stroke-linecap="round" opacity=".8"/><path d="M8 10l-1-5 5 1 0 4z" fill="#7a4a12" stroke="#5a3408" stroke-width="1"/><circle cx="37" cy="32" r="1.6" fill="#5a3408"/></svg>';
const PEELED =
  '<svg viewBox="0 0 40 52"><defs><linearGradient id="spBnY2" x1="0" x2="1"><stop offset="0" stop-color="#ffe66d"/><stop offset="1" stop-color="#f0b000"/></linearGradient></defs><path d="M14 8c-3 0-5 4-5 12v12h22V20c0-8-2-12-5-12z" fill="#fff6d1" stroke="#c9a54a" stroke-width="1.4"/><path d="M9 30c-5 2-7 8-6 14 4-1 7-4 9-9zM31 30c5 2 7 8 6 14-4-1-7-4-9-9z" fill="#ffd43b" stroke="#9a5b00" stroke-width="1.4" stroke-linejoin="round"/><path d="M11 30h18l1 14c-3 5-17 5-20 0z" fill="url(#spBnY2)" stroke="#9a5b00" stroke-width="1.4"/><path d="M19 46l1 5 2-5" fill="#7a4a12"/></svg>';

type SceneKey = "wave" | "bonk" | "eat" | "wink" | "yawn" | "love";
const ROTATION: SceneKey[] = ["bonk", "eat", "wink", "yawn", "love"];
const SCENE_GAP = 6500;

/*
 * Starly ló đầu ở góc dưới phải thẻ Nhà. `hovering` do thẻ cha báo (rê chuột / chạm).
 * Làm bằng DOM trực tiếp (giống bản demo) vì model-viewer là web component và các hiệu ứng là phần tử tạm.
 */
export function StarlyPeek({ hovering, poke }: { hovering: boolean; poke: number }) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const engine = useRef<ReturnType<typeof createEngine> | null>(null);

  useEffect(() => {
    if (!rootRef.current) return;
    const created = createEngine(rootRef.current);
    engine.current = created;
    return () => {
      created.destroy();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    if (hovering) engine.current?.enter();
    else engine.current?.leave();
  }, [hovering]);

  useEffect(() => {
    if (poke) engine.current?.tap();
  }, [poke]);

  return (
    <span ref={rootRef} className="sp-starly-peek" aria-hidden="true">
      <span className="sp-starly-who">
        <span className="sp-starly-wig">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PEEK_STILL("idle")} alt="" className="sp-starly-ph" />
          <span className="sp-starly-fx" />
        </span>
      </span>
    </span>
  );
}

function createEngine(root: HTMLElement) {
  const card = root.closest(".sp-house-card") as HTMLElement | null;
  const wig = root.querySelector(".sp-starly-wig") as HTMLElement;
  const fx = root.querySelector(".sp-starly-fx") as HTMLElement;
  const still = root.querySelector(".sp-starly-ph") as HTMLImageElement;
  let viewer: Viewer | null = null;
  let ready = false;
  let up = false;
  let hovering = false;
  let rot = 0;
  let downTimer = 0;
  let blinkTimer = 0;
  let timers: number[] = [];
  let dead = false;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const showStill = (name: PeekStill) => {
    if (still) still.src = PEEK_STILL(name);
  };
  // Nạp sẵn ảnh tĩnh của các cảnh (nhẹ, ~250 KB) để đổi ảnh không bị nháy
  (["wave", "dizzy", "eatopen", "eatshut", "wink", "yawn", "love"] as PeekStill[]).forEach((name) => {
    const img = new Image();
    img.src = PEEK_STILL(name);
  });

  const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
  const add = (cls: string, html: string, ms: number, style?: string) => {
    const el = document.createElement("span");
    el.className = cls;
    el.innerHTML = html;
    if (style) el.setAttribute("style", style);
    fx.appendChild(el);
    window.setTimeout(() => el.remove(), ms);
    return el;
  };
  const say = (text: string) => add("sp-starly-say", text, 2400);
  /* Khi chưa có khỉ 3D: diễn bằng ảnh tĩnh; [thời điểm ms, ảnh] rồi về ảnh đứng */
  const STILLS: Record<string, [number, PeekStill][]> = {
    PeekWave: [[0, "wave"], [3000, "idle"]],
    Bonk: [[700, "dizzy"], [4300, "idle"]],
    Eat: [[0, "eatshut"], [200, "eatopen"], [1020, "eatshut"], [1400, "eatopen"], [2220, "eatshut"], [2600, "eatopen"], [3420, "eatshut"], [4400, "idle"]],
    Wink: [[0, "wink"], [2000, "idle"]],
    Yawn: [[200, "yawn"], [3000, "idle"]],
    Love: [[0, "love"], [3000, "idle"]],
  };
  const clip = (name: string) => {
    if (!viewer || !ready) {
      (STILLS[name] || []).forEach(([at, frame]) => later(at, () => showStill(frame)));
      return;
    }
    if (reduced) return;
    // Chạy lặp rồi chuyển sang chớp mắt trước khi hết vòng: model-viewer hoà hai động tác, không bị giật về tư thế gốc
    const current = viewer;
    window.clearTimeout(blinkTimer);
    current.animationName = name;
    current.updateComplete.then(() => {
      current.play({ repetitions: Infinity });
      const seconds = Number(current.duration) > 0 ? Number(current.duration) : 2;
      blinkTimer = window.setTimeout(() => {
        if (!up || viewer !== current) return;
        current.animationName = "Blink";
        current.updateComplete.then(() => current.play({ repetitions: Infinity }));
      }, Math.max(0.8, seconds - 0.5) * 1000);
    });
  };

  const SCENES: Record<SceneKey, () => void> = {
    wave: () => {
      clip("PeekWave");
      say("Chào bạn! 👋");
    },
    bonk: () => {
      clip("Bonk");
      add("sp-starly-ban-fall", BANANA, 1500);
      later(720, () => {
        add("sp-starly-bonk", "BỐP!", 600);
        say("Ui da… 😵");
        add("sp-starly-dizzy", "<i>⭐</i><i>💫</i><i>⭐</i>", 3200);
      });
    },
    eat: () => {
      clip("Eat");
      add("sp-starly-ban-eat", `<span class="sp-starly-lift">${PEELED}</span>`, 4300);
      [900, 2100, 3300].forEach((t) =>
        later(t, () => {
          for (let k = 0; k < 3; k++) add("sp-starly-crumb", "", 700, `--dx:${(k - 1) * 9}px`);
        })
      );
      later(3500, () => say("Ngon quá! 🍌"));
    },
    wink: () => {
      clip("Wink");
      later(400, () => add("sp-starly-emo", "✨", 1600));
      say("Học tiếp nha!");
    },
    yawn: () => {
      clip("Yawn");
      later(600, () => add("sp-starly-zzz", "Oáp… z z", 2000));
    },
    love: () => {
      clip("Love");
      [0, 500, 1000].forEach((t) => later(t, () => add("sp-starly-emo", "💖", 1600, `left:${4 + t / 40}px`)));
    },
  };

  const run = (key: SceneKey) => SCENES[key]();
  const stopShow = () => {
    timers.forEach((id) => window.clearTimeout(id));
    timers = [];
    fx.innerHTML = "";
    showStill("idle");
  };
  const startShow = () => {
    run("wave");
    const loop = () => {
      run(ROTATION[rot++ % ROTATION.length]);
      later(SCENE_GAP, loop);
    };
    later(SCENE_GAP, loop);
  };

  const ensureViewer = () => {
    if (viewer) return;
    loadViewer()
      .then(() => {
        if (dead || viewer) return;
        const el = document.createElement("model-viewer") as Viewer;
        const attrs: Record<string, string> = {
          loading: "eager",
          "camera-orbit": "0deg 78deg 3.9m",
          "camera-target": "0m 1.4m 0m",
          "field-of-view": "30deg",
          "interaction-prompt": "none",
          "shadow-intensity": "0",
          "disable-zoom": "",
          "disable-pan": "",
          "disable-tap": "",
          "animation-crossfade-duration": "500",
          alt: "Starly",
        };
        Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
        // Ẩn thanh tiến trình mặc định của model-viewer (đã có ảnh tĩnh thay thế)
        const bar = document.createElement("div");
        bar.setAttribute("slot", "progress-bar");
        el.appendChild(bar);
        el.addEventListener("load", () => {
          ready = true;
          root.classList.add("is-ready");
          if (up) {
            const current = el;
            current.animationName = "Blink";
            current.updateComplete.then(() => current.play());
          }
        });
        el.addEventListener("error", (event) => {
          // Không tải / không vẽ được khỉ 3D (mạng, WebGL bị tắt…): giữ ảnh tĩnh, các cảnh vẫn diễn
          console.warn("Starly 3D chưa tải được, dùng ảnh tĩnh:", (event as unknown as CustomEvent).detail);
        });
        wig.insertBefore(el, fx);
        el.setAttribute("src", MODEL_SRC);
        viewer = el;
      })
      .catch(() => {
        /* không tải được khỉ 3D: giữ ảnh tĩnh */
      });
  };

  const popUp = () => {
    window.clearTimeout(downTimer);
    ensureViewer();
    if (!up) {
      up = true;
      card?.classList.add("is-peeking");
      startShow();
    }
  };
  const scheduleDown = () => {
    window.clearTimeout(downTimer);
    downTimer = window.setTimeout(() => {
      if (hovering) return;
      up = false;
      card?.classList.remove("is-peeking");
      stopShow();
      viewer?.pause();
    }, 5000 + Math.random() * 3000);
  };

  // Tải ngầm khỉ 3D khi trang đã rảnh, để lúc rê chuột là có ngay
  const preload = window.setTimeout(() => ensureViewer(), PRELOAD_AFTER_MS);

  return {
    enter() {
      hovering = true;
      popUp();
    },
    leave() {
      if (!hovering) return;
      hovering = false;
      scheduleDown();
    },
    tap() {
      popUp();
      if (!hovering) scheduleDown();
    },
    destroy() {
      dead = true;
      window.clearTimeout(preload);
      window.clearTimeout(blinkTimer);
      stopShow();
      window.clearTimeout(downTimer);
      viewer?.remove();
      card?.classList.remove("is-peeking");
    },
  };
}
