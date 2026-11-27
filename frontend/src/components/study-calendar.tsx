"use client";

import { tx } from "@/lib/i18n";
/*
 * Lịch tháng của kế hoạch (27/11/2026):
 * - ô ngày ghi việc bằng chữ có màu (Học B3 · 40%, Ôn B2 · trễ, Tổng hợp B3), gồm cả ngày ôn đã chọn;
 * - bấm ngày → khung "Chi tiết ngày" bên phải: sơ đồ đường đi Học → Quiz gốc → Ôn câu sai →
 *   Kiểm tra lại → Bài tổng hợp của từng buổi (điểm bấm được) và một nút việc tiếp theo;
 * - chuyển tháng không giới hạn ("‹ Tháng 10", "Tháng 12 ›", "Về tháng này").
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { IconChevronDown, IconLock } from "@/components/icons";
import { lessonPath, type LessonStatus, type PathNode } from "@/lib/lesson-status";
import { scoreLevel } from "@/lib/score-rules";
import {
  buildMonth,
  monthKey,
  shiftMonth,
  type CalendarDay,
  type CalendarEntry,
  type CalendarPillTone,
  type CalendarResult,
} from "@/lib/study-calendar";

const WEEKDAYS = [tx("Thứ 2"), tx("Thứ 3"), tx("Thứ 4"), tx("Thứ 5"), tx("Thứ 6"), tx("Thứ 7"), "CN"];
const WEEKDAY_LONG = [tx("Thứ Hai"), tx("Thứ Ba"), tx("Thứ Tư"), tx("Thứ Năm"), tx("Thứ Sáu"), tx("Thứ Bảy"), tx("Chủ Nhật")];

/* Màu từng dòng việc trong ô ngày (viền trái + nền) */
const PILL: Record<CalendarPillTone, string> = {
  learn: "border-[var(--sp-peri)] bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]",
  learn_ok: "border-emerald-500 bg-emerald-50 text-emerald-700",
  learn_warn: "border-[var(--sp-amber-dark)] bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]",
  learn_todo: "border-[var(--sp-muted)] bg-[var(--sp-surface-2)] text-[var(--sp-muted)]",
  review: "border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]",
  review_late: "border-[var(--sp-red)] bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]",
  review_done: "border-emerald-500 bg-emerald-50 text-emerald-700",
  final: "border-[var(--sp-red-dark)] bg-[var(--sp-red)] text-white",
  attention: "border-[var(--sp-yellow)] bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]",
  exam: "border-[var(--sp-purple-deep)] bg-white text-[var(--sp-purple-deep)]",
};
const DOT: Record<CalendarPillTone, string> = {
  learn: "bg-[var(--sp-peri)]",
  learn_ok: "bg-emerald-500",
  learn_warn: "bg-[var(--sp-amber-dark)]",
  learn_todo: "bg-[var(--sp-muted)]",
  review: "bg-[var(--sp-pink)]",
  review_late: "bg-[var(--sp-red)]",
  review_done: "bg-emerald-500",
  final: "bg-[var(--sp-red-dark)]",
  attention: "bg-[var(--sp-yellow)]",
  exam: "bg-[var(--sp-purple-deep)]",
};
const LEGEND: { tone: CalendarPillTone; label: string }[] = [
  { tone: "learn_ok", label: tx("Học · đạt") },
  { tone: "learn_warn", label: tx("Học · cần ôn") },
  { tone: "learn_todo", label: tx("Học · chưa xong") },
  { tone: "review", label: tx("Ôn") },
  { tone: "review_late", label: tx("Ôn · trễ") },
  { tone: "final", label: tx("Chờ bài tổng hợp") },
  { tone: "attention", label: tx("Xong · cần chú ý") },
];

