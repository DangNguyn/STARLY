"use client";

import { tx } from "@/lib/i18n";
import type { LessonPeekRequest } from "@/components/lesson-peek";
import type { ReviewQuestion } from "@/components/wrong-answer-review";
import { IconBook, IconBulb, IconCheck, IconX } from "@/components/icons";

/* Câu sai kèm đáp án đúng + giải thích, dùng chung cho trang ôn trước bài tổng hợp,
   phần ôn nhanh (chế độ ôn) và chế độ Xem lại. */

export type WrongSource = "original" | "retake";

export type WrongItem = { key: string; source: WrongSource; question: ReviewQuestion };

export function answerText(question: ReviewQuestion, value: string | string[] | null | undefined) {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) {
    return tx("Bỏ trống");
  }
  const options = question.options || [];
  if (!options.length) return Array.isArray(value) ? value.join(" · ") : String(value);
  const keys = (Array.isArray(value) ? value : [value]).map((item) => String(item).trim().toUpperCase());
  return keys
    .map((key) => {
      const option = options.find((item) => item.key.toUpperCase() === key);
      return option ? `${option.key}. ${option.text}` : key;
    })
    .join(" · ");
}

/* Câu hỏi do AI soạn có thể chứa **chữ đậm** kiểu Markdown */
export function richText(text: string | null | undefined) {
  return String(text || "")
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, index) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <b key={index}>{part.slice(2, -2)}</b> : part
    );
}

export function lessonPeekQuery(question: ReviewQuestion) {
  return [question.question_text, answerText(question, question.correct_answer), question.explanation || ""].join("\n");
}

export function sourceLabel(source: WrongSource) {
  return source === "original" ? tx("Quiz gốc") : tx("Kiểm tra lại");
}

export function wrongItems(source: WrongSource, results: ReviewQuestion[] | undefined): WrongItem[] {
  return (results || [])
    .filter((question) => !question.is_correct)
    .map((question, index) => ({ key: `${source}-${question.question_id || index}`, source, question }));
}

export default function WrongAnswerCards({
  items,
  onPeekLesson,
  narrow = false,
}: {
  items: WrongItem[];
  onPeekLesson?: (request: LessonPeekRequest) => void;
  /* Cột hẹp (bảng bên phải trang học): đáp án xếp dọc */
  narrow?: boolean;
}) {
  if (!items.length) {
    return (
      <p className="rounded-2xl border-2 border-dashed border-[var(--sp-line)] px-4 py-5 text-center text-sm text-[var(--sp-muted)]">
        {tx("Không có câu sai.")}
      </p>
    );
  }
  return (
    <ol className="grid gap-3">
      {items.map((item, index) => {
        const question = item.question;
        return (
          <li key={item.key} className="grid gap-3 rounded-[18px] border-2 border-[var(--sp-line)] bg-[var(--sp-surface)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-[family-name:var(--font-sp-display)] text-xl text-[var(--sp-pink-dark)]">
                {tx("Câu sai {0}", [index + 1])}
              </span>
              <span
                className={`sp-chip text-[12px] ${
                  item.source === "original"
                    ? "bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]"
                    : "bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]"
                }`}
              >
                {sourceLabel(item.source)}
              </span>
              <span className="sp-chip bg-[var(--sp-paper)] text-[12px] text-[var(--sp-muted)]">
                {question.question_type === "fill_blank" ? tx("Điền khuyết") : tx("Trắc nghiệm")}
              </span>
            </div>
            <p className="text-[15px] font-bold leading-relaxed text-[var(--sp-ink)]">{richText(question.question_text)}</p>
            <div className={`grid gap-2.5 ${narrow ? "" : "sm:grid-cols-2"}`}>
              <div className="rounded-xl border-2 border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)] px-3 py-2.5">
                <p className="flex items-center gap-1 text-xs font-bold text-[var(--sp-pink-dark)]">
                  <IconX size={13} />
                  {tx("Bạn chọn")}
                </p>
                <p className="text-sm font-semibold text-[var(--sp-ink)]">{answerText(question, question.selected_answer)}</p>
              </div>
              <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50 px-3 py-2.5">
                <p className="flex items-center gap-1 text-xs font-bold text-emerald-700">
                  <IconCheck size={13} />
                  {tx("Đáp án đúng")}
                </p>
                <p className="text-sm font-semibold text-[var(--sp-ink)]">{answerText(question, question.correct_answer)}</p>
              </div>
            </div>
            {question.explanation && (
              <p className="flex gap-2 rounded-xl bg-[var(--sp-lav)] px-3 py-2.5 text-sm text-[var(--sp-text-2)]">
                <IconBulb size={16} className="mt-0.5 shrink-0 text-[var(--sp-peri-dark)]" />
                <span>
                  <b className="text-[var(--sp-peri-dark)]">{tx("Vì sao:")}</b> {question.explanation}
                </span>
              </p>
            )}
            {onPeekLesson && (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={(event) =>
                  onPeekLesson({
                    query: lessonPeekQuery(question),
                    page: question.source_location?.page_number ?? null,
                    raw: question.source_location?.content ?? null,
                    anchor: event.currentTarget,
                  })
                }
                className="sp-btn sp-btn-secondary w-fit px-3 py-1.5 text-[13px]"
              >
                <IconBook size={14} />
                {tx("Mở bài học")}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
