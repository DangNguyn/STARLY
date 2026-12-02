/*
 * Trạng thái của từng buổi học: MỘT nguồn duy nhất cho Tổng quan, Kế hoạch,
 * Đánh giá năng lực và Kiểm tra kiến thức (L7, 26/11/2026).
 * Hàm thuần, không gọi API; chạy được bằng node: node src/lib/lesson-status.test.ts
 *
 * Quy tắc (docs/phan-tich-luong-kiem-tra.md, mục 1 và "Quy tắc hiển thị chung"):
 * - Điểm lần đầu = lượt nộp đầu tiên của quiz gốc: quyết định đạt hay phải ôn.
 * - Điểm hiện tại = lượt nộp mới nhất của quiz gốc / bài kiểm tra lại / bài tổng hợp.
 * - Một nút "việc tiếp theo" giống nhau ở mọi trang.
 */
import { isPass, levelLabel, scoreLevel, type ScoreLevel, attemptPercent, retakeRequired } from "./score-rules.ts";

type Translate = (vi: string, vars?: ReadonlyArray<unknown>) => string;
const tx: Translate = (vi, vars) => {
  const translate = (globalThis as { __spTx?: Translate }).__spTx;
  if (translate) return translate(vi, vars);
  return vi.replace(/\{(\d+)\}/g, (_, index) => String(vars?.[Number(index)] ?? ""));
};

export type LessonSession = {
  id: string;
  topic_id?: string | null;
  scheduled_start: string;
  status: string;
};

export type LessonQuiz = {
  id: string;
  study_session_id?: string | null;
  is_retake?: boolean;
  is_final?: boolean;
  review_plan_id?: string | null;
  review_status?: string | null;
  review_date?: string | null;
  needs_attention?: boolean;
  final_quiz_id?: string | null;
  /* Đã ôn lại xong (bài tổng hợp mở được) */
  review_done?: boolean;
};

export type LessonAttempt = {
  attempt_id: string;
  quiz_id: string;
  score?: number | null;
  correct_count?: number | null;
  total_questions?: number | null;
  submitted_at?: string | null;
  review_plan?: { id: string; status?: string | null } | null;
};

export type PlanLock = {
  locked: boolean;
  review_plan_id?: string;
  origin_session_id?: string | null;
  session_order?: number | null;
  final_quiz_id?: string | null;
  review_done?: boolean;
  reason?: string;
  /* MỌI buổi đang chờ bài tổng hợp: buổi nào trong đó cũng vào ôn và làm được */
  pending?: { review_plan_id: string; origin_session_id?: string | null; session_order?: number | null }[];
};

/* Buổi này có được làm khi kế hoạch đang khoá không */
export function lockAllows(lock: PlanLock | null | undefined, sessionId: string) {
  if (!lock?.locked) return true;
  const pending = lock.pending?.length ? lock.pending : [{ origin_session_id: lock.origin_session_id }];
  return pending.some((item) => item.origin_session_id === sessionId);
}

/* Một lượt nộp trong dải bài làm (Quiz gốc → Kiểm tra lại → Bài tổng hợp) */
export type TrailAttempt = { attemptId: string; score: number; submittedAt: string | null };
export type LessonTrail = {
  original: TrailAttempt[] | null;
  retake: TrailAttempt[] | null;
  final: TrailAttempt[] | null;
};

export type LessonLevel = ScoreLevel | "attention" | "none";

export type NextKind =
  | "learn" // Vào học
  | "quiz" // Làm bài kiểm tra (có quiz)
  | "ensure_quiz" // Làm bài kiểm tra (chưa có quiz, cần tạo bù)
  | "pick_date" // Chọn ngày ôn
  | "review" // Vào ôn
  | "retake" // Làm bài kiểm tra lại
  | "final" // Ôn lại và làm bài tổng hợp
  | "revisit"; // Xem lại

