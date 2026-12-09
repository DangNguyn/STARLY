"use client";

import { currentLocale, tx } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type SVGProps } from "react";
import Link from "next/link";
import { usePilotRest } from "@/components/home-pilot";
import { StarlyStage, type StarlyStageHandle } from "@/components/starly-stage";
import { StarlyNook, useStarlyTeleport } from "@/components/starly-teleport";
import { LoadingMascot } from "@/components/loading-play";
import { markKikiHungry, takeKikiFed } from "@/components/kiki-mood";
import { useStars } from "@/lib/stars";
import { getMainTopicTitle } from "@/lib/content-titles";
import { useCurrentUserName } from "@/lib/current-user";
import {
  IconAlert,
  IconArrowRight,
  IconBook,
  IconCalendar,
  IconChart,
  IconCheck,
  IconClock,
  IconFile,
  IconFlag,
  IconLock,
  IconPen,
  IconPlay,
  IconPlus,
  IconRepeat,
} from "@/components/icons";
import {
  buildLessonStatuses,
  buildTodayTasks,
  lessonLinksFor,
  retakeNoteText,
  type LessonStatus,
  compareRequiredFinal,
  firstRequiredFinal,
} from "@/lib/lesson-status";
import { PASS_SCORE, WEAK_BELOW, isPass } from "@/lib/score-rules";
import { orderPlans, readHomePlan, saveHomePlan } from "@/lib/home-plan";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

/* ================= Kiểu dữ liệu ================= */

type Subject = { id: string; name?: string };

type ExamPlan = {
  id: string;
  /* "study_pack" = gói ôn có sẵn */
  source?: string | null;
  created_at?: string;
  title?: string;
  subject_id?: string;
  exam_date?: string;
  total_sessions?: number;
  completed_sessions?: number;
};

type Topic = { id: string; name?: string; hierarchy?: string | null; exam_plan_id?: string };

type StudySession = {
  id: string;
  topic_id?: string;
  scheduled_start?: string;
  status?: string;
  duration_minutes?: number;
  completed_at?: string | null;
};

type Quiz = {
  id: string;
  exam_plan_id?: string | null;
  study_session_id?: string | null;
  topic_name?: string | null;
  is_retake?: boolean;
  review_status?: string | null;
  review_date?: string | null;
  is_unlocked?: boolean;
  time_limit_minutes?: number | null;
  is_final?: boolean;
  review_plan_id?: string | null;
  needs_attention?: boolean;
  review_done?: boolean;
  final_quiz_id?: string | null;
};

type QuizAttempt = {
  attempt_id: string;
  quiz_id: string;
  score: number;
  correct_count: number;
  total_questions: number;
  submitted_at?: string;
};

type Dashboard = {
  subjects: Subject[];
  plans: ExamPlan[];
  topics: Topic[];
  sessions: StudySession[];
  quizzes: Quiz[];
  attempts: QuizAttempt[];
};

const EMPTY: Dashboard = { subjects: [], plans: [], topics: [], sessions: [], quizzes: [], attempts: [] };

/* ================= Tiện ích ================= */

const vnDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
const toKey = (value: string | Date) => vnDate.format(new Date(value));

