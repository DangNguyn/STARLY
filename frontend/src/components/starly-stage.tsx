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
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type RefObject } from "react";
import { tx } from "@/lib/i18n";
import StarlyModel from "@/components/starly-model";
import { Banana3D } from "@/components/banana-3d";
import type { StarlyCue } from "@/components/starly-teleport";

const REACT_LINES = [tx("Chào bạn! 👋"), tx("Giỏi quá, vỗ tay nào!"), tx("Hihi, ngại ghê…"), tx("Học tiếp nha 😉"), tx("Ơ! Gì vậy?"), tx("Ừa, mình ở đây nè!")];
const BANANA_EVERY_MS: [number, number] = [9000, 15000];

export type StarlyStageHandle = { greet: () => void };

type Banana = { key: number; left: number; spin: number };

type Teleport = {
  spotRef: RefObject<HTMLDivElement | null>;
  present: boolean;
  poof: boolean;
  moving: boolean;
  cue?: StarlyCue;
  onCallBack: () => void;
};

export const StarlyStage = forwardRef<StarlyStageHandle, { lines: string[]; rest?: boolean; teleport?: Teleport }>(function StarlyStage(
  { lines, rest = false, teleport },
  ref
) {
  const present = teleport?.present ?? true;
  const away = !present && !teleport?.moving;
  const [action, setAction] = useState<{ clip: string }>();
  const [bubble, setBubble] = useState({ text: lines[0] || tx("Chào bạn!"), key: 0 });
  const [banana, setBanana] = useState<Banana | null>(null);
  const reactIndex = useRef(0);
  const uid = useId().replace(/:/g, "");
  const linesRef = useRef(lines);
  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  const say = useCallback((text: string) => setBubble((old) => ({ text, key: old.key + 1 })), []);
  // Lệnh dịch chuyển (NinjaOut/NinjaIn/vẫy tay) ghi đè động tác + câu nói khi mới hơn
  const topCue = teleport?.cue?.spot === "top" ? teleport.cue : undefined;
  const [seen, setSeen] = useState(0);
  if (topCue && topCue.n !== seen) {
    setSeen(topCue.n);
    setAction({ clip: topCue.clip });
    if (topCue.line) setBubble((old) => ({ text: topCue.line as string, key: old.key + 1 }));
  }

  const play = useCallback((clip: string) => setAction({ clip }), []);
  const react = () => {
    if (!rest) say(REACT_LINES[reactIndex.current++ % REACT_LINES.length]);
  };

  useImperativeHandle(ref, () => ({ greet: () => {
    if (!rest) { play("Wave"); say(tx("Chào bạn! 👋")); }
  } }), [play, rest, say]);

  /* Đổi câu nói theo thời gian */
  useEffect(() => {
    if (rest) return;
    let index = 0;
    const timer = window.setInterval(() => {
      const list = linesRef.current;
      if (!list.length) return;
      index = (index + 1) % list.length;
      say(list[index]);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [rest, say]);

  /* Chuối rơi ở chỗ trống: chỉ khi tab đang mở và Starly đứng yên */
  useEffect(() => {
    if (rest || !present || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    let count = 0;
    let reactionTimer = 0;
    const schedule = () => {
      const [min, max] = BANANA_EVERY_MS;
      timer = window.setTimeout(drop, min + Math.random() * (max - min));
    };
    const drop = () => {
      if (!document.hidden) {
        count += 1;
        setBanana({ key: count, left: 8 + Math.random() * 46, spin: Math.random() < 0.5 ? -1 : 1 });
        // Lần đầu chuối rơi: Starly giật mình nhìn
        if (count === 1 || Math.random() < 0.35) {
          reactionTimer = window.setTimeout(() => {
            play("Startle");
            say(tx("Ơ, chuối kìa! 🍌"));
          }, 900);
        }
      }
      schedule();
    };
    timer = window.setTimeout(drop, 4000);
    return () => { window.clearTimeout(timer); window.clearTimeout(reactionTimer); };
  }, [play, present, rest, say]);

  const eatBanana = () => {
    setBanana(null);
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
        {present && (
          <p key={bubble.key} className="sp-stage-bubble" role="status">
            {rest ? tx("Starly đang ngủ… z z") : bubble.text}
          </p>
        )}
        <div ref={teleport?.spotRef} className="sp-stage">
          <div className={`sp-tp-actor ${present ? "" : "is-gone"} ${teleport?.poof ? "is-poof" : ""}`}>
            <StarlyModel clip={rest ? "Doze" : "Idle"} action={rest ? undefined : action}
              still={rest} interactive={!rest && present} active={present} onPoke={react} />
          </div>
          {away && (
            <div className="sp-stage-away">
              <span>{tx("Starly đang ở Góc đọc ↓")}</span>
              <span className="sp-stage-away-ring" />
              <button type="button" onClick={teleport?.onCallBack}>{tx("Gọi Starly về")}</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