export type LessonStatus = {
  sessionId: string;
  topicId: string | null;
  /* Buổi N trong kế hoạch, theo thứ tự thời gian */
  order: number;
  dateKey: string;
  sessionStatus: string;
  originalQuizId: string | null;
  firstAttemptId: string | null;
  firstScore: number | null;
  currentScore: number | null;
  currentAttemptId: string | null;
  /* Mọi lượt đã nộp, xem lại được kể cả khi kế hoạch đang khoá */
  trail: LessonTrail;
  level: LessonLevel;
  levelLabel: string;
  review: null | {
    planId: string;
    status: string;
    reviewDate: string | null;
    late: boolean;
    retakeQuizId: string | null;
    finalQuizId: string | null;
    needsAttention: boolean;
  };
  next: {
    kind: NextKind;
    label: string;
    href: string | null;
    locked: boolean;
    lockReason: string | null;
  };
};

export type LessonLinks = (sessionId: string) => { learn: string; review: string; revisit: string };

/* Một đích duy nhất cho mọi trang: trang Tài liệu học tập của buổi, theo chế độ */
/*
 * Link tới trang học, dùng chung cho mọi trang (quy chuẩn nút 27/11/2026).
 * attemptId (chỉ với revisit): Xem lại kèm câu sai của đúng lượt đó.
 */
export function lessonHref(
  subjectId: string | null | undefined,
  sessionId: string,
  mode: "learn" | "review" | "revisit",
  attemptId?: string | null
) {
  const subject = subjectId ? `subject=${encodeURIComponent(subjectId)}&` : "";
  const attempt = mode === "revisit" && attemptId ? `&attempt=${encodeURIComponent(attemptId)}` : "";
  return `/study-materials?${subject}session=${encodeURIComponent(sessionId)}&mode=${mode}${attempt}`;
}

export function lessonLinksFor(subjectId?: string | null): LessonLinks {
  return (sessionId) => ({
    learn: lessonHref(subjectId, sessionId, "learn"),
    review: lessonHref(subjectId, sessionId, "review"),
    revisit: lessonHref(subjectId, sessionId, "revisit"),
  });
}

/* Trang không gọi /lock: suy ra khoá từ bài kiểm tra lại / bài tổng hợp đang "final_required" */
export function deriveLock(quizzes: LessonQuiz[]): PlanLock {
  if (!retakeRequired()) return { locked: false };
  const waiting = quizzes.filter((quiz) => quiz.review_status === "final_required" && quiz.study_session_id);
  if (!waiting.length) return { locked: false };
  const pending = [...new Map(waiting.map((quiz) => [quiz.study_session_id, quiz])).values()].map((quiz) => ({
    review_plan_id: String(quiz.review_plan_id || ""),
    origin_session_id: quiz.study_session_id,
  }));
  return {
    locked: true,
    origin_session_id: waiting[0].study_session_id,
    final_quiz_id: waiting[0].is_final ? waiting[0].id : waiting[0].final_quiz_id || null,
    reason: tx("Kế hoạch đang tạm khoá: làm xong các bài tổng hợp 20 câu để mở."),
    pending,
  };
}

const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
export function toDateKey(value: string | Date) {
  return dateKeyFormatter.format(new Date(value));
}

const NEXT_LABEL: Record<NextKind, string> = {
  learn: "Vào học",
  quiz: "Làm bài kiểm tra",
  ensure_quiz: "Làm bài kiểm tra",
  pick_date: "Chọn ngày ôn",
  review: "Vào ôn",
  retake: "Làm bài kiểm tra lại",
  final: "Ôn câu sai",
  revisit: "Xem lại",
};

export function nextLabel(kind: NextKind) {
  return tx(NEXT_LABEL[kind]);
}

function bySubmitted(a: LessonAttempt, b: LessonAttempt) {
  return String(a.submitted_at || "").localeCompare(String(b.submitted_at || ""));
}

