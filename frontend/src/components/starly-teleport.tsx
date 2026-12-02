"use client";

/*
 * Starly dịch chuyển kiểu ninja giữa khung chào (trên) và Góc đọc dưới gốc chuối (02/12/2026).
 * - useStarlyTeleport: cứ 60–90 giây Starly nhún, kết ấn, bật xoay (clip NinjaOut) rồi biến trong khói,
 *   khói hiện ở chỗ kia và Starly xoay đáp xuống (NinjaIn), vẫy tay. Ở Góc đọc khoảng 40 giây thì về.
 *   Không chạy khi: cho Starly nghỉ, giảm chuyển động, màn < 1024px (Góc đọc bị ẩn), tab ẩn, đang rê chuột lên Starly.
 * - smoke(): khói vẽ trên canvas: các làn khói mảnh từ nhiễu, đi theo dòng xoáy, toả ngang là là rồi tan.
 * - StarlyNook: Góc đọc với cây chuối, Starly 3D đọc sách → ngó quanh → chuối rụng → giật mình → ăn → ngủ gật.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { tx } from "@/lib/i18n";
import StarlyModel from "@/components/starly-model";

export type StarlySpot = "top" | "nook";
export type StarlyCue = { spot: StarlySpot; clip: string; line?: string; n: number };

const STAY_TOP_MS: [number, number] = [60000, 90000];
const STAY_NOOK_MS = 40000;
const WIDE = "(min-width: 1024px)";
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/* ---------------- Khói ---------------- */

let puffs: HTMLCanvasElement[] | undefined;
// Đốm khói tạo một lần: nhiễu fBm nhiều tầng, tương phản cao → sợi khói có lỗ thủng, mép loang
function makePuffs() {
  return [1, 2, 3, 4].map((seed) => {
    const N = 96;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = N;
    const g = canvas.getContext("2d");
    if (!g) return canvas;
    const img = g.createImageData(N, N);
    const rnd = (x: number, y: number, o: number) => {
      const t = Math.sin(x * 127.1 + y * 311.7 + o * 74.7 + seed * 19.3) * 43758.5453;
      return t - Math.floor(t);
    };
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const noise = (x: number, y: number, o: number) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = smooth(x - xi), yf = smooth(y - yi);
      const a = rnd(xi, yi, o), b = rnd(xi + 1, yi, o), c = rnd(xi, yi + 1, o), d = rnd(xi + 1, yi + 1, o);
      return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
    };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const nx = x / N, ny = y / N, r = Math.hypot(nx - 0.5, ny - 0.5) * 2;
      let f = 0, amp = 0.55, fr = 3;
      for (let o = 0; o < 4; o++) { f += noise(nx * fr, ny * fr, o) * amp; amp *= 0.5; fr *= 2.1; }
      const fall = Math.max(0, 1 - r * (1.1 - f * 0.5));
      const e = Math.min(1, Math.max(0, (f - 0.38) / 0.4));
      const i = (y * N + x) * 4, shade = 238 - (1 - f) * 34;
      img.data[i] = shade - 6; img.data[i + 1] = shade - 8; img.data[i + 2] = shade + 10;
      img.data[i + 3] = Math.pow(fall, 1.4) * e * e * (3 - 2 * e) * 255;
    }
    g.putImageData(img, 0, 0);
    return canvas;
  });
}

