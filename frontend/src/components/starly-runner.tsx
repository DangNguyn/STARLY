"use client";

/*
 * Starly chạy (01/12/2026):
 * - StarlyChaseLoader: màn tải trang. Starly chibi (đầu to, tay duỗi thẳng, mặt hối hả) đuổi theo trái chuối
 *   đang lăn; Starly chạy tới đâu thì thanh tải đầy tới đó (tiến độ ước lượng, tiến dần tới 95% chờ trang xong).
 * - JungleRunnerGame: game "Starly chạy rừng chuối" thay game "chạy deadline" cũ. Bản đồ rừng nhiệt đới nhiều lớp
 *   cuộn khác tốc độ; chướng ngại khúc gỗ, tảng đá, bụi gai, dừa lăn; ăn chuối mập để cộng điểm.
 * Starly là khỉ 3D (model-viewer, clip "Chase" / "Sprint" trong /mascot/starly.glb); chưa tải xong thì
 * thay bằng hai ảnh chạy dựng sẵn đổi qua lại.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { tx } from "@/lib/i18n";
import { loadViewer } from "@/components/starly-house";
import { IconPlay } from "@/components/icons";
import { BUSH_SVG, COCONUT_SVG, FAT_BANANA_SVG, LOG_SVG, ROCK_SVG } from "@/components/jungle-assets";

const MODEL_SRC = "/mascot/starly.glb?v=2";
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
export const FAT_BANANA_URL = svgUrl(FAT_BANANA_SVG);

type Viewer = HTMLElement & { animationName: string; timeScale: number; play: (options?: { repetitions?: number }) => void };

/* Gắn khỉ 3D vào một ô; trả về true khi đã tải xong (để ẩn ảnh thay thế) */
function useStarlyViewer(
  holder: React.RefObject<HTMLDivElement | null>,
  options: { orbit: string; target: string; clip: string },
  viewerRef?: React.MutableRefObject<Viewer | null>
) {
  const [ready, setReady] = useState(false);
  const { orbit, target, clip } = options;
  useEffect(() => {
    const box = holder.current;
    if (!box) return;
    let dead = false;
    let el: Viewer | null = null;
    loadViewer()
      .then(() => {
        if (dead) return;
        el = document.createElement("model-viewer") as Viewer;
        const attrs: Record<string, string> = {
          loading: "eager",
          "camera-orbit": orbit,
          "camera-target": target,
          "field-of-view": "30deg",
          "interaction-prompt": "none",
          "shadow-intensity": "0",
          "disable-zoom": "",
          "disable-pan": "",
          "disable-tap": "",
          "animation-name": clip,
          "animation-crossfade-duration": "300",
          autoplay: "",
          alt: "",
        };
        Object.entries(attrs).forEach(([key, value]) => el!.setAttribute(key, value));
        const bar = document.createElement("div");
        bar.setAttribute("slot", "progress-bar");
        el.appendChild(bar);
        el.addEventListener("load", () => !dead && setReady(true));
        el.addEventListener("error", (event) => console.warn("Starly 3D chưa tải được, dùng ảnh tĩnh:", (event as unknown as CustomEvent).detail));
        box.appendChild(el);
        el.setAttribute("src", MODEL_SRC);
        if (viewerRef) viewerRef.current = el;
      })
      .catch(() => {
        /* giữ ảnh thay thế */
      });
    return () => {
      dead = true;
      el?.remove();
      if (viewerRef) viewerRef.current = null;
      setReady(false);
    };
  }, [holder, orbit, target, clip, viewerRef]);
  return ready;
}

/* Ảnh chạy thay thế khi chưa có khỉ 3D: hai khung đổi qua lại */
function RunStill({ hidden }: { hidden: boolean }) {
  return (
    <span className={`sp-run-still ${hidden ? "is-hidden" : ""}`} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/mascot/starly/run1.png" alt="" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/mascot/starly/run2.png" alt="" />
    </span>
  );
}

/* ================= Thanh tải: Starly chibi đuổi chuối ================= */

