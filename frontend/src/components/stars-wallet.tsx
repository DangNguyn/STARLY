"use client";

/* Nút ⭐ Sao Starly trên thanh trên cùng và bảng "Kiếm sao" */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { currentLocale, tx } from "@/lib/i18n";
import { openNps } from "@/lib/nps";
import { claimStar, openSubjectShare, refreshStars, takeNewlyReady, useStars, type StarTask } from "@/lib/stars";
import { COMMUNITY_ENABLED } from "@/lib/community";
import { IconChevronLeft, IconChevronRight, IconX } from "@/components/icons";

const TASK_ICON: Record<string, string> = {
  streak_day: "🔥",
  session: "📘",
  quiz: "✏️",
  quiz_good: "🎯",
  flash: "🗂",
  all_done: "🏆",
  streak: "🏅",
  first_plan: "🗺",
  feedback: "💬",
  subject_done: "🏆",
  // lịch sử cũ
  day: "🔥",
};

const STUDY_ACTION = { href: "/study-materials", label: "Vào học" };
const QUIZ_ACTION = { href: "/quizzes", label: "Chọn bài kiểm tra" };
const TASK_ACTION: Record<string, { href: string; label: string }> = {
  streak_day: STUDY_ACTION,
  session: STUDY_ACTION,
  quiz: QUIZ_ACTION,
  quiz_good: QUIZ_ACTION,
  flash: { href: "/flashcards", label: "Ôn flashcard" },
  first_plan: { href: "/study-plans", label: "Tạo kế hoạch ôn thi" },
};

type Notice = { id: number; icon: string; title: string; text: string } | null;

/* Thông báo nhỏ góc dưới: hoàn thành nhiệm vụ, nhận sao */
function StarToast({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(onClose, 4000);
    return () => clearTimeout(t);
  }, [notice, onClose]);
  if (!notice) return null;
  return createPortal(
    <div
      key={notice.id}
      role="status"
      className="sp-star-toast fixed bottom-6 right-6 z-[70] flex max-w-[340px] items-center gap-3 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] py-3 pl-3 pr-4 shadow-[4px_4px_0_var(--sp-purple-deep)]"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--sp-yellow)] text-[22px]">{notice.icon}</span>
      <span className="min-w-0 leading-tight">
        <b className="block text-[14px] text-[var(--sp-ink)]">{notice.title}</b>
        <small className="text-[12.5px] text-[var(--sp-muted)]">{notice.text}</small>
      </span>
    </div>,
    document.body
  );
}

const SOON = [
  ["⭐", "Viết đánh giá gói ôn sẵn", "+30"],
  ["❤️", "Bài chia sẻ trong Cộng đồng được 10 tim", "+20"],
  ["🛍", "Đổi sao lấy đồ cho Starly ở Chợ Starly", ""],
];

export default function StarsWallet() {
  const { data, error } = useStars();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"earn" | "history">("earn");

  const [notice, setNotice] = useState<Notice>(null);
  const closeNotice = useCallback(() => setNotice(null), []);

  // Tải lại khi chuyển trang (vừa học xong một buổi, nộp bài…), khi quay lại tab, và mỗi phút
  // khi đang mở trang (đang học bài thì nhiệm vụ "giữ chuỗi" xong giữa chừng)
  useEffect(() => {
    void refreshStars();
  }, [pathname]);
  useEffect(() => {
    const onFocus = () => void refreshStars();
    window.addEventListener("focus", onFocus);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refreshStars();
    }, 60_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, []);

  // Báo khi có nhiệm vụ vừa hoàn thành
  useEffect(() => {
    if (!data) return;
    const fresh = takeNewlyReady(data.tasks);
    if (!fresh.length) return;
    const t = setTimeout(
      () =>
        setNotice({
          id: Date.now(),
          icon: "🎉",
          title: fresh.length === 1 ? tx("Bạn đã hoàn thành 1 nhiệm vụ!") : tx("Bạn đã hoàn thành {0} nhiệm vụ!", [fresh.length]),
          text:
            fresh.length === 1
              ? tx("{0} · bấm ⭐ để nhận +{1} sao", [tx(fresh[0].title), fresh[0].reward])
              : tx("Bấm ⭐ ở góc trên để nhận sao"),
        }),
      0
    );
    return () => clearTimeout(t);
  }, [data]);

  const onClaimed = useCallback((stars: number, title: string) => {
    setNotice({ id: Date.now(), icon: "⭐", title: tx("+{0} sao", [stars]), text: tx("Đã nhận: {0}", [tx(title)]) });
  }, []);

  if (error && !data) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void refreshStars();
        }}
        aria-label={tx("Sao Starly: {0} sao", [data?.balance ?? 0])}
        className="relative flex h-[46px] items-center gap-1.5 rounded-2xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3.5 text-[14px] font-extrabold text-[var(--sp-ink)] hover:border-[var(--sp-purple-deep)]"
      >
        <span className="text-[16px]">⭐</span>
        {data ? data.balance.toLocaleString(currentLocale()) : "…"}
        {data && data.ready > 0 && (
          <span
            aria-label={tx("{0} nhiệm vụ chờ nhận sao", [data.ready])}
            className="absolute -right-2 -top-2 flex h-[20px] min-w-[20px] animate-bounce items-center justify-center rounded-full border-2 border-[var(--sp-surface)] bg-[var(--sp-pink)] px-1 text-[10.5px] font-extrabold text-white"
          >
            {data.ready}
          </span>
        )}
      </button>
      <StarToast notice={notice} onClose={closeNotice} />

      {open && data && (
        <StarBook data={data} tab={tab} setTab={setTab} onClose={() => setOpen(false)} onClaimed={onClaimed} />
      )}
    </>
  );
}

