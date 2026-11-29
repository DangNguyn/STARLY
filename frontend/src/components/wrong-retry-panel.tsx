"use client";

import { tx } from "@/lib/i18n";
import { useState } from "react";
import Link from "next/link";
import type { LessonPeekRequest } from "@/components/lesson-peek";
import { UnlockBlock, type UnlockState } from "@/components/practice-quiz-panel";
import WrongAnswerCards, { answerText, lessonPeekQuery, richText, type WrongItem } from "@/components/wrong-answer-cards";
import { IconArrowRight, IconBook, IconBulb, IconCheck, IconX } from "@/components/icons";

/*
 * Bảng ôn ở chế độ Vào ôn / Xem lại (thay cho câu hỏi lồng, 27/11/2026):
 * - review: trả lời lại từng câu sai của lượt đầu quiz gốc → hiện lần trước chọn gì,
 *   đáp án đúng, giải thích; hết câu thì mở bài kiểm tra lại. Không chấm điểm.
 * - revisit: cùng danh sách câu sai, chỉ để đọc.
 */

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isRight(item: WrongItem, answer: string) {
  const correct = item.question.correct_answer;
  if ((item.question.options || []).length) {
    const keys = (Array.isArray(correct) ? correct : [correct]).map((key) => String(key).trim().toUpperCase());
    return keys.length === 1 && keys[0] === answer.toUpperCase();
  }
  // Điền khuyết: chỉ để người học tự so, khớp gần đúng là được
  const typed = normalize(answer);
  return (Array.isArray(correct) ? correct : [correct]).some((value) => {
    const target = normalize(String(value));
    return Boolean(typed) && (typed === target || typed.includes(target) || target.includes(typed));
  });
}