/* Dấu X góc ô: ngày đã nộp mọi quiz gốc, màu theo kết quả (L5) */
const STAMP: Record<CalendarResult, { bg: string; stroke: string; label: string }> = {
  passed: { bg: "#22c55e", stroke: "#065f46", label: tx("Đã xong · Đạt") },
  pending_review: { bg: "var(--sp-pink)", stroke: "var(--sp-purple-deep)", label: tx("Đã xong · còn buổi ôn") },
  needs_attention: { bg: "#f59e0b", stroke: "#7c2d12", label: tx("Đã xong · Cần chú ý") },
  final_required: { bg: "var(--sp-red)", stroke: "var(--sp-purple-deep)", label: tx("Cần làm bài tổng hợp") },
};

function DoneStamp({ result }: { result: CalendarResult | null }) {
  const tone = result ? STAMP[result] : null;
  return (
    <span
      title={tone?.label || tx("Đã xong")}
      className="grid h-5 w-5 shrink-0 -rotate-12 place-items-center rounded-full border-2 border-[var(--sp-purple)]"
      style={{ background: tone?.bg || "var(--sp-yellow)" }}
    >
      <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" aria-hidden>
        <path d="M3 3l10 10M13 3L3 13" stroke={tone?.stroke || "var(--sp-purple)"} strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="sr-only">{tone?.label || tx("Đã xong")}</span>
    </span>
  );
}

const shortDate = (dateKey: string) => `${dateKey.slice(8, 10)}/${dateKey.slice(5, 7)}`;

