"use client";

import { tx } from "@/lib/i18n";
import Link from "next/link";
import { scoreLevel } from "@/lib/score-rules";
import type { LessonTrail, TrailAttempt } from "@/lib/lesson-status";

/*
 * Dải bài làm của một buổi: Quiz gốc → Kiểm tra lại → Bài tổng hợp.
 * Mỗi lượt đã nộp là một ô điểm bấm được, mở kết quả + câu sai. Ô điểm KHÔNG BAO GIỜ khoá
 * (khoá kế hoạch chỉ chặn làm bài mới).
 */

const toneOf = (score: number) => {
  const level = scoreLevel(score);
  return level === "pass"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : level === "mid"
      ? "border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]"
      : "border-[var(--sp-red-line)] bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]";
};

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const dayMonth = (value: string | null) => (value ? dayFormat.format(new Date(value)) : "");

function Step({ label, attempts, hot }: { label: string; attempts: TrailAttempt[]; hot?: boolean }) {
  if (!attempts.length) {
    return (
      <span
        className={`inline-flex items-center rounded-[10px] border-2 border-dashed px-2.5 py-1 text-[12.5px] font-semibold ${
          hot ? "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]" : "border-[var(--sp-line)] text-[var(--sp-muted)]"
        }`}
      >
        {tx("{0} · chưa làm", [label])}
      </span>
    );
  }
  return (
    <>
      {attempts.map((attempt, index) => (
        <Link
          key={attempt.attemptId}
          href={`/quiz-results/${attempt.attemptId}`}
          title={tx("Xem kết quả và câu sai")}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] border-2 px-2.5 py-1 text-[12.5px] font-bold tabular-nums hover:-translate-x-px hover:-translate-y-px hover:shadow-[2px_2px_0_var(--sp-ink)] ${toneOf(
            attempt.score
          )} ${index > 0 && label === tx("Quiz gốc") ? "opacity-75" : ""}`}
        >
          {index === 0 ? label : null} {attempt.score}%
          <span className="font-semibold opacity-80">{dayMonth(attempt.submittedAt)}</span>
        </Link>
      ))}
    </>
  );
}

export default function AttemptTrail({ trail, finalPending = false }: { trail: LessonTrail; finalPending?: boolean }) {
  const steps = [
    trail.original && { key: "original", label: tx("Quiz gốc"), attempts: trail.original },
    trail.retake && { key: "retake", label: tx("Kiểm tra lại"), attempts: trail.retake },
    trail.final && { key: "final", label: tx("Bài tổng hợp"), attempts: trail.final, hot: finalPending },
  ].filter(Boolean) as { key: string; label: string; attempts: TrailAttempt[]; hot?: boolean }[];
  if (!steps.length) {
    return <span className="text-[12.5px] text-[var(--sp-muted)]">{tx("Chưa có bài kiểm tra")}</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {steps.map((step, index) => (
        // Mỗi bước là một khối không tách dòng; mũi tên đi cùng bước sau
        <span key={step.key} className="inline-flex flex-wrap items-center gap-1.5">
          {index > 0 && <span className="font-bold text-[var(--sp-muted)]">→</span>}
          <Step label={step.label} attempts={step.attempts} hot={step.hot} />
        </span>
      ))}
    </div>
  );
}
