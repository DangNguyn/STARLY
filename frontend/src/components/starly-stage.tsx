"use client";

/*
 * Khung chào ở trang Tổng quan (01/12/2026): Starly 3D đứng nhìn thẳng bên phải lời chào,
 * tự diễn nhẹ nhàng (đọc sách, ngó quanh, suy nghĩ, nháy mắt…), có bong bóng lời nói.
 * - Bấm Starly / nút "Chào Starly": Starly phản ứng (vẫy tay, vỗ tay, ngại…).
 * - Lúc đứng yên, thỉnh thoảng một trái chuối 3D rơi xuống chỗ trống cạnh Starly, nảy rồi nằm yên;
 *   bấm vào chuối thì Starly ăn (há miệng nhai). Thay cho Pilot bay/né chuột cũ.
 * - Chưa tải xong khỉ 3D (hoặc máy không chạy được WebGL) thì hiện ảnh tĩnh Starly.
 * - rest = true (Cài đặt "Cho Starly nghỉ"): chỉ hiện ảnh Starly ngủ, không diễn, không rơi chuối.
 * - mood.hungry (09/12/2026): hôm nay chưa học xong buổi nào → Kiki nằm ôm bụng, mặt xanh xao, bụng kêu
 *   "ọc ọc", đổ mồ hôi; bấm vào thì rên đói, chuối rơi thì với không tới. mood.fed: vừa học xong (trước đó
 *   đói) → Kiki ngồi dậy ăn chuối, vỗ tay mừng rồi đứng lại bình thường.
 */
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type RefObject } from "react";
import { tx } from "@/lib/i18n";
import StarlyModel, { type StarlyLie } from "@/components/starly-model";
import { useStreakTimeLeft } from "@/components/kiki-mood";
import { Banana3D } from "@/components/banana-3d";
import type { StarlyCue } from "@/components/starly-teleport";

const REACT_LINES = [tx("Chào bạn! 👋"), tx("Giỏi quá, vỗ tay nào!"), tx("Hihi, ngại ghê…"), tx("Học tiếp nha 😉"), tx("Ơ! Gì vậy?"), tx("Ừa, mình ở đây nè!")];
const BANANA_EVERY_MS: [number, number] = [9000, 15000];
/* Tư thế của Kiki khi đói: nằm nghiêng, lật ngửa, cố ngồi dậy (xoay mô hình, máy quay hạ thấp) */
type Pose = "side" | "back";
const POSES: Record<Pose, StarlyLie> = {
  /* Cùng khoảng cách máy quay (6 m) và cùng chiều cao khung với lúc đứng: Kiki nằm hay đứng dậy đều giữ nguyên cỡ */
  side: { orientation: "90deg 0deg 0deg", cameraOrbit: "-20deg 66deg 6.0m", cameraTarget: "-0.8m 0.45m 0m" },
  back: { orientation: "90deg -90deg 0deg", cameraOrbit: "-20deg 60deg 6.0m", cameraTarget: "-0.8m 0.45m 0m" },
};
/* Lật ngửa rồi gập bụng cố ngồi dậy 2 lần (clip "SitUp" trong starly-wardrobe.glb) mà không nổi:
   [mốc ms, tư thế (null: giữ nguyên), động tác (null: giữ nguyên), câu nói] */
const FLIP_STEPS: [number, Pose | null, string | null, string | null][] = [
  [0, "back", "HungryIdle", tx("Lật ngửa ra… thử đứng dậy nào!")],
  [1000, null, "SitUp", tx("Hự… hự… 💪")],
  [2900, null, null, tx("Cố lên… hự!")],
  [4700, null, "HungryOops", tx("Không nổi… đói quá 😵")],
  [6800, "side", "HungryIdle", null],
];
const HUNGRY_AMBIENT = ["HungryIdle", "HungryScratch", "HungryIdle", "HungryUnsure", "HungryIdle", "HungryLook"];
const HUNGRY_REACT = ["HungryLook", "HungryOops", "HungryUnsure"]; // chỉ clip đói: mặt mếu suốt clip (không lóe cười)
/* Hoạt động lúc nằm đói (tự diễn mỗi 6–10 giây): động tác 3D + hiệu ứng + câu nói */
type HungryActivity = { id: "rumble" | "dream" | "roll" | "flip" | "scratch" | "look" | "sigh"; clip: string; line: string; ms: number };
const HUNGRY_ACTIVITIES: HungryActivity[] = [
  { id: "rumble", clip: "HungryUnsure", line: tx("Ọc ọc ọc… bụng réo dữ quá 😵"), ms: 1800 },
  { id: "dream", clip: "HungryIdle", line: tx("Mơ thấy chuối… 🤤"), ms: 3600 },
  { id: "roll", clip: "HungryUnsure", line: tx("Lăn qua lăn lại vẫn đói…"), ms: 2400 },
  { id: "flip", clip: "HungryIdle", line: tx("Lật ngửa ra… thử đứng dậy nào!"), ms: 7600 },
  { id: "scratch", clip: "HungryScratch", line: tx("Hôm nay mình chưa được ăn gì hết…"), ms: 2400 },
  { id: "look", clip: "HungryLook", line: tx("Có ai cho mình trái chuối không…"), ms: 2600 },
  { id: "sigh", clip: "HungryIdle", line: tx("Haizz… học 1 buổi thôi là mình no rồi"), ms: 2400 },
];
const HUNGRY_POKE = [tx("Ọc ọc… bụng mình kêu nè 😵"), tx("Đói quá, không đứng dậy nổi…"), tx("Cho mình 1 trái chuối đi mà 🥺")];

