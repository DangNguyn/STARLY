"use client";

/*
 * Khung chào ở trang Tổng quan (01/12/2026): Starly 3D đứng nhìn thẳng bên phải lời chào,
 * tự diễn nhẹ nhàng (đọc sách, ngó quanh, suy nghĩ, nháy mắt…), có bong bóng lời nói.
 * - Bấm Starly / nút "Chào Starly": Starly phản ứng (vẫy tay, vỗ tay, ngại…).
 * - Lúc đứng yên, thỉnh thoảng một trái chuối 3D rơi xuống chỗ trống cạnh Starly, nảy rồi nằm yên;
 *   bấm vào chuối thì Starly ăn (há miệng nhai). Thay cho Pilot bay/né chuột cũ.
 * - Chưa tải xong khỉ 3D (hoặc máy không chạy được WebGL) thì hiện ảnh tĩnh Starly.
 * - rest = true (Cài đặt "Cho Starly nghỉ"): chỉ hiện ảnh Starly ngủ, không diễn, không rơi chuối.
 */
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { tx } from "@/lib/i18n";
import { loadViewer } from "@/components/starly-house";
import { Banana3D } from "@/components/banana-3d";

const MODEL_SRC = "/mascot/starly.glb";
/* Tự diễn: chậm rãi, không nhảy nhót; xen một lần chớp mắt giữa hai động tác */
const AMBIENT = ["Read", "LookAround", "Think", "Wink", "Stretch", "Nod", "Scratch", "Love", "Yawn"];
const REACT = ["PeekWave", "Clap", "Shy", "Wink", "Surprise", "Nod"];
const REACT_LINES = [tx("Chào bạn! 👋"), tx("Giỏi quá, vỗ tay nào!"), tx("Hihi, ngại ghê…"), tx("Học tiếp nha 😉"), tx("Ơ! Gì vậy?"), tx("Ừa, mình ở đây nè!")];
const BANANA_EVERY_MS: [number, number] = [9000, 15000];
/*
 * Chuyển động mượt: mỗi động tác chạy lặp (không dừng ở khung cuối rồi bật về tư thế gốc),
 * và chuyển sang động tác sau TRƯỚC khi hết một vòng, để model-viewer hoà hai động tác trong FADE giây.
 */
const FADE_S = 0.5;

type Viewer = HTMLElement & {
  animationName: string;
  currentTime: number;
  duration: number;
  updateComplete: Promise<unknown>;
  play: (options?: { repetitions?: number }) => void;
};

export type StarlyStageHandle = { greet: () => void };

type Banana = { key: number; left: number; spin: number };

