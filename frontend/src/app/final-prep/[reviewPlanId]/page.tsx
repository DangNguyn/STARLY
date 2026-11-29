"use client";

import { tx } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { SmartLoading } from "@/components/loading-play";
import LessonPeek, { type LessonPeekRequest } from "@/components/lesson-peek";
import type { ReviewQuestion } from "@/components/wrong-answer-review";
import WrongAnswerCards, { wrongItems, type WrongSource } from "@/components/wrong-answer-cards";
import { getMainTopicTitle } from "@/lib/content-titles";
import { IconArrowLeft, IconArrowRight, IconLock } from "@/components/icons";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type FinalPrep = {
  review_plan_id: string;
  status: string;
  needs_attention: boolean;
  final_quiz_id: string;
  final_attempt_id: string | null;
  origin_session_id: string | null;
  session_order: number | null;
  exam_plan_id: string | null;
  subject_id: string | null;
  topic_name: string | null;
  original_attempt_id: string | null;
  retake_attempt_id: string | null;
};

type AttemptResult = {
  attempt_id: string;
  correct_count: number;
  total_questions: number;
  submitted_at?: string | null;
  results: ReviewQuestion[];
};

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.detail || tx("Không thể tải dữ liệu."));
  return data as T;
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const dayMonth = (value?: string | null) => (value ? dayFormat.format(new Date(value)) : "");