export function buildLessonStatuses({
  sessions,
  quizzes,
  attempts,
  todayKey,
  links,
  lock,
}: {
  sessions: LessonSession[];
  quizzes: LessonQuiz[];
  attempts: LessonAttempt[];
  todayKey: string;
  links: LessonLinks;
  lock?: PlanLock | null;
}): LessonStatus[] {
  if (lock === undefined || !retakeRequired()) lock = deriveLock(quizzes);
  const originalBySession = new Map<string, LessonQuiz>();
  const retakeBySession = new Map<string, LessonQuiz>();
  const finalBySession = new Map<string, LessonQuiz>();
  for (const quiz of quizzes) {
    const sessionId = quiz.study_session_id;
    if (!sessionId) continue;
    if (quiz.is_final) finalBySession.set(sessionId, quiz);
    else if (quiz.is_retake) retakeBySession.set(sessionId, quiz);
    else if (!originalBySession.has(sessionId)) originalBySession.set(sessionId, quiz);
  }

  const submittedByQuiz = new Map<string, LessonAttempt[]>();
  for (const attempt of attempts) {
    if (!attempt.submitted_at) continue;
    submittedByQuiz.set(attempt.quiz_id, [...(submittedByQuiz.get(attempt.quiz_id) || []), attempt]);
  }
  for (const list of submittedByQuiz.values()) list.sort(bySubmitted);

  const ordered = [...sessions].sort(
    (a, b) => String(a.scheduled_start).localeCompare(String(b.scheduled_start)) || a.id.localeCompare(b.id)
  );

  return ordered.map((session, index) => {
    const original = originalBySession.get(session.id) || null;
    const retake = retakeBySession.get(session.id) || null;
    const final = finalBySession.get(session.id) || null;
    const originalAttempts = original ? submittedByQuiz.get(original.id) || [] : [];
    const first = originalAttempts[0] || null;
    const allAttempts = [original, retake, final]
      .filter((quiz): quiz is LessonQuiz => Boolean(quiz))
      .flatMap((quiz) => submittedByQuiz.get(quiz.id) || [])
      .sort(bySubmitted);
    const latest = allAttempts[allAttempts.length - 1] || null;
    const firstScore = first ? attemptPercent(first) : null;
    const currentScore = latest ? attemptPercent(latest) : null;

    // Buổi ôn: lấy từ bài kiểm tra lại (hoặc review plan gắn với lượt nộp đầu nếu chưa có bài)
    const reviewSource = retake || final;
    const planId = reviewSource?.review_plan_id || (first && !isPass(firstScore) ? first.review_plan?.id : null) || null;
    const reviewStatus = reviewSource?.review_status || (planId ? first?.review_plan?.status || "pending" : null);
    const reviewDate = retake?.review_date || final?.review_date || null;
    const needsAttention = Boolean(retake?.needs_attention || final?.needs_attention);
    // Không bắt buộc kiểm tra lại: nộp quiz gốc xong là xong buổi (buổi ôn cũ còn dở bỏ qua)
    const review =
      retakeRequired() && planId && firstScore !== null && !isPass(firstScore)
        ? {
            planId,
            status: String(reviewStatus || "pending"),
            reviewDate,
            late: Boolean(reviewDate && reviewDate < todayKey && reviewStatus !== "completed"),
            retakeQuizId: retake?.id || null,
            finalQuizId: final?.id || retake?.final_quiz_id || null,
            needsAttention,
          }
        : null;

    let level: LessonLevel = "none";
    if (review?.status === "completed" && review.needsAttention) level = "attention";
    else if (currentScore !== null) level = scoreLevel(currentScore);

    const link = links(session.id);
    let kind: NextKind;
    let href: string | null;
    if (session.status === "completed" && first) {
      if (!review || review.status === "completed") {
        kind = "revisit";
        href = link.revisit;
      } else if (review.status === "final_required") {
        kind = "final";
        // Trang ôn câu sai (quiz gốc + kiểm tra lại) có nút làm bài tổng hợp 20 câu
        href = `/final-prep/${review.planId}`;
      } else if (!review.reviewDate) {
        kind = "pick_date";
        href = `/quiz-results/${first.attempt_id}`;
      } else if (review.status === "in_progress" && review.retakeQuizId) {
        kind = "retake";
        href = `/quizzes/${review.retakeQuizId}`;
      } else {
        kind = "review";
        href = link.review;
      }
    } else if (session.status === "in_progress" || session.status === "completed") {
      kind = original ? "quiz" : "ensure_quiz";
      href = original ? `/quizzes/${original.id}` : null;
    } else {
      kind = "learn";
      href = link.learn;
    }

    // Kế hoạch đang chờ bài tổng hợp: mọi việc khác bị khoá (xem lại vẫn được)
    const lockedHere = Boolean(lock?.locked && !lockAllows(lock, session.id) && kind !== "revisit");
    const trailOf = (quiz: LessonQuiz | null): TrailAttempt[] | null =>
      quiz
        ? (submittedByQuiz.get(quiz.id) || []).map((attempt) => ({
            attemptId: attempt.attempt_id,
            score: attemptPercent(attempt),
            submittedAt: attempt.submitted_at || null,
          }))
        : null;

    return {
      sessionId: session.id,
      topicId: session.topic_id || null,
      order: index + 1,
      dateKey: toDateKey(session.scheduled_start),
      sessionStatus: session.status,
      originalQuizId: original?.id || null,
      firstAttemptId: first?.attempt_id || null,
      firstScore,
      currentScore,
      currentAttemptId: latest?.attempt_id || null,
      trail: {
        original: trailOf(original),
        retake: trailOf(retake) || (review ? [] : null),
        final: trailOf(final) || (review?.finalQuizId ? [] : null),
      },
      level,
      levelLabel: level === "none" ? "" : levelLabel(level),
      review,
      next: {
        kind,
        label: nextLabel(kind),
        href,
        locked: lockedHere,
        lockReason: lockedHere ? lock?.reason || tx("Kế hoạch đang tạm khoá") : null,
      },
    };
  });
}