export default function StudyCalendar({
  entries,
  todayKey,
  firstKey,
  lastKey,
}: {
  entries: CalendarEntry[];
  todayKey: string;
  firstKey: string;
  lastKey: string;
}) {
  // Mở ở tháng hiện tại nếu hôm nay nằm trong kế hoạch, không thì tháng của buổi đầu
  const homeMonth = monthKey(todayKey >= firstKey && todayKey <= lastKey ? todayKey : firstKey);
  const [month, setMonth] = useState(homeMonth);
  const [selected, setSelected] = useState(todayKey >= firstKey && todayKey <= lastKey ? todayKey : firstKey);
  const weeks = useMemo(() => buildMonth(month, entries, todayKey), [month, entries, todayKey]);

  const learnDays = new Set(entries.filter((e) => e.kind === "learn").map((e) => e.dateKey)).size;
  const reviewCount = entries.filter((e) => e.kind === "review").length;
  const exam = entries.find((e) => e.kind === "exam");
  const [year, monthNumber] = month.split("-").map(Number);
  const prevMonth = Number(shiftMonth(month, -1).slice(5));
  const nextMonth = Number(shiftMonth(month, 1).slice(5));
  const hasWork = weeks.flat().some((day) => day && day.entries.length > 0);
  const selectedEntries = entries.filter((entry) => entry.dateKey === selected);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="sp-accent text-[17px] text-[var(--sp-pink)]">
            {tx("{0} ngày học · {1} buổi ôn{2}", [learnDays, reviewCount, exam ? ` · thi ${shortDate(exam.dateKey)}` : ""])}
          </p>
          <h3 className="text-[28px] font-extrabold text-[var(--sp-ink)]">{tx("Tháng {0}, {1}", [monthNumber, year])}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} className="sp-btn sp-btn-secondary h-10 px-4 text-sm">
            ‹ {tx("Tháng {0}", [prevMonth])}
          </button>
          {month !== homeMonth && (
            <button type="button" onClick={() => setMonth(homeMonth)} className="sp-btn sp-btn-secondary h-10 px-4 text-sm">
              {tx("Về tháng này")}
            </button>
          )}
          <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} className="sp-btn sp-btn-primary h-10 px-4 text-sm">
            {tx("Tháng {0}", [nextMonth])} ›
          </button>
        </div>
      </div>

      <ul className="mb-4 flex flex-wrap gap-2 text-[12px] font-bold">
        {LEGEND.map((item) => (
          <li key={item.tone} className={`rounded-lg border-l-4 px-2 py-0.5 ${PILL[item.tone]}`}>
            {item.label}
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-1 items-start gap-5 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2" role="grid" aria-label={tx("Lịch tháng {0}", [monthNumber])}>
            {WEEKDAYS.map((label, index) => (
              <div
                key={label}
                className={`pb-0.5 text-center text-[11px] font-extrabold uppercase tracking-[0.08em] sm:text-xs ${
                  index > 4 ? "text-[var(--sp-pink)]" : "text-[var(--sp-muted)]"
                }`}
              >
                {label}
              </div>
            ))}
            {weeks.flat().map((day, index) =>
              day ? (
                <DayCell key={day.dateKey} day={day} selected={selected === day.dateKey} onSelect={() => setSelected(day.dateKey)} />
              ) : (
                <div
                  key={`empty-${index}`}
                  aria-hidden
                  className="min-h-[56px] rounded-xl border-2 border-dashed border-[var(--sp-line)] sm:min-h-[104px] sm:rounded-[16px]"
                />
              )
            )}
          </div>
          {!hasWork && (
            <p className="mt-3 text-center text-sm text-[var(--sp-muted)]">
              {month > monthKey(lastKey)
                ? tx("Sau ngày thi: tháng này không có lịch học hay buổi ôn.")
                : month < monthKey(firstKey)
                  ? tx("Trước khi bắt đầu kế hoạch: tháng này chưa có lịch.")
                  : tx("Tháng này không có lịch học hay buổi ôn.")}
            </p>
          )}
        </div>

        <DayDetail dateKey={selected} entries={selectedEntries} todayKey={todayKey} />
      </div>
    </div>
  );
}

function DayCell({ day, selected, onSelect }: { day: CalendarDay; selected: boolean; onSelect: () => void }) {
  const has = day.entries.length > 0;
  const pills = day.entries.filter((entry) => entry.pill);
  const shown = pills.slice(0, 3);
  const tone = day.isToday
    ? "border-[var(--sp-red)] bg-[var(--sp-red-bg)]"
    : day.isExam
      ? "border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)]"
      : day.isPast && !has
        ? "border-[var(--sp-line)] bg-[var(--sp-surface-2)]"
        : "border-[var(--sp-line)] bg-white";

  return (
    <button
      type="button"
      disabled={!has}
      aria-pressed={selected}
      aria-label={`${WEEKDAY_LONG[day.column]} ${day.day}${has ? tx(", xem chi tiết") : ""}`}
      onClick={onSelect}
      className={`relative flex min-h-[56px] min-w-0 flex-col gap-1 rounded-xl border-2 p-1.5 text-left transition sm:min-h-[104px] sm:rounded-[16px] sm:p-2 ${tone} ${
        has ? "cursor-pointer hover:border-[var(--sp-purple)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sp-peri)]" : "cursor-default"
      } ${selected ? "!border-[var(--sp-purple)] shadow-[4px_4px_0_var(--sp-purple-deep)]" : ""}`}
    >
      <span className="flex items-center justify-between gap-1">
        <span
          className={`font-[family-name:var(--font-sp-display)] text-[17px] leading-none sm:text-[22px] ${
            day.isToday ? "text-[var(--sp-red-dark)]" : day.isPast && !has ? "text-[var(--sp-soft)]" : "text-[var(--sp-purple)]"
          }`}
        >
          {day.day}
        </span>
        {day.isToday ? (
          <span className="hidden whitespace-nowrap rounded-full bg-[var(--sp-red)] px-1.5 py-0.5 text-[10px] font-extrabold text-white lg:inline">
            {tx("Hôm nay")}
          </span>
        ) : day.done ? (
          <DoneStamp result={day.result} />
        ) : null}
      </span>
      {/* Điện thoại: chấm màu; màn rộng: mỗi việc một dòng chữ */}
      <span className="flex flex-wrap gap-1 sm:hidden">
        {pills.map((entry) => (
          <span key={entry.key} className={`h-2 w-2 rounded-full ${DOT[entry.pill!.tone]}`} />
        ))}
      </span>
      <span className="hidden min-w-0 flex-col gap-[3px] sm:flex">
        {shown.map((entry) => (
          <span
            key={entry.key}
            className={`block truncate rounded-md border-l-4 px-1.5 py-[1px] text-[11px] font-bold ${PILL[entry.pill!.tone]}`}
            title={`${entry.pill!.text} · ${entry.title}`}
          >
            {entry.pill!.text}
          </span>
        ))}
        {pills.length > shown.length && (
          <span className="text-[11px] font-bold text-[var(--sp-muted)]">{tx("+{0} việc", [pills.length - shown.length])}</span>
        )}
      </span>
    </button>
  );
}

const NODE_TONE: Record<PathNode["state"], string> = {
  ok: "border-[var(--sp-peri)] bg-[var(--sp-peri)] text-white",
  mid: "border-[var(--sp-amber-dark)] bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]",
  bad: "border-[var(--sp-red)] bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]",
  now: "border-[var(--sp-pink)] bg-[var(--sp-pink)] text-white shadow-[0_0_0_4px_var(--sp-pink-bg)]",
  todo: "border-dashed border-[var(--sp-lav-line)] bg-white text-[var(--sp-soft)]",
  skip: "border-dashed border-[var(--sp-line)] bg-[var(--sp-surface-2)] text-[var(--sp-soft)]",
};
const NODE_ICON: Record<PathNode["state"], string> = { ok: "✓", mid: "!", bad: "!", now: "●", todo: "", skip: "–" };

const scoreTone = (score: number) => {
  const level = scoreLevel(score);
  return level === "pass"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : level === "mid"
      ? "border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]"
      : "border-[var(--sp-red-line)] bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]";
};

/* Khung chi tiết ngày: mỗi buổi một sơ đồ đường đi + một nút việc tiếp theo */
function DayDetail({ dateKey, entries, todayKey }: { dateKey: string; entries: CalendarEntry[]; todayKey: string }) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const weekday = WEEKDAY_LONG[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7];
  const lessons = [...new Map(entries.filter((entry) => entry.lesson).map((entry) => [entry.lesson!.sessionId, entry])).values()].sort(
    (a, b) => a.lesson!.order - b.lesson!.order
  );
  const exam = entries.find((entry) => entry.kind === "exam");

  return (
    <aside
      aria-live="polite"
      className="grid gap-4 rounded-[20px] border-2 border-[var(--sp-purple)] bg-white p-4 shadow-[5px_5px_0_var(--sp-purple-deep)] 2xl:sticky 2xl:top-4"
    >
      <div>
        <p className={`sp-accent ${dateKey === todayKey ? "text-[var(--sp-red)]" : "text-[var(--sp-pink)]"}`}>
          {dateKey === todayKey ? tx("Hôm nay · ") : ""}
          {weekday}, {shortDate(dateKey)}
        </p>
        <p className="text-[13px] font-semibold text-[var(--sp-muted)]">
          {entries.filter((entry) => entry.pill).map((entry) => entry.pill!.text).join(" · ") || tx("Không có việc")}
        </p>
      </div>

      {exam && <p className="rounded-xl bg-[var(--sp-yellow)] px-3 py-2 text-sm font-bold text-[var(--sp-purple-deep)]">⚑ {exam.title}</p>}

      {lessons.length === 0 && !exam && (
        <p className="text-sm text-[var(--sp-muted)]">{tx("Bấm vào một ngày có lịch để xem đường đi của từng buổi.")}</p>
      )}

      {lessons.map((entry) => (
        <LessonPath key={entry.lesson!.sessionId} title={entry.title} lesson={entry.lesson!} todayKey={todayKey} fallbackHref={entry.action?.href} />
      ))}
    </aside>
  );
}

