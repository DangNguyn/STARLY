"use client";

import { checkFit, sessionCap } from "@/lib/plan-limits";
import { scheduleAdvice } from "@/lib/schedule-advice";
import { currentLocale, tx } from "@/lib/i18n";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { getMainTopicTitle } from "@/lib/content-titles";
import StudyDayPicker from "@/components/study-day-picker";
import PlanOverviewCards from "@/components/plan-overview-cards";
import MaterialDropzone, { fileKey } from "@/components/material-dropzone";
import { TRIAL_LIMITS, WALLET_EVENT, fetchWallet, type Wallet } from "@/lib/billing";
import {
  CreatePlanHero,
  FocusChapterChips,
  PlanModeCards,
  ContentLanguagePicker,
  type ContentLanguage,
  PlanPreviewDialog,
  type CapacityCheck,
  CapacityWarning,
  FitBlock,
  ScheduleAdvicePopup,
  type OutlineChapter,
  type OutlineState,
  type PlanMode,
} from "@/components/plan-create-panels";
import { IconCheck, IconChevronDown, Sparkle } from "@/components/icons";
import { LoadingPlay } from "@/components/loading-play";

/* "2026-11-23" → "T2 23/11" */
function shortStudyDay(key: string) {
  const weekday = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"][new Date(`${key}T00:00:00Z`).getUTCDay()];
  return `${weekday} ${key.slice(8, 10)}/${key.slice(5, 7)}`;
}

/* Tiêu đề một bước trong biểu mẫu: số thứ tự (✓ khi xong) + tên + phần phụ bên phải */
function StepHead({
  number,
  title,
  done,
  children,
}: {
  number: number;
  title: string;
  done: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-3 grid grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-2.5">
      <span
        className={`flex h-[30px] w-[30px] items-center justify-center rounded-[10px] border-2 border-[var(--sp-purple-deep)] text-[13.5px] font-extrabold transition ${
          done ? "bg-emerald-500 text-white" : "bg-[var(--sp-lav)] text-[var(--sp-purple)]"
        }`}
      >
        {done ? <IconCheck size={15} /> : number}
      </span>
      <p className="text-[16.5px] font-bold text-[var(--sp-ink)]">{title}</p>
      {children}
    </div>
  );
}

/* Màn chờ khi tạo kế hoạch: 4 bước, suy ra từ dòng trạng thái đang chạy */
const PLAN_STAGES = [tx("Tải tài liệu lên"), tx("AI đọc & chia chương"), tx("Xếp lịch học"), tx("Tạo bài kiểm tra")];
function planStage(step: string) {
  const text = step.toLowerCase();
  if (/môn học|chuẩn bị|tải tài liệu/.test(text)) return 0;
  if (/đọc và chia|phân tích/.test(text)) return 1;
  if (/lịch học|lưu các buổi/.test(text)) return 2;
  return 3;
}

type ExamPlan = {
  id: string;
  title: string;
  exam_date: string;
  daily_available_minutes: number;
  study_days_per_week?: number;
};

type Topic = {
  id: string;
  name: string;
  description: string | null;
  difficulty_level: number;
  understanding_level: number;
  estimated_minutes: number;
  priority: number;
  status: string;
  hierarchy?: string | null;
  exam_plan_id?: string;
};

type StudySession = {
  id: string;
  topic_id: string;
  scheduled_start: string;
  duration_minutes: number;
  status: string;
  source: string;
  notes: string | null;
};

type ApiResponse<T> = {
  data?: T | T[];
  detail?: unknown;
  message?: string;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
const ALLOWED_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".ppt",
  ".pptx",
];

const WEEKDAY_NAMES = [
  tx("Thứ 2"),
  tx("Thứ 3"),
  tx("Thứ 4"),
  tx("Thứ 5"),
  tx("Thứ 6"),
  tx("Thứ 7"),
  tx("Chủ nhật"),
];

type StudyWeek = {
  weekNumber: number;
  dates: string[];
};

type ScheduleDay = {
  dateKey: string;
  label: string;
  sessions: StudySession[];
};

type ScheduleWeek = {
  weekNumber: number;
  days: ScheduleDay[];
};

type FeedbackType = "info" | "success" | "error";

function getErrorMessage(detail: unknown, fallback: string): string {
  if (typeof detail === "string") {
    return detail;
  }

  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }

        if (
          typeof item === "object" &&
          item !== null &&
          "msg" in item
        ) {
          return String(item.msg);
        }

        return JSON.stringify(item);
      })
      .join("; ");
  }

  if (detail && typeof detail === "object") {
    return JSON.stringify(detail);
  }

  return fallback;
}

async function readApiResponse<T>(
  response: Response,
  fallback: string
): Promise<ApiResponse<T>> {
  let result: ApiResponse<T>;

  try {
    result = await response.json();
  } catch {
    throw new Error(
      response.ok
        ? tx("Backend trả về dữ liệu không hợp lệ.")
        : fallback
    );
  }

  if (!response.ok) {
    throw new Error(
      getErrorMessage(result.detail, fallback)
    );
  }

  return result;
}

function getDataList<T>(result: ApiResponse<T>): T[] {
  if (Array.isArray(result.data)) {
    return result.data;
  }

  if (result.data && typeof result.data === "object") {
    return [result.data as T];
  }

  return [];
}

function getDataRecord<T>(
  result: ApiResponse<T>,
  fallback: string
): T {
  const records = getDataList(result);

  if (records.length > 0) {
    return records[0];
  }

  throw new Error(fallback);
}