export type TodayTaskKind = "learn" | "quiz" | "review" | "final";

export type SharedTodayTask = {
  key: string;
  kind: TodayTaskKind;
  status: LessonStatus;
  overdue: boolean;
};

/*
 * Mục "Hôm nay" dùng chung cho Tổng quan và Kế hoạch:
 * bài tổng hợp đang chờ → buổi học trễ chưa xong → buổi học hôm nay
 * → bài chưa chọn ngày ôn → buổi ôn đến hạn hoặc trễ.
 */
/*
 * Nhiều buổi cùng chờ bài tổng hợp: buổi số nhỏ nhất làm trước, ở MỌI trang
 * (Tổng quan, Kế hoạch, Đánh giá năng lực) để danh sách ưu tiên và nút chính chỉ cùng một buổi.
 */
export function compareRequiredFinal(a?: LessonStatus | null, b?: LessonStatus | null) {
  return a?.next.kind === "final" && b?.next.kind === "final" ? a.order - b.order : 0;
}

export function firstRequiredFinal(statuses: (LessonStatus | null | undefined)[]) {
  return statuses
    .filter((status): status is LessonStatus => status?.next.kind === "final")
    .sort(compareRequiredFinal)[0];
}

export function buildTodayTasks(statuses: LessonStatus[], todayKey: string): SharedTodayTask[] {
  const tasks: SharedTodayTask[] = [];
  const push = (status: LessonStatus, kind: TodayTaskKind, overdue: boolean) =>
    tasks.push({ key: `${kind}-${status.sessionId}`, kind, status, overdue });

  for (const status of statuses) {
    if (status.next.kind === "final") push(status, "final", true);
  }
  for (const status of statuses) {
    if (status.sessionStatus === "completed" && status.firstAttemptId) continue;
    if (status.dateKey < todayKey) push(status, status.next.kind === "learn" ? "learn" : "quiz", true);
  }
  for (const status of statuses) {
    if (status.dateKey !== todayKey) continue;
    if (status.sessionStatus === "completed" && status.firstAttemptId) continue;
    push(status, status.next.kind === "learn" ? "learn" : "quiz", false);
  }
  for (const status of statuses) {
    if (status.next.kind === "pick_date") push(status, "review", false);
  }
  for (const status of statuses) {
    const review = status.review;
    if (!review || !review.reviewDate) continue;
    if (!["review", "retake"].includes(status.next.kind)) continue;
    if (review.reviewDate <= todayKey) push(status, "review", review.late);
  }
  return tasks;
}