export function smoke(spot: HTMLElement | null) {
  if (!spot) return;
  puffs ??= makePuffs();
  const W = 460, H = 260, dpr = Math.min(2, window.devicePixelRatio || 1);
  const canvas = document.createElement("canvas");
  canvas.className = "sp-smoke";
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const g = canvas.getContext("2d");
  if (!g) return;
  g.scale(dpr, dpr);
  const ox = W / 2, oy = H - 70; // gốc khói: chân Starly
  const parts = Array.from({ length: 22 }, (_, k) => {
    const side = k % 2 ? 1 : -1;
    return {
      x: ox + (Math.random() - 0.5) * 36, y: oy - Math.random() * 60,
      vx: side * (60 + Math.random() * 160) * (k < 4 ? 0.25 : 1), // vài làn ở giữa, còn lại toả ngang
      vy: -(14 + Math.random() * 40),
      size: 9 + Math.random() * 10, grow: 1.2 + Math.random() * 0.8,
      phase: Math.random() * 6.28, trail: [] as [number, number][],
      img: puffs![k % puffs!.length], delay: Math.random() * 0.12, life: 1.9 + Math.random() * 0.7,
    };
  });
  spot.append(canvas);
  const t0 = performance.now();
  let last = t0;
  const frame = (now: number) => {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)), t = (now - t0) / 1000;
    last = now;
    g.clearRect(0, 0, W, H);
    let alive = 0;
    for (const p of parts) {
      const age = t - p.delay;
      if (age < 0) { alive++; continue; }
      const k = age / p.life;
      if (k >= 1) continue;
      alive++;
      // dòng xoáy: vận tốc lệch theo trường sin/cos → làn khói cuộn uốn lượn; lực cản làm chậm dần
      const swirl = Math.sin(p.y * 0.05 + t * 2.4 + p.phase) * 30, lift = Math.cos(p.x * 0.035 + t * 1.9 + p.phase) * 16;
      p.vx *= Math.pow(0.32, dt);
      p.vy *= Math.pow(0.5, dt);
      p.x += (p.vx + swirl) * dt;
      p.y += (p.vy + lift - 6) * dt;
      p.trail.unshift([p.x, p.y]);
      if (p.trail.length > 14) p.trail.pop();
      const size = p.size * (0.5 + (1 - Math.pow(1 - k, 2)) * p.grow);
      const a = k < 0.1 ? k / 0.1 : k < 0.45 ? 1 : Math.pow(1 - (k - 0.45) / 0.55, 1.4); // hiện nhanh, giữ, tan dần
      // vẽ dọc vết đã đi → dải khói mảnh, cong theo đường xoáy
      for (let i = p.trail.length - 1; i >= 0; i -= 2) {
        const [x, y] = p.trail[i], f = 1 - i / 14, n = p.trail[Math.max(0, i - 2)];
        g.save();
        g.globalAlpha = a * 0.5 * f;
        g.translate(x, y);
        g.rotate(Math.atan2(n[1] - y, n[0] - x));
        const w = size * (1.3 + (1 - f) * 0.8), h = size * (0.55 + (1 - f) * 0.5);
        g.drawImage(p.img, -w, -h, w * 2, h * 2);
        g.restore();
      }
    }
    if (alive && canvas.isConnected) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

/* ---------------- Điều phối dịch chuyển ---------------- */

export function useStarlyTeleport(enabled: boolean) {
  const topRef = useRef<HTMLDivElement>(null);
  const nookRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<StarlySpot | null>("top");
  const [poof, setPoof] = useState<StarlySpot | null>(null);
  const [moving, setMoving] = useState(false);
  const [cue, setCue] = useState<StarlyCue>();
  const at = useRef<StarlySpot>("top");
  const busy = useRef(false);
  const alive = useRef(true);
  const run = useRef(0); // đổi số → lượt dịch chuyển đang dở tự dừng
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    alive.current = true;
    const wide = matchMedia(WIDE), reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      const on = enabled && wide.matches && !reduced.matches;
      setAllowed(on);
      if (on) return;
      // Tắt giữa chừng (nghỉ / màn hẹp): huỷ lượt đang dở, Starly về khung chào ngay, không hiệu ứng
      run.current++;
      busy.current = false;
      at.current = "top";
      setShown("top");
      setPoof(null);
      setMoving(false);
    };
    update();
    wide.addEventListener("change", update);
    reduced.addEventListener("change", update);
    return () => {
      alive.current = false;
      wide.removeEventListener("change", update);
      reduced.removeEventListener("change", update);
    };
  }, [enabled]);

  const go = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setMoving(true);
    const from = at.current, to: StarlySpot = from === "top" ? "nook" : "top";
    const el = (spot: StarlySpot) => (spot === "top" ? topRef.current : nookRef.current);
    const mine = ++run.current;
    const step = async (ms: number) => { await wait(ms); return alive.current && run.current === mine; };
    let n = Date.now();
    // 1. Nhún, kết ấn, bật lên xoay — khói bung đúng lúc bật lên, Starly biến trong khói
    setCue({ spot: from, clip: "NinjaOut", line: from === "top" ? tx("Thuật dịch chuyển… biến! 🥷") : tx("Về thôi… biến! 🥷"), n: n++ });
    if (!(await step(450))) return;
    smoke(el(from));
    if (!(await step(120))) return;
    setPoof(from);
    if (!(await step(240))) return;
    setShown(null);
    setPoof(null);
    // 2. Khói hiện ở chỗ mới, Starly xoay đáp xuống từ trong khói
    if (!(await step(700))) return;
    smoke(el(to));
    if (!(await step(180))) return;
    at.current = to;
    setPoof(to);
    setShown(to);
    setCue({ spot: to, clip: "NinjaIn", n: n++ });
    requestAnimationFrame(() => requestAnimationFrame(() => setPoof(null)));
    if (!(await step(850))) return;
    setCue({ spot: to, clip: "Wave", line: to === "nook" ? tx("Tèn ten! Mình ở gốc chuối nè 👋") : tx("Mình về rồi nè! 👋"), n: n++ });
    busy.current = false;
    setMoving(false);
  }, []);

  // Lịch tự dịch chuyển
  useEffect(() => {
    if (!allowed) return;
    let timer = 0;
    const plan = () => {
      const [min, max] = STAY_TOP_MS;
      const ms = at.current === "nook" ? STAY_NOOK_MS : min + Math.random() * (max - min);
      timer = window.setTimeout(() => {
        const hovered = topRef.current?.matches(":hover") || nookRef.current?.matches(":hover");
        if (document.hidden || hovered || busy.current) plan();
        else void go().then(plan);
      }, ms);
    };
    plan();
    return () => window.clearTimeout(timer);
  }, [allowed, go]);

  return { topRef, nookRef, shown, poof, moving, cue, go, allowed };
}