export const StarlyStage = forwardRef<StarlyStageHandle, { lines: string[]; rest?: boolean }>(function StarlyStage(
  { lines, rest = false },
  ref
) {
  const holder = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [ready, setReady] = useState(false);
  const [bubble, setBubble] = useState({ text: lines[0] || tx("Chào bạn!"), key: 0 });
  const [banana, setBanana] = useState<Banana | null>(null);
  const busy = useRef(false);
  const ambientIndex = useRef(0);
  const reactIndex = useRef(0);
  const uid = useId().replace(/:/g, "");
  const linesRef = useRef(lines);
  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  const say = useCallback((text: string) => setBubble((old) => ({ text, key: old.key + 1 })), []);

  const seqTimer = useRef(0);
  /* Động tác kế tiếp khi rảnh: chớp mắt xen giữa các động tác tự diễn */
  const nextAmbient = useRef<() => void>(() => {});
  const play = useCallback((clip: string, after?: () => void) => {
    const current = viewer.current;
    if (!current) return;
    window.clearTimeout(seqTimer.current);
    current.animationName = clip;
    current.updateComplete.then(() => {
      if (viewer.current !== current) return;
      current.play({ repetitions: Infinity });
      const seconds = Number(current.duration) > 0 ? Number(current.duration) : 2;
      seqTimer.current = window.setTimeout(() => {
        busy.current = false;
        (after || nextAmbient.current)();
      }, Math.max(0.8, seconds - FADE_S) * 1000);
    });
  }, []);
  useEffect(() => {
    let blinkNext = false;
    nextAmbient.current = () => {
      blinkNext = !blinkNext;
      play(blinkNext ? "Blink" : AMBIENT[ambientIndex.current++ % AMBIENT.length]);
    };
    return () => window.clearTimeout(seqTimer.current);
  }, [play]);

  /* Tạo model-viewer khi vào trang (không nghỉ, không giảm chuyển động) */
  useEffect(() => {
    const box = holder.current;
    if (!box || rest) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let dead = false;
    let el: Viewer | null = null;
    loadViewer()
      .then(() => {
        if (dead) return;
        el = document.createElement("model-viewer") as Viewer;
        const attrs: Record<string, string> = {
          loading: "eager",
          "camera-orbit": "0deg 80deg 5.4m",
          "camera-target": "0m 1.2m 0m",
          "field-of-view": "30deg",
          "interaction-prompt": "none",
          "shadow-intensity": "0",
          "disable-zoom": "",
          "disable-pan": "",
          "disable-tap": "",
          "animation-crossfade-duration": String(FADE_S * 1000),
          alt: tx("Starly, chú khỉ linh vật"),
        };
        Object.entries(attrs).forEach(([key, value]) => el!.setAttribute(key, value));
        const bar = document.createElement("div");
        bar.setAttribute("slot", "progress-bar");
        el.appendChild(bar);
        el.addEventListener("load", () => {
          if (dead) return;
          setReady(true);
          if (!reduced) nextAmbient.current();
        });
        el.addEventListener("error", (event) => console.warn("Starly 3D chưa tải được, dùng ảnh tĩnh:", (event as unknown as CustomEvent).detail));
        box.appendChild(el);
        el.setAttribute("src", MODEL_SRC);
        viewer.current = el;
      })
      .catch(() => {
        /* không tải được: giữ ảnh tĩnh */
      });
    return () => {
      dead = true;
      el?.remove();
      viewer.current = null;
      setReady(false);
    };
  }, [rest]);

  const react = useCallback(() => {
    if (rest) return;
    const index = reactIndex.current++ % REACT.length;
    busy.current = true;
    play(REACT[index]);
    say(REACT_LINES[index]);
  }, [play, rest, say]);

  useImperativeHandle(ref, () => ({ greet: () => (rest ? undefined : (play("PeekWave"), say(tx("Chào bạn! 👋")))) }), [play, rest, say]);

  /* Đổi câu nói theo thời gian */
  useEffect(() => {
    if (rest) return;
    let index = 0;
    const timer = window.setInterval(() => {
      const list = linesRef.current;
      if (!list.length || busy.current) return;
      index = (index + 1) % list.length;
      say(list[index]);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [rest, say]);

  /* Chuối rơi ở chỗ trống: chỉ khi tab đang mở và Starly đứng yên */
  useEffect(() => {
    if (rest || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    let count = 0;
    const schedule = () => {
      const [min, max] = BANANA_EVERY_MS;
      timer = window.setTimeout(drop, min + Math.random() * (max - min));
    };
    const drop = () => {
      if (!document.hidden && !busy.current) {
        count += 1;
        setBanana({ key: count, left: 8 + Math.random() * 46, spin: Math.random() < 0.5 ? -1 : 1 });
        // Lần đầu chuối rơi: Starly giật mình nhìn
        if (count === 1 || Math.random() < 0.35) {
          window.setTimeout(() => {
            if (busy.current) return;
            play("Surprise");
            say(tx("Ơ, chuối kìa! 🍌"));
          }, 900);
        }
      }
      schedule();
    };
    timer = window.setTimeout(drop, 4000);
    return () => window.clearTimeout(timer);
  }, [play, rest, say]);

  const eatBanana = () => {
    setBanana(null);
    busy.current = true;
    play("Eat");
    say(tx("Măm măm, ngon quá! 😋"));
  };

  return (
    <div className="sp-stage-wrap">
      {/* Chỗ trống bên trái Starly: chuối rơi */}
      <div className="sp-banana-zone" aria-hidden={!banana}>
        {banana && (
          <span key={banana.key} className="sp-banana-slot" style={{ left: `${banana.left}%`, ["--spin" as string]: banana.spin }}>
            <span className="sp-banana-shadow" />
            <button
              type="button"
              onClick={eatBanana}
              onAnimationEnd={(event) => {
                if (event.animationName === "sp-banana-life") setBanana(null);
              }}
              className="sp-banana-drop"
              aria-label={tx("Cho Starly ăn chuối")}
              title={tx("Cho Starly ăn chuối")}
            >
              <span className="sp-banana-body">
                <Banana3D uid={`${uid}-${banana.key}`} className="h-full w-full" />
              </span>
            </button>
          </span>
        )}
      </div>

      <div className="sp-stage-col">
        <p key={bubble.key} className="sp-stage-bubble" role="status">
          {rest ? tx("Starly đang ngủ… z z") : bubble.text}
        </p>
        <div
          className={`sp-stage ${ready ? "is-ready" : ""}`}
          role="button"
          tabIndex={0}
          aria-label={tx("Starly, chú khỉ linh vật. Bấm để Starly phản ứng")}
          onClick={react}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              react();
            }
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={rest ? "/mascot/starly/sleep.png" : "/mascot/starly/idle.png"} alt="" className="sp-stage-still" />
          <div ref={holder} className="sp-stage-3d" />
        </div>
      </div>
    </div>
  );
});
