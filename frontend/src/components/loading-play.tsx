"use client";

import { tx } from "@/lib/i18n";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { usePilotOutfit, type PilotOutfit } from "@/components/pilot-wear";
import { PILOT_VIEWBOX, PilotFigure, type FigurePose } from "@/components/pilot-figure";
import { IconBook, IconCheck } from "@/components/icons";
import { JungleRunnerGame, StarlyChaseBar, StarlyChaseLoader, skipLoaderFinish } from "@/components/starly-runner";

/*
 * Màn chờ có linh vật Starly (quyển vở tím đội mũ phi công) và mini-game
 * "Starly chạy rừng chuối" (components/starly-runner.tsx) để người dùng giải trí khi tải lâu; màn tải ngắn là Starly chibi đuổi chuối.
 * - LoadingMascot: màn chờ ngắn, chỉ có Starly.
 * - LoadingPlay: màn chờ dài, có thanh tiến độ ước lượng, 4 bước, Starly nói chuyện và game.
 */

const SAY = [
  tx("Chào bạn! Mình đang đọc giáo trình giúp bạn đây…"),
  tx("Ồ, chương này nhiều ý hay quá, để mình đánh dấu lại."),
  tx("Mình đang chia thành từng buổi học ngắn cho dễ nhớ."),
  tx("Sắp xong rồi, đang soạn câu hỏi lồng trong tóm tắt…"),
  tx("Chờ lâu quá? Bấm \"Chơi trong lúc chờ\" để chạy cùng mình nhé!"),
];
const POKE = [
  tx("Hihi, nhột quá!"),
  tx("Bay lên nào! ✈️"),
  tx("Bạn học chăm thật đó!"),
  tx("Bấm nữa là mình chóng mặt đó nha…"),
  tx("Đếm ngược tới ngày thi, cố lên!"),
];
const TIPS = [
  tx("Mẹo: học 25 phút rồi nghỉ 5 phút giúp nhớ lâu hơn."),
  tx("Mẹo: trả lời câu hỏi lồng trước khi xem đáp án giúp nhớ gấp đôi."),
  tx("Mẹo: ôn lại phần sai sau 1–2 ngày hiệu quả hơn ôn ngay."),
  tx("Mẹo: tự giảng lại cho bạn bè là cách kiểm tra hiểu bài tốt nhất."),
];

/* ================= Linh vật ================= */

export function PilotMascot({
  size = 200,
  interactive = false,
  onPoke,
  outfit: outfitOverride,
  happy = false,
  pose,
  className = "",
}: {
  size?: number;
  interactive?: boolean;
  onPoke?: (event: React.MouseEvent<SVGSVGElement>) => void;
  /* Bộ đồ để mặc thử (Nhà của Starly); bỏ trống thì mặc bộ đã lưu của tài khoản */
  outfit?: PilotOutfit;
  /* happy: mừng rỡ (vd. bài đạt) */
  happy?: boolean;
  /* tư thế cố định (vd. "read" ở màn chờ, "run" trong game) */
  pose?: FigurePose;
  className?: string;
}) {
  const savedOutfit = usePilotOutfit();
  const outfit = outfitOverride ?? savedOutfit;
  const uid = useId().replace(/:/g, "");
  const ref = useRef<SVGSVGElement>(null);
  const [eye, setEye] = useState({ x: 0, y: 0 });
  const [jumping, setJumping] = useState(false);

  // Mắt nhìn theo con trỏ chuột
  useEffect(() => {
    if (!interactive) return;
    const move = (event: MouseEvent) => {
      const box = ref.current?.getBoundingClientRect();
      if (!box?.width) return;
      const clamp = (value: number) => Math.max(-3, Math.min(3, value));
      setEye({
        x: clamp((event.clientX - (box.left + box.width / 2)) / 60),
        y: clamp((event.clientY - (box.top + box.height * 0.45)) / 60),
      });
    };
    document.addEventListener("mousemove", move);
    return () => document.removeEventListener("mousemove", move);
  }, [interactive]);

  return (
    <svg
      ref={ref}
      viewBox={PILOT_VIEWBOX}
      width={size}
      height={size}
      overflow="visible"
      role={interactive ? "button" : "img"}
      aria-label={interactive ? tx("Starly, chú khỉ linh vật. Bấm để Starly nhảy") : tx("Starly, chú khỉ linh vật")}
      className={`sp-pilot ${interactive ? "cursor-pointer" : ""} ${className}`}
      onClick={(event) => {
        if (!interactive) return;
        setJumping(false);
        requestAnimationFrame(() => setJumping(true));
        window.setTimeout(() => setJumping(false), 900);
        onPoke?.(event);
      }}
    >
      <PilotFigure outfit={outfit} uid={uid} pose={jumping ? "jump" : happy ? "cheer" : pose ?? "idle"} look={interactive ? eye : undefined} />
    </svg>
  );
}