export default function WrongRetryPanel({
  mode,
  kind = "original",
  items,
  loading,
  error,
  resultHref,
  unlock,
  onFinish,
  onPeekLesson,
}: {
  mode: "review" | "revisit";
  /* lượt đang xem: quiz gốc / kiểm tra lại / bài tổng hợp (chỉ đổi chữ) */
  kind?: "original" | "retake" | "final";
  items: WrongItem[];
  loading: boolean;
  error: string;
  /* Trang kết quả lượt đầu quiz gốc */
  resultHref: string | null;
  unlock: UnlockState;
  onFinish: () => void;
  onPeekLesson: (request: LessonPeekRequest) => void;
}) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const total = items.length;
  const finished = unlock.state !== "idle";

  const header = (
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="sp-accent text-[14px] text-[var(--sp-pink)]">
          {mode === "review" ? tx("Ôn câu sai") : tx("Câu sai của bài kiểm tra")}
        </p>
        <h2 className="text-lg leading-tight text-[var(--sp-ink)]">
          {mode === "review" && total > 0 && !finished ? (
            <>
              {tx("Câu sai {0}", [index + 1])}
              <span className="text-[var(--sp-soft)]"> / {total}</span>
            </>
          ) : loading ? (
            tx("Đang tải câu sai…")
          ) : (
            kind === "retake"
              ? tx("{0} câu sai của bài kiểm tra lại", [total])
              : kind === "final"
                ? tx("{0} câu sai của bài tổng hợp", [total])
                : tx("{0} câu sai của quiz gốc", [total])
          )}
        </h2>
      </div>
      {resultHref && (
        <Link href={resultHref} className="pt-1 text-xs font-bold text-[var(--sp-peri-dark)] hover:underline">
          {tx("Xem kết quả")}
        </Link>
      )}
    </div>
  );

  const shell = (body: React.ReactNode) => (
    <div className="flex h-full flex-col gap-4 bg-[var(--sp-lav)]/55 px-4 py-4 sm:px-5 sm:py-5">
      {header}
      {body}
    </div>
  );

  if (loading) return shell(<p className="text-sm text-[var(--sp-muted)]">{tx("Lấy câu sai của quiz gốc.")}</p>);
  if (error) return shell(<p className="text-sm text-[var(--sp-pink-dark)]">{error}</p>);

  if (mode === "revisit") {
    return shell(<WrongAnswerCards items={items} onPeekLesson={onPeekLesson} narrow />);
  }

  if (finished || total === 0) {
    return shell(
      <>
        {total === 0 && unlock.state === "idle" && (
          <p className="text-sm text-[var(--sp-muted)]">{tx("Không có câu sai để ôn. Mở bài kiểm tra lại ngay.")}</p>
        )}
        <UnlockBlock unlock={unlock} onComplete={onFinish} />
        {unlock.state === "idle" && (
          <button type="button" onClick={onFinish} className="sp-btn sp-btn-primary w-full justify-center py-2.5 text-sm">
            {tx("Mở bài kiểm tra lại")}
            <IconArrowRight size={15} />
          </button>
        )}
      </>
    );
  }

  const item = items[index];
  const question = item.question;
  const options = question.options || [];
  const answered = picked !== null;
  const right = answered && isRight(item, picked);
  const last = index + 1 >= total;
  const next = () => {
    setPicked(null);
    setTyped("");
    if (last) onFinish();
    else setIndex(index + 1);
  };
  const correctKeys = (Array.isArray(question.correct_answer) ? question.correct_answer : [question.correct_answer]).map((key) =>
    String(key).trim().toUpperCase()
  );

  return shell(
    <>
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--sp-surface)]">
        <div className="h-full rounded-full bg-[var(--sp-pink)] transition-[width]" style={{ width: `${(index / total) * 100}%` }} />
      </div>
      <div className="grid gap-3">
        <div className="flex flex-wrap gap-1.5">
          <span className="sp-chip bg-[var(--sp-surface)] text-[12px] text-[var(--sp-muted)]">{tx("Không chấm điểm")}</span>
          {question.question_type === "fill_blank" && (
            <span className="sp-chip bg-[var(--sp-surface)] text-[12px] text-[var(--sp-muted)]">{tx("Điền khuyết")}</span>
          )}
        </div>
        <p className="text-[15px] font-bold leading-relaxed text-[var(--sp-ink)]">{richText(question.question_text)}</p>

        {options.length ? (
          <div className="grid gap-2">
            {options.map((option) => {
              const key = option.key.toUpperCase();
              const tone = !answered
                ? "border-[var(--sp-line)] bg-[var(--sp-surface)] hover:border-[var(--sp-peri)]"
                : correctKeys.includes(key)
                  ? "border-emerald-300 bg-emerald-50"
                  : key === picked
                    ? "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)]"
                    : "border-[var(--sp-line)] bg-[var(--sp-surface)] opacity-70";
              return (
                <button
                  key={option.key}
                  type="button"
                  disabled={answered}
                  onClick={() => setPicked(key)}
                  className={`rounded-xl border-2 px-3 py-2.5 text-left text-[13.5px] font-semibold text-[var(--sp-ink)] ${tone}`}
                >
                  {option.key}. {richText(option.text)}
                </button>
              );
            })}
          </div>
        ) : (
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (typed.trim()) setPicked(typed.trim());
            }}
          >
            <input
              id={`retry-${item.key}`}
              value={typed}
              disabled={answered}
              onChange={(event) => setTyped(event.target.value)}
              placeholder={tx("Gõ đáp án của bạn")}
              className="rounded-xl border-2 border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2.5 text-sm text-[var(--sp-ink)]"
            />
            {!answered && (
              <button type="submit" className="sp-btn sp-btn-secondary w-fit px-3 py-1.5 text-[13px]" disabled={!typed.trim()}>
                {tx("Xem đáp án")}
              </button>
            )}
          </form>
        )}

        {answered && (
          <div className="grid gap-2 text-[13.5px]">
            <p className={`flex items-center gap-1.5 font-bold ${right ? "text-emerald-700" : "text-[var(--sp-pink-dark)]"}`}>
              {right ? <IconCheck size={15} /> : <IconX size={15} />}
              {right ? tx("Lần này đúng rồi") : tx("Vẫn chưa đúng")}
            </p>
            <p className="text-[var(--sp-muted)]">
              {tx("Lần trước bạn chọn:")} <b className="text-[var(--sp-ink)]">{answerText(question, question.selected_answer)}</b>
            </p>
            <p className="text-[var(--sp-muted)]">
              {tx("Đáp án đúng:")} <b className="text-emerald-700">{answerText(question, question.correct_answer)}</b>
            </p>
            {question.explanation && (
              <p className="flex gap-2 rounded-xl bg-[var(--sp-surface)] px-3 py-2.5 text-[var(--sp-text-2)]">
                <IconBulb size={16} className="mt-0.5 shrink-0 text-[var(--sp-peri-dark)]" />
                <span>
                  <b className="text-[var(--sp-peri-dark)]">{tx("Vì sao:")}</b> {question.explanation}
                </span>
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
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
                className="sp-btn sp-btn-secondary justify-center px-3 py-2 text-[13px]"
              >
                <IconBook size={14} />
                {tx("Xem trong bài")}
              </button>
              <button type="button" onClick={next} className="sp-btn sp-btn-primary justify-center px-3 py-2 text-[13px]">
                {last ? tx("Xong, mở bài kiểm tra lại") : tx("Câu sai tiếp theo")}
                <IconArrowRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
