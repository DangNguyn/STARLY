"use client";

/*
 * Popup "Bạn đã học xong môn!": hiện khi một kế hoạch ôn thi đã học hết mọi buổi và không còn bài kiểm tra
 * lại nào (backend/stars.py → nhiệm vụ subject_done). Gợi ý đăng status lên Cộng đồng để nhận +30 sao.
 * - Tự hiện một lần cho mỗi môn; bấm ✕ thì hỏi lại "có thể mất 30 sao", chắc chắn tắt thì không tự hiện nữa.
 * - Vẫn mở lại được từ bảng Sao Starly (nút "Chia sẻ") trong 7 ngày.
 * Chỉ chạy khi bật Cộng đồng. Bài đăng hiện lưu ở bảng tin demo (lib/community.ts); sao là thật (sổ sao).
 */

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tx } from "@/lib/i18n";
import { COMMUNITY_ENABLED, addPost, initials } from "@/lib/community";
import { useCurrentUserName } from "@/lib/current-user";
import { OPEN_SUBJECT_SHARE_EVENT, claimStar, useStars, type StarTask } from "@/lib/stars";
import UserAvatar from "@/components/user-avatar";
import { PilotMascot } from "@/components/loading-play";
import { IconX } from "@/components/icons";

const DISMISSED_KEY = "sp-subject-done-dismissed";

function readDismissed(): string[] {
  try {
    return JSON.parse(window.localStorage.getItem(DISMISSED_KEY) || "[]");
  } catch {
    return [];
  }
}

function rememberDismissed(planId: string) {
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify([...readDismissed(), planId].slice(-100)));
  } catch {
    // không lưu được thì lần sau có thể hỏi lại
  }
}

function confetti(ms: number) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const canvas = document.createElement("canvas");
  canvas.className = "pointer-events-none fixed inset-0 z-[80]";
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas.remove();
  const colors = ["#e0457b", "#5b7fe3", "#f6c343", "#22a06b", "#8f6be8"];
  const parts = Array.from({ length: 150 }, () => ({
    x: window.innerWidth / 2 + (Math.random() - 0.5) * 220,
    y: window.innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 14 - 4,
    r: Math.random() * 6 + 4,
    c: colors[Math.floor(Math.random() * colors.length)],
    a: Math.random() * 6,
    va: (Math.random() - 0.5) * 0.3,
  }));
  const end = performance.now() + ms;
  const tick = (t: number) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of parts) {
      p.vy += 0.35;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.a += p.va;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      ctx.restore();
    }
    if (t < end) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}

export default function SubjectDonePopup() {
  const { data } = useStars();
  const [manual, setManual] = useState<string | null>(null);
  const [closed, setClosed] = useState<string[]>([]);

  const tasks = useMemo(() => (data?.tasks || []).filter((t) => t.key === "subject_done" && t.subject), [data]);

  useEffect(() => {
    const onOpen = (e: Event) => setManual(String((e as CustomEvent).detail || ""));
    window.addEventListener(OPEN_SUBJECT_SHARE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SUBJECT_SHARE_EVENT, onOpen);
  }, []);

  if (!COMMUNITY_ENABLED) return null;

  // Mở tay từ Sao Starly, hoặc tự mở cho môn vừa học xong chưa nhận, chưa tắt
  const task =
    (manual && tasks.find((t) => t.subject?.plan_id === manual)) ||
    tasks.find((t) => t.state === "ready" && !closed.includes(t.claim_key) && !readDismissed().includes(t.subject!.plan_id));
  if (!task) return null;

  return (
    <SubjectShare
      key={task.claim_key}
      task={task}
      streak={data?.streak ?? 0}
      onClose={(dismiss) => {
        if (dismiss && task.subject) rememberDismissed(task.subject.plan_id);
        setClosed((c) => [...c, task.claim_key]);
        setManual(null);
      }}
    />
  );
}