function addDays(key: string, days: number) {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysBetween(fromKey: string, toKeyValue: string) {
  return Math.round((Date.parse(`${toKeyValue}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / 86_400_000);
}

function formatDay(key: string) {
  const [year, month, day] = key.split("-");
  return `${day}/${month}/${year}`;
}

const dayMonth = (key: string) => formatDay(key).slice(0, 5);
const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/* "ngày mai 21/11", "CN 22/11" (trong 6 ngày tới) hoặc "ngày 05/12" */
function dayPhrase(key: string, todayKey: string) {
  const diff = daysBetween(todayKey, key);
  if (diff === 0) return tx("hôm nay");
  if (diff === 1) return tx("ngày mai {0}", [dayMonth(key)]);
  if (diff > 1 && diff < 7) return `${WEEKDAY[new Date(`${key}T00:00:00Z`).getUTCDay()]} ${dayMonth(key)}`;
  return tx("ngày {0}", [dayMonth(key)]);
}

/* Cùng quy ước với trang Đánh giá năng lực */
const CHAPTER_PREFIX = /^(?:chương|chapter|unit|phần|part|bài|lesson)\s*([0-9ivxlc]+)\s*[:.\-–—]?\s*/i;
const chapterKeyOf = (topic: Topic | undefined) => String(topic?.hierarchy || "").split(">")[0].trim() || topic?.id || "other";

async function fetchList<T>(path: string): Promise<T[]> {
  const response = await fetch(`${API_BASE_URL}${path}`, { cache: "no-store" });
  if (!response.ok) throw new Error(tx("API {0} trả về lỗi {1}", [path, response.status]));
  const result = await response.json();
  return Array.isArray(result?.data) ? result.data : [];
}

async function loadDashboard(): Promise<{ data: Dashboard; error: string }> {
  const results = await Promise.allSettled([
    fetchList<Subject>("/api/subjects"),
    fetchList<ExamPlan>("/api/exam-plans"),
    fetchList<Topic>("/api/topics"),
    fetchList<StudySession>("/api/study-sessions"),
    fetchList<Quiz>("/api/quizzes"),
    fetchList<QuizAttempt>("/api/quiz-attempts"),
  ]);
  const pick = <T,>(index: number) =>
    results[index].status === "fulfilled" ? (results[index] as PromiseFulfilledResult<T[]>).value : [];
  const failed = results.filter((result) => result.status === "rejected").length;
  return {
    error:
      failed === results.length
        ? tx("Không kết nối được backend. Hãy kiểm tra backend có đang chạy không.")
        : failed > 0
          ? tx("Một vài dữ liệu chưa tải được, số liệu có thể chưa đầy đủ.")
          : "",
    data: {
      subjects: pick<Subject>(0),
      plans: pick<ExamPlan>(1),
      topics: pick<Topic>(2),
      sessions: pick<StudySession>(3),
      quizzes: pick<Quiz>(4),
      attempts: pick<QuizAttempt>(5),
    },
  };
}

const QUICK_LINKS: {
  title: string;
  text: string;
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
  tone: string;
  shadow: string;
}[] = [
  { title: tx("Kế hoạch ôn thi"), text: tx("Lịch học và lịch ôn"), href: "/study-plans", icon: IconCalendar, tone: "bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]", shadow: "var(--sp-lav-line)" },
  { title: tx("Tài liệu học tập"), text: tx("Tóm tắt từng bài học"), href: "/study-materials", icon: IconFile, tone: "bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]", shadow: "var(--sp-pink-line)" },
  { title: tx("Kiểm tra kiến thức"), text: tx("Có giải thích câu sai"), href: "/quizzes", icon: IconPen, tone: "bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]", shadow: "#f3dc9b" },
  { title: tx("Đánh giá năng lực"), text: tx("Tiến độ và điểm yếu"), href: "/weak-areas", icon: IconChart, tone: "bg-[#f1e6f7] text-[var(--sp-purple)]", shadow: "#e3cdf0" },
];

/* ================= Trang ================= */

export default function Home() {
  const userName = useCurrentUserName();
  const [data, setData] = useState<Dashboard>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pilotRest] = usePilotRest();
  const stageRef = useRef<StarlyStageHandle>(null);
  const starly = useStarlyTeleport(!pilotRest);

  const apply = useCallback((result: { data: Dashboard; error: string }) => {
    setData(result.data);
    setError(result.error);
    setLoading(false);
  }, []);

  const refreshDashboard = useCallback(() => loadDashboard().then(apply), [apply]);

  useEffect(() => {
    let active = true;
    const load = () =>
      loadDashboard().then((result) => {
        if (active) apply(result);
      });
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [apply]);

  const todayKey = toKey(new Date());
  // Nhiều kế hoạch: hàng chọn môn điều khiển mọi thẻ bên dưới (kế hoạch, Hôm nay, điểm yếu); chỉ lời chào tóm tắt mọi môn
  // AppShell chỉ vẽ trang sau khi hydrate nên đọc localStorage ngay được
  const [chosenPlan, setChosenPlan] = useState<string | null>(readHomePlan);
  const allViews = useMemo(
    () => orderedPlans(data, todayKey).map((item) => buildView(data, todayKey, item.id)),
    [data, todayKey]
  );
  const view = useMemo(
    () => allViews.find((item) => item.plan?.id === chosenPlan) || allViews[0] || buildView(data, todayKey),
    [allViews, chosenPlan, data, todayKey]
  );
  const choosePlan = (planId: string) => {
    setChosenPlan(planId);
    saveHomePlan(planId);
  };
  const todayLabel = (() => {
    const label = new Date(`${todayKey}T00:00:00`).toLocaleDateString(currentLocale(), {
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    return label.charAt(0).toUpperCase() + label.slice(1);
  })();

  const open = view.today.filter((item) => !item.done);
  const minutesOf = (items: TodayItem[]) => items.reduce((sum, item) => sum + (item.minutes || 0), 0);
  const formatMinutes = (minutes: number) =>
    minutes >= 60 ? tx("{0} giờ", [(Math.round((minutes / 60) * 10) / 10).toLocaleString(currentLocale())]) : tx("{0} phút", [minutes]);
  const minutesText = formatMinutes(minutesOf(open));
  const allDone = view.today.length > 0 && open.length === 0;

  // Lời chào: gộp việc chưa xong của mọi môn
  const views = allViews.length ? allViews : [view];
  const openAll = views.flatMap((item) => item.today.filter((task) => !task.done));
  const openMinutes = minutesOf(openAll);
  const helloMinutes = formatMinutes(openMinutes);
  const allDoneAll = views.some((item) => item.today.length > 0) && openAll.length === 0;
  const subjectsWithWork = views.filter((item) => item.today.some((task) => !task.done)).length;
  // Kiki đói / no: hôm nay đã học xong (nộp quiz) ít nhất 1 buổi chưa
  const studiedToday = data.sessions.some(
    (session) => session.status === "completed" && !!session.completed_at && toKey(session.completed_at) === todayKey
  );
  const kikiHref = openAll.find((task) => !task.locked)?.href || "/study-plans";
  // Kiki đói: có môn, hôm nay chưa học xong buổi nào, mà còn việc hoặc đang có chuỗi
  const { data: stars } = useStars();
  const streakDays = stars?.streak ?? 0;
  const kikiHungry = !loading && data.plans.length > 0 && !studiedToday && (openAll.length > 0 || streakDays > 0);
  const [kikiFed, setKikiFed] = useState(false);
  useEffect(() => {
    if (loading) return;
    if (kikiHungry) markKikiHungry(todayKey);
    else if (studiedToday && takeKikiFed(todayKey)) setKikiFed(true);
  }, [kikiHungry, loading, studiedToday, todayKey]);

  const countOf = (kind: TodayItem["kind"]) => openAll.filter((item) => item.kind === kind).length;
  const todayParts = [
    countOf("lesson") && tx("{0} buổi học mới", [countOf("lesson")]),
    countOf("retake") && tx("{0} bài kiểm tra lại", [countOf("retake")]),
    countOf("review") && tx("{0} bài cần ôn", [countOf("review")]),
    countOf("pick") && tx("{0} bài chưa chọn ngày ôn", [countOf("pick")]),
  ].filter(Boolean) as string[];

  const percent = view.totalSessions ? Math.round((view.completedSessions / view.totalSessions) * 100) : 0;
  const lineGroups = {
    sign: open.length
      ? [tx("Hôm nay còn {0} việc nè!", [open.length]), tx("Làm bài hôm nay trước rồi chơi nha~")]
      : allDone
        ? [tx("Xong hết rồi! Nghỉ ngơi thôi~")]
        : [tx("Hôm nay nhẹ nhàng ghê~")],
    hero:
      view.daysLeft !== null
        ? [tx("Còn {0} ngày nữa là thi, mình đi cùng bạn!", [view.daysLeft]), tx("{0}% rồi đó, cố lên!", [percent])]
        : [tx("Tạo kế hoạch để mình xếp lịch cho bạn nha!")],
    today: open[0]
      ? [tx("Làm “{0}” trước nha ↓", [open[0].name]), open[0].minutes ? tx("Chỉ {0} phút thôi, mình canh giờ cho!", [open[0].minutes]) : tx("Việc này trước nha ↓")]
      : [tx("Hôm nay xong hết rồi nè!")],
    read: view.upcoming
      ? [tx("Mình đọc trước bài {0} cho bạn…", [view.upcoming.phrase]), tx("Suỵt, Starly đang học bài…")]
      : [tx("Suỵt, Starly đang học bài…")],
  };
  // Câu nói của Starly ở khung chào: việc quá hạn trước, rồi việc hôm nay, kế hoạch, bài đang đọc
  const starlyLines = [
    ...(view.overdue ? [tx("Bài “{0}” quá hạn từ {1} rồi… ôn liền nha!", [view.overdue.name, dayMonth(view.overdue.dateKey)])] : []),
    ...(allDone ? [tx("Xong hết rồi! Bạn giỏi quá 🎉")] : []),
    ...lineGroups.today,
    ...lineGroups.sign,
    ...lineGroups.hero,
    ...lineGroups.read,
  ];

  return (
    <div className="relative mx-auto max-w-7xl space-y-6">
      {/* Khung chào: lời chào bên trái, Starly 3D đứng bên phải (chuối thỉnh thoảng rơi xuống chỗ trống) */}
      <section className="sp-hello relative grid grid-cols-1 items-end gap-4 overflow-hidden rounded-[28px] border-2 border-[var(--sp-purple-deep)] px-6 pb-5 pt-6 shadow-[6px_6px_0_var(--sp-purple-deep)] sm:px-8 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 self-center">
        <p className="sp-accent text-[18px] text-[var(--sp-pink)]">{todayLabel}</p>
        <h1 className="mt-1 text-[36px] leading-[1.08] sm:text-[48px]">

          {tx("Chào mừng trở lại,")} <span className="sp-squiggle">{userName}</span>
        </h1>
        <p className="mt-3 max-w-[520px] text-[15px] text-[var(--sp-text-2)]">
          {loading ? (
            tx("Đang tải lịch học của bạn...")
          ) : !view.plan ? (
            tx("Tạo kế hoạch ôn thi đầu tiên để AI xếp lịch học cho bạn.")
          ) : todayParts.length > 0 ? (
            <>

              {tx("Hôm nay có")} <b className="text-[var(--sp-pink-dark)]">{todayParts.join(", ")}</b>
              {subjectsWithWork > 1 && tx(" ở {0} môn", [subjectsWithWork])}
              {openMinutes > 0 && tx(", khoảng {0}", [helloMinutes])}{tx(". Làm xong là Starly cho bạn nghỉ!")}
            </>
          ) : allDoneAll ? (
            <>

              {tx("Bạn đã")} <b className="text-[var(--sp-pink-dark)]">{tx("xong hết việc hôm nay")}</b>{tx(". Tối nay nghỉ ngơi, mai mình ôn tiếp nhé!")}
            </>
          ) : (
            tx("Hôm nay không có lịch học hay lịch ôn. Nghỉ ngơi hoặc xem lại bài cũ nhé.")
          )}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/study-plans#create-plan" className="sp-btn sp-btn-primary h-11 whitespace-nowrap px-5 text-[15px]">
            <IconPlus size={17} />

            {tx("Tạo kế hoạch mới")}
          </Link>
          {kikiHungry && !pilotRest && (
            <Link href={kikiHref} className="sp-btn h-11 gap-2 whitespace-nowrap border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] px-4 text-[14.5px] font-extrabold text-[var(--sp-ink)] shadow-[3px_3px_0_var(--sp-purple-deep)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/mascot/kiki/chuoi.png" alt="" width={26} height={16} className="h-auto w-[26px]" />
              {tx("Cho Kiki ăn chuối")}
            </Link>
          )}
          {!pilotRest && (
            <button type="button" onClick={() => (starly.shown === "nook" ? void starly.go() : stageRef.current?.greet())} className="sp-btn sp-btn-secondary h-11 px-4 text-[14px]">
              {tx("Chào Starly 👋")}
            </button>
          )}
        </div>
        </div>
        <StarlyStage ref={stageRef} lines={starlyLines} rest={pilotRest}
          mood={{ hungry: kikiHungry, fed: kikiFed, streak: streakDays, deadline: stars?.streak_clock?.deadline }} teleport={{
          spotRef: starly.topRef, present: starly.shown === "top", poof: starly.poof === "top", moving: starly.moving,
          cue: starly.cue, onCallBack: () => void starly.go(),
        }} />
      </section>


      {error && (
        <p role="alert" className="rounded-2xl border-2 border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)] px-4 py-3 text-sm font-medium text-[var(--sp-pink-dark)]">
          {error}{" "}
          <button type="button" onClick={() => void refreshDashboard()} className="font-bold underline underline-offset-2">

            {tx("Thử lại")}
          </button>
        </p>
      )}

      {allViews.length > 1 && (
        <SubjectTabs views={allViews} activeId={view.plan?.id} todayKey={todayKey} onChoose={choosePlan} />
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* ---------- Cột trái ---------- */}
        <div className="min-w-0 space-y-6">
          <PlanHero view={view} percent={percent} loading={loading} />
          <TodayCard view={view} todayKey={todayKey} loading={loading} allDone={allDone} minutesText={minutesText} openCount={open.length} />
          <QuickLinks />
        </div>

        {/* ---------- Cột phải: góc đọc kéo dài cho hai cột bằng nhau ---------- */}
        <div className="flex min-w-0 flex-col gap-6">
          <WeakCard view={view} loading={loading} />

          <StarlyNook spotRef={starly.nookRef} present={starly.shown === "nook"} poof={starly.poof === "nook"}
            moving={starly.moving} cue={starly.cue} />
        </div>
      </div>

    </div>
  );
}

/* ================= Gom dữ liệu ================= */

type Review = {
  dateKey: string | null;
  /* đến hạn/quá hạn → chưa chọn ngày → đã hẹn → chưa có bài ôn */
  rank: number;
  tone: "red" | "pink" | "amber" | "muted";
  text: string;
  label: string;
  href: string;
  /* Kế hoạch đang khoá chờ bài tổng hợp: chưa làm được */
  locked?: boolean;
};

type Lesson = {
  sessionId: string;
  session: StudySession | undefined;
  name: string;
  title: string;
  chapterKey: string;
  percent: number;
  review: Review;
  status: LessonStatus;
};

type TodayItem = {
  key: string;
  kind: "lesson" | "retake" | "review" | "pick";
  name: string;
  title: string;
  chip: string;
  note: string;
  minutes: number;
  done: boolean;
  urgent: boolean;
  href: string;
  action: string;
  /* Kế hoạch đang khoá chờ bài tổng hợp */
  locked?: boolean;
};

type WeakItem = {
  key: string;
  kicker: string;
  title: string;
  percent: number;
  /* Chữ nhỏ dưới số %: "trung bình" (chương) hoặc mức điểm (bài) */
  unit: string;
  /* Mỗi ý một dòng: nhãn trái, số phải */
  facts: { label: string; value: string }[];
  tone: Review["tone"];
  label: string;
  href: string;
  locked?: boolean;
};

type WeekDay = { key: string; label: string; learn: number; learnDone: number; reviews: number };

/* Thứ tự kế hoạch (nhiều kế hoạch): ngày thi gần nhất → có việc sớm nhất → tạo mới hơn */
function orderedPlans(data: Dashboard, todayKey: string) {
  const planOfTopic = new Map(data.topics.map((topic) => [topic.id, topic.exam_plan_id]));
  const next = new Map<string, string>();
  for (const session of data.sessions) {
    const planId = planOfTopic.get(String(session.topic_id));
    if (!planId || session.status === "completed" || !session.scheduled_start) continue;
    const key = toKey(session.scheduled_start);
    if (!next.has(planId) || key < (next.get(planId) as string)) next.set(planId, key);
  }
  return orderPlans(data.plans, todayKey, (id) => next.get(id) || null);
}

function buildView(data: Dashboard, todayKey: string, planId?: string) {
  const topicById = new Map(data.topics.map((topic) => [topic.id, topic]));
  const subjectName = (plan?: ExamPlan) =>
    data.subjects.find((subject) => subject.id === plan?.subject_id)?.name || plan?.title || tx("Kế hoạch ôn thi");

  // Kế hoạch đang chạy: ngày thi gần nhất chưa qua
  const upcomingPlans = orderedPlans(data, todayKey);
  const plan = upcomingPlans.find((item) => item.id === planId) || upcomingPlans[0] || data.plans[0];
  const planTopicIds = new Set(data.topics.filter((topic) => topic.exam_plan_id === plan?.id).map((topic) => topic.id));
  const planSessions = data.sessions
    .filter((session) => planTopicIds.has(String(session.topic_id)))
    .sort((a, b) => String(a.scheduled_start || "").localeCompare(String(b.scheduled_start || "")));
  const completedSessions = planSessions.filter((session) => session.status === "completed").length;
  const examKey = plan?.exam_date?.slice(0, 10) || null;

  const materialsHref = (sessionId?: string | null, mode?: "review" | "revisit") =>
    plan?.subject_id
      ? `/study-materials?subject=${encodeURIComponent(plan.subject_id)}${sessionId ? `&session=${encodeURIComponent(sessionId)}` : ""}${mode ? `&mode=${mode}` : ""}`
      : "/study-materials";

  // Chương theo thứ tự trong giáo trình; từ 2 chương trở lên mới ghi "Chương N ·"
  const chapters: { key: string; no: string; title: string }[] = [];
  for (const session of planSessions) {
    const topic = topicById.get(String(session.topic_id));
    const key = chapterKeyOf(topic);
    if (chapters.some((chapter) => chapter.key === key)) continue;
    const full = String(topic?.hierarchy || "").split(">")[0].trim() || (topic ? getMainTopicTitle(topic.name) : tx("Nội dung khác"));
    const match = full.match(CHAPTER_PREFIX);
    chapters.push({
      key,
      no: match ? match[1].toUpperCase() : String(chapters.length + 1),
      title: full.replace(CHAPTER_PREFIX, "").trim() || full,
    });
  }
  const byChapter = chapters.length >= 2;
  const chapterOf = (key: string) => chapters.find((chapter) => chapter.key === key);
  const nameOf = (session?: StudySession) => getMainTopicTitle(topicById.get(String(session?.topic_id))?.name || tx("Bài học"));
  const titleOf = (session?: StudySession) => {
    const chapter = chapterOf(chapterKeyOf(topicById.get(String(session?.topic_id))));
    return `${byChapter && chapter ? tx("Chương {0} · ", [chapter.no]) : ""}${nameOf(session)}`;
  };

  // Trạng thái từng buổi: hàm dùng chung với Kế hoạch, Đánh giá năng lực, Kiểm tra kiến thức (L7)
  const planSessionIds = new Set(planSessions.map((session) => session.id));
  const links = lessonLinksFor(plan?.subject_id);
  const statuses = buildLessonStatuses({
    sessions: planSessions.map((session) => ({
      id: session.id,
      topic_id: session.topic_id,
      scheduled_start: session.scheduled_start || "",
      status: session.status || "scheduled",
    })),
    quizzes: data.quizzes.filter((quiz) => quiz.study_session_id && planSessionIds.has(quiz.study_session_id)),
    attempts: data.attempts,
    todayKey,
    links,
  });
  const sessionById = new Map(planSessions.map((session) => [session.id, session]));

  // Việc ôn của một bài, theo nút "việc tiếp theo" dùng chung
  const reviewOf = (status: LessonStatus): Review => {
    const next = status.next;
    const href = next.href || links(status.sessionId).learn;
    const dateKey = status.review?.reviewDate?.slice(0, 10) || null;
    if (next.kind === "final") {
      return { dateKey, rank: -1, tone: "red", text: tx("Bắt buộc: làm bài tổng hợp 20 câu"), label: next.label, href };
    }
    // Giống Đánh giá năng lực: việc đang khoá xếp sau các việc làm được
    if (next.locked) {
      return {
        dateKey,
        rank: 2.5,
        tone: "muted",
        text: dateKey && dateKey < todayKey ? tx("Quá hạn từ {0} · mở sau bài tổng hợp", [dayMonth(dateKey)]) : tx("Mở sau bài tổng hợp"),
        label: tx("Mở sau bài tổng hợp"),
        href,
        locked: true,
      };
    }
    if (next.kind === "pick_date") {
      return { dateKey: null, rank: 1, tone: "pink", text: tx("Chưa chọn ngày ôn"), label: next.label, href };
    }
    if ((next.kind === "review" || next.kind === "retake") && dateKey) {
      if (dateKey > todayKey) {
        return { dateKey, rank: 2, tone: "amber", text: tx("Ôn {0}", [dayPhrase(dateKey, todayKey)]), label: next.label, href };
      }
      return {
        dateKey,
        rank: 0,
        tone: "red",
        text: dateKey === todayKey ? tx("Ôn hôm nay") : tx("Quá hạn từ {0}", [dayMonth(dateKey)]),
        label: next.label,
        href,
      };
    }
    return {
      dateKey: null,
      rank: 3,
      tone: "muted",
      text: status.level === "attention"
        ? tx("Đã ôn xong · Cần chú ý")
        : status.review
          ? tx("Chưa có bài ôn cho bài này")
          : retakeNoteText(status, plan?.source === "study_pack"),
      label: next.label,
      href,
    };
  };

  const tested: Lesson[] = [];
  for (const status of statuses) {
    const session = sessionById.get(status.sessionId);
    if (!session || status.currentScore === null) continue;
    tested.push({
      sessionId: status.sessionId,
      session,
      name: nameOf(session),
      title: titleOf(session),
      chapterKey: chapterKeyOf(topicById.get(String(session.topic_id))),
      percent: status.currentScore,
      review: reviewOf(status),
      status,
    });
  }
  // Cần ôn thêm: điểm hiện tại chưa đạt, hoặc bài tổng hợp trượt (Cần chú ý)
  const weakLessons = tested
    .filter((lesson) => !isPass(lesson.percent) || lesson.status.level === "attention")
    .sort(
      (a, b) =>
        a.review.rank - b.review.rank ||
        compareRequiredFinal(a.status, b.status) ||
        a.percent - b.percent
    );

  // Cần ôn lại thêm: theo bài học (1 chương) hoặc theo chương
  let weak: WeakItem[];
  let weakCount: string;
  if (byChapter) {
    // Chương có buổi phải làm bài tổng hợp trước nhất đứng đầu, khớp nút chính các trang khác
    const finalChapter = tested.find((lesson) => lesson.sessionId === firstRequiredFinal(statuses)?.sessionId)?.chapterKey;
    const groups = chapters
      .map((chapter) => {
        const lessons = tested.filter((lesson) => lesson.chapterKey === chapter.key);
        // Giữ thứ tự ưu tiên của weakLessons: việc đầu tiên trong chương là nút của thẻ
        const weakOnes = weakLessons.filter((lesson) => lesson.chapterKey === chapter.key);
        const total = planSessions.filter((session) => chapterKeyOf(topicById.get(String(session.topic_id))) === chapter.key).length;
        const average = lessons.length ? Math.round(lessons.reduce((sum, lesson) => sum + lesson.percent, 0) / lessons.length) : null;
        return { chapter, weakOnes, total, average };
      })
      .filter((group) => group.average !== null && group.weakOnes.length > 0)
      .sort(
        (a, b) =>
          Number(b.chapter.key === finalChapter) - Number(a.chapter.key === finalChapter) ||
          (a.average as number) - (b.average as number)
      );
    weakCount = tx("{0} chương", [groups.length]);
    weak = groups.slice(0, 2).map(({ chapter, weakOnes, total, average }, index) => {
      const todo = weakOnes[0];
      const weakest = [...weakOnes].sort((a, b) => a.percent - b.percent)[0];
      return {
        key: chapter.key,
        kicker: tx("Chương {0} · Ưu tiên {1}", [chapter.no, index + 1]),
        title: chapter.title,
        percent: average as number,
        unit: tx("trung bình"),
        facts: [
          { label: tx("Bài dưới {0}%", [PASS_SCORE]), value: `${weakOnes.length}/${total}` },
          { label: tx("Yếu nhất: {0}", [weakest.name]), value: `${weakest.percent}%` },
        ],
        tone: todo.review.tone,
        label: todo.review.label,
        href: todo.review.href,
        locked: todo.review.locked,
      };
    });
  } else {
    weakCount = tx("{0} bài", [weakLessons.length]);
    weak = weakLessons.slice(0, 3).map((lesson, index) => ({
      key: lesson.sessionId,
      kicker: tx("Ưu tiên {0} · Buổi {1}", [index + 1, lesson.status.order]),
      title: lesson.title,
      percent: lesson.percent,
      unit: lesson.status.levelLabel,
      facts: [{ label: lesson.review.text, value: "" }],
      tone: lesson.review.tone,
      label: lesson.review.label,
      href: lesson.review.href,
      locked: lesson.review.locked,
    }));
  }

  // Hôm nay: cùng danh sách với trang Kế hoạch (buildTodayTasks), cộng buổi hôm nay đã xong
  const scoreNote = (status: LessonStatus) =>
    status.firstScore !== null && status.currentScore !== null && status.currentScore !== status.firstScore
      ? tx("Lần đầu {0}% · Lần gần nhất {1}%", [status.firstScore, status.currentScore])
      : tx("Lần trước {0}%", [status.currentScore ?? 0]);
  const today: TodayItem[] = [];
  for (const task of buildTodayTasks(statuses, todayKey)) {
    const { status } = task;
    const session = sessionById.get(status.sessionId);
    const next = status.next;
    const href = next.href || links(status.sessionId).learn;
    const base = {
      name: nameOf(session),
      title: titleOf(session),
      done: false,
      href,
      action: next.locked ? tx("Đang khoá") : next.label,
      locked: next.locked,
    };
    if (task.kind === "learn" || task.kind === "quiz") {
      today.push({
        ...base,
        key: task.key,
        kind: "lesson",
        chip: task.overdue
          ? tx("Học bù · trễ từ {0}", [dayMonth(status.dateKey)])
          : task.kind === "quiz"
            ? tx("Buổi {0} · Làm bài kiểm tra", [status.order])
            : tx("Buổi {0} · Học mới", [status.order]),
        note: next.locked
          ? tx("Tạm khoá: làm xong bài tổng hợp 20 câu để mở")
          : task.kind === "quiz"
            ? tx("Đã học xong, còn bài kiểm tra cuối buổi")
            : tx("Đọc tóm tắt, trả lời câu hỏi rồi làm bài kiểm tra"),
        minutes: Number(session?.duration_minutes || 0),
        urgent: task.overdue,
      });
    } else if (task.kind === "final") {
      today.push({
        ...base,
        key: task.key,
        kind: "retake",
        chip: tx("Bài tổng hợp · Buổi {0}", [status.order]),
        note: tx("Kiểm tra lại chưa đạt {0}% · ôn lại rồi làm bài 20 câu để mở khoá kế hoạch", [PASS_SCORE]),
        minutes: 30,
        urgent: true,
      });
    } else if (next.kind === "pick_date") {
      today.push({
        ...base,
        key: task.key,
        kind: "pick",
        chip: tx("Chưa chọn ngày ôn"),
        note: tx("{0} · chọn ngày để Starly xếp lịch ôn", [scoreNote(status)]),
        minutes: 0,
        urgent: true,
      });
    } else {
      const dateKey = status.review?.reviewDate?.slice(0, 10) || todayKey;
      const when = dateKey === todayKey ? tx("hẹn hôm nay") : tx("quá hạn từ {0}", [dayMonth(dateKey)]);
      const isRetake = next.kind === "retake";
      today.push({
        ...base,
        key: task.key,
        kind: isRetake ? "retake" : "review",
        chip: `${isRetake ? tx("Kiểm tra lại") : tx("Ôn lại")} · ${when}`,
        note: isRetake
          ? tx("{0} · làm đạt {1}% là xong phần này", [scoreNote(status), PASS_SCORE])
          : tx("{0} · ôn xong sẽ mở bài kiểm tra lại", [scoreNote(status)]),
        minutes: Number((isRetake ? 15 : session?.duration_minutes) || 15),
        urgent: true,
      });
    }
  }
  for (const status of statuses) {
    if (status.dateKey !== todayKey || status.sessionStatus !== "completed" || !status.firstAttemptId) continue;
    const session = sessionById.get(status.sessionId);
    today.push({
      key: `done-${status.sessionId}`,
      kind: "lesson",
      name: nameOf(session),
      title: titleOf(session),
      chip: tx("Buổi {0} · Đã học", [status.order]),
      note: tx("Đã xong buổi học này"),
      minutes: Number(session?.duration_minutes || 0),
      done: true,
      urgent: false,
      href: links(status.sessionId).revisit,
      action: tx("Xem lại"),
    });
  }

  // Sắp tới: ngày gần nhất sau hôm nay có lịch ôn hoặc buổi học chưa xong
  const futureReviews = weakLessons.filter((lesson) => lesson.review.rank === 2);
  const futureLessons = planSessions.filter(
    (session) => session.status !== "completed" && session.scheduled_start && toKey(session.scheduled_start) > todayKey
  );
  const nextKey = [
    ...futureReviews.map((lesson) => lesson.review.dateKey as string),
    ...futureLessons.map((session) => toKey(session.scheduled_start as string)),
  ].sort()[0];
  const upcoming = nextKey
    ? {
        dateKey: nextKey,
        phrase: dayPhrase(nextKey, todayKey),
        reviews: futureReviews.filter((lesson) => lesson.review.dateKey === nextKey).map((lesson) => lesson.title),
        lessons: futureLessons.filter((session) => toKey(session.scheduled_start as string) === nextKey).map((session) => titleOf(session)),
      }
    : null;

  // Tuần này (Thứ 2 → Chủ nhật): buổi học và buổi ôn đã hẹn
  const weekday = new Date(`${todayKey}T00:00:00Z`).getUTCDay();
  const monday = addDays(todayKey, -((weekday + 6) % 7));
  const week: WeekDay[] = Array.from({ length: 7 }, (_, index) => {
    const key = addDays(monday, index);
    const list = planSessions.filter((session) => session.scheduled_start && toKey(session.scheduled_start) === key);
    return {
      key,
      label: index === 6 ? "CN" : `T${index + 2}`,
      learn: list.length,
      learnDone: list.filter((session) => session.status === "completed").length,
      reviews: weakLessons.filter((lesson) => lesson.review.dateKey === key).length,
    };
  });

  // Ôn gần nhất (kể cả đã quá hạn)
  const dated = weakLessons.filter((lesson) => lesson.review.dateKey).sort((a, b) => String(a.review.dateKey).localeCompare(String(b.review.dateKey)));
  const nearestKey = dated[0]?.review.dateKey || null;
  const overdueLesson = dated.find((lesson) => (lesson.review.dateKey as string) < todayKey);

  return {
    plan,
    planName: subjectName(plan),
    plans: upcomingPlans.map((item) => ({ id: item.id, name: subjectName(item), examKey: item.exam_date?.slice(0, 10) || null })),
    otherPlans: Math.max(0, upcomingPlans.length - 1),
    examKey,
    daysLeft: examKey ? Math.max(0, daysBetween(todayKey, examKey)) : null,
    totalSessions: planSessions.length || Number(plan?.total_sessions || 0),
    completedSessions,
    byChapter,
    weak,
    weakCount,
    weakTotal: byChapter ? weak.length : weakLessons.length,
    reviewCount: weakLessons.length,
    nearest: !nearestKey
      ? null
      : nearestKey < todayKey
        ? { text: tx("Quá hạn"), hot: true }
        : nearestKey === todayKey
          ? { text: tx("Hôm nay"), hot: true }
          : { text: daysBetween(todayKey, nearestKey) === 1 ? tx("Ngày mai") : dayMonth(nearestKey), hot: false },
    overdue: overdueLesson ? { name: overdueLesson.name, dateKey: overdueLesson.review.dateKey as string } : null,
    today,
    upcoming,
    week,
    materialsHref: materialsHref(),
  };
}

type View = ReturnType<typeof buildView>;

/* ================= Thẻ kế hoạch đang chạy ================= */

function PlanHero({
  view,
  percent,
  loading,
}: {
  view: View;
  percent: number;
  loading: boolean;
}) {
  const { plan } = view;

  return (
    <section className="sp-plan-hero relative rounded-[26px] border-2 border-[var(--sp-purple-deep)] p-6 shadow-[5px_5px_0_var(--sp-pink)] sm:px-8 sm:py-7">
      {!plan ? (
        <div className="relative max-w-lg">
          <p className="sp-accent text-[18px] text-[var(--sp-pink)]">{tx("Bắt đầu thôi")}</p>
          <h2 className="mt-1 text-[28px] font-extrabold leading-tight text-[var(--sp-ink)]">
            {loading ? tx("Đang tải kế hoạch...") : tx("Bạn chưa có kế hoạch ôn thi")}
          </h2>
          {!loading && (
            <>
              <p className="mt-2 text-[15px] leading-6 text-[var(--sp-text-2)]">
                {tx("Tải tài liệu lên, chọn ngày thi. AI sẽ chia bài và xếp lịch học từng ngày cho bạn.")}
              </p>
              <Link href="/study-plans#create-plan" className="sp-btn sp-btn-primary mt-5 h-11 px-5 text-[15px]">
                {tx("Tạo kế hoạch đầu tiên")}
                <IconArrowRight size={16} />
              </Link>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-[148px_minmax(0,1fr)] lg:gap-8">
          {/* Vòng tiến độ */}
          <div className="relative h-[148px] w-[148px] justify-self-center">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r="50" fill="none" stroke="var(--sp-lav)" strokeWidth="11" />
              <circle
                cx="60"
                cy="60"
                r="50"
                fill="none"
                stroke="var(--sp-yellow)"
                strokeWidth="11"
                strokeLinecap="round"
                strokeDasharray={`${(percent / 100) * 314.2} 314.2`}
                className="transition-[stroke-dasharray] duration-700"
              />
            </svg>
            <span className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-[family-name:var(--font-sp-display)] text-[36px] font-extrabold leading-none text-[var(--sp-purple-deep)]">{percent}%</span>
              <span className="mt-1 text-[13px] font-semibold text-[var(--sp-muted)]">
                {tx("{0}/{1} buổi", [view.completedSessions, view.totalSessions])}
              </span>
            </span>
          </div>

          <div className="@container min-w-0">
            <p className="sp-accent text-[17px] text-[var(--sp-pink)]">{tx("Kế hoạch đang chạy")}</p>
            <h2 className="truncate text-[28px] font-extrabold leading-tight text-[var(--sp-ink)]" title={view.planName}>{view.planName}</h2>

            {/* Bốn số liệu chia 4 cột khi khung đủ rộng (≥ 480px), hẹp thì 2 × 2; viền gạch giữa các cột */}
            <dl className="mt-3 grid grid-cols-2 overflow-hidden rounded-2xl border-2 border-[var(--sp-line)] bg-[var(--sp-surface)] @[30rem]:grid-cols-4">
              {[
                [tx("Ngày thi"), view.examKey ? dayMonth(view.examKey) : "—", false],
                [tx("Còn lại"), view.daysLeft === null ? "—" : tx("{0} ngày", [view.daysLeft]), false],
                [tx("Cần ôn"), tx("{0} bài", [view.reviewCount]), false],
                [tx("Ôn gần nhất"), view.nearest?.text || "—", Boolean(view.nearest?.hot)],
              ].map(([label, value, hot], index) => (
                <div
                  key={String(label)}
                  className={`min-w-0 px-4 py-2.5 ${index % 2 ? "border-l-2 border-dashed border-[var(--sp-line)]" : ""} ${index === 2 ? "@[30rem]:border-l-2 @[30rem]:border-dashed @[30rem]:border-[var(--sp-line)]" : ""} ${index >= 2 ? "border-t-2 border-dashed border-[var(--sp-line)] @[30rem]:border-t-0" : ""}`}
                >
                  <dt className="text-[12px] font-semibold text-[var(--sp-muted)]">{label}</dt>
                  <dd className={`truncate text-[19px] font-extrabold leading-snug ${hot ? "text-[var(--sp-red)]" : "text-[var(--sp-ink)]"}`}>{value}</dd>
                </div>
              ))}
            </dl>

            <Link href={`/study-plans/${plan.id}`} className="sp-btn sp-btn-primary mt-5 h-11 px-5 text-[15px]">
              {tx("Xem kế hoạch chi tiết")}
              <IconArrowRight size={16} />
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}

/* ================= Chọn môn: điều khiển mọi thẻ bên dưới ================= */

function SubjectTabs({
  views,
  activeId,
  todayKey,
  onChoose,
}: {
  views: View[];
  activeId?: string;
  todayKey: string;
  onChoose: (planId: string) => void;
}) {
  return (
    <div role="tablist" aria-label={tx("Chọn môn")} className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3">
      {views.map((item) => {
        if (!item.plan) return null;
        const id = item.plan.id;
        const active = id === activeId;
        const left = item.examKey ? Math.max(0, daysBetween(todayKey, item.examKey)) : null;
        const todo = item.today.filter((task) => !task.done).length;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            title={item.planName}
            onClick={() => onChoose(id)}
            className={`grid h-[72px] min-w-0 grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 rounded-[18px] border-2 px-3.5 text-left transition ${
              active
                ? "border-[var(--sp-purple-deep)] bg-[var(--sp-lav)] shadow-[4px_4px_0_var(--sp-pink)]"
                : "border-[var(--sp-line)] bg-[var(--sp-surface)] hover:-translate-y-0.5 hover:border-[var(--sp-lav-line)]"
            }`}
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-[13px] ${
                active ? "bg-[var(--sp-peri)] text-white" : "bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]"
              }`}
            >
              <IconFlag size={19} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-extrabold leading-5 text-[var(--sp-ink)]">{item.planName}</span>
              <span className="mt-0.5 block truncate text-[12.5px] font-semibold leading-4 text-[var(--sp-muted)]">
                {item.examKey ? tx("Thi {0} · còn {1} ngày", [dayMonth(item.examKey), left ?? 0]) : tx("Chưa có ngày thi")}
              </span>
            </span>
            <span
              title={tx("{0} việc hôm nay", [todo])}
              className={`flex h-6 min-w-7 items-center justify-center rounded-full px-2 text-[12px] font-extrabold ${
                todo ? "bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]" : "bg-[var(--sp-surface-2)] text-[var(--sp-soft)]"
              }`}
            >
              {todo || "✓"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ================= Hôm nay học gì ================= */

const KIND_STYLE: Record<TodayItem["kind"], { row: string; chip: string; note: string; icon: ComponentType<{ size?: number }> }> = {
  retake: { row: "border-[var(--sp-red-line)] bg-[var(--sp-red-bg)]", chip: "text-[var(--sp-red-dark)]", note: "text-[var(--sp-red-dark)]", icon: IconRepeat },
  review: { row: "border-[var(--sp-red-line)] bg-[var(--sp-red-bg)]", chip: "text-[var(--sp-red-dark)]", note: "text-[var(--sp-red-dark)]", icon: IconRepeat },
  pick: { row: "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)]", chip: "text-[var(--sp-pink-dark)]", note: "text-[var(--sp-pink-dark)]", icon: IconCalendar },
  lesson: { row: "border-[var(--sp-line)] bg-white", chip: "text-[var(--sp-peri-dark)]", note: "text-[var(--sp-muted)]", icon: IconBook },
};

function TodayCard({
  view,
  todayKey,
  loading,
  allDone,
  minutesText,
  openCount,
}: {
  view: View;
  todayKey: string;
  loading: boolean;
  allDone: boolean;
  minutesText: string;
  openCount: number;
}) {
  const firstOpen = view.today.findIndex((item) => !item.done && !item.locked);
  const learnTotal = view.week.reduce((sum, day) => sum + day.learn, 0);
  const learnDone = view.week.reduce((sum, day) => sum + day.learnDone, 0);
  const reviewTotal = view.week.reduce((sum, day) => sum + day.reviews, 0);
  const upcoming = view.upcoming;

  return (
    <section className="relative rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-white p-5 shadow-[6px_6px_0_var(--sp-lav-line)] sm:p-7">

      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="sp-accent text-[17px] text-[var(--sp-pink)]">
            {allDone ? tx("Xong hết việc hôm nay") : openCount > 0 ? tx("{0} việc · {1}", [openCount, minutesText]) : tx("Lịch hôm nay")}
          </p>
          <h2 className="text-[22px] text-[var(--sp-ink)]">{tx("Hôm nay học gì?")}</h2>
        </div>
        {view.plan && (
          <Link href={`/study-plans/${view.plan.id}`} className="flex items-center gap-1 text-sm font-bold text-[var(--sp-peri-dark)] hover:underline">

            {tx("Cả lịch")}
            <IconArrowRight size={15} />
          </Link>
        )}
      </div>

      {loading ? (
        <LoadingMascot bare className="mt-5" text={tx("Đang xếp lịch hôm nay…")} sub={tx("Starly đang xem hôm nay bạn cần học gì.")} />
      ) : view.today.length === 0 ? (
        <div className="mt-5 flex flex-col items-center rounded-2xl border-2 border-dashed border-[var(--sp-line)] px-5 py-8 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]">
            <IconCheck size={22} />
          </span>
          <p className="mt-3 font-bold text-[var(--sp-ink)]">{tx("Hôm nay là ngày nghỉ")}</p>
          <p className="mt-1 text-sm text-[var(--sp-muted)]">{tx("Không có buổi học hay buổi ôn nào hẹn hôm nay.")}</p>
          <Link href={view.materialsHref} className="sp-btn sp-btn-secondary mt-4 px-4 py-2 text-sm">
            <IconBook size={15} />

            {tx("Mở tài liệu học tập")}
          </Link>
        </div>
      ) : (
        <ul className="mt-5 space-y-3">
          {view.today.map((item, index) => {
            const style = item.done
              ? { row: "border-emerald-200 bg-emerald-50", chip: "text-emerald-700", note: "text-emerald-700", icon: IconCheck }
              : KIND_STYLE[item.kind];
            const Icon = style.icon;
            const primary = index === firstOpen;
            return (
              <li
                key={item.key}
                className={`grid grid-cols-[52px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 rounded-[20px] border-2 px-4 py-4 sm:grid-cols-[64px_minmax(0,1fr)_168px] sm:px-5 ${style.row}`}
              >
                <div className="border-r-2 border-dashed border-black/10 pr-3 text-center">
                  <p className="text-[24px] font-black leading-none text-[var(--sp-purple)]">{item.minutes || "–"}</p>
                  <p className="mt-0.5 text-[12px] text-[var(--sp-muted)]">{tx("phút")}</p>
                </div>
                <div className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className={`sp-chip flex w-fit items-center gap-1 bg-white ${style.chip}`}>
                      <Icon size={13} />
                      {item.chip}
                    </span>
                  </span>
                  <p className="mt-1 line-clamp-2 text-[15px] font-bold leading-snug text-[var(--sp-ink)] sm:text-[16px]">{item.title}</p>
                  <p className={`mt-0.5 text-[13px] font-semibold ${style.note}`}>{item.note}</p>
                </div>
                {item.locked ? (
                  <span
                    aria-disabled
                    className="sp-btn col-span-2 h-[42px] w-full cursor-not-allowed border-2 border-dashed border-[var(--sp-lav-line)] bg-[var(--sp-surface-2)] text-sm text-[var(--sp-soft)] sm:col-span-1"
                  >
                    <IconLock size={14} />
                    {item.action}
                  </span>
                ) : (
                  <Link
                    href={item.href}
                    className={`sp-btn col-span-2 h-[42px] w-full text-sm sm:col-span-1 ${
                      item.done ? "sp-btn-secondary" : primary ? "sp-btn-primary !bg-[var(--sp-pink)]" : "sp-btn-secondary !text-[var(--sp-peri-dark)]"
                    }`}
                  >
                    {primary && !item.done && <IconPlay size={14} />}
                    {item.action}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Sắp tới: cùng lưới cột với hàng việc (ngày | nội dung | nút 168px), mỗi bài một dòng */}
      {!loading && upcoming && (() => {
        const items = [
          ...upcoming.reviews.map((title) => ({ verb: tx("Ôn"), title })),
          ...upcoming.lessons.map((title) => ({ verb: tx("Học"), title })),
        ];
        return (
          <div className="mt-3 grid grid-cols-[52px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 rounded-[20px] border-2 border-dashed border-[var(--sp-lav-line)] bg-[var(--sp-lav)] px-4 py-4 sm:grid-cols-[64px_minmax(0,1fr)_168px] sm:px-5">
            <div className="border-r-2 border-dashed border-black/10 pr-3 text-center">
              <p className="text-[13px] font-extrabold leading-none text-[var(--sp-pink-dark)]">
                {daysBetween(todayKey, upcoming.dateKey) === 1 ? tx("Mai") : WEEKDAY[new Date(`${upcoming.dateKey}T00:00:00Z`).getUTCDay()]}
              </p>
              <p className="mt-1 text-[12px] font-semibold text-[var(--sp-muted)]">{dayMonth(upcoming.dateKey)}</p>
            </div>
            <div className="min-w-0">
              <span className="sp-chip w-fit bg-white text-[var(--sp-peri-dark)]">{tx("Sắp tới")}</span>
              <ul className="mt-1 space-y-0.5">
                {items.slice(0, 2).map((item) => (
                  <li key={`${item.verb}${item.title}`} className="truncate text-[14px] text-[var(--sp-text-2)]" title={item.title}>
                    {item.verb} · <b className="text-[var(--sp-ink)]">{item.title}</b>
                  </li>
                ))}
              </ul>
              {items.length > 2 && (
                <p className="text-[12.5px] font-semibold text-[var(--sp-muted)]">{tx("và {0} bài khác", [items.length - 2])}</p>
              )}
            </div>
            {view.plan && (
              <Link href={`/study-plans/${view.plan.id}`} className="sp-btn sp-btn-secondary col-span-2 h-[42px] w-full text-sm sm:col-span-1">
                {tx("Xem lịch")}
                <IconArrowRight size={14} />
              </Link>
            )}
          </div>
        );
      })()}

      {/* Tuần này */}
      {view.plan && (
        <div className="mt-6 border-t-2 border-dashed border-[var(--sp-line)] pt-5">
          <div className="flex items-center justify-between gap-3">
            <p className="font-bold text-[var(--sp-ink)]">{tx("Tuần này")}</p>
            <p className="text-[13px] text-[var(--sp-muted)]">
              {tx("{0}/{1} buổi học xong · {2} buổi ôn", [learnDone, learnTotal, reviewTotal])}</p>
          </div>
          <div className="mt-3 grid grid-cols-7 gap-1.5 sm:gap-2.5">
            {view.week.map((day) => {
              const isToday = day.key === todayKey;
              const isPast = day.key < todayKey;
              const learnAllDone = day.learn > 0 && day.learnDone === day.learn;
              const empty = day.learn === 0 && day.reviews === 0;
              const tone = empty
                ? "bg-[repeating-linear-gradient(135deg,var(--sp-surface-2)_0_6px,#f1edf4_6px_12px)] text-[var(--sp-soft)]"
                : isToday
                  ? "border-2 border-[var(--sp-red)] bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)] shadow-[3px_3px_0_var(--sp-red-line)]"
                  : day.reviews > 0
                    ? "border-2 border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)] shadow-[2px_2px_0_var(--sp-pink-line)]"
                    : learnAllDone
                      ? "border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-white shadow-[2px_2px_0_var(--sp-purple-deep)]"
                      : isPast
                        ? "border-2 border-[var(--sp-amber-dark)]/30 bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]"
                        : "bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]";
              return (
                <div key={day.key} className="text-center">
                  <p className={`text-[13px] font-extrabold ${isToday ? "text-[var(--sp-red-dark)]" : "text-[var(--sp-muted)]"}`}>
                    {day.label}
                    {isToday && <span className="hidden sm:inline"> · nay</span>}
                  </p>
                  <div
                    className={`mt-1.5 flex h-[60px] flex-col items-center justify-center gap-0.5 rounded-[14px] text-[12px] font-extrabold leading-tight sm:h-[66px] sm:text-[12.5px] ${tone}`}
                    title={`${day.learn ? tx("{0}/{1} buổi học xong", [day.learnDone, day.learn]) : tx("Không có buổi học")}${day.reviews ? tx(" · {0} buổi ôn", [day.reviews]) : ""}`}
                  >
                    {empty ? (
                      tx("Nghỉ")
                    ) : (
                      <>
                        {day.learn > 0 &&
                          (learnAllDone ? (
                            <span className="flex items-center gap-1">
                              <IconCheck size={13} />

                              {tx("Học")}
                            </span>
                          ) : (
                            <span>
                              {tx("{0}/{1} học", [day.learnDone, day.learn])}</span>
                          ))}
                        {day.reviews > 0 && (
                          <span className="flex items-center gap-1">
                            <IconRepeat size={12} />

                            {tx("Ôn")} {day.reviews}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-[var(--sp-muted)]">
            <span className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-[3px] bg-[var(--sp-peri)]" />

              {tx("Buổi học")}
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-[3px] bg-[var(--sp-pink-line)]" />

              {tx("Buổi ôn đã hẹn")}
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-[3px] bg-[var(--sp-red)]" />

              {tx("Hôm nay")}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

/* ================= Lưu ý điểm yếu ================= */

const TONE_TEXT: Record<Review["tone"], string> = {
  red: "text-[var(--sp-red-dark)]",
  pink: "text-[var(--sp-pink-dark)]",
  amber: "text-[var(--sp-amber-dark)]",
  muted: "text-[var(--sp-muted)]",
};


function WeakCard({ view, loading }: { view: View; loading: boolean }) {
  return (
    <section className="rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-white p-5 shadow-[5px_5px_0_var(--sp-pink)] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="sp-accent text-[17px] text-[var(--sp-pink)]">{tx("Lưu ý điểm yếu")}</p>
          <h2 className="text-[22px] text-[var(--sp-ink)]">{tx("Cần ôn lại thêm")}</h2>
        </div>
        {loading ? (
          <IconAlert size={20} className="mt-1 text-[var(--sp-ink)]" />
        ) : (
          <span className="mt-1 text-[13px] font-bold text-[var(--sp-muted)]">{view.weakCount}</span>
        )}
      </div>

      {loading ? (
        <div className="mt-4 h-[84px] animate-pulse rounded-2xl bg-[var(--sp-surface-2)]" />
      ) : view.weak.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-emerald-50 px-4 py-4 text-sm font-semibold text-emerald-800">
          {tx("Chưa có phần nào dưới {0}%. Giữ phong độ nhé!", [PASS_SCORE])}</p>
      ) : (
        <>
          <ul className="mt-4 space-y-3">
            {view.weak.map((item, index) => (
              <li
                key={item.key}
                className={`grid grid-cols-[64px_minmax(0,1fr)] gap-x-3.5 rounded-[18px] border-2 px-4 py-3.5 ${
                  index === 0 ? "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)]" : "border-[var(--sp-lav-line)] bg-white"
                }`}
              >
                {/* Cột trái cố định: số % + chú thích, kẻ đứt ngăn với nội dung */}
                <div className="row-span-4 self-start border-r-2 border-dashed border-black/10 pr-3 pt-4 text-center">
                  <span className={`block font-[family-name:var(--font-sp-display)] text-[26px] font-extrabold leading-none ${item.percent < WEAK_BELOW ? "text-[var(--sp-red)]" : "text-[#c98a00]"}`}>{item.percent}%</span>
                  {item.unit && <span className="mt-1 block text-[11px] font-semibold leading-tight text-[var(--sp-muted)]">{item.unit}</span>}
                </div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--sp-peri-dark)]">{item.kicker}</p>
                <p className="mt-0.5 line-clamp-2 text-[15px] font-extrabold leading-[1.35] text-[var(--sp-ink)]" title={item.title}>{item.title}</p>
                <ul className={`mb-3 mt-2 grid gap-1 text-[12.5px] ${TONE_TEXT[item.tone]}`}>
                  {item.facts.map((fact, factIndex) => (
                    <li key={factIndex} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2" title={fact.label}>
                      <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                        {factIndex === 0 ? (
                          item.tone === "red" ? <IconClock size={13} className="shrink-0" /> : <IconCalendar size={13} className="shrink-0" />
                        ) : (
                          <IconAlert size={13} className="shrink-0" />
                        )}
                        <span className="truncate">{fact.label}</span>
                      </span>
                      {fact.value && <b className="font-extrabold text-[var(--sp-red)]">{fact.value}</b>}
                    </li>
                  ))}
                </ul>
                {item.locked ? (
                  <span className="sp-btn h-10 w-full cursor-not-allowed justify-center whitespace-nowrap border-2 border-dashed border-[var(--sp-lav-line)] bg-[var(--sp-surface-2)] px-4 text-[13.5px] text-[var(--sp-soft)]">
                    <IconLock size={13} />
                    {item.label}
                  </span>
                ) : (
                  <Link
                    href={item.href}
                    className={`sp-btn h-10 w-full justify-center whitespace-nowrap px-4 text-[13.5px] ${
                      index === 0 ? "sp-btn-primary !bg-[var(--sp-pink)]" : "sp-btn-secondary !text-[var(--sp-peri-dark)]"
                    }`}
                  >
                    {item.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <Link href="/weak-areas" className="mt-3.5 block text-center text-[13.5px] font-extrabold text-[var(--sp-peri-dark)] hover:underline">
            {view.byChapter
              ? tx("Xem chi tiết từng chương ở Đánh giá năng lực →")
              : view.weakTotal > view.weak.length
                ? tx("Xem cả {0} bài ở Đánh giá năng lực →", [view.weakTotal])
                : tx("Xem ở Đánh giá năng lực →")}
          </Link>
        </>
      )}
    </section>
  );
}

/* ================= Truy cập nhanh ================= */

function QuickLinks() {
  return (
    <section>
      <p className="sp-accent text-[17px] text-[var(--sp-pink)]">{tx("Đi nhanh tới")}</p>
      <h2 className="text-[22px] text-[var(--sp-ink)]">{tx("Truy cập nhanh")}</h2>
      <div className="mt-3 grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {QUICK_LINKS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              style={{ "--q": item.shadow } as React.CSSProperties}
              className="group flex flex-col rounded-[20px] border-2 border-[var(--sp-purple-deep)] bg-white p-4 shadow-[4px_4px_0_var(--q)] transition duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[6px_6px_0_var(--q)]"
            >
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] ${item.tone}`}>
                <Icon size={20} />
              </span>
              <span className="mt-3 text-[15px] font-bold leading-snug text-[var(--sp-ink)]">{item.title}</span>
              <span className="mt-1 flex-1 text-[13px] leading-5 text-[var(--sp-muted)]">{item.text}</span>
              <span className="mt-3 flex items-center gap-1 text-[13px] font-bold text-[var(--sp-peri-dark)]">

                {tx("Mở")}
                <IconArrowRight size={14} className="transition group-hover:translate-x-1" />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