function LessonPath({
  title,
  lesson,
  todayKey,
  fallbackHref,
}: {
  title: string;
  lesson: LessonStatus;
  todayKey: string;
  fallbackHref?: string;
}) {
  const nodes = lessonPath(lesson, todayKey);
  // Mặc định chỉ hiện bước hiện tại; bấm để xem đủ đường đi
  const [open, setOpen] = useState(false);
  const current = nodes.find((node) => node.here) || [...nodes].reverse().find((node) => node.state !== "skip") || nodes[0];
  const shown = open ? nodes : [current];
  const next = lesson.next;
  const href = next.href || fallbackHref || null;
  return (
    <section className="grid gap-3 border-t-2 border-dashed border-[var(--sp-line)] pt-3 first-of-type:border-t-0 first-of-type:pt-0">
      <div className="min-w-0">
        <p className="font-[family-name:var(--font-sp-display)] text-lg leading-tight text-[var(--sp-purple)]">{tx("Buổi {0}", [lesson.order])}</p>
        <p className="truncate text-[13px] font-semibold text-[var(--sp-ink)]" title={title}>
          {title}
        </p>
      </div>
      <ol id={`path-${lesson.sessionId}`} className="grid">
        {shown.map((node, index) => (
          <li key={node.key} className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-2.5 pb-3 last:pb-0">
            {index < shown.length - 1 && (
              <span
                aria-hidden
                className={`absolute bottom-0 left-[13px] top-7 w-0.5 ${node.state === "ok" ? "bg-[var(--sp-peri)]" : "bg-[var(--sp-line)]"}`}
              />
            )}
            <span className={`relative z-10 grid h-7 w-7 place-items-center rounded-full border-2 text-[12px] font-bold ${NODE_TONE[node.state]}`}>
              {NODE_ICON[node.state] || nodes.indexOf(node) + 1}
            </span>
            <span className="grid min-w-0 gap-1 pt-0.5">
              {node.here && (
                <span className="w-fit rounded-full bg-[var(--sp-pink)] px-2 py-[1px] text-[10.5px] font-extrabold text-white">
                  {tx("Bạn đang ở đây")}
                </span>
              )}
              <span className={`text-[13.5px] font-bold ${node.state === "now" ? "text-[var(--sp-pink-dark)]" : "text-[var(--sp-ink)]"}`}>
                {node.label}
                <span className="font-medium text-[var(--sp-muted)]"> · {node.caption}</span>
              </span>
              {node.attempts && node.attempts.length > 0 && (
                <span className="flex flex-wrap gap-1">
                  {node.attempts.map((attempt) => (
                    <Link
                      key={attempt.attemptId}
                      href={`/quiz-results/${attempt.attemptId}`}
                      title={tx("Xem kết quả và câu sai")}
                      className={`rounded-lg border-2 px-1.5 py-[1px] text-[11.5px] font-bold tabular-nums hover:underline ${scoreTone(attempt.score)}`}
                    >
                      {attempt.score}%
                      {attempt.submittedAt ? ` · ${shortDate(attempt.submittedAt.slice(0, 10))}` : ""}
                    </Link>
                  ))}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`path-${lesson.sessionId}`}
        onClick={() => setOpen(!open)}
        className="flex w-fit items-center gap-1 text-[12.5px] font-bold text-[var(--sp-peri-dark)] hover:underline"
      >
        {open ? tx("Thu gọn") : tx("Xem cả đường đi · bước {0}/{1}", [nodes.indexOf(current) + 1, nodes.length])}
        <IconChevronDown size={14} className={open ? "rotate-180" : ""} />
      </button>
      {next.locked ? (
        <span
          title={next.lockReason || undefined}
          className="flex h-10 items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[var(--sp-lav-line)] text-[13px] font-bold text-[var(--sp-muted)]"
        >
          <IconLock size={14} />
          {tx("Mở sau bài tổng hợp")}
        </span>
      ) : href ? (
        <Link
          href={href}
          className={`sp-btn h-10 justify-center text-[13.5px] ${next.kind === "revisit" ? "sp-btn-secondary" : "sp-btn-primary"} ${
            next.kind === "final" ? "!bg-[var(--sp-pink)]" : ""
          }`}
        >
          {next.label}
        </Link>
      ) : null}
    </section>
  );
}