/*
 * Thanh tải dùng chung cho MỌI chỗ có thanh loading: Starly chibi chạy tới đâu thì thanh đầy tới đó,
 * trái chuối lăn ngay phía trước. `percent` (0–100) do nơi dùng đưa vào; Starly trượt mượt tới đó bằng rAF.
 */
export function StarlyChaseBar({ percent, startAt = 0, className = "" }: { percent: number; startAt?: number; className?: string }) {
  const laneRef = useRef<HTMLDivElement>(null);
  const chibiRef = useRef<HTMLDivElement>(null);
  const bananaRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);
  const target = useRef(percent);
  useEffect(() => {
    target.current = Math.max(0, Math.min(100, percent));
  }, [percent]);

  // Cập nhật vị trí bằng requestAnimationFrame + transform (mượt, không vẽ lại React mỗi khung)
  const startRef = useRef(startAt);
  useEffect(() => {
    let shown = Math.max(0, Math.min(1, startRef.current / 100));
    let raf = 0;
    let previous = performance.now();
    const frame = (now: number) => {
      const delta = Math.min(now - previous, 50);
      previous = now;
      shown += (target.current / 100 - shown) * (1 - Math.exp(-delta / 125));
      const lane = laneRef.current;
      const chibi = chibiRef.current;
      if (lane && chibi) {
        const room = Math.max(0, lane.clientWidth - chibi.offsetWidth - 40);
        const x = shown * room;
        chibi.style.transform = `translateX(${x}px)`;
        if (bananaRef.current) bananaRef.current.style.transform = `translateX(${x + chibi.offsetWidth - 4 + 26 * (1 - shown)}px)`;
      }
      if (fillRef.current) fillRef.current.style.width = `${(shown * 100).toFixed(1)}%`;
      if (pctRef.current) pctRef.current.textContent = `${Math.round(shown * 100)}%`;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className={className}>
      <div ref={laneRef} className="sp-chase-lane" aria-hidden="true">
        <div ref={bananaRef} className="sp-chase-banana">
          <span className="sp-chase-hop">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={FAT_BANANA_URL} alt="" className="sp-chase-spin" />
          </span>
        </div>
        <div ref={chibiRef} className="sp-chase-chibi">
          <span className="sp-chase-sweat">💦</span>
          <RunStill hidden={false} />
        </div>
      </div>
      <div className="sp-chase-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
        <span ref={fillRef} className="sp-chase-fill" />
        <span ref={pctRef} className="sp-chase-pct">
          0%
        </span>
      </div>
    </div>
  );
}

/* ================= Màn tải trang ================= */

const STEPS = [tx("Đang lấy dữ liệu…"), tx("Đang sắp xếp nội dung…"), tx("Sắp xong rồi…")];

/*
 * Tải xong là phải chạy HẾT thanh mới hiện trang (dù mạng nhanh hay chậm): khi màn tải bị gỡ (trang đã có dữ liệu),
 * một lớp phủ ở đúng chỗ đó cho Starly chạy nốt tới 100% (~1 giây), báo "Xong rồi!" rồi mờ đi, trang lộ ra bên dưới.
 * cover "page": phủ cả vùng nội dung (màn tải cả trang); "self": chỉ phủ đúng ô màn tải (màn tải nhỏ trong một thẻ).
 */
type FinishJob = { id: number; text: string; from: number; rect: DOMRect; area: DOMRect; bare: boolean };
let finishJobs: FinishJob[] = [];
let finishId = 0;
const finishListeners = new Set<() => void>();
const emitFinish = () => finishListeners.forEach((listener) => listener());
function pushFinish(job: Omit<FinishJob, "id">) {
  finishJobs = [...finishJobs, { ...job, id: ++finishId }];
  emitFinish();
}
function dropFinish(id: number) {
  finishJobs = finishJobs.filter((job) => job.id !== id);
  emitFinish();
}
const EMPTY_JOBS: FinishJob[] = [];

export function StarlyLoaderFinisher() {
  const jobs = useSyncExternalStore(
    (listener) => {
      finishListeners.add(listener);
      return () => finishListeners.delete(listener);
    },
    () => finishJobs,
    () => EMPTY_JOBS
  );
  if (!jobs.length || typeof document === "undefined") return null;
  return createPortal(
    <>
      {jobs.map((job) => (
        <FinishOverlay key={job.id} job={job} />
      ))}
    </>,
    document.body
  );
}

function FinishOverlay({ job }: { job: FinishJob }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const show = window.setTimeout(() => setDone(true), 1000);
    const end = window.setTimeout(() => dropFinish(job.id), 1450);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(end);
    };
  }, [job.id]);
  const { area, rect } = job;
  return (
    <div
      className={`sp-finish ${done ? "is-done" : ""}`}
      style={{ left: area.left, top: area.top, width: area.width, height: area.height }}
      aria-hidden="true"
    >
      <div
        className={job.bare ? "sp-finish-card is-bare" : "sp-finish-card"}
        style={{ left: rect.left - area.left, top: rect.top - area.top, width: rect.width, minHeight: rect.height }}
      >
        <p className="text-base font-extrabold text-[var(--sp-ink)]">{job.text}</p>
        <p className="mt-0.5 min-h-[20px] text-[13px] font-bold text-[var(--sp-pink)]">{done ? tx("Bắt được chuối rồi! 🍌") : tx("Sắp xong rồi…")}</p>
        <StarlyChaseBar percent={100} startAt={job.from} />
      </div>
    </div>
  );
}