/* Màn chờ ngắn: Starly nhỏ cạnh dòng chữ */
export function LoadingMascot({
  text,
  sub,
  className = "max-w-5xl",
  bare = false,
}: {
  text: string;
  sub?: string;
  className?: string;
  /* bare: không viền/bóng, dùng bên trong một thẻ đã có sẵn */
  bare?: boolean;
}) {
  // Màn tải trang: Starly chibi đuổi chuối, chạy tới đâu thanh tải đầy tới đó
  return (
    <div
      data-loader-box
      className={
        bare
          ? `rounded-2xl bg-[var(--sp-surface-2)] px-5 py-4 ${className}`
          : `mx-auto rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-white px-6 py-5 shadow-[6px_6px_0_var(--sp-lav-line)] ${className}`
      }
    >
      <StarlyChaseLoader text={text} sub={sub} cover={bare ? "self" : "page"} />
    </div>
  );
}

/* ================= Màn chờ hai chặng ================= */

const WAIT_SAYS = [
  tx("Mình vẫn đang làm nè, sắp xong rồi!"),
  tx("Mạng hơi chậm, để mình chạy nhanh hơn chút…"),
  tx("Chơi một ván đi, xong là mình gọi liền!"),
];
const SWITCH_AFTER_MS = 5000;
const SMART_EXPECTED_S = 12;

/*
 * 5 giây đầu: màn chờ ngắn (Starly nhỏ + câu chữ của trang).
 * Quá 5 giây: thẻ nở ra thành khung game "Starly chạy rừng chuối".
 * Tải xong: chưa chơi thì tự vào trang; đang chơi thì dừng game, chờ người dùng bấm.
 * Trang hiển thị: if (loading || hold) return <SmartLoading done={!loading} onHoldChange={setHold} … />
 */
export function SmartLoading({
  text,
  sub = tx("Starly đang lật từng trang, chờ mình xíu nhé!"),
  stages,
  continueLabel = "Xem ngay",
  done = false,
  onHoldChange,
}: {
  text: string;
  sub?: string;
  /* 4 bước hiện ở màn chờ dài */
  stages: string[];
  continueLabel?: string;
  done?: boolean;
  /* true khi đã sang màn game: trang giữ màn chờ tới khi gọi lại false */
  onHoldChange?: (hold: boolean) => void;
}) {
  const [long, setLong] = useState(false);
  const [played, setPlayed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const before = useRef<{ height: number }>({ height: 0 });
  const holdRef = useRef(onHoldChange);
  useEffect(() => {
    holdRef.current = onHoldChange;
  }, [onHoldChange]);

  useEffect(() => {
    if (done || long) return;
    const id = window.setTimeout(() => {
      before.current = { height: wrapRef.current?.offsetHeight || 0 };
      // sang khung game: màn tải ngắn bị gỡ nhưng trang chưa xong, không chạy nốt thanh
      skipLoaderFinish();
      setLong(true);
      holdRef.current?.(true);
    }, SWITCH_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [done, long]);

  // Tải xong mà chưa bấm chơi: báo xong một nhịp rồi tự vào trang
  useEffect(() => {
    if (!long || !done || played) return;
    const id = window.setTimeout(() => holdRef.current?.(false), 700);
    return () => window.clearTimeout(id);
  }, [long, done, played]);

  // Bỏ giữ nếu màn chờ bị gỡ giữa chừng
  useEffect(() => () => holdRef.current?.(false), []);

  // Chuyển cảnh: thẻ nở chiều cao sang khung game
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!long || !wrap) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const { height } = before.current;
    const target = wrap.scrollHeight;
    wrap.style.height = `${height}px`;
    void wrap.offsetHeight;
    wrap.style.height = `${target}px`;
    const clear = window.setTimeout(() => (wrap.style.height = ""), 600);

    return () => window.clearTimeout(clear);
  }, [long]);

  return (
    <div ref={wrapRef} className={`mx-auto max-w-[908px] overflow-hidden pb-2 pr-2 transition-[height] duration-500 ease-[cubic-bezier(.3,1.1,.4,1)] ${long ? "sp-smart-long" : ""}`}>
      {long ? (
        <LoadingPlay
          kicker={done ? tx("Cảm ơn bạn đã chờ") : tx("Hơi lâu một chút… chạy cùng Starly nhé!")}
          title={text}
          doneTitle={tx("Xong rồi!")}
          stages={stages}
          expectedSeconds={SMART_EXPECTED_S}
          startAt={SWITCH_AFTER_MS / 1000}
          startInGame
          says={WAIT_SAYS}
          doneNote={tx("Đã xong!")}
          done={done}
          continueLabel={continueLabel}
          onGameStart={() => setPlayed(true)}
          onContinue={() => holdRef.current?.(false)}
        />
      ) : (
        <div data-loader-box className="rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-white px-6 py-5 shadow-[6px_6px_0_var(--sp-lav-line)]">
          <StarlyChaseLoader text={text} sub={sub} expectedSeconds={SMART_EXPECTED_S} />
        </div>
      )}
    </div>
  );
}

