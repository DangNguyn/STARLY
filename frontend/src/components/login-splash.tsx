"use client";

import { tx } from "@/lib/i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { IconCheck, Sparkle } from "@/components/icons";
import { useCurrentUserName } from "@/lib/current-user";
import { loadViewer } from "@/components/starly-house";
import { starlyModelUrl } from "@/components/starly-model";
import { normalizeOutfit, DEFAULT_OUTFIT, type PilotOutfit } from "@/components/pilot-wear";
import { getAuthClient } from "@/lib/auth";

/*
 * Màn hình chào sau khi đăng nhập:
 * Starly 3D vẫy tay (bấm vào thì cười) → lời chào + việc hôm nay → Starly quay lưng, ngoái lại, nhún lấy đà,
 * bật lên bay parabol (nghiêng người theo hướng bay) và đáp vào chú khỉ trên logo → logo nảy một lần, trang hiện ra.
 * Chỉ chạy khi vừa bấm đăng nhập (startLoginSplash), mở lại web khi đã đăng nhập thì không chạy.
 * Starly 3D chưa tải kịp / máy không có WebGL / giảm chuyển động: ảnh Starly vẫy tay rồi mờ vào logo.
 * Starly mặc đúng bộ đồ người dùng đã lưu (user_metadata.sp_pilot_outfit), đọc thẳng từ phiên đăng nhập vừa tạo.
 */

/* Bộ đồ đã lưu của tài khoản vừa đăng nhập; null = đồ gốc */
async function savedOutfit(): Promise<PilotOutfit | null> {
  try {
    const client = getAuthClient();
    if (!client) return null;
    const { data } = await client.auth.getSession();
    let raw = data.session?.user?.user_metadata?.sp_pilot_outfit;
    if (!raw) raw = (await client.auth.getUser()).data.user?.user_metadata?.sp_pilot_outfit;
    if (!raw) return null;
    const outfit = normalizeOutfit(raw);
    return JSON.stringify(outfit) === JSON.stringify(DEFAULT_OUTFIT) ? null : outfit;
  } catch {
    return null;
  }
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

/* ---------- Bộ nhớ nhỏ để trang đăng nhập bật màn hình chào ---------- */
let splashActive = false;
const listeners = new Set<() => void>();

export function startLoginSplash() {
  splashActive = true;
  listeners.forEach((listener) => listener());
}

function stopLoginSplash() {
  splashActive = false;
  listeners.forEach((listener) => listener());
}

function useSplashActive() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => splashActive,
    () => false
  );
}

/* ---------- Việc hôm nay ---------- */
type Session = { scheduled_start?: string; status?: string };
type Quiz = { id: string; is_unlocked?: boolean };
type Attempt = { quiz_id: string };
type Plan = { exam_date?: string };

const vnDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
const toKey = (value: string | Date) => vnDate.format(new Date(value));

async function fetchList<T>(path: string): Promise<T[]> {
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, { cache: "no-store" });
    if (!response.ok) return [];
    const result = await response.json();
    return Array.isArray(result?.data) ? result.data : [];
  } catch {
    return [];
  }
}