export type KikiMood = { hungry: boolean; fed: boolean; streak: number; deadline?: string | null };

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

export const StarlyStage = forwardRef<StarlyStageHandle, { lines: string[]; rest?: boolean; teleport?: Teleport; mood?: KikiMood }>(function StarlyStage(
  { lines, rest = false, teleport, mood },
  ref
) {
  const hungry = !rest && Boolean(mood?.hungry);
  const left = useStreakTimeLeft(hungry ? mood?.deadline : null);
  const hungryLines = [
    tx("Đói quá… học 1 buổi cho mình trái chuối nha 🍌"),
    tx("Bụng kêu ọc ọc rồi nè…"),
    ...(mood?.streak && left ? [tx("Còn {0} là mất chuỗi {1} ngày đó 😢", [left, mood.streak])] : []),
    tx("Mỗi buổi học là một trái chuối cho Kiki đó!"),
  ];
  const present = teleport?.present ?? true;
  const away = !present && !teleport?.moving;
  const [action, setAction] = useState<{ clip: string }>();
  const [bubble, setBubble] = useState({ text: lines[0] || tx("Chào bạn!"), key: 0 });
  const [banana, setBanana] = useState<Banana | null>(null);
  const reactIndex = useRef(0);
  const uid = useId().replace(/:/g, "");
  const shownLines = hungry ? hungryLines : lines;
  const linesRef = useRef(shownLines);
  useEffect(() => {
    linesRef.current = shownLines;
  });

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
  const hungryRef = useRef(hungry);
  useEffect(() => {
    hungryRef.current = hungry;
  }, [hungry]);
  const react = () => {
    if (rest) return;
    const list = hungry ? HUNGRY_POKE : REACT_LINES;
    say(list[reactIndex.current++ % list.length]);
  };

  /* Vừa đói → nói câu đói đầu tiên; vừa no (học xong) → ăn chuối, vỗ tay mừng */
  const wasHungry = useRef(false);
  useEffect(() => {
    if (hungry && !wasHungry.current) say(tx("Đói quá… học 1 buổi cho mình trái chuối nha 🍌"));
    wasHungry.current = hungry;
  }, [hungry, say]);
  /* Lúc nằm đói: tự làm một hoạt động mỗi 6–10 giây (tab đang mở, không giảm chuyển động).
     Lần đầu luôn là "lật ngửa, cố ngồi dậy mà không nổi". */
  const [activity, setActivity] = useState<HungryActivity["id"] | null>(null);
  const [pose, setPose] = useState<Pose>("side");
  const busyRef = useRef(false);
  const [celebrating, setCelebrating] = useState(false);
  useEffect(() => {
    busyRef.current = activity !== null || celebrating;
  }, [activity, celebrating]);
  useEffect(() => {
    if (!hungry || !present || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    let steps: number[] = [];
    let last = HUNGRY_ACTIVITIES.findIndex((item) => item.id === "flip") - 1;
    let first = true;
    let count = 0;
    const run = (act: HungryActivity) => {
      setActivity(act.id);
      if (act.id === "flip") {
        steps = FLIP_STEPS.map(([at, nextPose, clip, line]) => window.setTimeout(() => {
          if (nextPose) setPose(nextPose);
          if (clip) play(clip);
          if (line) say(line);
        }, at));
      } else {
        play(act.clip);
        say(act.line);
      }
      steps.push(window.setTimeout(() => setActivity(null), act.ms));
    };
    const next = (wait: number) => {
      timer = window.setTimeout(() => {
        if (!document.hidden) {
          // Lật ngửa cố ngồi dậy: lần đầu và cứ 3 lần lại làm một lần; còn lại chọn ngẫu nhiên (không lặp liền)
          const flipAt = HUNGRY_ACTIVITIES.findIndex((item) => item.id === "flip");
          let pick = first || count % 3 === 0 ? flipAt : Math.floor(Math.random() * HUNGRY_ACTIVITIES.length);
          if (!(first || count % 3 === 0) && (pick === last || pick === flipAt)) pick = (pick + 1 + (pick + 1 === flipAt ? 1 : 0)) % HUNGRY_ACTIVITIES.length;
          first = false;
          count += 1;
          last = pick;
          run(HUNGRY_ACTIVITIES[pick]);
          next(HUNGRY_ACTIVITIES[pick].ms + 4000 + Math.random() * 4000);
          return;
        }
        next(3000);
      }, wait);
    };
    next(3500);
    return () => {
      window.clearTimeout(timer);
      steps.forEach((id) => window.clearTimeout(id));
      setActivity(null);
      setPose("side");
    };
  }, [hungry, present, play, say]);

  /* Vừa học xong (trước đó đói): Kiki đang nằm thì ngồi dậy, đứng lên, ăn chuối, nhảy cẫng lên và nhảy múa */
  const fed = !rest && !hungry && Boolean(mood?.fed);
  const [rising, setRising] = useState(false);
  const [party, setParty] = useState(false);
  useEffect(() => {
    if (!fed) return;
    setRising(true);
    setCelebrating(true);
    const at = (ms: number, act: () => void) => window.setTimeout(act, ms);
    const timers = [
      at(600, () => say(tx("Ơ… có chuối rồi!"))),
      at(1000, () => { setRising(false); play("HungryUnsure"); }), // đứng dậy vẫn còn mặt mệt, ăn chuối xong mới cười
      at(2400, () => { play("Eat"); say(tx("Măm măm! Cảm ơn bạn 🍌")); }),
      at(4800, () => { play("Jump"); say(tx("Kiki đứng dậy được rồi! 🎉")); setParty(true); }),
      at(6200, () => { play("Dance"); say(tx("Yeah! No bụng rồi, vui quá!")); }),
      at(9700, () => { play("Cheer"); say(tx("Có sức rồi! Học tiếp nha 💪")); }),
      at(12000, () => { setParty(false); setCelebrating(false); }),
    ];
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [fed, play, say]);
  const lying = hungry || rising;

  useImperativeHandle(ref, () => ({ greet: () => {
    if (rest) return;
    if (hungry) { play("HungryUnsure"); say(tx("Chào… bạn… mình đói quá 😵")); return; }
    play("Wave"); say(tx("Chào bạn! 👋"));
  } }), [hungry, play, rest, say]);

  /* Đổi câu nói theo thời gian */
  useEffect(() => {
    if (rest) return;
    let index = 0;
    const timer = window.setInterval(() => {
      if (busyRef.current) return; // đang diễn (lật ngửa, mừng học xong): không chen câu khác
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
            if (busyRef.current) return; // đang lật ngửa / diễn: không chen câu nói
            if (hungryRef.current) {
              play("HungryUnsure");
              say(tx("Chuối… 🤤 nhưng mình không với tới"));
            } else {
              play("Startle");
              say(tx("Ơ, chuối kìa! 🍌"));
            }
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
    if (hungry) {
      play("HungryOops");
      say(tx("Chuối này chưa no đâu… học xong 1 buổi mới có chuối thật 🥺"));
      return;
    }
    play("Eat");
    say(tx("Măm măm, ngon quá! 😋"));
  };

  return (
    <div className={`sp-stage-wrap${lying ? " is-hungry" : ""}`}>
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
          <div className={`sp-tp-actor ${present ? "" : "is-gone"} ${teleport?.poof ? "is-poof" : ""} ${hungry && activity ? `is-${activity}` : ""}`}>
            <StarlyModel clip={rest ? "Doze" : lying ? "HungryIdle" : "Idle"} action={rest ? undefined : action}
              still={rest} interactive={!rest && present} active={present} onPoke={react}
              lie={lying ? POSES[hungry ? pose : "side"] : undefined} hungry={lying}
              ambientClips={hungry ? HUNGRY_AMBIENT : undefined} reactionClips={hungry ? HUNGRY_REACT : undefined}
              noFallback={!rest} />
          </div>
          {party && present && (
            <div className="sp-party-fx" aria-hidden="true">
              <i /><i /><i /><i /><i /><i /><i /><i />
            </div>
          )}
          {hungry && present && (
            <div className="sp-hungry-fx" aria-hidden="true">
              <span className={`sp-hungry-growl${activity === "rumble" ? " is-loud" : ""}`}>{activity === "rumble" ? tx("ỌC ỌC ỌC!") : tx("ọc ọc…")}</span>
              {activity === "dream" && (
                <span className="sp-hungry-dream">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/mascot/kiki/chuoi.png" alt="" />
                </span>
              )}
              {(activity === "dream" || activity === "sigh") && <span className="sp-hungry-zzz">z z</span>}
              <span className="sp-hungry-drop" />
              <span className="sp-hungry-drop is-late" />
              <span className="sp-hungry-gloom"><i /><i /><i /><i /></span>
            </div>
          )}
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