function templates(name: string, sessions: number, days: number, score: string) {
  return [
    ["🎉 Khoe ngắn", `Xong môn ${name} rồi! ${sessions} buổi trong ${days} ngày${score ? `, bài cuối ${score}` : ""} 🎉`],
    ["💪 Truyền động lực", `Học xong ${name} sau ${days} ngày 🔥 Ai đang ôn môn này thì cố lên nha, chia nhỏ mỗi ngày một buổi là kịp!`],
    ["💡 Chia sẻ mẹo", `Hoàn thành ${name} ✅ Mẹo của mình: làm lại câu sai ngay trong ngày và ôn flashcard trước khi ngủ. Ai cần bộ thẻ thì bình luận nhé!`],
  ] as const;
}

function SubjectShare({ task, streak, onClose }: { task: StarTask; streak: number; onClose: (dismiss: boolean) => void }) {
  const s = task.subject!;
  const router = useRouter();
  const userName = useCurrentUserName();
  const [showScore, setShowScore] = useState(true);
  const score = s.last_score != null ? `${s.last_score}%` : "";
  const tpls = templates(s.name, s.sessions, s.days, showScore ? score : "");
  const [tpl, setTpl] = useState(0);
  const [text, setText] = useState<string>(tpls[0][1]);
  const [step, setStep] = useState<"compose" | "done">(task.state === "claimed" ? "done" : "compose");
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fired = useRef(false);

  // Mở popup: khoá cuộn trang phía sau, bắn pháo giấy một lần
  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    if (!fired.current) {
      fired.current = true;
      confetti(2000);
    }
    return () => {
      html.style.overflow = before;
    };
  }, []);

  // ✕: đã đăng thì đóng luôn; chưa đăng thì hỏi lại "có thể mất 30 sao"
  function askClose() {
    if (step === "done") onClose(false);
    else setConfirmClose(true);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (confirmClose) setConfirmClose(false);
      else if (step === "done") onClose(false);
      else setConfirmClose(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmClose, step, onClose]);

  async function post() {
    setBusy(true);
    setError("");
    try {
      await claimStar(task.claim_key);
      addPost({
        by: { name: userName, short: initials(userName), color: "#5b7fe3", me: true },
        type: "progress",
        subject: s.name,
        text: text.trim(),
        progress: { done: s.sessions, total: s.sessions, streak, label: `Hoàn thành môn ${s.name}${showScore && score ? ` · bài cuối ${score}` : ""}` },
      });
      setStep("done");
      confetti(1600);
    } catch (e) {
      setError(e instanceof Error ? e.message : tx("Không đăng được, thử lại nhé."));
    } finally {
      setBusy(false);
    }
  }

  const stats = [
    [`${s.sessions}/${s.sessions}`, tx("buổi học")],
    [score || "—", tx("bài cuối")],
    [`🔥 ${streak}`, tx("ngày liên tục")],
    [s.avg_score != null ? `${s.avg_score}%` : "—", tx("điểm trung bình")],
  ];

  return createPortal(
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-[#2f2a4a]/50 p-3 backdrop-blur-[3px] sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="subject-done-title"
        className="sp-no-scrollbar sp-star-toast relative grid max-h-[94vh] w-full max-w-[880px] overflow-y-auto overscroll-contain rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] shadow-[7px_7px_0_var(--sp-purple-deep)] md:grid-cols-[320px_minmax(0,1fr)]"
      >
        <button
          type="button"
          onClick={askClose}
          aria-label={tx("Đóng")}
          className="absolute right-3.5 top-3.5 z-10 flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--sp-lav)] text-[var(--sp-muted)] hover:bg-[var(--sp-lav-line)] md:bg-[var(--sp-surface-2)]"
        >
          <IconX size={17} />
        </button>

        {/* Bên trái: chúc mừng */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#3d3f8f] via-[#4a4fb8] to-[#5b7fe3] px-6 pb-6 pt-6 text-white md:rounded-l-[24px]">
          <span className="absolute right-5 top-14 flex h-14 w-14 rotate-12 items-center justify-center rounded-full border-[3px] border-white bg-[var(--sp-yellow)] text-[26px] shadow-lg">🏅</span>
          <p className="font-[family-name:var(--font-sp-accent)] text-[15px] italic text-[#ffd6e6]">{tx("Chúc mừng {0}!", [userName.split(" ").slice(-1)[0]])}</p>
          <h2 id="subject-done-title" className="mt-1 font-[family-name:var(--font-sp-display)] text-[34px] leading-[1.05] !text-white">
            {tx("Bạn đã học")}
            <br />
            {tx("xong môn!")}
          </h2>
          <p className="mt-2.5 inline-block rounded-xl bg-white/15 px-2.5 py-1.5 text-[14px] font-bold">{s.name}</p>
          <div className="my-3 flex justify-center">
            <PilotMascot size={130} happy interactive />
          </div>
          <div className="grid grid-cols-2 gap-2 text-center">
            {stats.map(([n, l]) => (
              <div key={l} className="rounded-2xl bg-white/12 px-2 py-2">
                <b className="block text-[19px]">{n}</b>
                <span className="text-[11.5px] opacity-85">{l}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Bên phải */}
        {step === "compose" ? (
          <div className="flex min-w-0 flex-col p-6">
            <h3 className="pr-10 text-[20px] font-bold text-[var(--sp-ink)]">
              {tx("Chia sẻ thành tích lên Cộng đồng")}{" "}
              <span className="ml-1 inline-block rounded-full bg-[var(--sp-amber-bg)] px-2.5 py-0.5 text-[13px] font-extrabold text-[var(--sp-amber-dark)]">+30 ⭐</span>
            </h3>
            <p className="mt-1.5 text-[14px] text-[var(--sp-text-2)]">{tx("Đăng một status khoe môn vừa học xong để truyền động lực cho các bạn cùng ôn, nhận ngay 30 sao.")}</p>

            <div className="mt-3.5 flex flex-1 flex-col rounded-[18px] border-2 border-[var(--sp-line)] px-3.5 py-3">
              <div className="flex items-center gap-2.5">
                <span className="overflow-hidden rounded-xl border-2 border-[var(--sp-purple-deep)]">
                  <UserAvatar size={34} rounded="rounded-[9px]" />
                </span>
                <span className="leading-tight">
                  <b className="block text-[14px] text-[var(--sp-ink)]">{userName}</b>
                  <small className="text-[12px] text-[var(--sp-muted)]">
                    🌏 {tx("Công khai trong Starly")} · <b className="text-[var(--sp-peri-dark)]">#{s.name}</b>
                  </small>
                </span>
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={500}
                aria-label={tx("Nội dung status")}
                className="mt-2.5 min-h-[88px] w-full resize-y bg-transparent text-[15px] leading-relaxed text-[var(--sp-ink)] outline-none"
              />
              <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--sp-soft)]">{tx("Gợi ý nội dung")}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {tpls.map(([label, value], i) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setTpl(i);
                      setText(value);
                    }}
                    className={`h-[30px] rounded-full border-[1.5px] px-3 text-[12.5px] font-bold ${i === tpl ? "border-[var(--sp-peri)] bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]" : "border-[var(--sp-line)] text-[var(--sp-text-2)] hover:border-[var(--sp-peri)]"}`}
                  >
                    {tx(label)}
                  </button>
                ))}
              </div>
              <div className="mt-3 overflow-hidden rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-gradient-to-r from-[#fff7fb] to-[#f4f7ff] dark:from-transparent dark:to-transparent">
                <div className="flex items-center gap-3 px-3.5 py-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] text-[21px]">🏆</span>
                  <span className="min-w-0 leading-tight">
                    <b className="block text-[14.5px] text-[var(--sp-ink)]">{tx("Hoàn thành môn {0}", [s.name])}</b>
                    <small className="text-[12.5px] text-[var(--sp-muted)]">
                      {tx("{0} buổi · {1} ngày", [s.sessions, s.days])}
                      {streak > 0 && ` · 🔥 ${tx("chuỗi {0} ngày", [streak])}`}
                      {showScore && score && ` · ${tx("bài cuối {0}", [score])}`}
                    </small>
                  </span>
                </div>
                <div className="mx-3.5 mb-3 h-2 rounded-full bg-gradient-to-r from-[var(--sp-peri)] to-[var(--sp-pink)]" />
              </div>
              {score && (
                <label className="mt-2.5 flex items-center gap-2 text-[13px] text-[var(--sp-text-2)]">
                  <input type="checkbox" checked={showScore} onChange={(e) => setShowScore(e.target.checked)} /> {tx("Hiện điểm bài cuối")}
                </label>
              )}
            </div>
            {error && <p className="mt-2 rounded-xl bg-[var(--sp-red-bg)] px-3 py-2 text-[13px] text-[var(--sp-red-dark)]">{error}</p>}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
              <small className="text-[12px] text-[var(--sp-muted)]">{tx("Còn {0} ngày để nhận thưởng", [s.days_left])}</small>
              <button
                type="button"
                disabled={busy || text.trim().length < 5}
                onClick={() => void post()}
                className="inline-flex h-11 items-center gap-2 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] px-5 text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] transition hover:-translate-y-px disabled:opacity-50"
              >
                {busy ? tx("Đang đăng…") : tx("Đăng lên Cộng đồng · +30 ⭐")}
              </button>
            </div>
            <p className="mt-2 text-[11.5px] text-[var(--sp-muted)]">{tx("Chỉ đăng thẻ thành tích và lời bạn viết. Tài liệu, câu trả lời và điểm từng bài không được đăng kèm.")}</p>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center p-7 text-center">
            <span className="sp-star-toast text-[72px] leading-none">⭐</span>
            <h3 className="mt-2 text-[26px] font-bold text-[var(--sp-ink)]">{tx("Đã đăng! +30 sao")}</h3>
            <p className="mt-1.5 text-[14px] text-[var(--sp-text-2)]">{tx("Bài viết của bạn đã lên Cộng đồng. Các bạn cùng ôn {0} sẽ thấy và thả tim.", [s.name])}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => onClose(false)}
                className="inline-flex h-11 items-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] px-5 text-[14.5px] font-bold text-[var(--sp-purple-deep)]"
              >
                {tx("Đóng")}
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose(false);
                  router.push("/community");
                }}
                className="inline-flex h-11 items-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] px-5 text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
              >
                {tx("Xem trong Cộng đồng →")}
              </button>
            </div>
          </div>
        )}

        {/* Hỏi lại khi bấm ✕ */}
        {confirmClose && (
          <div className="absolute inset-0 z-20 flex items-center justify-center rounded-[24px] bg-[#2f2a4a]/45 p-4">
            <div role="alertdialog" aria-labelledby="subject-close-title" className="sp-star-toast w-full max-w-[360px] rounded-[22px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-5 text-center shadow-[4px_4px_0_var(--sp-purple-deep)]">
              <span className="text-[38px]">🥺</span>
              <h4 id="subject-close-title" className="mt-1 text-[18px] font-bold text-[var(--sp-ink)]">
                {tx("Bạn có thể mất 30 sao")}
              </h4>
              <p className="mt-1.5 text-[13.5px] text-[var(--sp-text-2)]">
                {tx("Nếu không chia sẻ trong {0} ngày, phần thưởng +30 ⭐ của môn này sẽ hết hạn. Bạn chắc chắn muốn tắt?", [s.days_left])}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setConfirmClose(false)}
                  className="h-11 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                >
                  {tx("Ở lại chia sẻ")}
                </button>
                <button type="button" onClick={() => onClose(true)} className="h-10 rounded-2xl text-[13.5px] font-bold text-[var(--sp-muted)] hover:bg-[var(--sp-surface-2)]">
                  {tx("Vẫn tắt")}
                </button>
              </div>
              <p className="mt-2 text-[11.5px] text-[var(--sp-soft)]">{tx("Đổi ý thì vào ⭐ Sao Starly → Nhiệm vụ một lần để chia sẻ.")}</p>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