/* ---------------- Góc đọc dưới gốc chuối ---------------- */

const TIPS = [
  tx("Ôn lại trong vòng 24 giờ sau khi học giúp bạn nhớ lâu hơn nhiều so với học dồn trước ngày thi."),
  tx("Tự trả lời câu hỏi trước khi xem đáp án giúp nhớ chắc hơn đọc lại nhiều lần."),
  tx("Học 15–25 phút rồi nghỉ 5 phút, não sẽ đỡ mệt hơn."),
  tx("Câu sai là món quà: xem lời giải thích ngay sau khi làm bài."),
];

type Scene = { delay: number; clip?: string; action?: string; line?: string; banana?: "fall" | "eaten" | null; zzz?: boolean; sub?: string };
const SCENES: Scene[] = [
  { delay: 1200, clip: "Read", line: tx("Để mình đọc trước bài mai…") },
  { delay: 5000, action: "LookAround", line: "" },
  { delay: 2600, banana: "fall" },
  { delay: 1400, action: "Startle", line: tx("Ơ, chuối rụng kìa! 🍌") },
  { delay: 1600, action: "Eat", line: tx("Măm măm 😋"), banana: "eaten" },
  { delay: 3200, clip: "Doze", line: "", zzz: true, sub: tx("Starly ngủ gật mất rồi…") },
  { delay: 5000, clip: "Read", action: "Eureka", line: tx("A! Nhớ ra rồi!"), zzz: false, banana: null },
  { delay: 2400, line: "", sub: tx("Starly đang đọc dưới gốc chuối") },
];

export function StarlyNook({ spotRef, present, poof, moving, cue }: {
  spotRef: RefObject<HTMLDivElement | null>;
  present: boolean;
  poof: boolean;
  moving: boolean;
  cue?: StarlyCue;
}) {
  const [tip, setTip] = useState(0);
  const [clip, setClip] = useState("Read");
  const [sceneAction, setSceneAction] = useState<{ clip: string; n: number }>();
  const [sceneLine, setSceneLine] = useState({ text: "", n: 0 });
  const [banana, setBanana] = useState<"fall" | "eaten" | null>(null);
  const [zzz, setZzz] = useState(false);
  const [sub, setSub] = useState(tx("Starly đang đọc dưới gốc chuối"));
  // Lệnh dịch chuyển (NinjaIn, vẫy tay…) và cảnh tự diễn: cái nào mới hơn thì dùng
  const nookCue = cue?.spot === "nook" ? cue : undefined;
  const action = nookCue && (!sceneAction || nookCue.n > sceneAction.n) ? nookCue : sceneAction;
  const line = nookCue && nookCue.n > sceneLine.n ? { text: nookCue.line ?? "", n: nookCue.n } : sceneLine;

  // Chuỗi cảnh chỉ chạy khi Starly đang ở đây và không dịch chuyển
  const playing = present && !moving;
  useEffect(() => {
    if (!playing) return;
    let timer = 0, index = 0;
    const next = () => {
      const scene = SCENES[index % SCENES.length];
      timer = window.setTimeout(() => {
        if (scene.clip) setClip(scene.clip);
        if (scene.action) setSceneAction({ clip: scene.action, n: Date.now() });
        if (scene.line !== undefined) setSceneLine({ text: scene.line, n: Date.now() });
        if (scene.banana !== undefined) setBanana(scene.banana);
        if (scene.zzz !== undefined) setZzz(scene.zzz);
        if (scene.sub) setSub(scene.sub);
        index++;
        next();
      }, scene.delay);
    };
    next();
    return () => {
      window.clearTimeout(timer);
      setZzz(false);
      setBanana(null);
      setClip("Read");
      setSub(tx("Starly đang đọc dưới gốc chuối"));
    };
  }, [playing]);

  const empty = !present && !moving;
  return (
    <section className={`sp-nook relative hidden min-h-[540px] flex-1 overflow-hidden rounded-[24px] border-2 border-[var(--sp-purple-deep)] shadow-[6px_6px_0_var(--sp-yellow)] lg:block ${empty ? "is-empty" : ""}`}>
      <div className="absolute inset-x-5 top-4 z-[2]">
        <p className="sp-accent text-[15px] text-[var(--sp-pink)]">{tx("Góc nhỏ")}</p>
        <p className="font-bold text-[var(--sp-ink)]">{tx("Góc đọc của Starly")}</p>
        <p className="text-[12.5px] text-[var(--sp-muted)]">{empty ? tx("Starly hay ra đây đọc sách") : sub}</p>
        <div className="mt-3 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-white px-3.5 py-3 shadow-[3px_3px_0_var(--sp-pink-line)]">
          <p className="text-[13.5px] font-bold text-[var(--sp-ink)]">{tx("💡 Mẹo của Starly")}</p>
          <p className="mt-1 text-[13px] leading-[1.45] text-[var(--sp-text-2)]">{TIPS[tip]}</p>
          <button type="button" onClick={() => setTip((value) => (value + 1) % TIPS.length)}
            className="mt-2 text-[12.5px] font-extrabold text-[var(--sp-peri-dark)] hover:underline">
            {tx("Mẹo khác →")}
          </button>
        </div>
      </div>
      <span className="sp-nook-sun" />
      <div className="sp-nook-ground" />
      <BananaTree />
      <span className="sp-nook-mat" />
      <span className="sp-nook-book" />
      <span className={`sp-nook-zzz ${zzz ? "is-on" : ""}`} aria-hidden="true">z z</span>
      {banana && (
        <svg className={`sp-nook-fall ${banana === "eaten" ? "is-eaten" : ""}`} viewBox="0 0 30 30" aria-hidden="true">
          <path d="M5 6 c-4 10 2 20 16 20 c3 0 5 -2 4 -3 c-10 0 -16 -6 -15 -15 z" fill="#ffd45c" stroke="#3d3f8f" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      )}
      <div ref={spotRef} className="sp-nook-spot">
        {present && line.text && <p key={line.n} className="sp-stage-bubble sp-nook-bubble" role="status">{line.text}</p>}
        <div className={`sp-tp-actor ${present ? "" : "is-gone"} ${poof ? "is-poof" : ""}`}>
          <StarlyModel clip={clip} action={action} active={present} />
        </div>
      </div>
      <p className="absolute bottom-4 left-5 text-[12px] font-bold text-[#3a9a68]">{tx("🌴 Gốc chuối của Starly")}</p>
    </section>
  );
}