/* Nhớ vị trí ô màn tải (ô có data-loader-box, không có thì chính màn tải) để lớp phủ chạy nốt đặt đúng chỗ */
function measureLoader(root: HTMLElement | null, state: { rect: DOMRect | null }) {
  const box = root?.closest<HTMLElement>("[data-loader-box]") || root;
  if (box && box.isConnected) state.rect = box.getBoundingClientRect();
}

export function StarlyChaseLoader({
  text,
  sub,
  expectedSeconds = 6,
  className = "",
  cover = "page",
  finish = true,
}: {
  text: string;
  sub?: string;
  /* thời gian tải ước lượng: thanh tiến dần tới 95% rồi chờ trang tải xong */
  expectedSeconds?: number;
  className?: string;
  /* tải xong thì phủ cả vùng nội dung ("page") hay chỉ ô màn tải ("self") để chạy nốt thanh */
  cover?: "page" | "self";
  finish?: boolean;
}) {
  const [percent, setPercent] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const last = useRef<{ rect: DOMRect | null; percent: number; bare: boolean }>({ rect: null, percent: 0, bare: false });
  const pending = useRef(0);
  const info = useRef({ text, cover, finish });
  useLayoutEffect(() => {
    info.current = { text, cover, finish };
  }, [text, cover, finish]);

  useLayoutEffect(() => {
    window.clearTimeout(pending.current);
    const state = last.current;
    const root = rootRef.current;
    measureLoader(root, state);
    return () => {
      // React StrictMode gỡ rồi gắn lại ngay: đợi một nhịp, nếu vẫn bị gỡ thật thì mới chạy nốt thanh
      const snapshot = { ...state };
      pending.current = window.setTimeout(() => {
        const rect = snapshot.rect;
        if (!rect || !rect.width) return;
        const { cover: mode, text: label, finish: shouldFinish } = info.current;
        if (!shouldFinish) return;
        const main = document.querySelector("main");
        const page = main?.getBoundingClientRect();
        const area =
          mode === "page" && page
            ? new DOMRect(page.left, Math.max(0, page.top), page.width, window.innerHeight - Math.max(0, page.top))
            : rect;
        pushFinish({ text: label, from: snapshot.percent, rect, area, bare: mode === "self" });
      }, 0);
    };
  }, []);

  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(() => {
      const next = 95 * (1 - Math.exp(-(performance.now() - started) / 1000 / (expectedSeconds / 2.5)));
      last.current.percent = next;
      measureLoader(rootRef.current, last.current);
      setPercent(next);
    }, 200);
    return () => window.clearInterval(timer);
  }, [expectedSeconds]);
  const step = Math.min(STEPS.length - 1, Math.floor((percent / 100) * 3.2));

  return (
    <div ref={rootRef} className={`sp-chase ${className}`} role="status" aria-live="polite">
      <p className="text-base font-extrabold text-[var(--sp-ink)]">{text}</p>
      <p className="mt-0.5 min-h-[20px] text-[13px] text-[var(--sp-muted)]">{sub || STEPS[step]}</p>
      <StarlyChaseBar percent={percent} />
    </div>
  );
}