/* Trạng thái một buổi bằng lời cho người học (một bộ chữ cho mọi trang) */
export type LessonTone = "red" | "amber" | "green" | "yellow" | "muted";
export function lessonStateText(status: LessonStatus): { text: string; tone: LessonTone } {
  const review = status.review;
  switch (status.next.kind) {
    case "final":
      return { text: tx("Cần làm bài tổng hợp"), tone: "red" };
    case "pick_date":
      return { text: tx("Cần chọn ngày ôn"), tone: "red" };
    case "retake":
      return { text: review?.late ? tx("Cần làm bài kiểm tra lại · trễ") : tx("Cần làm bài kiểm tra lại"), tone: "amber" };
    case "review":
      return { text: review?.late ? tx("Cần ôn · trễ") : tx("Cần ôn"), tone: "amber" };
    case "quiz":
    case "ensure_quiz":
      return { text: tx("Đang học, chưa nộp bài kiểm tra"), tone: "amber" };
    case "learn":
      return { text: tx("Chưa học"), tone: "muted" };
    default:
      if (status.level === "attention") return { text: tx("Xong · cần chú ý"), tone: "yellow" };
      if (!review && status.currentScore !== null && !isPass(status.currentScore))
        return { text: tx("Đã làm · {0}", [status.levelLabel]), tone: status.level === "weak" ? "amber" : "yellow" };
      return { text: review ? tx("Đã ôn đạt") : tx("Đạt"), tone: "green" };
  }
}

/* Bài chưa đạt khi không bắt buộc ôn: kiểm tra lại là tuỳ chọn, 1 lần (gói ôn có sẵn không có) */
export function retakeNoteText(status: LessonStatus, pack = false): string {
  const done = status.trail.retake?.[0];
  if (done && status.firstScore !== null) return tx("Đã kiểm tra lại · {0}% → {1}%", [status.firstScore, done.score]);
  if (status.trail.retake) return tx("Bài kiểm tra lại đang mở");
  return pack ? tx("Gói ôn có sẵn chỉ kiểm tra 1 lần") : tx("Còn 1 lần kiểm tra lại");
}

/*
 * Sơ đồ đường đi của một buổi, LUÔN đủ 5 bước theo thứ tự cố định (để các buổi thẳng cột):
 * Học → Quiz gốc → Ôn câu sai → Kiểm tra lại → Bài tổng hợp.
 * ok = đã qua, mid/bad = đã làm nhưng chưa đạt, now = bước đang phải làm, todo = chưa tới,
 * skip = không cần (vd quiz gốc đã đạt thì không cần ôn).
 */
export type PathState = "ok" | "mid" | "bad" | "now" | "todo" | "skip";
export type PathKey = "learn" | "original" | "review" | "retake" | "final";
export type PathNode = { key: PathKey; state: PathState; label: string; caption: string; attempts?: TrailAttempt[]; here?: boolean };

const dayMonthKey = (key: string | null | undefined) => (key ? `${key.slice(8, 10)}/${key.slice(5, 7)}` : "");
const dayMonthOf = (value: string | null | undefined) => (value ? dayMonthKey(toDateKey(value)) : "");
const scoreState = (score: number): PathState => (isPass(score) ? "ok" : scoreLevel(score) === "mid" ? "mid" : "bad");