function BananaTree() {
  const leaves: [number, number, number, number, number, string][] = [
    [28, 52, 92, 50, 17, "#6fcd97"],
    [-30, 134, 90, 48, 17, "#7fd3a0"],
    [62, 70, 58, 46, 16, "#5fc48e"],
    [-64, 116, 56, 46, 16, "#8fdcae"],
    [-92, 94, 40, 38, 14, "#6fcd97"],
  ];
  return (
    <svg className="sp-nook-tree" viewBox="0 0 180 270" aria-hidden="true">
      <path d="M80 268 C76 206 78 160 84 118 L102 118 C106 160 106 206 102 268 Z" fill="#c99a6b" stroke="#3d3f8f" strokeWidth="2.5" />
      <path d="M81 236 q10 -6 20 0 M80 204 q11 -6 22 0 M81 172 q10 -6 21 0 M83 142 q9 -5 18 0" fill="none" stroke="#9c7046" strokeWidth="2" strokeLinecap="round" />
      {leaves.map(([angle, cx, cy, rx, ry, fill]) => (
        <g key={`${cx}-${cy}`} transform={`rotate(${angle} ${cx} ${cy})`}>
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={fill} stroke="#3d3f8f" strokeWidth="2.5" />
          <path d={`M${cx - rx + 6} ${cy} H${cx + rx - 6}`} stroke="#3a9a68" strokeWidth="2" />
          <path d={`M${cx - rx / 2} ${cy} l-6 -11 M${cx} ${cy} l-6 -12 M${cx + rx / 2} ${cy} l-6 -10`} stroke="#3a9a68" strokeWidth="1.4" opacity=".55" />
        </g>
      ))}
      <path d="M92 118 C98 128 100 140 98 150" fill="none" stroke="#3a9a68" strokeWidth="3" strokeLinecap="round" />
      <g stroke="#3d3f8f" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M98 128 c16 -2 24 8 22 20 c-6 -6 -14 -10 -22 -10 z" fill="#ffd45c" />
        <path d="M98 136 c18 2 22 14 18 24 c-4 -8 -12 -12 -20 -14 z" fill="#ffe07a" />
        <path d="M96 144 c16 4 18 16 12 26 c-2 -9 -8 -14 -14 -16 z" fill="#ffd45c" />
        <path d="M98 150 c-14 2 -20 12 -16 22 c4 -8 10 -12 16 -14 z" fill="#ffe07a" />
        <path d="M97 160 c4 6 4 14 0 20 c-5 -6 -5 -14 0 -20 z" fill="#c95b8f" />
      </g>
    </svg>
  );
}