/* ================= Game "Starly chạy rừng chuối" ================= */

type Kind = "log" | "rock" | "bush" | "coco";
type Obstacle = { kind: Kind; x: number; w: number; h: number; rot: number };
type Fruit = { x: number; y: number; bob: number; got?: boolean; cy?: number };

const OBSTACLE: Record<Kind, { w: number; h: number; roll?: boolean }> = {
  log: { w: 58, h: 34 },
  rock: { w: 44, h: 36 },
  bush: { w: 48, h: 38 },
  coco: { w: 28, h: 28, roll: true },
};
const BEST_KEY = "sp-runner-best";
const GROUND = 44;
const RUNNER_W = 112;
const RUNNER_H = 120;
const readBest = () => {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
};
const saveBest = (value: number) => {
  try {
    localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // trình duyệt chặn lưu trữ: chỉ mất kỷ lục
  }
};

export function JungleRunnerGame({
  paused,
  active = true,
  onStart,
  pauseText = tx("Đã xong. Bấm để chơi tiếp hoặc vào ngay."),
}: {
  paused: boolean;
  active?: boolean;
  onStart?: () => void;
  pauseText?: string;
}) {
  const hooks = useRef({ onStart, pauseText, active });
  useEffect(() => {
    hooks.current = { onStart, pauseText, active };
  }, [onStart, pauseText, active]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runnerRef = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const bananaRef = useRef<HTMLSpanElement>(null);
  const distRef = useRef<HTMLSpanElement>(null);
  const [best, setBest] = useState(readBest);
  const [overlay, setOverlay] = useState<{ title: string; text: string; label: string } | null>({
    title: tx("Starly chạy rừng chuối"),
    text: tx("Nhảy qua khúc gỗ, tảng đá, bụi gai, quả dừa lăn; ăn chuối mập để cộng điểm."),
    label: tx("Bắt đầu"),
  });
  const engine = useRef<{ start: () => void; pause: () => void; jump: () => void; running: () => boolean } | null>(null);
  const ready = useStarlyViewer(holder, { orbit: "-60deg 86deg 6.6m", target: "0m 1.0m 0m", clip: "Sprint" }, viewer);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const images: Record<Kind | "banana", HTMLImageElement> = {
      banana: new Image(),
      log: new Image(),
      rock: new Image(),
      bush: new Image(),
      coco: new Image(),
    };
    images.banana.src = FAT_BANANA_URL;
    images.log.src = svgUrl(LOG_SVG);
    images.rock.src = svgUrl(ROCK_SVG);
    images.bush.src = svgUrl(BUSH_SVG);
    images.coco.src = svgUrl(COCONUT_SVG);

    let W = 0;
    let H = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      W = rect.width;
      H = rect.height;
      canvas.width = W * ratio;
      canvas.height = H * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let running = false;
    let alive = true;
    let raf = 0;
    let last = 0;
    let y = 0;
    let vy = 0;
    let onGround = true;
    let speed = 280;
    let dist = 0;
    let bananas = 0;
    let obstacles: Obstacle[] = [];
    let fruits: Fruit[] = [];
    let spawn = 1.2;
    let fruitTimer = 1.5;
    let t = 0;
    const scroll = [0, 0, 0];

    const reset = () => {
      y = 0;
      vy = 0;
      onGround = true;
      speed = 280;
      dist = 0;
      bananas = 0;
      obstacles = [];
      fruits = [];
      spawn = 1.2;
      fruitTimer = 1.5;
      t = 0;
      alive = true;
      if (bananaRef.current) bananaRef.current.textContent = "0";
      if (distRef.current) distRef.current.textContent = "0";
    };
    const groundY = () => H - GROUND;

    /* Bối cảnh: trời, mặt trời, núi xa, hàng cọ, bụi gần, mặt đất (cuộn khác tốc độ cho có chiều sâu) */
    const drawScene = (dt: number) => {
      const g = groundY();
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, "#bfe8ff");
      sky.addColorStop(0.65, "#eaf8ff");
      sky.addColorStop(1, "#d6f2d9");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      const sun = ctx.createRadialGradient(W - 90, 48, 4, W - 90, 48, 40);
      sun.addColorStop(0, "#fff7c2");
      sun.addColorStop(1, "rgba(255,240,170,0)");
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.arc(W - 90, 48, 40, 0, Math.PI * 2);
      ctx.fill();
      const layers: [number, string, string, number, number][] = [
        [0.12, "#b4d0ee", "#93b6de", 70, 90],
        [0.35, "#7cc98a", "#4f9e62", 64, 70],
        [0.7, "#5fb46f", "#3b8a4e", 22, 46],
      ];
      layers.forEach(([k, top, bottom, h, per], index) => {
        scroll[index] = (scroll[index] - speed * k * dt) % (per * 4);
        const grad = ctx.createLinearGradient(0, g - h - 20, 0, g);
        grad.addColorStop(0, top);
        grad.addColorStop(1, bottom);
        for (let x = scroll[index] - per * 4, n = 0; x < W + per * 4; x += per * 2, n++) {
          if (index === 0) {
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(x, g);
            ctx.quadraticCurveTo(x + per, g - h - (n % 3) * 14, x + per * 2, g);
            ctx.fill();
          } else if (index === 1) {
            // cây cọ: thân cong nhẹ, tán lá xoè; cao thấp xen kẽ cho đỡ đều
            const th = h - (n % 3) * 12;
            ctx.strokeStyle = "#8a6a46";
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.moveTo(x + per, g);
            ctx.quadraticCurveTo(x + per - 6, g - th / 2, x + per + 2, g - th);
            ctx.stroke();
            ctx.fillStyle = grad;
            for (let a = -2; a <= 2; a++) {
              ctx.beginPath();
              ctx.ellipse(x + per + 2 + a * 12, g - th - 3 + Math.abs(a) * 5, 18, 6.5, a * 0.5, 0, Math.PI * 2);
              ctx.fill();
            }
          } else {
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.ellipse(x + per, g, per * 0.85, h, 0, Math.PI, 0);
            ctx.fill();
          }
        }
      });
      const dirt = ctx.createLinearGradient(0, g, 0, H);
      dirt.addColorStop(0, "#c9945e");
      dirt.addColorStop(1, "#8a5a32");
      ctx.fillStyle = dirt;
      ctx.fillRect(0, g + 8, W, GROUND);
      const grass = ctx.createLinearGradient(0, g - 3, 0, g + 12);
      grass.addColorStop(0, "#8be07a");
      grass.addColorStop(1, "#4ea34a");
      ctx.fillStyle = grass;
      ctx.fillRect(0, g - 2, W, 12);
      ctx.strokeStyle = "rgba(255,255,255,.45)";
      ctx.lineWidth = 3;
      ctx.setLineDash([16, 18]);
      ctx.lineDashOffset = (t * speed) % 34;
      ctx.beginPath();
      ctx.moveTo(0, g + 26);
      ctx.lineTo(W, g + 26);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    const runnerX = 24;
    const placeRunner = () => {
      const runner = runnerRef.current;
      if (!runner) return;
      runner.style.transform = `translate(${runnerX}px, ${groundY() + 12 + y - RUNNER_H}px)`;
    };

    const draw = (dt: number) => {
      const g = groundY();
      drawScene(dt);
      for (const fruit of fruits) {
        const by = g - fruit.y - 36 + Math.sin(t * 5 + fruit.bob) * 4;
        fruit.cy = by + 16;
        ctx.save();
        ctx.translate(fruit.x + 18, by + 16);
        ctx.rotate(Math.sin(t * 3 + fruit.bob) * 0.15);
        ctx.drawImage(images.banana, -20, -18, 40, 37);
        ctx.restore();
      }
      for (const o of obstacles) {
        ctx.save();
        ctx.translate(o.x + o.w / 2, g + 4 - o.h / 2);
        if (OBSTACLE[o.kind].roll) ctx.rotate(o.rot);
        ctx.drawImage(images[o.kind], -o.w / 2, -o.h / 2 - 2, o.w, o.h + (OBSTACLE[o.kind].roll ? 0 : 4));
        ctx.restore();
      }
      // bóng dưới chân Starly: nhỏ và nhạt khi nhảy cao
      ctx.fillStyle = `rgba(30,50,20,${Math.max(0.08, 0.28 + y / 600)})`;
      ctx.beginPath();
      ctx.ellipse(runnerX + RUNNER_W / 2, g + 6, Math.max(12, 26 + y / 12), 5, 0, 0, Math.PI * 2);
      ctx.fill();
      placeRunner();
    };

    const gameOver = () => {
      running = false;
      alive = false;
      cancelAnimationFrame(raf);
      if (viewer.current) viewer.current.animationName = "Bonk";
      const final = Math.floor(dist);
      const previous = readBest();
      if (final > previous) {
        saveBest(final);
        setBest(final);
      }
      setOverlay({
        title: tx("Ui da, vấp rồi! 😵"),
        text: tx("Chạy được {0} m · ăn {1} trái chuối{2}", [final, bananas, final > previous ? tx(" · kỷ lục mới!") : ""]),
        label: tx("Chơi lại"),
      });
    };

    const update = (dt: number) => {
      const g = groundY();
      t += dt;
      speed += dt * 6;
      dist += (dt * speed) / 40;
      vy += 1900 * dt;
      y += vy * dt;
      if (y >= 0) {
        if (!onGround && viewer.current) viewer.current.animationName = "Sprint";
        y = 0;
        vy = 0;
        onGround = true;
      }
      spawn -= dt;
      if (spawn <= 0) {
        const kinds: Kind[] = ["log", "rock", "bush", "coco"];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        obstacles.push({ kind, x: W + 30, w: OBSTACLE[kind].w, h: OBSTACLE[kind].h, rot: 0 });
        spawn = 0.95 + Math.random() * 1.05 - Math.min(0.4, t / 120);
      }
      fruitTimer -= dt;
      if (fruitTimer <= 0) {
        fruits.push({ x: W + 30, y: Math.random() < 0.5 ? 20 : 92, bob: Math.random() * 6 });
        fruitTimer = 1.1 + Math.random() * 1.4;
      }
      for (const o of obstacles) {
        const roll = OBSTACLE[o.kind].roll;
        o.x -= (speed + (roll ? 80 : 0)) * dt;
        if (roll) o.rot -= 9 * dt;
      }
      for (const fruit of fruits) fruit.x -= speed * dt;
      obstacles = obstacles.filter((o) => o.x > -80);
      fruits = fruits.filter((fruit) => fruit.x > -60 && !fruit.got);
      // hộp va chạm: thân Starly ở giữa ô 3D
      const px = runnerX + RUNNER_W / 2 - 18;
      const pw = 36;
      const foot = g + 6 + y;
      const top = foot - 62;
      for (const o of obstacles) {
        if (px < o.x + o.w - 8 && px + pw > o.x + 8 && foot > g + 4 - o.h + 8) {
          gameOver();
          return;
        }
      }
      for (const fruit of fruits) {
        if (!fruit.got && fruit.cy !== undefined && Math.abs(px + pw / 2 - (fruit.x + 18)) < 30 && fruit.cy > top - 10 && fruit.cy < foot + 10) {
          fruit.got = true;
          bananas += 1;
        }
      }
      if (bananaRef.current) bananaRef.current.textContent = String(bananas);
      if (distRef.current) distRef.current.textContent = String(Math.floor(dist));
    };

    const loop = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      update(dt);
      if (!running) return;
      draw(dt);
      raf = requestAnimationFrame(loop);
    };

    engine.current = {
      start: () => {
        if (!alive) reset();
        running = true;
        if (viewer.current) viewer.current.animationName = "Sprint";
        hooks.current.onStart?.();
        setOverlay(null);
        last = performance.now();
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(loop);
      },
      pause: () => {
        if (!running) return;
        running = false;
        cancelAnimationFrame(raf);
        setOverlay({ title: tx("Tạm dừng"), text: hooks.current.pauseText, label: tx("Chơi tiếp") });
      },
      jump: () => {
        if (running && onGround) {
          if (viewer.current) viewer.current.animationName = "Jump";
          vy = -700;
          onGround = false;
        }
      },
      running: () => running,
    };

    const onKey = (event: KeyboardEvent) => {
      if (!hooks.current.active || (event.target instanceof Element && event.target.closest("button, input, textarea, select, a, [contenteditable], [role=button]"))) return;
      if (event.code !== "Space" && event.code !== "ArrowUp") return;
      event.preventDefault();
      if (engine.current?.running()) engine.current.jump();
      else engine.current?.start();
    };
    document.addEventListener("keydown", onKey);
    reset();
    // Chưa chơi: cảnh rừng vẫn trôi chậm phía sau bảng "Bắt đầu" (Starly chạy tại chỗ)
    let idleRaf = 0;
    let idleLast = performance.now();
    const idle = (now: number) => {
      const dt = Math.min(0.05, (now - idleLast) / 1000);
      idleLast = now;
      if (hooks.current.active && !running && alive) {
        const keep = speed;
        speed = 90;
        t += dt;
        draw(dt);
        speed = keep;
      }
      idleRaf = requestAnimationFrame(idle);
    };
    idleRaf = requestAnimationFrame(idle);

    return () => {
      cancelAnimationFrame(idleRaf);
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("keydown", onKey);
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    if (paused || !active) engine.current?.pause();
  }, [paused, active]);

  return (
    <div className="absolute inset-0">
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-pointer touch-manipulation"
        onPointerDown={() => engine.current?.jump()}
        aria-label={tx("Game Starly chạy rừng chuối: bấm hoặc nhấn phím cách để nhảy")}
      />
      <div ref={runnerRef} className="sp-jungle-runner pointer-events-none absolute left-0 top-0 will-change-transform" aria-hidden="true">
        <RunStill hidden={ready} />
        <div ref={holder} className="sp-chase-3d" />
      </div>
      <div className="absolute left-3.5 top-3 flex gap-2">
        <span className="rounded-full border-2 border-[var(--sp-purple-deep)] bg-white px-3 py-0.5 text-[13px] font-extrabold shadow-[2px_2px_0_var(--sp-purple-deep)]">
          🍌 <span ref={bananaRef}>0</span>
        </span>
        <span className="rounded-full border-2 border-[var(--sp-purple-deep)] bg-white px-3 py-0.5 text-[13px] font-extrabold shadow-[2px_2px_0_var(--sp-purple-deep)]">
          <span ref={distRef}>0</span> m
        </span>
      </div>
      <div className="absolute right-3.5 top-3">
        <span className="rounded-full border-2 border-[var(--sp-purple-deep)] bg-white px-3 py-0.5 text-[13px] font-extrabold shadow-[2px_2px_0_var(--sp-purple-deep)]">
          {tx("Kỷ lục {0} m", [best])}
        </span>
      </div>
      {overlay && (
        <div className="sp-game-overlay absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[rgba(251,248,241,0.85)] px-4 text-center">
          <p className="font-display text-[30px] text-[var(--sp-purple)]">{overlay.title}</p>
          <p className="text-sm text-[var(--sp-text-2)]">{overlay.text}</p>
          <p className="text-sm text-[var(--sp-text-2)]">
            <span className="rounded-lg border-2 border-b-4 border-[var(--sp-purple-deep)] bg-white px-2 text-xs font-extrabold">Space</span>{" "}
            {tx("hoặc chạm / bấm vào khung để nhảy")}
          </p>
          <button type="button" onClick={() => engine.current?.start()} className="sp-btn sp-btn-primary mt-1.5 h-[46px] w-[200px] text-sm">
            <IconPlay size={16} />
            {overlay.label}
          </button>
        </div>
      )}
    </div>
  );
}
