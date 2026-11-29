"use client";

import { tx } from "@/lib/i18n";
import Link from "next/link";
import { lessonPath, type LessonStatus, type PathState } from "@/lib/lesson-status";
import { scoreLevel } from "@/lib/score-rules";

/*
 * Sơ đồ đường đi ngang của một buổi, 5 cột cố định:
 * Học → Quiz gốc → Ôn câu sai → Kiểm tra lại → Bài tổng hợp.
 * - full: có ngày / ghi chú và nhãn "Bạn đang ở đây" (thẻ việc đang mở);
 * - compact: vòng tròn + tên bước + điểm (danh sách nhiều buổi).
 * Điểm bấm được để xem kết quả + câu sai, không bao giờ khoá.
 */

const DOT: Record<PathState, string> = {
  ok: "border-[var(--sp-peri)] bg-[var(--sp-peri)] text-white",
  mid: "border-[var(--sp-amber-dark)] bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]",
  bad: "border-[var(--sp-red)] bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]",
  now: "border-[var(--sp-pink)] bg-[var(--sp-pink)] text-white shadow-[0_0_0_4px_var(--sp-pink-bg)]",
  todo: "border-dashed border-[var(--sp-lav-line)] bg-white text-[var(--sp-soft)]",
  skip: "border-dashed border-[var(--sp-line)] bg-[var(--sp-surface-2)] text-[var(--sp-soft)]",
};
const ICON: Record<PathState, string> = { ok: "✓", mid: "!", bad: "!", now: "●", todo: "", skip: "–" };
// Đoạn nối tới bước này: liền khi bước đã tới, đứt khi chưa tới
const LINE: Record<PathState, string> = {
  ok: "bg-[var(--sp-peri)]",
  mid: "bg-[var(--sp-peri)]",
  bad: "bg-[var(--sp-peri)]",
  now: "bg-[var(--sp-peri)]",
  todo: "bg-[repeating-linear-gradient(90deg,var(--sp-lav-line)_0_5px,transparent_5px_9px)]",
  skip: "bg-[repeating-linear-gradient(90deg,var(--sp-line)_0_5px,transparent_5px_9px)]",
};

export const scoreTone = (score: number) => {
  const level = scoreLevel(score);
  return level === "pass"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : level === "mid"
      ? "border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]"
      : "border-[var(--sp-red-line)] bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]";
};

export default function LessonPath({
  status,
  todayKey,
  size = "full",
}: {
  status: LessonStatus;
  todayKey: string;
  size?: "full" | "compact";
}) {
  const nodes = lessonPath(status, todayKey);
  const compact = size === "compact";
  const dot = compact ? "h-6 w-6 text-[11px]" : "h-8 w-8 text-[13px]";
  const lineTop = compact ? "top-[11px]" : "top-[15px]";

  return (
    <ol className={`grid grid-cols-5 ${compact ? "min-w-[420px]" : "min-w-[520px]"}`} aria-label={tx("Đường đi của buổi học")}>
      {nodes.map((node, index) => (
        <li
          key={node.key}
          className={`relative grid content-start justify-items-center gap-1 px-1 text-center ${node.state === "skip" ? "opacity-60" : ""}`}
        >
          {!compact && (
            <span className="flex h-8 items-start">
              {node.here && (
                <span className="whitespace-nowrap rounded-full bg-[var(--sp-pink)] px-2 py-[1px] text-[10.5px] font-extrabold text-white">
                  {tx("Bạn đang ở đây")}
                </span>
              )}
            </span>
          )}
          {index > 0 && (
            <span
              aria-hidden
              className={`absolute ${compact ? lineTop : "top-[51px]"} h-0.5 ${LINE[node.state]}`}
              style={{ left: `calc(-50% + ${compact ? 14 : 18}px)`, right: `calc(50% + ${compact ? 14 : 18}px)` }}
            />
          )}
          <span className={`relative z-10 grid place-items-center rounded-full border-2 font-bold ${dot} ${DOT[node.state]}`}>
            {ICON[node.state] || index + 1}
          </span>
          <span
            className={`leading-tight ${compact ? "text-[11px] font-semibold" : "text-[12.5px] font-bold"} ${
              node.state === "now" ? "font-bold text-[var(--sp-pink-dark)]" : compact ? "text-[var(--sp-muted)]" : "text-[var(--sp-ink)]"
            }`}
          >
            {node.label}
          </span>
          {node.attempts ? (
            <span className="flex flex-wrap justify-center gap-[3px]">
              {node.attempts.map((attempt, attemptIndex) => (
                <Link
                  key={attempt.attemptId}
                  href={`/quiz-results/${attempt.attemptId}`}
                  title={tx("Xem kết quả và câu sai")}
                  className={`rounded-lg border-2 px-1.5 py-[1px] text-[11px] font-bold tabular-nums hover:underline ${scoreTone(attempt.score)} ${
                    node.key === "original" && attemptIndex > 0 ? "opacity-70" : ""
                  }`}
                >
                  {attempt.score}%
                </Link>
              ))}
            </span>
          ) : compact ? (
            node.state === "now" || node.state === "skip" ? (
              <span className="text-[10.5px] text-[var(--sp-muted)]">{node.caption}</span>
            ) : null
          ) : null}
          {!compact && node.caption && <span className="text-[11.5px] leading-tight text-[var(--sp-muted)]">{node.caption}</span>}
        </li>
      ))}
    </ol>
  );
}