/* Bảng Sao Starly dạng quyển sách mở: trang trái là sao và việc kiếm sao, trang phải là lịch chuỗi */
function StarBook({
  data,
  tab,
  setTab,
  onClose,
  onClaimed,
}: {
  data: NonNullable<ReturnType<typeof useStars>["data"]>;
  tab: "earn" | "history";
  setTab: (t: "earn" | "history") => void;
  onClose: () => void;
  onClaimed: (stars: number, title: string) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Mở sách thì khoá cuộn trang phía sau; đóng sách mới cuộn lại được
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const gap = window.innerWidth - html.clientWidth; // bù chỗ thanh cuộn để trang không bị giật ngang
    const before = { html: html.style.overflow, body: body.style.overflow, pad: body.style.paddingRight };
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    if (gap > 0) body.style.paddingRight = `${gap}px`;
    return () => {
      html.style.overflow = before.html;
      body.style.overflow = before.body;
      body.style.paddingRight = before.pad;
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center overscroll-none bg-[#2f2a4a]/45 p-3 sm:p-5" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tx("Sao Starly của bạn")}
        className="sp-no-scrollbar relative max-h-[92vh] w-full max-w-[1020px] overflow-y-auto overscroll-none rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] p-[6px] shadow-[6px_6px_0_var(--sp-purple-deep)] md:grid md:h-[min(680px,90vh)] md:grid-cols-2 md:overflow-hidden"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={tx("Đóng")}
          className="absolute right-4 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25 md:bg-[var(--sp-lav)] md:text-[var(--sp-purple-deep)] md:hover:bg-[var(--sp-lav-line)]"
        >
          <IconX size={17} />
        </button>

        {/* Trang trái */}
        <section className="relative flex flex-col overflow-hidden rounded-[20px] bg-[var(--sp-purple-deep)] md:min-h-0 md:rounded-r-[6px]">
          <div className="shrink-0 px-6 pb-5 pt-6 text-white">
            <p className="text-[13px] font-semibold opacity-80">{tx("Sao Starly của bạn")}</p>
            <p className="mt-1 flex items-end gap-2">
              <span className="font-[family-name:var(--font-sp-display)] text-[48px] leading-none">⭐ {data.balance.toLocaleString(currentLocale())}</span>
              {data.today > 0 && <span className="mb-1 rounded-full bg-[var(--sp-pink)] px-2.5 py-0.5 text-[12.5px] font-bold">{tx("+{0} hôm nay", [data.today])}</span>}
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[
                [`🔥 ${data.streak}`, tx("Chuỗi hiện tại")],
                [String(data.best_streak), tx("Chuỗi dài nhất")],
                [String(data.study_days), tx("Ngày đã học")],
              ].map(([n, l]) => (
                <div key={l} className="rounded-2xl bg-white/10 px-2 py-2">
                  <b className="block text-[18px]">{n}</b>
                  <span className="text-[11.5px] opacity-80">{l}</span>
                </div>
              ))}
            </div>
          </div>
          <div
            role="region"
            aria-label={tx(tab === "earn" ? "Kiếm sao" : "Lịch sử")}
            tabIndex={0}
            className="sp-no-scrollbar min-h-0 flex-1 bg-[var(--sp-surface)] px-5 pb-6 pt-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--sp-purple-deep)] md:overflow-y-auto md:overscroll-none"
          >
            <div className="flex gap-1.5">
              {([["earn", tx("Kiếm sao")], ["history", tx("Lịch sử")]] as const).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`h-9 rounded-full border-[1.5px] px-4 text-[13px] font-bold ${tab === k ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white" : "border-[var(--sp-line)] text-[var(--sp-purple-deep)]"}`}
                >
                  {l}
                </button>
              ))}
            </div>
            {tab === "earn" ? (
              <>
                {data.ready_ledger === false && (
                  <p className="mt-3 rounded-xl bg-[var(--sp-amber-bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--sp-amber-dark)]">
                    {tx("Máy chủ chưa bật sổ sao nên chưa nhận được sao. Nhóm Starly đang cập nhật.")}
                  </p>
                )}
                <div className="mb-1.5 mt-4 flex items-baseline justify-between">
                  <p className="text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--sp-soft)]">{tx("Nhiệm vụ hôm nay")}</p>
                  <ResetIn />
                </div>
                <div className="space-y-2">
                  {data.tasks.filter((t) => t.group === "daily").map((task) => (
                    <TaskRow key={task.claim_key} task={task} onGo={onClose} onClaimed={onClaimed} />
                  ))}
                </div>
                <p className="mb-1.5 mt-5 text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--sp-soft)]">{tx("Mốc chuỗi")}</p>
                <div className="space-y-2">
                  {data.tasks.filter((t) => t.group === "streak").map((task) => (
                    <TaskRow key={task.claim_key} task={task} onGo={onClose} onClaimed={onClaimed} />
                  ))}
                </div>
                <p className="mb-1.5 mt-5 text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--sp-soft)]">{tx("Nhiệm vụ một lần")}</p>
                <div className="space-y-2">
                  {data.tasks.filter((t) => t.group === "once" && (t.key !== "subject_done" || COMMUNITY_ENABLED)).map((task) => (
                    <TaskRow key={task.claim_key} task={task} onGo={onClose} onClaimed={onClaimed} />
                  ))}
                </div>
                <p className="mb-1.5 mt-5 text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--sp-soft)]">{tx("Sắp có")}</p>
                <div className="space-y-1.5">
                  {SOON.map(([icon, title, reward]) => (
                    <div key={title} className="flex items-center gap-3 rounded-2xl border-[1.5px] border-dashed border-[var(--sp-line)] px-3 py-2.5 text-[13.5px] text-[var(--sp-muted)]">
                      <span className="text-[18px] grayscale">{icon}</span>
                      <span className="flex-1">{tx(title)}</span>
                      {reward && <b>{reward} ⭐</b>}
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[12px] text-[var(--sp-muted)]">{tx("Làm xong nhiệm vụ thì bấm Nhận để cộng sao. Nhiệm vụ hôm nay làm mới lúc 0:00.")}</p>
              </>
            ) : (
              <History />
            )}
          </div>
        </section>

        {/* Gáy sách */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-[6px] left-1/2 z-[5] hidden w-10 -translate-x-1/2 bg-gradient-to-r from-transparent via-black/15 to-transparent md:block" />

        {/* Trang phải: lịch chuỗi */}
        <section className="sp-no-scrollbar relative mt-[6px] rounded-[20px] bg-[var(--sp-surface)] md:mt-0 md:min-h-0 md:overflow-y-auto md:overscroll-none md:rounded-l-[6px]">
          <StreakCalendar data={data} onGo={onClose} />
        </section>
      </div>
    </div>,
    document.body
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function StreakCalendar({ data, onGo }: { data: NonNullable<ReturnType<typeof useStars>["data"]>; onGo: () => void }) {
  const [today] = useState(() => new Date());
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const cal = data.calendar;
  const days = useMemo(() => new Set(cal?.days || []), [cal]);
  const milestones = useMemo(() => new Map((cal?.milestones || []).map((m) => [m.date, m])), [cal]);
  const next = cal?.next;
  const need = data.streak_seconds ?? 30;
  const secs = Math.min(need, data.today_seconds ?? 0);
  const todayKey = keyOf(today);

  // Ô lịch: bắt đầu từ thứ Hai
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const total = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(offset).fill(null), ...Array.from({ length: total }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  while (cells.length % 7) cells.push(null);

  // Các ngày sắp tới nếu học đều tới mốc kế tiếp
  const planned = new Set<string>();
  if (next) {
    const start = data.studied_today ? new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1) : new Date(today);
    for (let d = new Date(start); keyOf(d) <= next.date; d.setDate(d.getDate() + 1)) planned.add(keyOf(d));
  }

  const monthLabel = month.toLocaleDateString(currentLocale(), { month: "long", year: "numeric" });
  const weekdays = [tx("T2"), tx("T3"), tx("T4"), tx("T5"), tx("T6"), tx("T7"), tx("CN")];
  const isThisMonth = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth();
  const MARKS = [
    [3, 10],
    [7, 25],
    [14, 50],
    [30, 100],
  ];

  return (
    <div className="px-5 pb-6 pt-6 md:pt-7">
      <p className="font-[family-name:var(--font-sp-accent)] text-[15px] italic text-[var(--sp-pink-dark)]">{tx("Nhật ký chuỗi học")}</p>
      <div className="mt-1 flex items-end justify-between gap-3">
        <h3 className="text-[22px] font-bold leading-tight text-[var(--sp-ink)]">
          🔥 {tx("{0} ngày liên tục", [data.streak])}
        </h3>
        {next && (
          <span className="rounded-full bg-[var(--sp-amber-bg)] px-2.5 py-1 text-[12px] font-bold text-[var(--sp-amber-dark)]">
            {tx("Mốc {0} ngày: +{1} ⭐", [next.length, next.stars])}
          </span>
        )}
      </div>

      {/* Trạng thái hôm nay */}
      <div
        className={`mt-3 rounded-2xl border-[1.5px] px-3.5 py-3 ${data.studied_today ? "border-emerald-200 bg-emerald-50/70 dark:bg-transparent" : "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)]"}`}
      >
        {data.studied_today ? (
          <p className="text-[13.5px] font-bold text-emerald-800 dark:text-emerald-300">✓ {tx("Hôm nay bạn đã giữ chuỗi. Mai nhớ quay lại nhé!")}</p>
        ) : (
          <>
            <p className="text-[13.5px] font-bold text-[var(--sp-pink-dark)]">
              {tx("Vào học bài {0} giây để giữ chuỗi hôm nay", [need])}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/70 dark:bg-black/20">
                <div className="h-full rounded-full bg-[var(--sp-pink)]" style={{ width: `${(secs / need) * 100}%` }} />
              </div>
              <small className="text-[12px] font-bold text-[var(--sp-pink-dark)]">
                {secs}/{need}s
              </small>
            </div>
            <Link href={STUDY_ACTION.href} onClick={onGo} className="mt-2 inline-block text-[12.5px] font-bold text-[var(--sp-peri-dark)] hover:underline">
              {tx(STUDY_ACTION.label)} →
            </Link>
          </>
        )}
      </div>

      {/* Lịch tháng */}
      <div className="mt-4 flex items-center justify-between">
        <button
          type="button"
          aria-label={tx("Tháng trước")}
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
          className="flex h-8 w-8 items-center justify-center rounded-lg border-[1.5px] border-[var(--sp-line)] text-[var(--sp-purple-deep)] hover:border-[var(--sp-purple-deep)]"
        >
          <IconChevronLeft size={16} />
        </button>
        <b className="text-[15px] capitalize text-[var(--sp-ink)]">{monthLabel}</b>
        <button
          type="button"
          aria-label={tx("Tháng sau")}
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          className="flex h-8 w-8 items-center justify-center rounded-lg border-[1.5px] border-[var(--sp-line)] text-[var(--sp-purple-deep)] hover:border-[var(--sp-purple-deep)]"
        >
          <IconChevronRight size={16} />
        </button>
      </div>
      <div className="mt-2.5 grid grid-cols-7 gap-1.5 text-center">
        {weekdays.map((w) => (
          <span key={w} className="pb-1 text-[11px] font-extrabold uppercase text-[var(--sp-soft)]">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const k = keyOf(d);
          const studied = days.has(k);
          const milestone = milestones.get(k);
          const isNext = next?.date === k;
          const isPlanned = planned.has(k) && !isNext;
          const isToday = k === todayKey;
          return (
            <div
              key={k}
              title={milestone ? milestone.label : isNext ? tx("Mốc {0} ngày: +{1} sao", [next?.length, next?.stars]) : undefined}
              className={`relative flex aspect-square flex-col items-center justify-center rounded-xl text-[13px] font-bold ${
                studied
                  ? "bg-gradient-to-br from-[#ff9a3c] to-[var(--sp-pink)] text-white"
                  : isNext
                    ? "border-2 border-dashed border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]"
                    : isPlanned
                      ? "border border-dashed border-[var(--sp-line)] text-[var(--sp-muted)]"
                      : k < todayKey
                        ? "text-[var(--sp-soft)]"
                        : "text-[var(--sp-text-2)]"
              } ${isToday ? "ring-2 ring-[var(--sp-purple-deep)] ring-offset-2 ring-offset-[var(--sp-surface)]" : ""}`}
            >
              <span>{d.getDate()}</span>
              {studied && <span className="-mt-0.5 text-[10px] leading-none">🔥</span>}
              {(milestone || isNext) && (
                <span className="absolute -right-1.5 -top-1.5 rounded-full border-2 border-[var(--sp-surface)] bg-[var(--sp-yellow)] px-1 text-[9.5px] font-extrabold leading-[14px] text-[#3d3f8f]">
                  +{milestone ? milestone.stars : next?.stars}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {!isThisMonth && (
        <button type="button" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))} className="mt-2 text-[12.5px] font-bold text-[var(--sp-peri-dark)] hover:underline">
          {tx("Về tháng này")}
        </button>
      )}

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11.5px] font-semibold text-[var(--sp-muted)]">
        <span className="flex items-center gap-1.5">
          <i className="h-3 w-3 rounded bg-gradient-to-br from-[#ff9a3c] to-[var(--sp-pink)]" /> {tx("Đã giữ chuỗi")}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="h-3 w-3 rounded border-2 border-dashed border-[var(--sp-pink)]" /> {tx("Mốc sắp tới")}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="rounded-full bg-[var(--sp-yellow)] px-1 text-[9px] font-extrabold not-italic text-[#3d3f8f]">+N</i> {tx("Sao thưởng")}
        </span>
      </div>

      {/* Các mốc chuỗi */}
      <p className="mb-1.5 mt-5 text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--sp-soft)]">{tx("Mốc chuỗi")}</p>
      <div className="grid grid-cols-4 gap-1.5">
        {MARKS.map(([d, r]) => {
          const reached = data.streak >= d;
          return (
            <div
              key={d}
              className={`rounded-2xl border-[1.5px] px-1 py-2 text-center ${reached ? "border-[var(--sp-yellow)] bg-[var(--sp-amber-bg)]" : "border-[var(--sp-line)]"}`}
            >
              <b className={`block text-[15px] ${reached ? "text-[var(--sp-amber-dark)]" : "text-[var(--sp-ink)]"}`}>{reached ? "✓ " : ""}{tx("{0} ngày", [d])}</b>
              <span className="text-[12px] font-bold text-[var(--sp-amber-dark)]">+{r} ⭐</span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[12px] text-[var(--sp-muted)]">{tx("Qua 30 ngày, mỗi 30 ngày liên tục thêm +100 ⭐. Bỏ một ngày thì chuỗi bắt đầu lại.")}</p>
    </div>
  );
}

/* Đếm ngược tới 0:00 (giờ máy người dùng, ở Việt Nam trùng giờ máy chủ) */
function ResetIn() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const d = new Date(now);
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  const mins = Math.max(0, Math.ceil((midnight - now) / 60_000));
  return (
    <span className="text-[11.5px] font-semibold text-[var(--sp-muted)]">
      🔄 {tx("Làm mới sau {0} giờ {1} phút", [Math.floor(mins / 60), mins % 60])}
    </span>
  );
}

function TaskRow({ task, onGo, onClaimed }: { task: StarTask; onGo: () => void; onClaimed: (stars: number, title: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const action = TASK_ACTION[task.key];
  const { value, goal } = task.progress;
  const pct = Math.min(100, Math.round((value / Math.max(goal, 1)) * 100));
  const showBar = goal > 1 && task.state === "todo";
  const tone =
    task.state === "ready"
      ? "border-[var(--sp-pink)] bg-[var(--sp-pink-bg)]"
      : task.state === "claimed"
        ? "border-emerald-200 bg-emerald-50/60 dark:bg-transparent"
        : "border-[var(--sp-line)]";

  async function claim() {
    setBusy(true);
    setError("");
    try {
      const got = await claimStar(task.claim_key);
      onClaimed(got.stars, got.title);
    } catch (e) {
      setError(e instanceof Error ? e.message : tx("Không nhận được sao, thử lại nhé."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`rounded-2xl border-[1.5px] px-3 py-2.5 ${tone}`}>
      <div className="flex items-center gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[19px] ${task.state === "claimed" ? "bg-white/70 dark:bg-white/10" : "bg-[var(--sp-surface-2)]"}`}>
          {TASK_ICON[task.key] || "⭐"}
        </span>
        <div className="min-w-0 flex-1">
          <b className={`block text-[14px] ${task.state === "claimed" ? "text-[var(--sp-muted)] line-through decoration-1" : "text-[var(--sp-ink)]"}`}>{tx(task.title)}</b>
          <small className="block text-[12px] text-[var(--sp-muted)]">{tx(task.desc)}</small>
          {showBar && (
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--sp-surface-2)]">
                <div className="h-full rounded-full bg-[var(--sp-yellow)]" style={{ width: `${pct}%` }} />
              </div>
              <small className="text-[11.5px] font-bold text-[var(--sp-muted)]">
                {value}/{goal}
                {task.key === "streak_day" ? "s" : ""}
              </small>
            </div>
          )}
        </div>
        <div className="flex max-w-[35%] shrink-0 flex-col items-end gap-1">
          <b className="text-[13.5px] text-[var(--sp-amber-dark)]">+{task.reward} ⭐</b>
          {task.state === "ready" && task.key === "subject_done" && task.subject ? (
            <button
              type="button"
              onClick={() => {
                onGo();
                openSubjectShare(task.subject!.plan_id);
              }}
              className="h-8 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] px-3.5 text-[12.5px] font-extrabold text-white shadow-[2px_2px_0_var(--sp-purple-deep)] transition hover:-translate-y-px"
            >
              {tx("Chia sẻ")}
            </button>
          ) : task.state === "ready" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void claim()}
              className="h-8 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] px-3.5 text-[12.5px] font-extrabold text-white shadow-[2px_2px_0_var(--sp-purple-deep)] transition hover:-translate-y-px disabled:opacity-60"
            >
              {busy ? "…" : tx("Nhận")}
            </button>
          ) : task.state === "claimed" ? (
            <span className="text-[11.5px] font-bold text-emerald-700">✓ {tx("Đã nhận")}</span>
          ) : task.key === "feedback" ? (
            <button
              type="button"
              className="text-[12px] font-bold text-[var(--sp-peri-dark)] hover:underline"
              onClick={() => {
                onGo();
                openNps();
              }}
            >
              {tx("Góp ý ngay →")}
            </button>
          ) : action ? (
            <Link href={action.href} onClick={onGo} className="text-right text-[12px] font-bold text-[var(--sp-peri-dark)] hover:underline">
              {tx(action.label)} →
            </Link>
          ) : null}
        </div>
      </div>
      {error && <p className="mt-1.5 text-[12px] font-semibold text-[var(--sp-red-dark)]">{error}</p>}
    </div>
  );
}

function History() {
  const { data } = useStars();
  if (!data || data.history.length === 0) {
    return <p className="mt-6 text-center text-[14px] text-[var(--sp-muted)]">{tx("Chưa có sao nào. Học xong buổi đầu tiên để nhận +10 ⭐ nhé!")}</p>;
  }
  const groups = new Map<string, typeof data.history>();
  for (const event of data.history) {
    groups.set(event.date, [...(groups.get(event.date) || []), event]);
  }
  return (
    <div className="mt-3 space-y-3 pr-1">
      {[...groups.entries()].map(([day, events]) => (
        <div key={day}>
          <p className="mb-1 flex justify-between text-[12px] font-bold text-[var(--sp-muted)]">
            <span>{new Date(`${day}T00:00:00`).toLocaleDateString(currentLocale(), { weekday: "long", day: "numeric", month: "numeric" })}</span>
            <span className="text-[var(--sp-amber-dark)]">+{events.reduce((sum, e) => sum + e.stars, 0)} ⭐</span>
          </p>
          {events.map((e, i) => (
            <div key={i} className="flex justify-between border-b border-dashed border-[var(--sp-line)] py-1.5 text-[13.5px] last:border-b-0">
              <span className="text-[var(--sp-text-2)]">
                {TASK_ICON[e.kind] || "⭐"} {tx(e.label)}
              </span>
              <b className="text-[var(--sp-amber-dark)]">+{e.stars}</b>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