export default function StudyPlansPage() {
  const router = useRouter();

  const [today, setToday] = useState("");

  const [examPlans, setExamPlans] = useState<ExamPlan[]>([]);
  const [isLoadingPlans, setIsLoadingPlans] = useState(true);
  const [planError, setPlanError] = useState("");

  const [planTopics, setPlanTopics] = useState<Topic[]>([]);
  const [allTopics, setAllTopics] = useState<Topic[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(
    null
  );
  const [isLoadingTopics, setIsLoadingTopics] = useState(false);
  const [topicError, setTopicError] = useState("");

  const [studySessions, setStudySessions] = useState<StudySession[]>(
    []
  );
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);
  const [sessionError, setSessionError] = useState("");

  const [subjectName, setSubjectName] = useState("");
  const [examDate, setExamDate] = useState("");
  const [dailyHours, setDailyHours] = useState("2");
  const [studyDays, setStudyDays] = useState("6");
  const [selectedStudyDates, setSelectedStudyDates] = useState<string[]>(
    []
  );
  const [isScheduleDialogOpen, setIsScheduleDialogOpen] = useState(false);
  const [isScheduleTableExpanded, setIsScheduleTableExpanded] =
    useState(true);
  const [isScheduleConfirmed, setIsScheduleConfirmed] = useState(false);
  // Tài liệu của môn: thứ tự trong danh sách = thứ tự học
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  // Bản dùng thử (07/12/2026): môn mới chỉ 1 file, tối đa 20 MB và 30 trang, tối đa 5 buổi (khớp backend billing.TRIAL_LIMITS)
  const [wallet, setWallet] = useState<Wallet | null>(null);
  useEffect(() => {
    let active = true;
    fetchWallet()
      .then((current) => {
        if (active && current) setWallet(current);
      })
      .catch(() => undefined);
    const onWallet = (event: Event) => {
      const next = (event as CustomEvent<Wallet>).detail;
      if (next) setWallet(next);
    };
    window.addEventListener(WALLET_EVENT, onWallet);
    return () => {
      active = false;
      window.removeEventListener(WALLET_EVENT, onWallet);
    };
  }, []);
  const onTrial = Boolean(wallet?.trial);
  const trialLimits = wallet?.trial_limits || TRIAL_LIMITS;
  const fileLimits = onTrial
    ? { files: trialLimits.files, mb: trialLimits.file_mb, pages: trialLimits.pages, filePages: trialLimits.pages, sessions: trialLimits.sessions }
    : { files: 5, mb: 50, pages: 300, filePages: 100, sessions: Infinity };
  const [fileInputKey, setFileInputKey] = useState(0);

  // Cách chia kế hoạch + AI nhận diện chương (chỉ chạy khi bấm "Xem kế hoạch dự kiến")
  const [planMode, setPlanMode] = useState<PlanMode>("chapter");
  const { user } = useAuth();
  // Mặc định theo Cài đặt → Giao diện & ngôn ngữ, vẫn đổi được cho từng kế hoạch
  const [contentLanguage, setContentLanguage] = useState<ContentLanguage>(
    user?.user_metadata?.sp_content_language === "en" ? "en" : "vi",
  );
  // Kết quả AI nhận diện chương của từng file (khoá = fileKey) + chương trọng tâm theo id "file#chương"
  const [fileOutlines, setFileOutlines] = useState<
    Record<string, { state: OutlineState; pages: number | null; chars?: number; hash?: string; checking?: boolean }>
  >({});
  const [focusIds, setFocusIds] = useState<Set<string>>(new Set());

  const [message, setMessage] = useState("");
  const [feedbackType, setFeedbackType] =
    useState<FeedbackType>("info");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionStep, setSubmissionStep] = useState("");
  // Đang chơi game ở màn chờ thì tạo xong không tự chuyển trang, chờ người dùng bấm "Xem kế hoạch"
  const playingWhileWaiting = useRef(false);
  const [createdHref, setCreatedHref] = useState<string | null>(null);
  // Kế hoạch dự kiến: chỉ bật lên khi đã điền đủ, xem xong mới tạo
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const closePreview = useCallback(() => setIsPreviewOpen(false), []);

  function setFeedback(
    nextMessage: string,
    type: FeedbackType = "info"
  ) {
    setMessage(nextMessage);
    setFeedbackType(type);
  }

  function getVietnamToday(): string {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(new Date());
  }

  function formatLocalDateKey(value: Date): string {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  }

  // Lấy ngày hiện tại theo múi giờ Việt Nam, đồng nhất với Backend.
  useEffect(() => {
    setToday(getVietnamToday());
  }, []);

  // Tải danh sách kế hoạch ôn thi.
  const loadExamPlans = useCallback(async () => {
    setIsLoadingPlans(true);
    setPlanError("");

    try {
      const response = await fetch(`${API_URL}/api/exam-plans`);
      const result = await readApiResponse<ExamPlan>(
        response,
        tx("Không thể tải danh sách kế hoạch.")
      );

      const plans = getDataList(result);

      setExamPlans(plans);

      return plans;
    } catch (error) {
      setPlanError(
        error instanceof Error
          ? error.message
          : tx("Đã xảy ra lỗi khi tải kế hoạch.")
      );

      return [];
    } finally {
      setIsLoadingPlans(false);
    }
  }, []);

  // Tải chủ đề thuộc tất cả kế hoạch.
  const loadAllTopics = useCallback(async () => {
    if (examPlans.length === 0) {
      setAllTopics([]);
      return;
    }

    try {
      const topicResponses = await Promise.all(
        examPlans.map(async (plan) => {
          const response = await fetch(
            `${API_URL}/api/topics?exam_plan_id=${encodeURIComponent(
              plan.id
            )}`
          );

          const result = await readApiResponse<Topic>(
            response,
            tx("Không thể tải chủ đề của kế hoạch {0}.", [plan.title])
          );

          // Gắn mã kế hoạch để biết chủ đề thuộc môn nào
          return getDataList(result).map((topic) => ({
            ...topic,
            exam_plan_id: plan.id,
          }));
        })
      );

      setAllTopics(topicResponses.flat());
    } catch (error) {
      console.error(tx("Lỗi tải danh sách chủ đề:"), error);
    }
  }, [examPlans]);

  // Tải lịch học.
  const loadStudySessions = useCallback(async () => {
    setIsLoadingSessions(true);
    setSessionError("");

    try {
      const response = await fetch(
        `${API_URL}/api/study-sessions`
      );

      const result = await readApiResponse<StudySession>(
        response,
        tx("Không thể tải lịch học.")
      );

      setStudySessions(getDataList(result));
    } catch (error) {
      setSessionError(
        error instanceof Error
          ? error.message
          : tx("Đã xảy ra lỗi khi tải lịch học.")
      );
    } finally {
      setIsLoadingSessions(false);
    }
  }, []);

  // Tải dữ liệu ban đầu khi mở trang.
  useEffect(() => {
    loadExamPlans();
    loadStudySessions();
  }, [loadExamPlans, loadStudySessions]);

  // Tự động tải chủ đề khi danh sách kế hoạch thay đổi.
  useEffect(() => {
    loadAllTopics();
  }, [loadAllTopics]);

  // Xem chủ đề của một kế hoạch.
  const handleSelectPlan = async (planId: string) => {
    setSelectedPlanId(planId);
    setPlanTopics([]);
    setTopicError("");
    setIsLoadingTopics(true);

    try {
      const response = await fetch(
        `${API_URL}/api/topics?exam_plan_id=${encodeURIComponent(
          planId
        )}`
      );

      const result = await readApiResponse<Topic>(
        response,
        tx("Không thể tải danh sách chủ đề.")
      );

      setPlanTopics(getDataList(result));
    } catch (error) {
      setTopicError(
        error instanceof Error
          ? error.message
          : tx("Đã xảy ra lỗi khi tải chủ đề.")
      );
    } finally {
      setIsLoadingTopics(false);
    }
  };

  // Lúc chọn file: máy chủ chỉ đếm trang + mã nội dung, KHÔNG gọi AI (chèn nhầm file rồi bỏ thì không mất tiền)
  const inspectFile = useCallback(async (file: File) => {
    const key = fileKey(file);
    setFileOutlines((current) => ({ ...current, [key]: { state: { status: "idle" }, pages: null, checking: true } }));
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("detect_chapters", "false");
      const response = await fetch(`${API_URL}/api/study-materials/preview-outline`, { method: "POST", body: formData });
      const result = await readApiResponse<OutlineChapter>(response, tx("Không đọc được tài liệu."));
      const extra = result as { text_pages?: number; total_chars?: number; content_hash?: string };
      const pages = Number(extra.text_pages);
      setFileOutlines((current) => ({
        ...current,
        [key]: { state: { status: "idle" }, pages: Number.isFinite(pages) ? pages : null, chars: Number(extra.total_chars) || 0, hash: extra.content_hash },
      }));
    } catch (error) {
      // Bản scan, file hỏng, vượt 100 trang: báo đỏ ngay (pages = null)
      setFileOutlines((current) => ({
        ...current,
        [key]: { state: { status: "error", message: error instanceof Error ? error.message : tx("Không đọc được tài liệu.") }, pages: null },
      }));
    }
  }, []);

  // AI nhận diện chương của một file (kết quả được backend lưu lại, lúc tạo kế hoạch không tốn thêm)
  const loadOutline = useCallback(async (file: File) => {
    const key = fileKey(file);
    setFileOutlines((current) => ({ ...current, [key]: { ...current[key], state: { status: "loading" }, pages: current[key]?.pages ?? null } }));

    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(`${API_URL}/api/study-materials/preview-outline`, {
        method: "POST",
        body: formData,
      });
      const result = await readApiResponse<OutlineChapter>(
        response,
        tx("Chưa nhận diện được chương của tài liệu.")
      );
      const chapters = getDataList(result);
      const extra = result as { text_pages?: number; content_hash?: string; outline_error?: string };
      const pages = Number(extra.text_pages);
      setFileOutlines((current) => ({
        ...current,
        [key]: {
          // AI chưa nhận diện được chương: vẫn có số trang + mã nội dung để cộng tổng trang và báo file trùng
          state: extra.outline_error ? { status: "error", message: extra.outline_error } : { status: "done", chapters },
          pages: Number.isFinite(pages) ? pages : null,
          chars: current[key]?.chars,
          hash: extra.content_hash,
        },
      }));
      setFocusIds((current) => {
        const next = new Set(current);
        chapters.forEach((chapter, index) => {
          if (chapter.suggested_focus) next.add(`${key}#${index}`);
        });
        return next;
      });
    } catch (error) {
      setFileOutlines((current) => ({
        ...current,
        [key]: {
          state: {
            status: "error",
            message: error instanceof Error ? error.message : tx("Chưa nhận diện được chương của tài liệu."),
          },
          pages: current[key]?.pages ?? null,
          chars: current[key]?.chars,
          hash: current[key]?.hash,
        },
      }));
    }
  }, []);

  /* File trùng nội dung với một file đứng trước (dù khác tên): báo ngay, không tính trang/chương, chặn tạo */
  const duplicateOf = useMemo(() => {
    const firstByHash = new Map<string, string>();
    const result: Record<string, string> = {};
    for (const file of selectedFiles) {
      const hash = fileOutlines[fileKey(file)]?.hash;
      if (!hash) continue;
      const first = firstByHash.get(hash);
      if (first) result[fileKey(file)] = first;
      else firstByHash.set(hash, file.name);
    }
    return result;
  }, [selectedFiles, fileOutlines]);
  const usableFiles = useMemo(
    () => selectedFiles.filter((file) => !duplicateOf[fileKey(file)]),
    [selectedFiles, duplicateOf]
  );

  /* Chương của cả môn: nối chương các file theo thứ tự file */
  const outline = useMemo<OutlineState>(() => {
    const states = usableFiles.map((file) => fileOutlines[fileKey(file)]?.state ?? { status: "idle" as const });
    if (states.length === 0) return { status: "idle" };
    const failedAt = states.findIndex((state) => state.status === "error");
    if (failedAt >= 0) {
      const failed = states[failedAt] as { status: "error"; message: string };
      return { status: "error", message: usableFiles.length > 1 ? `${usableFiles[failedAt].name}: ${failed.message}` : failed.message };
    }
    if (states.some((state) => state.status === "loading")) return { status: "loading" };
    if (states.some((state) => state.status !== "done")) return { status: "idle" };
    return {
      status: "done",
      chapters: states.flatMap((state, fileIndex) =>
        (state as { status: "done"; chapters: OutlineChapter[] }).chapters.map((chapter) => ({
          ...chapter,
          file_index: fileIndex,
          file_name: usableFiles[fileIndex].name,
        }))
      ),
    };
  }, [usableFiles, fileOutlines]);
  const chapterIds = useMemo(
    () =>
      usableFiles.flatMap((file) => {
        const state = fileOutlines[fileKey(file)]?.state;
        return state?.status === "done" ? state.chapters.map((_, index) => `${fileKey(file)}#${index}`) : [];
      }),
    [usableFiles, fileOutlines]
  );
  const focusChapters = useMemo(
    () => new Set(chapterIds.flatMap((id, index) => (focusIds.has(id) ? [index] : []))),
    [chapterIds, focusIds]
  );
  // Tổng trang có chữ của các file đã đọc được (kể cả file AI chưa nhận diện được chương; bỏ file trùng)
  const totalPages = useMemo(() => {
    const known = usableFiles.map((file) => fileOutlines[fileKey(file)]?.pages).filter((pages): pages is number => typeof pages === "number");
    return known.length ? known.reduce((sum, pages) => sum + pages, 0) : null;
  }, [usableFiles, fileOutlines]);

  // Tài liệu có vừa lịch không (chỉ đếm chữ, chưa tốn tiền AI): trần 60'/buổi, 4 buổi/ngày, 50 buổi/môn
  const totalChars = useMemo(
    () => usableFiles.reduce((sum, file) => sum + (fileOutlines[fileKey(file)]?.chars || 0), 0),
    [usableFiles, fileOutlines]
  );

  const changeFiles = (files: File[]) => {
    setSelectedFiles(files);
    if (files.length === 0) setFileInputKey((current) => current + 1);
    files.forEach((file) => {
      if (!fileOutlines[fileKey(file)]) void inspectFile(file);
    });
  };

  // Bấm "Xem kế hoạch dự kiến": lúc này AI mới nhận diện chương (file đã nhận diện thì không gọi lại)
  const openPreview = () => {
    if (fit) return;
    usableFiles.forEach((file) => {
      const entry = fileOutlines[fileKey(file)];
      if (!entry || entry.checking || entry.pages === null) return; // chưa đọc xong / không đọc được chữ
      if (entry.state.status === "idle" || entry.state.status === "error") void loadOutline(file);
    });
    setIsPreviewOpen(true);
  };

  function toggleFocusChapter(index: number) {
    const id = chapterIds[index];
    if (!id) return;
    setFocusIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function validateFile(file: File): string | null {
    const extension = file.name
      .toLowerCase()
      .slice(file.name.lastIndexOf("."));

    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      return tx("Định dạng tài liệu không được hỗ trợ. Vui lòng chọn PDF, DOC, DOCX, PPT hoặc PPTX.");
    }

    if (file.size > fileLimits.mb * 1024 * 1024) {
      return onTrial
        ? tx("Bản dùng thử chỉ nhận file tối đa {0} MB.", [fileLimits.mb])
        : tx("Tài liệu vượt quá giới hạn 50 MB.");
    }

    if (file.size === 0) {
      return tx("Tài liệu đang trống. Vui lòng chọn file khác.");
    }

    return null;
  }

  function getStudyWeeks(): StudyWeek[] {
    if (!today || !examDate || examDate <= today) {
      return [];
    }

    const weeks: StudyWeek[] = [];
    const endDate = new Date(`${examDate}T00:00:00`);
    const currentDate = new Date(`${today}T00:00:00`);
    let weekNumber = 1;

    while (currentDate < endDate) {
      const dates: string[] = [];

      for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
        if (currentDate >= endDate) {
          break;
        }

        dates.push(formatLocalDateKey(currentDate));
        currentDate.setDate(currentDate.getDate() + 1);
      }

      if (dates.length > 0) {
        weeks.push({ weekNumber, dates });
        weekNumber += 1;
      }
    }

    return weeks;
  }

  function getWeekdayName(dateValue: string): string {
    const date = new Date(`${dateValue}T00:00:00`);
    return WEEKDAY_NAMES[(date.getDay() + 6) % 7];
  }

  function formatDate(dateValue: string): string {
    return new Date(`${dateValue}T00:00:00`).toLocaleDateString(
      currentLocale()
    );
  }

  function updateStudyDate(weekDates: string[], dateValue: string) {
    const weekSelectedDates = selectedStudyDates.filter((date) =>
      weekDates.includes(date)
    );

    const otherSelectedDates = selectedStudyDates.filter(
      (date) => !weekDates.includes(date)
    );

    if (weekSelectedDates.includes(dateValue)) {
      setSelectedStudyDates(
        selectedStudyDates.filter((date) => date !== dateValue)
      );
      setIsScheduleConfirmed(false);
      setFeedback("");
      return;
    }

    if (
      weekSelectedDates.length >=
      Math.min(Number(studyDays), weekDates.length)
    ) {
      setFeedback(
        tx("Tuần này chỉ được chọn tối đa {0} ngày học.", [Math.min(
          Number(studyDays),
          weekDates.length
        )])
        ,
        "error"
      );
      return;
    }

    setFeedback("");
    setIsScheduleConfirmed(false);
    setSelectedStudyDates([
      ...otherSelectedDates,
      ...weekSelectedDates,
      dateValue,
    ]);
  }

  // Chọn / bỏ chọn một thứ (cột) cho tất cả các tuần.
  function toggleWeekdayForAllWeeks(columnIndex: number) {
    const weeks = getStudyWeeks();
    const columnDates = weeks
      .map((week) => week.dates[columnIndex])
      .filter((date): date is string => Boolean(date));

    if (columnDates.length === 0) {
      return;
    }

    const isAllSelected = columnDates.every((date) =>
      selectedStudyDates.includes(date)
    );

    setIsScheduleConfirmed(false);

    if (isAllSelected) {
      setSelectedStudyDates(
        selectedStudyDates.filter((date) => !columnDates.includes(date))
      );
      setFeedback("");
      return;
    }

    const nextDates = [...selectedStudyDates];
    let skippedWeeks = 0;

    for (const week of weeks) {
      const date = week.dates[columnIndex];

      if (!date || nextDates.includes(date)) {
        continue;
      }

      const selectedInWeek = nextDates.filter((item) =>
        week.dates.includes(item)
      ).length;

      if (selectedInWeek >= Math.min(Number(studyDays), week.dates.length)) {
        skippedWeeks += 1;
        continue;
      }

      nextDates.push(date);
    }

    setSelectedStudyDates(nextDates);
    setFeedback(
      skippedWeeks > 0
        ? tx("Có {0} tuần đã đủ {1} ngày nên chưa thêm được thứ này. Bỏ bớt một ngày ở tuần đó nếu muốn đổi.", [skippedWeeks, studyDays])
        : "",
      skippedWeeks > 0 ? "error" : "info"
    );
  }

  function validateSelectedStudyDates(): string | null {
    const weeks = getStudyWeeks();
    const expectedDates = weeks.reduce(
      (total, week) =>
        total + Math.min(Number(studyDays), week.dates.length),
      0
    );

    if (selectedStudyDates.length !== expectedDates) {
      return tx("Vui lòng chọn đủ ngày học cho từng tuần ({0} ngày).", [expectedDates]);
    }

    for (const week of weeks) {
      const datesInWeek = selectedStudyDates.filter((date) =>
        week.dates.includes(date)
      );

      if (
        datesInWeek.length !==
        Math.min(Number(studyDays), week.dates.length)
      ) {
        return tx("Tuần {0} chưa được chọn đủ ngày học.", [week.weekNumber]);
      }
    }

    return null;
  }

  // Tạo kế hoạch ôn thi.
  async function handleSubmit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (!subjectName.trim()) {
      setFeedback(tx("Vui lòng nhập tên môn học."), "error");
      return;
    }

    if (!examDate) {
      setFeedback(tx("Vui lòng chọn ngày thi."), "error");
      return;
    }

    const currentToday = getVietnamToday();

    if (examDate <= currentToday) {
      setToday(currentToday);
      setFeedback(tx("Ngày thi phải sau ngày hôm nay."), "error");
      return;
    }

    const staleSelectedDate = selectedStudyDates.find(
      (date) => date < currentToday || date >= examDate
    );

    if (staleSelectedDate) {
      setToday(currentToday);
      setSelectedStudyDates([]);
      setIsScheduleConfirmed(false);
      setIsScheduleTableExpanded(true);
      setIsScheduleDialogOpen(true);
      setFeedback(
        tx("Ngày học đã chọn bị cũ hoặc nằm ngoài khoảng thời gian. ")
          + tx("Vui lòng chọn lại ngày học từ hôm nay đến trước ngày thi."),
        "error"
      );
      return;
    }

    const scheduleError = validateSelectedStudyDates();

    if (scheduleError) {
      setFeedback(scheduleError, "error");
      setIsScheduleDialogOpen(true);
      return;
    }

    if (selectedFiles.length === 0) {
      setFeedback(
        tx("Vui lòng tải tài liệu ôn tập lên trước khi tạo kế hoạch."),
        "error"
      );
      return;
    }

    const duplicateNames = selectedFiles.filter((file) => duplicateOf[fileKey(file)]).map((file) => file.name);
    if (duplicateNames.length > 0) {
      setFeedback(tx("Bỏ file trùng nội dung trước khi tạo kế hoạch: {0}", [duplicateNames.join(", ")]), "error");
      return;
    }
    if (fit) {
      setFeedback(tx("Tài liệu chưa vừa lịch học. Hãy bỏ bớt file hoặc chọn thêm ngày."), "error");
      return;
    }
    if (totalPages !== null && totalPages > fileLimits.pages) {
      setFeedback(
        onTrial
          ? tx("Bản dùng thử tối đa {0} trang, file này có {1} trang có chữ. Hãy chọn file ngắn hơn hoặc mua gói môn.", [fileLimits.pages, totalPages])
          : tx("Môn này có {0} trang có chữ, vượt mức 300 trang. Hãy bỏ bớt file.", [totalPages]),
        "error",
      );
      return;
    }

    if (selectedFiles.length > fileLimits.files) {
      setFeedback(
        onTrial
          ? tx("Bản dùng thử chỉ tạo môn với {0} file. Hãy bỏ bớt file hoặc mua gói môn.", [fileLimits.files])
          : tx("Môn này tối đa {0} file. Hãy bỏ bớt file.", [fileLimits.files]),
        "error",
      );
      return;
    }
    const fileError = selectedFiles.map(validateFile).find(Boolean);

    if (fileError) {
      setFeedback(fileError, "error");
      return;
    }

    const outlineChapters =
      outline.status === "done" ? outline.chapters : [];
    const useFocusMode =
      planMode === "focus"
      && focusChapters.size > 0
      && focusChapters.size < outlineChapters.length;

    // AI đang nhận diện chương: chờ xong để bước tạo kế hoạch dùng lại kết quả, không trả tiền đọc lần hai
    if (outline.status === "loading") {
      setFeedback(tx("AI đang nhận diện chương, vui lòng chờ vài giây rồi bấm lại."), "info");
      return;
    }

    if (planMode === "focus") {
      if (outline.status !== "done") {
        setFeedback(
          tx("Chưa nhận diện được chương nên chưa chia theo trọng tâm được. ")
            + tx("Hãy bấm \"Thử lại\" hoặc chọn \"Theo chương\"."),
          "error"
        );
        return;
      }

      if (focusChapters.size === 0) {
        setFeedback(tx("Hãy chọn ít nhất 1 chương trọng tâm."), "error");
        return;
      }
    }

    const focusSelection = useFocusMode
      ? outlineChapters.filter((_, index) => focusChapters.has(index))
      : [];

    setIsSubmitting(true);
    setFeedback("");
    setSubmissionStep(tx("Đang tạo môn học và kế hoạch..."));

    let currentStep = tx("Kiểm tra AI");
    // Kế hoạch vừa tạo trong lượt này: lỗi trước khi có lịch học thì dọn đi để không để lại kế hoạch rỗng
    let createdPlanId: string | null = null;

    try {
      // 0. Claude lỗi thì dừng trước khi tạo môn/kế hoạch (backend cũng chặn tải tài liệu)
      const aiStatus = (await fetch(`${API_URL}/api/ai-status`)
        .then((response) => response.json())
        .catch(() => null)) as { claude_ok?: boolean; reason?: string } | null;
      if (aiStatus && aiStatus.claude_ok === false) {
        throw new Error(
          tx("AI chính (Claude) đang lỗi: {0}. Chưa tạo kế hoạch, hãy thử lại sau khi sửa.", [aiStatus.reason || ""])
        );
      }

      // 1. Tạo môn học.
      currentStep = tx("Tạo môn học");
      const subjectResponse = await fetch(
        `${API_URL}/api/subjects`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: subjectName.trim(),
            description: null,
            color: "#8BAF9C",
          }),
        }
      );

      const subjectResult =
        await readApiResponse<Record<string, unknown>>(
          subjectResponse,
          tx("Không thể tạo môn học.")
        );

      const subject = getDataRecord(
        subjectResult,
        tx("Không nhận được dữ liệu môn học từ Backend.")
      );

      const subjectId = subject.id;

      if (typeof subjectId !== "string" || !subjectId) {
        throw new Error(
          tx("Backend không trả về ID môn học hợp lệ.")
        );
      }

      // 2. Tạo kế hoạch ôn thi.
      currentStep = tx("Tạo kế hoạch ôn thi");

      const planResponse = await fetch(
        `${API_URL}/api/exam-plans`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            subject_id: subjectId,
            title: tx("Ôn thi {0}", [subjectName.trim()]),
            exam_date: examDate,
            daily_available_minutes: Number(dailyHours) * 60,
            study_days_per_week: Number(studyDays),
            content_language: contentLanguage,
          }),
        }
      );

      const planResult =
        await readApiResponse<ExamPlan>(
          planResponse,
          tx("Không thể tạo kế hoạch ôn thi.")
        );

      const createdPlan = getDataRecord(
        planResult,
        tx("Không nhận được dữ liệu kế hoạch từ Backend.")
      );

      if (!createdPlan.id) {
        throw new Error(
          tx("Backend không trả về ID kế hoạch hợp lệ.")
        );
      }

      const planId = createdPlan.id;
      createdPlanId = planId;

      // 3-6. Tải và chia đoạn MỌI file trước (miễn phí) để máy chủ biết tổng lượng chữ mà chia trần số buổi,
      // rồi mới cho AI soạn bài từng file theo thứ tự (thứ tự tải lên = thứ tự học)
      const materialIds: { id: string; tag: string }[] = [];
      for (let fileIndex = 0; fileIndex < selectedFiles.length; fileIndex += 1) {
        const file = selectedFiles[fileIndex];
        const fileTag = selectedFiles.length > 1 ? tx("File {0}/{1} · {2}: ", [fileIndex + 1, selectedFiles.length, file.name]) : "";

        currentStep = fileTag + tx("Tải tài liệu lên hệ thống");
        setSubmissionStep(fileTag + tx("Đang tải tài liệu lên hệ thống..."));

        const formData = new FormData();
        formData.append("exam_plan_id", planId);
        formData.append("material_type", "textbook");
        formData.append("file", file);

        // Chờ tối đa 3 phút: mạng rớt hoặc máy chủ đang khởi động lại thì báo lỗi để bấm thử lại, không treo mãi
        const uploadController = new AbortController();
        const uploadTimer = window.setTimeout(() => uploadController.abort(), 180_000);
        let uploadResponse: Response;
        try {
          uploadResponse = await fetch(`${API_URL}/api/study-materials/upload`, {
            method: "POST",
            body: formData,
            signal: uploadController.signal,
          });
        } catch (error) {
          throw new Error(
            uploadController.signal.aborted
              ? tx("Tải tài liệu lên quá lâu (có thể mạng chậm hoặc máy chủ đang khởi động lại). Hãy thử lại sau 1–2 phút.")
              : error instanceof Error ? error.message : tx("Không thể tải tài liệu lên.")
          );
        } finally {
          window.clearTimeout(uploadTimer);
        }
        const uploadResult = await readApiResponse<Record<string, unknown>>(uploadResponse, tx("Không thể tải tài liệu lên."));
        const uploadedMaterial = getDataRecord(uploadResult, tx("Không nhận được dữ liệu tài liệu từ Backend."));
        const materialId = uploadedMaterial.id;
        if (typeof materialId !== "string" || !materialId) {
          throw new Error(tx("Backend không trả về ID tài liệu hợp lệ."));
        }

        currentStep = fileTag + tx("Xử lý nội dung tài liệu");
        setSubmissionStep(fileTag + tx("Đang đọc và chia nhỏ nội dung tài liệu..."));
        const processResponse = await fetch(`${API_URL}/api/study-materials/${materialId}/process`, { method: "POST" });
        await readApiResponse(processResponse, tx("Không thể xử lý tài liệu."));
        materialIds.push({ id: materialId, tag: fileTag });
      }

      for (const material of materialIds) {
        currentStep = material.tag + tx("Phân tích tài liệu bằng AI");
        setSubmissionStep(material.tag + tx("AI đang phân tích và chia chương/mục..."));
        const analyzeResponse = await fetch(
          `${API_URL}/api/study-materials/${material.id}/analyze?study_days=${selectedStudyDates.length}`,
          { method: "POST" }
        );
        await readApiResponse(analyzeResponse, tx("Không thể phân tích tài liệu bằng AI."));
      }

      // 7. Tạo lịch học tự động.
      currentStep = tx("Tạo lịch học tự động");
      setSubmissionStep(tx("Đang tạo lịch học theo ngày đã chọn..."));

      const scheduleResponse = await fetch(
        `${API_URL}/api/exam-plans/${planId}/generate-schedule`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            selected_study_dates: selectedStudyDates,
            plan_mode: useFocusMode ? "focus" : "chapter",
            // [đầu, cuối, thứ tự file]: mỗi file đánh số đoạn từ 0
            focus_ranges: focusSelection.map((chapter) => [
              chapter.start_chunk,
              chapter.end_chunk,
              chapter.file_index ?? 0,
            ]),
            focus_chapters: focusSelection.map((chapter) => chapter.name),
          }),
        }
      );

      await readApiResponse(
        scheduleResponse,
        tx("Không thể tạo lịch học tự động.")
      );

      // 8. Lấy danh sách buổi học đã được lưu vào database.
      currentStep = tx("Lấy danh sách buổi học");
      setSubmissionStep(tx("Đang lưu các buổi học vào kế hoạch..."));

      const sessionsResponse = await fetch(
        `${API_URL}/api/study-sessions?exam_plan_id=${encodeURIComponent(planId)}`
      );

      const sessionsResult =
        await readApiResponse<Record<string, unknown>>(
          sessionsResponse,
          tx("Không thể lấy danh sách buổi học vừa tạo.")
        );

      const sessionsData = sessionsResult.data;

      if (
        !Array.isArray(sessionsData) ||
        sessionsData.length === 0
      ) {
        throw new Error(
          tx("Lịch học đã được tạo nhưng không tìm thấy buổi học trong hệ thống.")
        );
      }

      // 9. Chỉ tạo bài kiểm tra cho buổi học đầu tiên (người học bắt đầu được ngay). Các buổi sau được tạo
      // ngầm khi người học mở buổi đó ở trang học (ensure-quiz), nên kế hoạch dài không phải chờ hàng chục phút
      // và buổi chưa học thì chưa tốn tiền AI.
      currentStep = tx("Tạo các bài kiểm tra");
      setSubmissionStep(tx("Đang tạo bài kiểm tra buổi 1..."));

      const firstSession = [...sessionsData]
        .map((record) => record as Record<string, unknown>)
        .sort((a, b) => String(a.scheduled_start || "").localeCompare(String(b.scheduled_start || "")))[0];
      let firstQuizCreated = false;

      for (let attempt = 1; attempt <= 2 && !firstQuizCreated && typeof firstSession?.id === "string"; attempt += 1) {
        try {
          const quizResponse = await fetch(`${API_URL}/api/study-sessions/${firstSession.id}/ensure-quiz`, { method: "POST" });
          await readApiResponse(quizResponse, tx("Không thể tạo bài kiểm tra cho buổi học thứ {0}.", [1]));
          firstQuizCreated = true;
        } catch {
          // thử lại 1 lần; vẫn lỗi thì trang học tạo bù khi người học mở buổi
        }
      }

      // 10. Cập nhật danh sách kế hoạch.
      currentStep = tx("Cập nhật dữ liệu");
      setSubmissionStep(tx("Đang cập nhật giao diện..."));

      await loadExamPlans();

      // 11. Tải chủ đề của kế hoạch vừa tạo.
      await handleSelectPlan(planId);

      // 12. Tải lại lịch học.
      await loadStudySessions();

      // 13. Thông báo hoàn tất toàn bộ quy trình.
      setFeedback(
        tx("Đã tạo xong kế hoạch ôn thi! AI đã xử lý tài liệu và tạo {0} buổi học.", [sessionsData.length]) +
          " " +
          (firstQuizCreated
            ? tx("Bài kiểm tra các buổi sau sẽ được tạo khi bạn vào học buổi đó.")
            : tx("Bài kiểm tra sẽ được tạo khi bạn vào học từng buổi.")),
        "success"
      );

      // Làm trống biểu mẫu.
      setSubjectName("");
      setExamDate("");
      setDailyHours("2");
      setStudyDays("6");
      setSelectedStudyDates([]);
      setIsScheduleDialogOpen(false);
      setSelectedFiles([]);
      setFileOutlines({});
      setFocusIds(new Set());
      setFileInputKey((current) => current + 1);
      setPlanMode("chapter");

      // Chuyển tới trang kế hoạch chi tiết với lịch từng ngày
      if (playingWhileWaiting.current) setCreatedHref(`/study-plans/${planId}`);
      else router.push(`/study-plans/${planId}`);
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : tx("Đã xảy ra lỗi không xác định.");

      // Backend chỉ xoá khi kế hoạch chưa có buổi học nào (đã có lịch thì giữ, trả 409)
      let abandoned = false;
      if (createdPlanId) {
        try {
          const response = await fetch(`${API_URL}/api/exam-plans/${createdPlanId}/abandon`, { method: "DELETE" });
          abandoned = response.ok;
        } catch {
          abandoned = false;
        }
      }

      setFeedback(
        tx("Không thể hoàn thành bước \"{0}\". {1}", [currentStep, errorMessage]) +
          (abandoned ? ` ${tx("Đã huỷ kế hoạch tạo dở, bạn có thể bấm tạo lại.")}` : ""),
        "error"
      );

      // Tải lại dữ liệu để tránh danh sách bị cũ
      // nếu kế hoạch đã được tạo trước khi xảy ra lỗi.
      await Promise.all([
        loadExamPlans(),
        loadStudySessions(),
      ]);
    } finally {
      setIsSubmitting(false);
      setSubmissionStep("");
    }
  }

  // Chuyển trạng thái buổi học thành tiếng Việt.
  function getSessionStatus(status: string) {
    switch (status) {
      case "scheduled":
        return tx("Đã lên lịch");
      case "in_progress":
        return tx("Đang học");
      case "completed":
        return tx("Đã hoàn thành");
      case "missed":
        return tx("Đã bỏ lỡ");
      default:
        return status;
    }
  }

  // Màu sắc trạng thái buổi học.
  function getSessionStatusStyle(status: string) {
    switch (status) {
      case "scheduled":
        return "bg-blue-100 text-blue-700";
      case "in_progress":
        return "bg-amber-100 text-amber-700";
      case "completed":
        return "bg-green-100 text-green-700";
      case "missed":
        return "bg-red-100 text-red-700";
      default:
        return "bg-gray-100 text-gray-700";
    }
  }

  // Tìm tên chủ đề theo topic_id.
  function getTopicName(topicId: string) {
    const topic = allTopics.find(
      (item) => item.id === topicId
    );

    return topic?.name || tx("Chủ đề chưa xác định");
  }

  // Sắp xếp buổi học theo thời gian.
  const sortedSessions = [...studySessions].sort(
    (a, b) =>
      new Date(a.scheduled_start).getTime() -
      new Date(b.scheduled_start).getTime()
  );

  function getVietnamDateKey(value: string) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(new Date(value));
  }

  const firstSessionDate = sortedSessions.length
    ? getVietnamDateKey(sortedSessions[0].scheduled_start)
    : "";

  const scheduleWeeks = sortedSessions.reduce<
    Record<number, ScheduleWeek>
  >((weeks, session) => {
    const dateKey = getVietnamDateKey(session.scheduled_start);
    const daysFromStart = Math.max(
      0,
      Math.floor(
        (new Date(`${dateKey}T00:00:00`).getTime() -
          new Date(`${firstSessionDate}T00:00:00`).getTime()) /
          (24 * 60 * 60 * 1000)
      )
    );
    const weekNumber = Math.floor(daysFromStart / 7) + 1;
    const week = weeks[weekNumber] || {
      weekNumber,
      days: [],
    };
    const day = week.days.find(
      (item) => item.dateKey === dateKey
    );

    if (day) {
      day.sessions.push(session);
    } else {
      week.days.push({
        dateKey,
        label: new Date(`${dateKey}T00:00:00`).toLocaleDateString(
          currentLocale(),
          {
            weekday: "long",
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          }
        ),
        sessions: [session],
      });
    }

    weeks[weekNumber] = week;
    return weeks;
  }, {});

  const groupedScheduleWeeks = Object.values(scheduleWeeks).sort(
    (a, b) => a.weekNumber - b.weekNumber
  );

  // Số liệu cho thẻ "Kế hoạch dự kiến"
  const daysToExam = useMemo(() => {
    if (!today || !examDate || examDate <= today) return null;
    const diff = Date.parse(`${examDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
    return Math.round(diff / 86_400_000);
  }, [today, examDate]);
  const fit = isScheduleConfirmed
    ? checkFit(totalChars, selectedStudyDates.length, Number(dailyHours), daysToExam ?? Infinity, onTrial ? fileLimits.sessions : undefined)
    : null;

  // Gợi ý sửa lịch (15/12/2026): tự mở popup mỗi khi lịch vừa đổi mà tài liệu không vừa
  const advice = isScheduleConfirmed
    ? scheduleAdvice(totalChars, selectedStudyDates.length, Number(dailyHours), daysToExam, onTrial ? fileLimits.sessions : undefined, totalPages)
    : null;
  const [isAdviceOpen, setIsAdviceOpen] = useState(false);
  const [dayHint, setDayHint] = useState("");
  const adviceKeyRef = useRef("");
  // Chỉ tự mở khi vừa xác nhận ngày học hoặc đổi tài liệu; đổi ngày thi, giờ học thì không bật lại (vẫn mở được bằng nút "Xem gợi ý của Kiki")
  const adviceKey = advice ? `${totalChars}|${selectedStudyDates.join(",")}` : "";
  useEffect(() => {
    if (!adviceKey) {
      adviceKeyRef.current = "";
      return;
    }
    if (adviceKeyRef.current === adviceKey) return;
    adviceKeyRef.current = adviceKey;
    setIsAdviceOpen(true);
  }, [adviceKey]);
  /* Số ngày mỗi tuần nhỏ nhất để có đủ minDays ngày học trước ngày thi */
  const perWeekFor = (minDays: number) => {
    if (!daysToExam) return 7;
    for (let perWeek = 1; perWeek <= 7; perWeek += 1) {
      const total = Math.floor(daysToExam / 7) * perWeek + Math.min(perWeek, daysToExam % 7);
      if (total >= minDays) return perWeek;
    }
    return 7;
  };

  useEffect(() => {
    if (!isScheduleDialogOpen) setDayHint("");
  }, [isScheduleDialogOpen]);

  const estimatedStudyDays = useMemo(() => {
    if (selectedStudyDates.length > 0) return selectedStudyDates.length;
    if (!daysToExam) return 0;
    const perWeek = Number(studyDays) || 0;
    const fullWeeks = Math.floor(daysToExam / 7);
    return fullWeeks * perWeek + Math.min(perWeek, daysToExam % 7);
  }, [selectedStudyDates, daysToExam, studyDays]);

  // Chế độ trọng tâm giữ ~4% số ngày cuối để ôn tổng hợp (khớp với backend)
  const reviewDayCount =
    planMode === "focus" && estimatedStudyDays >= 5
      ? Math.max(1, Math.round(estimatedStudyDays * 0.04))
      : 0;

  /* P5: thời gian cần học (phút ước tính của từng chương, trọng tâm ×1,25 / đọc lướt ×0,6 như backend)
     so với thời gian có (ngày học × giờ mỗi ngày). Thiếu thì cảnh báo trước khi tạo. */
  const capacityCheck = useMemo<CapacityCheck | null>(() => {
    if (outline.status !== "done" || !outline.chapters.some((chapter) => chapter.estimated_minutes)) return null;
    const studyDaysLeft = Math.max(0, estimatedStudyDays - reviewDayCount);
    if (!studyDaysLeft) return null;
    const focusing = planMode === "focus" && focusChapters.size > 0 && focusChapters.size < outline.chapters.length;
    const needMinutes = Math.round(
      outline.chapters.reduce(
        (sum, chapter, index) => sum + (chapter.estimated_minutes || 0) * (focusing ? (focusChapters.has(index) ? 1.25 : 0.6) : 1),
        0
      )
    );
    const hours = Number(dailyHours) || 0;
    const capacityMinutes = studyDaysLeft * hours * 60;
    if (needMinutes <= capacityMinutes) return null;
    return { needMinutes, capacityMinutes, studyDays: studyDaysLeft, hours, suggestedHours: Math.ceil(needMinutes / (studyDaysLeft * 60)) };
  }, [outline, estimatedStudyDays, reviewDayCount, planMode, focusChapters, dailyHours]);

  const fileOutlineStatus = (file: File) => {
    const entry = fileOutlines[fileKey(file)];
    const state = entry?.state;
    const sameAs = duplicateOf[fileKey(file)];
    if (sameAs) {
      return (
        <span className="font-semibold text-[var(--sp-red-dark)]">
          {tx("Trùng nội dung với {0} · bấm × để bỏ", [sameAs])}
        </span>
      );
    }
    if (!state || entry.checking) {
      return <span className="font-semibold text-[var(--sp-peri-dark)]">{tx("Đang đọc file…")}</span>;
    }
    if (state.status === "idle") {
      return (
        <>
          {entry.pages !== null && <span>{tx("{0} trang có chữ", [entry.pages])}</span>}
          <span className="text-[var(--sp-muted)]">{tx("Chưa gọi AI")}</span>
        </>
      );
    }
    if (state.status === "loading") {
      return (
        <span className="flex items-center gap-1.5 font-semibold text-[var(--sp-peri-dark)]">
          <Sparkle size={13} className="sp-twinkle text-[var(--sp-pink)]" />
          {tx("AI đang nhận diện chương…")}
        </span>
      );
    }
    if (state.status === "done") {
      return (
        <>
          {entry.pages !== null && <span>{tx("{0} trang có chữ", [entry.pages])}</span>}
          <span className="flex items-center gap-1 font-semibold text-emerald-700">
            <IconCheck size={15} />
            {tx("AI nhận diện")} {state.chapters.length} {tx("chương")}
          </span>
        </>
      );
    }
    if (
      state.status === "error" &&
      (state.message.startsWith("AI chính (Claude)") || entry?.pages === null)
    ) {
      // Claude lỗi, hoặc không đọc được chữ (bản scan, file hỏng, vượt 100 trang): tạo kế hoạch cũng sẽ lỗi, nói rõ
      return <span className="break-words font-semibold text-[var(--sp-red-dark)]">{state.message}</span>;
    }
    if (state.status === "error") {
      return (
        <>
          {entry.pages !== null && <span>{tx("{0} trang có chữ", [entry.pages])}</span>}
          <span className="font-semibold text-[var(--sp-amber-dark)]">
            {tx("Chưa nhận diện trước được chương — AI sẽ chia khi tạo kế hoạch")}
          </span>
        </>
      );
    }
    return null;
  };

  const workflowSteps = [
    {
      number: "01",
      title: tx("Mục tiêu"),
      detail: subjectName.trim() || tx("Nhập môn học và ngày thi"),
      complete: Boolean(subjectName.trim() && examDate),
    },
    {
      number: "02",
      title: tx("Lịch học"),
      detail: isScheduleConfirmed
        ? tx("{0} ngày đã chọn", [selectedStudyDates.length])
        : tx("Chọn ngày học trong tuần"),
      complete: isScheduleConfirmed,
    },
    {
      number: "03",
      title: tx("Tài liệu"),
      detail:
        selectedFiles.length > 1
          ? tx("{0} file", [selectedFiles.length])
          : selectedFiles[0]?.name || tx("Tải tài liệu ôn tập"),
      complete: selectedFiles.length > 0,
    },
    {
      number: "04",
      title: tx("Tạo kế hoạch"),
      detail: tx("AI chia chương và tạo bài kiểm tra"),
      complete: false,
    },
  ];

  // Theo trọng tâm: phải chọn ít nhất 1 chương khi AI đã nhận diện được chương
  const focusPicker = (
    <FocusChapterChips
      outline={outline}
      focus={focusChapters}
      onToggle={toggleFocusChapter}
      onRetry={() =>
        usableFiles
          .filter((file) => fileOutlines[fileKey(file)]?.state.status === "error" && fileOutlines[fileKey(file)]?.pages !== null)
          .forEach((file) => void loadOutline(file))
      }
      hasFile={selectedFiles.length > 0}
    />
  );
  const modeReady = planMode !== "focus" || outline.status !== "done" || focusChapters.size > 0;
  const allReady = workflowSteps.slice(0, 3).every((step) => step.complete) && modeReady;

  return (
    <div className="mx-auto max-w-6xl space-y-7">
      {(isSubmitting || createdHref) && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-[rgba(47,42,74,0.45)] px-4 py-10 backdrop-blur-[2px]">
          <LoadingPlay
            kicker={tx("AI đang dựng kế hoạch ôn thi cho bạn")}
            title={submissionStep || tx("Đang tạo kế hoạch…")}
            doneTitle={tx("Kế hoạch đã sẵn sàng")}
            stages={PLAN_STAGES}
            stage={planStage(submissionStep)}
            expectedSeconds={90}
            done={Boolean(createdHref)}
            continueLabel={tx("Xem kế hoạch")}
            onPlayingChange={(playing) => {
              playingWhileWaiting.current = playing;
              if (!playing && createdHref) router.push(createdHref);
            }}
            onContinue={() => createdHref && router.push(createdHref)}
          />
        </div>
      )}
      {/* Đầu trang: Starly hướng dẫn từng bước */}
      <CreatePlanHero
        steps={workflowSteps.map((step) => ({ title: step.title, complete: step.complete }))}
        ready={allReady}
      />

      {/* ===== Biểu mẫu: 4 bước gói trong 2 cột ===== */}
      <form
        id="create-plan"
        ref={formRef}
        onSubmit={handleSubmit}
        className="rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-white shadow-[6px_6px_0_var(--sp-lav-line)]"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2">
          {/* --- Cột trái: mục tiêu + lịch học --- */}
          <div className="space-y-6 p-5 sm:p-7">
            <div>
              <StepHead number={1} title={tx("Mục tiêu")} done={workflowSteps[0].complete}>
                {daysToExam !== null && daysToExam > 0 && (
                  <span className="rounded-full bg-[var(--sp-pink-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--sp-pink-dark)]">
                    {tx("còn {0} ngày", [daysToExam])}</span>
                )}
              </StepHead>
              <label htmlFor="subject-name" className="mb-1.5 block text-[13px] font-bold text-[var(--sp-text-2)]">

                {tx("Tên môn học")} <span className="text-[var(--sp-pink)]">*</span>
              </label>
              <input
                id="subject-name"
                type="text"
                required
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder={tx("Ví dụ: Kinh tế vi mô")}
                className="h-[46px] w-full rounded-xl border-2 border-[var(--sp-line)] bg-white px-4 text-sm text-[var(--sp-ink)] outline-none transition placeholder:text-[var(--sp-soft)] focus:border-[var(--sp-peri)]"
              />
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="exam-date" className="mb-1.5 block text-[13px] font-bold text-[var(--sp-text-2)]">

                    {tx("Ngày thi")} <span className="text-[var(--sp-pink)]">*</span>
                  </label>
                  <input
                    id="exam-date"
                    type="date"
                    required
                    min={today || undefined}
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="h-[46px] w-full rounded-xl border-2 border-[var(--sp-line)] bg-white px-3 text-sm text-[var(--sp-ink)] outline-none focus:border-[var(--sp-peri)]"
                  />
                </div>
                <div>
                  <label htmlFor="daily-hours" className="mb-1.5 block text-[13px] font-bold text-[var(--sp-text-2)]">

                    {tx("Học mỗi ngày")}
                  </label>
                  <div className="relative">
                    <select
                      id="daily-hours"
                      value={dailyHours}
                      onChange={(e) => setDailyHours(e.target.value)}
                      className="h-[46px] w-full appearance-none rounded-xl border-2 border-[var(--sp-line)] bg-white pl-3 pr-10 text-sm text-[var(--sp-ink)] outline-none focus:border-[var(--sp-peri)]"
                    >
                      {["1", "2", "3", "4"].map((hours) => (
                        <option key={hours} value={hours}>
                          {tx("{0} giờ / ngày", [hours])}
                        </option>
                      ))}
                    </select>
                    <IconChevronDown
                      size={16}
                      aria-hidden
                      className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--sp-muted)]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div>
              <StepHead number={2} title={tx("Lịch học")} done={workflowSteps[1].complete}>
                <span className="text-[12.5px] font-semibold text-[var(--sp-muted)]">{tx("Bấm số ngày để chọn ngày cụ thể")}</span>
              </StepHead>
              <div className="grid grid-cols-7 gap-1.5">
                {["1", "2", "3", "4", "5", "6", "7"].map((day) => (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={studyDays === day && isScheduleConfirmed}
                    onClick={() => {
                      if (!examDate) {
                        setFeedback(tx("Chọn ngày thi trước rồi mới chọn ngày học nhé."), "error");
                        return;
                      }
                      setStudyDays(day);
                      setSelectedStudyDates([]);
                      setIsScheduleTableExpanded(true);
                      setIsScheduleConfirmed(false);
                      setFeedback("");
                      setIsScheduleDialogOpen(true);
                    }}
                    className={`h-[42px] rounded-xl border-2 text-[13px] font-bold transition ${
                      studyDays === day && (isScheduleConfirmed || isScheduleDialogOpen)
                        ? "border-[var(--sp-purple)] bg-[var(--sp-purple)] text-white shadow-[2px_2px_0_var(--sp-pink)]"
                        : "border-[var(--sp-line)] bg-white text-[var(--sp-muted)] hover:border-[var(--sp-lav-line)]"
                    }`}
                  >
                    {tx("{0} ngày", [day])}</button>
                ))}
              </div>
              {isScheduleConfirmed && (
                <p className="mt-2.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border-2 border-[var(--sp-lav-line)] bg-[var(--sp-lav)] px-3 py-2 text-[13px] font-bold text-[var(--sp-text-2)]">
                  <span className="truncate">
                    {tx("✓ {0} ngày học: {1}{2}", [selectedStudyDates.length, [...selectedStudyDates].sort().slice(0, 4).map(shortStudyDay).join(", "), selectedStudyDates.length > 4 ? "…" : ""])}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsScheduleTableExpanded(true);
                      setIsScheduleDialogOpen(true);
                    }}
                    className="text-[var(--sp-peri-dark)] underline underline-offset-2"
                  >

                    {tx("Sửa")}
                  </button>
                </p>
              )}
            </div>
          </div>

          {/* --- Cột phải: tài liệu + cách chia --- */}
          <div className="space-y-6 border-t-2 border-dashed border-[var(--sp-line)] p-5 sm:p-7 lg:border-l-2 lg:border-t-0">
            <div id="plan-files" className="scroll-mt-24">
              <StepHead number={3} title={tx("Tài liệu")} done={workflowSteps[2].complete} />
              <MaterialDropzone
                compact
                files={selectedFiles}
                inputKey={fileInputKey}
                validate={validateFile}
                fileStatus={fileOutlineStatus}
                totalPages={totalPages}
                maxFiles={fileLimits.files}
                maxTotalPages={fileLimits.pages}
                maxMb={fileLimits.mb}
                maxFilePages={fileLimits.filePages}
                showTips={false}
                onChange={changeFiles}
                // Lỗi file đã hiện ngay dưới khu tải lên, chỉ xóa thông báo cũ ở cuối form
                onError={() => setFeedback("")}
              />
            </div>

            <div>
              <StepHead number={4} title={tx("Cách chia kế hoạch")} done={modeReady && workflowSteps[2].complete} />
              <PlanModeCards compact mode={planMode} onChange={setPlanMode} />
              <ContentLanguagePicker value={contentLanguage} onChange={setContentLanguage} />
              {planMode === "focus" && <div className="mt-3">{focusPicker}</div>}
            </div>
          </div>
        </div>

        {/* Chân thẻ: việc còn thiếu + xem kế hoạch dự kiến */}
        <div className="rounded-b-[24px] border-t-2 border-dashed border-[var(--sp-line)] bg-[#fdfcff] px-5 py-4 sm:px-7">
          {message && (
            <p
              role={feedbackType === "error" ? "alert" : "status"}
              className={`mb-3 rounded-xl border p-3 text-sm leading-6 ${
                feedbackType === "error"
                  ? "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]"
                  : feedbackType === "success"
                    ? "border-[var(--sp-lav-line)] bg-[var(--sp-lav)] text-[var(--sp-ink)]"
                    : "border-[var(--sp-line)] bg-[var(--sp-surface-2)] text-[var(--sp-text-2)]"
              }`}
            >
              {message}
            </p>
          )}
          <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_260px]">
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] font-bold">
              {[
                { label: tx("Môn học & ngày thi"), done: workflowSteps[0].complete },
                { label: tx("Ngày học"), done: workflowSteps[1].complete },
                { label: tx("Tài liệu"), done: workflowSteps[2].complete },
                { label: tx("Cách chia"), done: modeReady },
              ].map((item) => (
                <li key={item.label} className={`flex items-center gap-1.5 ${item.done ? "text-emerald-700" : "text-[var(--sp-soft)]"}`}>
                  {item.done ? <IconCheck size={14} /> : <span className="h-3 w-3 rounded-full border-2 border-current" />}
                  {item.label}
                </li>
              ))}
            </ul>
            {fit && (
              <div className="sm:col-span-2">
                <FitBlock
                  fit={fit}
                  onPickDays={() => setIsScheduleDialogOpen(true)}
                  onAdvice={advice ? () => setIsAdviceOpen(true) : undefined}
                  sessionLimit={onTrial ? fileLimits.sessions : 50}
                />
              </div>
            )}
            {allReady && !fit && capacityCheck && (
              <div className="mb-3">
                <CapacityWarning check={capacityCheck} compact />
              </div>
            )}
            <button
              type="button"
              disabled={!allReady || isSubmitting || Boolean(fit)}
              onClick={openPreview}
              className="sp-btn sp-btn-primary h-[46px] w-full justify-center text-[15px] disabled:cursor-not-allowed disabled:border-[#b8b2c8] disabled:bg-[#c9c4d6] disabled:shadow-none sm:col-start-2"
            >
              <Sparkle size={16} />

              {tx("Xem kế hoạch dự kiến")}
            </button>
            <p className="-mt-1.5 text-center text-[12px] text-[var(--sp-muted)] sm:col-start-2">{tx("AI bắt đầu đọc tài liệu khi bấm nút này")}</p>
          </div>
        </div>
      </form>

      {/* Chọn ngày học cụ thể: hộp nổi */}
      {isScheduleDialogOpen && (
        <div
          className="sp-dialog-veil fixed inset-0 z-50 flex items-center justify-center bg-[rgba(47,42,74,0.45)] p-4 backdrop-blur-[2px]"
          onClick={(event) => event.target === event.currentTarget && setIsScheduleDialogOpen(false)}
        >
          <div className="sp-dialog-pop max-h-[92vh] w-full max-w-[860px] overflow-y-auto rounded-[24px]">
            {dayHint && (
              <p role="status" className="rounded-t-[24px] border-b-2 border-[var(--sp-lav-line)] bg-[var(--sp-lav)] px-5 py-2.5 text-[13px] font-bold text-[var(--sp-purple)]">
                💡 {dayHint}
              </p>
            )}
            <StudyDayPicker
              weeks={getStudyWeeks()}
              selectedDates={selectedStudyDates}
              studyDaysPerWeek={Number(studyDays)}
              today={today}
              examDate={examDate}
              confirmed={isScheduleConfirmed}
              expanded
              onToggleDate={updateStudyDate}
              onToggleWeekday={toggleWeekdayForAllWeeks}
              onClear={() => {
                setSelectedStudyDates([]);
                setIsScheduleConfirmed(false);
                setFeedback("");
              }}
              onConfirm={() => {
                const error = validateSelectedStudyDates();
                setFeedback(error || "", error ? "error" : "info");
                if (!error) {
                  setIsScheduleConfirmed(true);
                  setIsScheduleDialogOpen(false);
                }
              }}
              onHeaderAction={() => setIsScheduleDialogOpen(false)}
            />
          </div>
        </div>
      )}

      {isAdviceOpen && advice && !isScheduleDialogOpen && (
        <ScheduleAdvicePopup
          advice={advice}
          trial={onTrial}
          onClose={() => setIsAdviceOpen(false)}
          onSetHours={(hours) => {
            setDailyHours(String(hours));
            setIsAdviceOpen(false);
            setFeedback(tx("Đã đổi thành {0} giờ mỗi ngày, lịch học đã vừa tài liệu.", [hours]), "success");
          }}
          onPickDays={(minDays, hours) => {
            if (hours) setDailyHours(String(hours));
            const perWeek = perWeekFor(minDays);
            setStudyDays(String(perWeek));
            setSelectedStudyDates([]);
            setIsScheduleConfirmed(false);
            setIsScheduleTableExpanded(true);
            setIsAdviceOpen(false);
            setFeedback("");
            setDayHint(
              tx("Kiki gợi ý: chọn {0} ngày mỗi tuần để có ít nhất {1} ngày học{2}.", [
                perWeek,
                minDays,
                hours ? tx(", học {0} giờ/ngày", [hours]) : "",
              ])
            );
            setIsScheduleDialogOpen(true);
          }}
          onEditFiles={() => {
            setIsAdviceOpen(false);
            document.getElementById("plan-files")?.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
        />
      )}

      <PlanPreviewDialog
        open={isPreviewOpen && !isSubmitting}
        onClose={closePreview}
        onConfirm={() => {
          setIsPreviewOpen(false);
          formRef.current?.requestSubmit();
        }}
        submitting={isSubmitting}
        subjectName={subjectName.trim()}
        mode={planMode}
        daysToExam={daysToExam}
        studyDates={selectedStudyDates}
        studyDayCount={estimatedStudyDays}
        reviewDayCount={reviewDayCount}
        dailyHours={Number(dailyHours)}
        outline={outline}
        maxSessions={Math.min(fileLimits.sessions, sessionCap(selectedStudyDates.length))}
        focus={focusChapters}
        capacity={capacityCheck}
        onRaiseHours={(hours) => setDailyHours(String(hours))}
        onPickDays={() => {
          setIsPreviewOpen(false);
          setIsScheduleDialogOpen(true);
        }}
        onFocusMode={() => setPlanMode("focus")}
        focusPicker={focusPicker}
      />

      {/* Môn học đang ôn → bấm "Xem chi tiết" để mở lộ trình */}
      <PlanOverviewCards
        plans={examPlans}
        topics={allTopics}
        sessions={studySessions}
        isLoading={isLoadingPlans || isLoadingSessions}
        error={planError || sessionError}
        onRefresh={() => {
          loadExamPlans();
          loadAllTopics();
          loadStudySessions();
        }}
      />
    </div>
  );
}