/* ================= Màn chờ dài ================= */

export function LoadingPlay({
  kicker = tx("AI đang chia nhỏ giáo trình cho bạn"),
  title,
  doneTitle = tx("Tài liệu đã sẵn sàng"),
  stages,
  stage,
  expectedSeconds = 30,
  done = false,
  continueLabel = tx("Vào học ngay"),
  onContinue,
  onPlayingChange,
  startInGame = false,
  startAt = 0,
  says = SAY,
  doneNote = tx("Tài liệu đã sẵn sàng!"),
  onGameStart,
  appearAfterMs = 0,
}: {
  kicker?: string;
  title: string;
  doneTitle?: string;
  stages: string[];
  /* Bước thật đang chạy (nếu trang biết); không có thì ước lượng theo thời gian */
  stage?: number;
  expectedSeconds?: number;
  done?: boolean;
  continueLabel?: string;
  onContinue?: () => void;
  onPlayingChange?: (playing: boolean) => void;
  /* mở thẳng khung game thay vì khung Starly nói chuyện */
  startInGame?: boolean;
  /* số giây đã chờ trước đó, để thanh tiến độ chạy tiếp chứ không về 0 */
  startAt?: number;
  says?: string[];
  doneNote?: string;
  /* người dùng bấm bắt đầu một ván */
  onGameStart?: () => void;
  /* chỉ hiện màn chờ nếu tải lâu hơn chừng này (ms): tải nhanh thì vào thẳng trang, không nháy màn chờ */
  appearAfterMs?: number;
}) {
  const [visible, setVisible] = useState(appearAfterMs <= 0);
  useEffect(() => {
    if (visible) return;
    const id = window.setTimeout(() => setVisible(true), appearAfterMs);
    return () => window.clearTimeout(id);
  }, [visible, appearAfterMs]);
  const [progress, setProgress] = useState(0);
  const [sayIndex, setSayIndex] = useState(0);
  const [pokeText, setPokeText] = useState<string | null>(null);
  const [tipIndex, setTipIndex] = useState(0);
  const [playing, setPlaying] = useState(startInGame);
  const [sparks, setSparks] = useState<{ id: number; x: number; y: number; dx: number; dy: number }[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);
  const stageStart = useRef<{ stage: number | undefined; at: number }>({ stage: undefined, at: 0 });
  const pokeCount = useRef(0);

  // Tiến độ ước lượng: tiến dần tới 95% rồi chờ backend xong mới lên 100%.
  useEffect(() => {
    if (done) return;
    const started = performance.now() - startAt * 1000;
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (stage === undefined) {
        setProgress(95 * (1 - Math.exp(-(now - started) / 1000 / (expectedSeconds / 2.5))));
        return;
      }
      if (stageStart.current.stage !== stage) stageStart.current = { stage, at: now };
      const inStage = (now - stageStart.current.at) / 1000;
      const span = 100 / stages.length;
      setProgress(Math.min(95, stage * span + (span - 2) * (1 - Math.exp(-inStage / (expectedSeconds / stages.length)))));
    }, 200);
    return () => window.clearInterval(timer);
  }, [done, stage, stages.length, expectedSeconds, startAt]);

  useEffect(() => {
    const talk = window.setInterval(() => {
      setPokeText(null);
      setSayIndex((value) => (value + 1) % says.length);
    }, 6000);
    const tip = window.setInterval(() => setTipIndex((value) => (value + 1) % TIPS.length), 8000);
    return () => {
      window.clearInterval(talk);
      window.clearInterval(tip);
    };
  }, [says.length]);

  const shown = done ? 100 : progress;
  const current = done ? stages.length : stage ?? Math.min(stages.length - 1, Math.floor(shown / (100 / stages.length)));
  const speech = done ? tx("Xong rồi! Vào thôi nào 🎉") : pokeText ?? says[sayIndex % says.length];

  const togglePlaying = () => {
    const next = !playing;
    setPlaying(next);
    onPlayingChange?.(next);
  };

  const poke = (event: React.MouseEvent<SVGSVGElement>) => {
    setPokeText(POKE[pokeCount.current++ % POKE.length]);
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const fresh = Array.from({ length: 7 }, (_, index) => ({
      id: Date.now() + index,
      x: event.clientX - box.left,
      y: event.clientY - box.top,
      dx: Math.random() * 120 - 60,
      dy: -Math.random() * 90 - 20,
    }));
    setSparks((list) => [...list, ...fresh]);
    window.setTimeout(() => setSparks((list) => list.filter((spark) => !fresh.includes(spark))), 900);
  };

  if (!visible) return null;

  return (
    <section
      className="mx-auto max-w-[900px] rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-white px-5 py-6 shadow-[6px_6px_0_var(--sp-lav-line)] sm:px-7"
      role="status"
      aria-live="polite"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div>
          <p className="sp-accent text-[17px] text-[var(--sp-pink)]">{kicker}</p>
          <h2 className="text-[22px] text-[var(--sp-ink)]">{done ? doneTitle : title}</h2>
        </div>
        <p className="text-[26px] font-extrabold text-[var(--sp-purple)]">{Math.floor(shown)}%</p>
      </div>

      {/* Thanh tiến độ: Starly chibi đuổi chuối, chạy tới đâu thanh đầy tới đó */}
      <StarlyChaseBar percent={shown} className="mt-2" />

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stages.map((label, index) => (
          <p
            key={label}
            className={`grid grid-cols-[16px_minmax(0,1fr)] items-center gap-1.5 text-[12.5px] font-bold ${
              index < current ? "text-emerald-600" : index === current ? "text-[var(--sp-peri-dark)]" : "text-[var(--sp-soft)]"
            }`}
          >
            {index < current ? (
              <IconCheck size={15} />
            ) : (
              <span className={`h-2.5 w-2.5 justify-self-center rounded-full ${index === current ? "sp-twinkle bg-[var(--sp-peri)]" : "bg-[var(--sp-line)]"}`} />
            )}
            {label}
          </p>
        ))}
      </div>

      <div
        ref={boxRef}
        className="sp-loading-box relative mt-5 h-[300px] overflow-hidden rounded-[20px] border-2 border-dashed border-[var(--sp-lav-line)] sm:h-[260px]"
      >
        {playing ? (
          <JungleRunnerGame paused={done} onStart={onGameStart} pauseText={tx("{0} Bấm để chơi tiếp hoặc vào ngay.", [doneNote])} />
        ) : (
          <div className="grid h-full grid-cols-1 items-center gap-1.5 p-3 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-6 sm:px-7">
            <div className="justify-self-center">
              <PilotMascot size={170} interactive onPoke={poke} />
            </div>
            <div>
              <div className="sp-loading-bubble relative rounded-[18px] border-2 border-[var(--sp-purple-deep)] bg-white px-4 py-3.5 shadow-[4px_4px_0_var(--sp-pink-line)]">
                <span className="block text-[12px] font-extrabold uppercase tracking-wide text-[var(--sp-pink)]">Starly</span>
                <span className="text-[15px] font-semibold leading-relaxed text-[var(--sp-ink)]">{speech}</span>
              </div>
              <p className="mt-3.5 grid grid-cols-[18px_minmax(0,1fr)] gap-2 text-[13px] text-[var(--sp-muted)]">
                <span className="text-[var(--sp-yellow)]">✦</span>
                {TIPS[tipIndex]}
              </p>
            </div>
          </div>
        )}
        {sparks.map((spark) => (
          <span
            key={spark.id}
            className="sp-spark pointer-events-none absolute text-[18px] text-[var(--sp-yellow)]"
            style={{ left: spark.x, top: spark.y, "--dx": `${spark.dx}px`, "--dy": `${spark.dy}px` } as React.CSSProperties}
          >
            ★
          </span>
        ))}
      </div>

      {done && (
        <p className="mt-3.5 grid grid-cols-[22px_minmax(0,1fr)] items-center gap-2.5 rounded-[14px] border-2 border-[#a7e3c4] bg-emerald-50 px-3.5 py-3 text-sm font-bold text-emerald-700">
          <IconCheck size={20} />
          {playing ? tx("{0} Game đã tạm dừng, bạn có thể vào ngay hoặc chơi tiếp.", [doneNote]) : doneNote}
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <button type="button" onClick={togglePlaying} className="sp-btn sp-btn-secondary h-[46px] text-sm">
          {playing ? tx("☺ Quay lại xem Starly") : tx("🎮 Chơi trong lúc chờ")}
        </button>
        <button
          type="button"
          disabled={!done}
          onClick={onContinue}
          className={`sp-btn sp-btn-primary h-[46px] text-sm ${done ? "!bg-emerald-500" : ""}`}
        >
          <IconBook size={16} />
          {continueLabel}
        </button>
      </div>
    </section>
  );
}