export function lessonPath(status: LessonStatus, todayKey: string): PathNode[] {
  const kind = status.next.kind;
  const started = status.sessionStatus === "in_progress" || status.sessionStatus === "completed";
  const node = (key: PathKey, label: string, state: PathState, caption: string, attempts?: TrailAttempt[]): PathNode => ({
    key,
    label,
    state,
    caption,
    ...(attempts && attempts.length ? { attempts } : {}),
  });
  const learn = node("learn", tx("Học"), started ? "ok" : kind === "learn" ? "now" : "todo", dayMonthKey(status.dateKey));
  const labels = { original: tx("Quiz gốc"), review: tx("Ôn câu sai"), retake: tx("Kiểm tra lại"), final: tx("Bài tổng hợp") };
  const skip = (key: "review" | "retake" | "final") => node(key, labels[key], "skip", tx("Không cần"));

  const original = status.trail.original;
  if (!original || !original.length || status.firstScore === null) {
    return markHere([
      learn,
      node("original", labels.original, started ? "now" : "todo", original ? tx("Chưa làm") : tx("Chưa có bài")),
      node("review", labels.review, "todo", ""),
      node("retake", labels.retake, "todo", ""),
      node("final", labels.final, "todo", ""),
    ]);
  }
  const first = node("original", labels.original, scoreState(status.firstScore), dayMonthOf(original[0].submittedAt), original);
  if (isPass(status.firstScore)) return markHere([learn, first, skip("review"), skip("retake"), skip("final")]);
  if (!retakeRequired()) {
    // Chỉ làm 1 lần: các bước ôn chỉ hiện khi buổi đó đã làm theo luồng cũ
    const oldRetake = status.trail.retake || [];
    const oldFinal = status.trail.final || [];
    const lastOld = oldRetake[oldRetake.length - 1];
    return markHere([
      learn,
      first,
      skip("review"),
      lastOld ? node("retake", labels.retake, scoreState(lastOld.score), dayMonthOf(lastOld.submittedAt), oldRetake) : skip("retake"),
      oldFinal.length
        ? node("final", labels.final, isPass(oldFinal[0].score) ? "ok" : "mid", isPass(oldFinal[0].score) ? tx("Đạt") : tx("Cần chú ý"), oldFinal)
        : skip("final"),
    ]);
  }

  const reviewDate = status.review?.reviewDate || null;
  const retake = status.trail.retake || [];
  // Bài kiểm tra lại đã mở = đã ôn xong câu sai
  const reviewed = retake.length > 0 || kind === "retake";
  const review = node(
    "review",
    labels.review,
    reviewed ? "ok" : "now",
    reviewDate
      ? tx("Ngày ôn {0}{1}", [dayMonthKey(reviewDate), !reviewed && reviewDate < todayKey ? tx(" · trễ") : ""])
      : tx("Chưa chọn ngày")
  );
  if (!retake.length) {
    return markHere([
      learn,
      first,
      review,
      node("retake", labels.retake, kind === "retake" ? "now" : "todo", kind === "retake" ? tx("Đã mở") : tx("Sau khi ôn")),
      node("final", labels.final, "todo", tx("Nếu dưới 80%")),
    ]);
  }
  const lastRetake = retake[retake.length - 1];
  const retakeNode = node("retake", labels.retake, scoreState(lastRetake.score), dayMonthOf(lastRetake.submittedAt), retake);
  if (isPass(lastRetake.score)) return markHere([learn, first, review, retakeNode, skip("final")]);

  const final = status.trail.final || [];
  const finalNode = final.length
    ? node("final", labels.final, isPass(final[0].score) ? "ok" : "mid", isPass(final[0].score) ? tx("Đạt") : tx("Cần chú ý"), final)
    : node("final", labels.final, "now", tx("20 câu · 1 lần"));
  return markHere([learn, first, review, retakeNode, finalNode]);
}

/* "Bạn đang ở đây" ở bước đầu tiên đang phải làm */
function markHere(nodes: PathNode[]) {
  const index = nodes.findIndex((item) => item.state === "now");
  if (index >= 0) nodes[index].here = true;
  return nodes;
}

/* Kết quả của một ngày trên lịch (dấu X): xanh / hồng (còn buổi ôn) / vàng (cần chú ý) */
export type DayResult = "passed" | "pending_review" | "needs_attention" | "final_required";

export function lessonCalendarResult(status: LessonStatus): DayResult {
  if (status.review?.status === "final_required") return "final_required";
  if (status.level === "attention") return "needs_attention";
  if (status.review && status.review.status !== "completed") return "pending_review";
  return "passed";
}