/* Ôn câu sai trước bài tổng hợp 20 câu: câu sai của lượt đầu quiz gốc + lượt mới nhất bài kiểm tra lại */
export default function FinalPrepPage() {
  const { reviewPlanId } = useParams<{ reviewPlanId: string }>();
  const router = useRouter();
  const [prep, setPrep] = useState<FinalPrep | null>(null);
  const [original, setOriginal] = useState<AttemptResult | null>(null);
  const [retake, setRetake] = useState<AttemptResult | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | WrongSource>("all");
  const [starting, setStarting] = useState(false);
  const [peek, setPeek] = useState<LessonPeekRequest | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await getJson<FinalPrep>(`${API_URL}/api/review-plans/${reviewPlanId}/final-prep`);
        const [first, last] = await Promise.all([
          data.original_attempt_id ? getJson<AttemptResult>(`${API_URL}/api/quiz-attempts/${data.original_attempt_id}/result`) : null,
          data.retake_attempt_id ? getJson<AttemptResult>(`${API_URL}/api/quiz-attempts/${data.retake_attempt_id}/result`) : null,
        ]);
        if (cancelled) return;
        setPrep(data);
        setOriginal(first);
        setRetake(last);
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : tx("Không thể tải dữ liệu."));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reviewPlanId]);

  const items = useMemo(
    () => [...wrongItems("original", original?.results), ...wrongItems("retake", retake?.results)],
    [original, retake]
  );
  const shown = filter === "all" ? items : items.filter((item) => item.source === filter);
  const countOf = (source: WrongSource) => items.filter((item) => item.source === source).length;

  const startFinal = async () => {
    if (!prep) return;
    setStarting(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/review-plans/${prep.review_plan_id}/final-prep`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.detail || tx("Không thể mở bài tổng hợp."));
      router.push(`/quizzes/${data.final_quiz_id}`);
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : tx("Không thể mở bài tổng hợp."));
      setStarting(false);
    }
  };

  if (!prep && !error) {
    return (
      <SmartLoading
        text={tx("Đang gom câu sai…")}
        sub={tx("Lấy câu sai của quiz gốc và bài kiểm tra lại.")}
        stages={[tx("Quiz gốc"), tx("Kiểm tra lại"), tx("Giải thích"), tx("Sẵn sàng")]}
      />
    );
  }
  if (!prep) {
    return (
      <div className="sp-card mx-auto max-w-3xl p-8">
        <p className="text-[var(--sp-red-dark)]">{error}</p>
        <Link href="/study-plans" className="sp-btn sp-btn-primary mt-4 px-4 py-2.5 text-sm">
          {tx("Về Kế hoạch ôn thi")}
        </Link>
      </div>
    );
  }

  const done = prep.status !== "final_required";
  const planHref = prep.exam_plan_id ? `/study-plans/${prep.exam_plan_id}` : "/study-plans";
  const lessonHref =
    prep.subject_id && prep.origin_session_id
      ? `/study-materials?subject=${encodeURIComponent(prep.subject_id)}&session=${encodeURIComponent(prep.origin_session_id)}&mode=revisit`
      : "/study-materials";
  const sources: { source: WrongSource; result: AttemptResult | null }[] = [
    { source: "original", result: original },
    { source: "retake", result: retake },
  ];

  return (
    <div className="mx-auto grid max-w-5xl gap-6 pb-4">
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--sp-muted)]">
            {[prep.session_order ? tx("Buổi {0}", [prep.session_order]) : null, prep.topic_name ? getMainTopicTitle(prep.topic_name) : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h1 className="mt-1 text-[38px] leading-tight sm:text-[46px]">
            {done ? tx("Câu sai của buổi ôn") : tx("Ôn {0} câu sai trước bài tổng hợp", [items.length])}
          </h1>
          <p className="mt-1 max-w-2xl text-[15px] text-[var(--sp-muted)]">
            {done
              ? tx("Bạn đã làm bài tổng hợp của buổi này. Các câu sai dưới đây vẫn để ôn trước ngày thi.")
              : tx("Bài tổng hợp gồm đúng 10 câu quiz gốc và 10 câu kiểm tra lại (đã xáo thứ tự). Làm 1 lần, xong thì kế hoạch mở khoá buổi này.")}
          </p>
        </div>
        <Link href={planHref} className="sp-btn sp-btn-secondary w-fit px-4 py-2.5 text-sm">
          <IconArrowLeft size={16} />
          {tx("Về Kế hoạch")}
        </Link>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        {sources.map(({ source, result }) => (
          <div key={source} className="sp-card-pop grid gap-1 rounded-[18px] p-4">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-[var(--sp-muted)]">
              {source === "original" ? tx("Quiz gốc") : tx("Kiểm tra lại")} {result?.submitted_at ? `· ${dayMonth(result.submitted_at)}` : ""}
            </p>
            {result ? (
              <>
                <p className="font-[family-name:var(--font-sp-display)] text-[30px] leading-tight text-[var(--sp-ink)]">
                  {result.correct_count}/{result.total_questions}
                  <span className="ml-2 font-[family-name:var(--font-sp-body)] text-sm font-semibold text-[var(--sp-muted)]">
                    {tx("· {0} câu sai", [countOf(source)])}
                  </span>
                </p>
                <Link href={`/quiz-results/${result.attempt_id}`} className="text-sm font-bold text-[var(--sp-peri-dark)] hover:underline">
                  {tx("Xem kết quả đầy đủ")} →
                </Link>
              </>
            ) : (
              <p className="text-sm text-[var(--sp-muted)]">{tx("Chưa có lượt nộp.")}</p>
            )}
          </div>
        ))}
      </section>

      <div className="flex flex-wrap gap-2" role="group" aria-label={tx("Lọc câu sai")}>
        {(
          [
            ["all", tx("Tất cả · {0}", [items.length])],
            ["original", tx("Quiz gốc · {0}", [countOf("original")])],
            ["retake", tx("Kiểm tra lại · {0}", [countOf("retake")])],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`rounded-[10px] border-2 px-3.5 py-1.5 text-[13.5px] font-bold ${
              filter === key
                ? "border-[var(--sp-purple)] bg-[var(--sp-purple)] text-white"
                : "border-[var(--sp-line)] bg-[var(--sp-surface)] text-[var(--sp-ink)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <WrongAnswerCards items={shown} onPeekLesson={prep.origin_session_id ? setPeek : undefined} />

      <div className="sticky bottom-3 z-10 grid items-center gap-3 rounded-[18px] border-2 border-[var(--sp-ink)] bg-[var(--sp-surface)] px-4 py-3 shadow-[4px_4px_0_var(--sp-ink)] sm:grid-cols-[minmax(0,1fr)_auto]">
        <p className="text-sm text-[var(--sp-muted)]">
          {error ? (
            <span className="text-[var(--sp-red-dark)]">{error}</span>
          ) : done ? (
            tx("Bài tổng hợp đã nộp.")
          ) : (
            tx("Không bắt buộc xem hết. Bài tổng hợp 20 câu, chỉ làm 1 lần.")
          )}
        </p>
        {done ? (
          prep.final_attempt_id && (
            <Link href={`/quiz-results/${prep.final_attempt_id}`} className="sp-btn sp-btn-primary justify-center px-5 py-2.5 text-sm">
              {tx("Xem kết quả bài tổng hợp")}
              <IconArrowRight size={16} />
            </Link>
          )
        ) : (
          <button
            type="button"
            onClick={startFinal}
            disabled={starting}
            className="sp-btn sp-btn-primary justify-center !bg-[var(--sp-pink)] px-5 py-2.5 text-sm disabled:opacity-60"
          >
            {starting ? <IconLock size={16} /> : null}
            {starting ? tx("Đang mở bài…") : tx("Làm bài tổng hợp 20 câu")}
            {!starting && <IconArrowRight size={16} />}
          </button>
        )}
      </div>

      {peek && prep.origin_session_id && (
        <LessonPeek
          sessionId={prep.origin_session_id}
          dayLabel={prep.session_order ? tx("Buổi {0}", [prep.session_order]) : tx("Bài học")}
          lessonHref={lessonHref}
          request={peek}
          onClose={() => setPeek(null)}
        />
      )}
    </div>
  );
}