async function loadTodayLines(): Promise<string[]> {
  const [sessions, quizzes, attempts, plans] = await Promise.all([
    fetchList<Session>("/api/study-sessions"),
    fetchList<Quiz>("/api/quizzes"),
    fetchList<Attempt>("/api/quiz-attempts"),
    fetchList<Plan>("/api/exam-plans"),
  ]);
  const today = toKey(new Date());
  const lines: string[] = [];

  const todaySessions = sessions.filter((s) => s.scheduled_start && toKey(s.scheduled_start) === today);
  const left = todaySessions.filter((s) => s.status !== "completed").length;
  if (todaySessions.length > 0) {
    lines.push(left > 0 ? tx("Hôm nay có {0} buổi học đang chờ", [left]) : tx("Đã học xong các buổi hôm nay"));
  }

  const done = new Set(attempts.map((a) => String(a.quiz_id)));
  const waiting = quizzes.filter((q) => q.is_unlocked !== false && !done.has(String(q.id))).length;
  if (waiting > 0) lines.push(tx("{0} bài kiểm tra đang chờ bạn", [waiting]));

  const nextExam = plans
    .map((p) => p.exam_date?.slice(0, 10))
    .filter((d): d is string => Boolean(d) && (d as string) >= today)
    .sort()[0];
  if (nextExam) {
    const days = Math.round((Date.parse(`${nextExam}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
    lines.push(days === 0 ? tx("Hôm nay là ngày thi, cố lên!") : tx("Còn {0} ngày tới kỳ thi", [days]));
  }

  return lines.slice(0, 3);
}

function greetingWord() {
  const hour = new Date().getHours();
  if (hour < 11) return tx("Chào buổi sáng");
  if (hour < 13) return tx("Chào buổi trưa");
  if (hour < 18) return tx("Chào buổi chiều");
  return tx("Chào buổi tối");
}

/* ---------- Đặt Starly trên màn hình bằng camera ----------
 * Khung 3D phủ cả màn hình (vẽ ở độ phân giải thật: không mờ, không bị cắt). Muốn Starly ở điểm (x, y) với cỡ
 * ppm (điểm ảnh / mét) thì dời tâm camera và lùi camera. Mốc là tâm thân Starly (cao 1,15 m).
 */
const THETA = (-12 * Math.PI) / 180;
const PHI = (82 * Math.PI) / 180;
const TAN = Math.tan((15 * Math.PI) / 180); // nửa góc nhìn 30°
const DIR = [Math.sin(THETA) * Math.sin(PHI), Math.cos(PHI), Math.cos(THETA) * Math.sin(PHI)];
const RIGHT = [Math.cos(THETA), 0, -Math.sin(THETA)];
const UP = [
  DIR[1] * RIGHT[2] - DIR[2] * RIGHT[1],
  DIR[2] * RIGHT[0] - DIR[0] * RIGHT[2],
  DIR[0] * RIGHT[1] - DIR[1] * RIGHT[0],
];
/* Clip LeapAway (tools/add_ninja.py): rời đất ở 0,8 s, bay 0,8 s */
const LAUNCH = 0.8;
const FLIGHT = 0.8;
const HOLD = 1.58; // dừng clip ở đây (tới đích), không để clip hết rồi bật về dáng đứng
const PPM_HELLO = 81; // Starly lúc chào cao ~185 px
const MODEL_WAIT_MS = 3500; // quá lâu chưa tải xong 3D thì dùng ảnh

type Viewer = HTMLElement & {
  loaded: boolean;
  animationName: string;
  currentTime: number;
  timeScale: number;
  cameraTarget: string;
  cameraOrbit: string;
  jumpCameraToGoal: () => void;
  play: (options?: { repetitions?: number }) => void;
  pause: () => void;
};
type Point = { x: number; y: number; ppm: number };

function place(model: Viewer, { x, y, ppm }: Point) {
  const dist = window.innerHeight / (2 * TAN * ppm);
  const dx = (x - window.innerWidth / 2) / ppm;
  const dy = (y - window.innerHeight / 2) / ppm;
  const target = [0, 1, 2].map((i) => [0, 1.15, 0][i] - RIGHT[i] * dx + UP[i] * dy);
  model.cameraTarget = `${target[0]}m ${target[1]}m ${target[2]}m`;
  model.cameraOrbit = `${THETA}rad ${PHI}rad ${dist}m`;
  model.jumpCameraToGoal();
}

const helloPoint = (): Point => ({ x: window.innerWidth / 2, y: window.innerHeight * 0.36 - 10, ppm: PPM_HELLO });

/* Logo thật đang hiện (thanh menu trên máy tính hoặc biểu tượng tròn trên điện thoại) */
function findLogo(): HTMLElement | null {
  for (const node of Array.from(document.querySelectorAll<HTMLElement>("[data-sp-logo]"))) {
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return node;
  }
  return null;
}

/* Đích: đầu chú khỉ trong logo (ảnh logo: tâm khỉ 37% ngang, 27,5% dọc); biểu tượng tròn: giữa hình.
 * Mốc Starly ở thân nên hạ 0,55 m để ĐẦU Starly trùng đầu khỉ. */
function logoPoint(node: HTMLElement): Point {
  const rect = node.getBoundingClientRect();
  if (rect.width >= 120) {
    const ppm = rect.width * 0.22;
    return { x: rect.left + rect.width * 0.37, y: rect.top + rect.height * 0.275 + 0.55 * ppm, ppm };
  }
  const ppm = (rect.width * 0.7) / 1.2;
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 + 0.55 * ppm, ppm };
}

/* Parabol theo trọng lực: ngang đều, đỉnh cao hơn đích (rơi xuống logo) nhưng đầu Starly không ra khỏi mép trên */
function parabola(from: Point, to: Point) {
  const headRoom = 0.75 * Math.max(from.ppm, to.ppm) + 10;
  const apex = Math.min(to.y - 1, Math.max(headRoom, Math.min(from.y, to.y) - window.innerHeight * 0.16));
  const d = from.y - apex;
  const k = to.y - from.y;
  const b = -2 * d - 2 * Math.sqrt(d * d + d * k);
  const a = k - b;
  return (u: number) => {
    const vx = to.x - from.x;
    const vy = b + 2 * a * u;
    const lift = Math.min(1, u / 0.18);
    return {
      x: from.x + vx * u,
      y: from.y + b * u + a * u * u,
      // khoảng cách tăng đều → nhỏ dần theo phối cảnh
      ppm: 1 / (1 / from.ppm + (1 / to.ppm - 1 / from.ppm) * u),
      // nghiêng người theo hướng bay (0° = đứng thẳng), lúc rời đất tăng dần từ dáng đứng
      roll: ((0.8 * Math.atan2(vx, -vy) * 180) / Math.PI) * lift * lift * (3 - 2 * lift),
    };
  };
}

function burst(x: number, y: number, dust = false) {
  const count = dust ? 4 : 12;
  for (let index = 0; index < count; index += 1) {
    const node = document.createElement("span");
    if (dust) {
      const dx = [-46, -24, 24, 46][index];
      node.className = "sp-leap-dust";
      node.style.left = `${x + dx * 0.5}px`;
      node.style.setProperty("--dx", `${dx}px`);
    } else {
      const angle = (index / count) * Math.PI * 2;
      node.className = "sp-leap-spark";
      node.textContent = "✦";
      node.style.left = `${x}px`;
      node.style.setProperty("--dx", `${Math.cos(angle) * 52}px`);
      node.style.setProperty("--dy", `${Math.sin(angle) * 40}px`);
      if (index % 3 === 0) node.style.color = "var(--sp-pink)";
    }
    node.style.top = `${y}px`;
    document.body.append(node);
    window.setTimeout(() => node.remove(), 800);
  }
}

function catchLogo(node: HTMLElement | null) {
  if (!node) return;
  node.classList.remove("sp-logo-catch");
  void node.offsetWidth;
  node.classList.add("sp-logo-catch");
  window.setTimeout(() => node.classList.remove("sp-logo-catch"), 700);
}

/* turn = quay lưng lấy đà (nền còn), leap = đã rời đất (nền mờ dần) */
type Stage = "hello" | "greet" | "turn" | "leap" | "done";

export default function LoginSplash() {
  const active = useSplashActive();
  if (!active) return null;
  return <SplashOverlay />;
}

function SplashOverlay() {
  const name = useCurrentUserName();
  const [stage, setStage] = useState<Stage>("hello");
  const [lines, setLines] = useState<string[]>([]);
  const [shown, setShown] = useState(0);
  const [ready3d, setReady3d] = useState(false);
  const [giggle, setGiggle] = useState(false);
  // Đang mặc đồ khác đồ gốc: không hiện ảnh tĩnh (đồ gốc) trong lúc chờ 3D, trừ khi 3D không tải được
  const [dressed, setDressed] = useState(false);
  const [noModel, setNoModel] = useState(false);
  const [greeting] = useState(greetingWord);
  const [start] = useState(() => (typeof window === "undefined" ? { x: 0, y: 0, ppm: PPM_HELLO } : helloPoint()));
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const runId = useRef(0);

  function wait(ms: number, id: number) {
    return new Promise<boolean>((resolve) => window.setTimeout(() => resolve(runId.current === id), ms));
  }

  function finish() {
    setStage("done");
    stopLoginSplash();
  }

  // Bấm Starly lúc đang chào: cười khúc khích
  function poke() {
    const model = viewer.current;
    if (!model || stage === "turn" || stage === "leap") return;
    model.animationName = "Giggle";
    model.play({ repetitions: 1 });
    setGiggle(true);
    window.setTimeout(() => {
      setGiggle(false);
      if (viewer.current && runId.current > 0) {
        viewer.current.animationName = "Wave";
        viewer.current.play();
      }
    }, 1600);
  }

  useEffect(() => {
    const id = ++runId.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const linesPromise = loadTodayLines();

    // Starly 3D (khung phủ màn hình); lỗi / chậm thì giữ ảnh tĩnh
    const made: { model: Viewer | null } = { model: null };
    const outfitPromise = savedOutfit();
    outfitPromise.then((outfit) => { if (runId.current === id) setDressed(Boolean(outfit)); });
    const modelReady = reduce
      ? Promise.resolve(false)
      : Promise.all([loadViewer(), outfitPromise.then((outfit) => starlyModelUrl(outfit))])
          .then(
            ([, modelSrc]) =>
              new Promise<boolean>((resolve) => {
                if (runId.current !== id || !host.current) return resolve(false);
                const model = document.createElement("model-viewer") as Viewer;
                made.model = model;
                for (const [key, value] of Object.entries({
                  alt: "",
                  "camera-orbit": `${THETA}rad ${PHI}rad 20m`,
                  "camera-target": "0m 1.15m 0m",
                  "field-of-view": "30deg",
                  "min-field-of-view": "30deg",
                  "max-field-of-view": "30deg",
                  "min-camera-orbit": "auto auto 1m",
                  "max-camera-orbit": "auto auto 400m",
                  "interaction-prompt": "none",
                  "animation-crossfade-duration": "300",
                  "disable-zoom": "",
                  "disable-pan": "",
                  "disable-tap": "",
                })) model.setAttribute(key, value);
                const progress = document.createElement("span");
                progress.slot = "progress-bar";
                model.append(progress);
                model.addEventListener("load", () => resolve(true), { once: true });
                model.addEventListener("error", () => resolve(false), { once: true });
                host.current.append(model);
                place(model, helloPoint());
                model.setAttribute("src", modelSrc);
              })
          )
          .catch(() => false);

    (async () => {
      const has3d = await Promise.race([modelReady, new Promise<boolean>((r) => window.setTimeout(() => r(false), MODEL_WAIT_MS))]);
      if (runId.current !== id) return;
      const model = made.model;
      if (has3d && model) {
        viewer.current = model;
        place(model, helloPoint());
        model.animationName = "Wave";
        model.play();
        setReady3d(true);
      } else {
        model?.remove();
        setNoModel(true);
      }
      if (!(await wait(reduce ? 0 : 450, id))) return;
      setStage("greet");
      // Chờ dữ liệu tối đa 1,2 giây; chậm hơn thì bỏ qua các dòng việc hôm nay
      const loaded = await Promise.race([linesPromise, new Promise<string[]>((r) => window.setTimeout(() => r([]), 1200))]);
      if (runId.current !== id) return;
      setLines(loaded);
      for (let index = 1; index <= loaded.length; index += 1) {
        if (!(await wait(reduce ? 0 : 350, id))) return;
        setShown(index);
      }
      if (!(await wait(reduce ? 300 : 1600, id))) return;

      // đợi trang học dựng xong thanh menu rồi mới đo vị trí logo
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)));
      const logo = findLogo();
      const leaper = viewer.current;
      if (!leaper || !logo) {
        setStage("leap");
        // Không có 3D / không thấy logo: Starly mờ đi, logo nảy
        if (!(await wait(reduce ? 200 : 600, id))) return;
        catchLogo(logo);
        finish();
        return;
      }

      // Quay lưng, ngoái lại, nhún lấy đà (LeapAway hoà từ Wave); clip chạy suốt lúc bay
      setStage("turn");
      leaper.animationName = "LeapAway";
      leaper.play({ repetitions: 1 });
      const launched = await new Promise<boolean>((resolve) => {
        const tick = () => {
          if (runId.current !== id) return resolve(false);
          if (leaper.currentTime >= LAUNCH) resolve(true);
          else window.requestAnimationFrame(tick);
        };
        window.requestAnimationFrame(tick);
      });
      if (!launched) return;

      // Rời đất: bụi ở chân, nền mờ dần, bay parabol tới chú khỉ trong logo
      const from = helloPoint();
      burst(from.x, from.y + 92, true);
      setStage("leap");
      host.current?.setAttribute("data-flying", "");
      const to = logoPoint(logo);
      const path = parabola(from, to);
      const t0 = performance.now();
      const landed = await new Promise<boolean>((resolve) => {
        const step = (now: number) => {
          if (runId.current !== id) return resolve(false);
          // tiến độ bay theo thời gian của clip để đường bay và dáng người khớp từng khung;
          // đồng hồ trang chỉ dự phòng khi clip đứng hẳn
          const byClip = (leaper.currentTime - LAUNCH) / (HOLD - LAUNCH);
          const byWall = (now - t0) / (FLIGHT * 1000) - 1.5;
          const u = Math.min(1, Math.max(0, byClip, byWall));
          const at = path(u);
          place(leaper, at);
          if (host.current) {
            host.current.style.transformOrigin = `${at.x}px ${at.y}px`;
            host.current.style.transform = `rotate(${at.roll.toFixed(2)}deg)`;
            if (u > 0.82) host.current.setAttribute("data-land", "");
          }
          if (leaper.currentTime >= HOLD) leaper.pause();
          if (u < 1) window.requestAnimationFrame(step);
          else resolve(true);
        };
        window.requestAnimationFrame(step);
      });
      if (!landed) return;

      // Chạm logo: lún rồi nảy một lần + lấp lánh; sau đó logo đứng yên
      catchLogo(logo);
      burst(to.x, to.y - 0.55 * to.ppm);
      finish();
    })();

    return () => {
      runId.current += 1;
      viewer.current = null;
      made.model?.remove();
    };
  }, []);

  if (stage === "done") return null;
  const leaping = stage === "leap";
  const turning = stage === "turn" || leaping;

  return (
    <div className="fixed inset-0 z-[100]" role="status" aria-live="polite">
      {/* Nền giấy chấm của web, mờ dần khi Starly bay về logo */}
      <div className="sp-splash-bg absolute inset-0 transition-opacity duration-500" style={{ opacity: leaping ? 0 : 1 }} />

      {/* Bóng dưới chân Starly */}
      <span
        aria-hidden
        className="absolute h-3.5 w-[130px] -translate-x-1/2 rounded-[50%] bg-[var(--sp-purple-deep)] transition-all duration-300"
        style={{ left: start.x, top: start.y + 85, opacity: leaping ? 0 : 0.12, transform: `translateX(-50%) scale(${leaping ? 0.5 : 1})` }}
      />

      {/* Ảnh Starly vẫy tay: hiện ngay, nhường chỗ cho Starly 3D khi tải xong (hoặc dùng luôn nếu không có 3D) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/mascot/starly/wave.png"
        alt=""
        draggable={false}
        className="sp-hello-pop absolute w-[200px] -translate-x-1/2 -translate-y-1/2 transition-opacity duration-300"
        style={{ left: start.x, top: start.y - 4, opacity: ready3d || leaping || (dressed && !noModel) ? 0 : 1 }}
      />

      {/* Starly 3D: khung phủ màn hình; data-flying / data-land do bước bay đặt */}
      <div ref={host} aria-hidden className="sp-leap-stage pointer-events-none fixed inset-0" style={{ opacity: ready3d ? 1 : 0 }} />

      {/* Chỗ bấm vào Starly + bong bóng nói */}
      {ready3d && !turning && (
        <button
          type="button"
          aria-label={tx("Chạm vào Starly")}
          onClick={poke}
          className="absolute h-[200px] w-[170px] -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full"
          style={{ left: start.x, top: start.y }}
        />
      )}
      <span
        className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap rounded-2xl border-2 border-[var(--sp-ink)] bg-white px-3 py-1.5 text-sm font-bold text-[var(--sp-ink)] shadow-[3px_3px_0_var(--sp-ink)] transition-opacity duration-200"
        style={{ left: start.x, top: start.y - 140, opacity: giggle && !turning ? 1 : 0 }}
      >
        {tx("Hí hí! 🍌")}
      </span>

      {/* Lời chào + việc hôm nay */}
      <div
        className="absolute inset-x-0 top-[calc(36%+110px)] px-6 text-center transition-all duration-300"
        style={{
          opacity: stage === "greet" ? 1 : 0,
          transform: stage === "greet" ? "none" : "translateY(10px)",
        }}
      >
        <p className="text-[34px] leading-tight text-[var(--sp-purple)] sm:text-[42px]" style={{ fontFamily: "var(--font-sp-display), Impact, sans-serif" }}>
          {greeting},{" "}
          <span className="whitespace-nowrap">
            <span className="sp-squiggle">{name}</span>
            <Sparkle size={24} className="sp-twinkle ml-2 inline-block align-top text-[var(--sp-yellow)]" />
          </span>
        </p>

        <ul className="mx-auto mt-5 flex w-fit flex-col gap-2.5 text-left">
          {(lines.length ? lines : [tx("Sẵn sàng cho buổi học hôm nay")]).map((line, index) => {
            const visible = lines.length ? index < shown : stage === "greet";
            return (
              <li
                key={line}
                className="flex items-center gap-3 text-[16px] font-semibold text-[var(--sp-text-2)] transition-all duration-300"
                style={{ opacity: visible ? 1 : 0, transform: visible ? "none" : "translateX(-10px)" }}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white">
                  <IconCheck size={14} />
                </span>
                {line}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
