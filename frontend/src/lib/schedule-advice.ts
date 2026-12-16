/* Gợi ý sửa lịch khi tài liệu không vừa (15/12/2026). Chỉ tính toán, không gọi AI; dùng cùng công thức checkFit. */
import { checkFit, MAX_HOURS_PER_DAY, MAX_SESSIONS, type FitProblem } from "./plan-limits.ts";

export type ScheduleAdvice = {
  fit: FitProblem;
  /** Giờ/ngày nhỏ nhất (lớn hơn giờ đang chọn) đủ chứa tài liệu với số ngày đã chọn */
  raiseHours: number | null;
  /** Số ngày học cần nếu giữ giờ/ngày đang chọn (null: không còn đủ ngày trước ngày thi) */
  daysAtCurrent: number | null;
  /** Số ngày học cần nếu học 4 giờ/ngày, chỉ khi giữ giờ hiện tại không đủ ngày */
  daysAtMax: number | null;
  /** Số trang chữ cần bỏ để vừa lịch đang chọn */
  cutPages: number;
  /** Số trang chữ cần bỏ dù đã chọn hết ngày còn lại, 4 giờ/ngày (0: không cần) */
  cutPagesAtBest: number;
  /** Vượt trần số buổi của môn (gói dùng thử 5 buổi, gói môn 50 buổi) */
  overCourse: boolean;
  sessionLimit: number;
};

export function scheduleAdvice(
  totalChars: number,
  studyDays: number,
  dailyHours: number,
  daysToExam: number | null,
  maxSessions: number = MAX_SESSIONS,
  totalPages: number | null = null
): ScheduleAdvice | null {
  const available = daysToExam ?? Infinity;
  const fit = checkFit(totalChars, studyDays, dailyHours, available, maxSessions);
  if (!fit) return null;

  let raiseHours: number | null = null;
  for (let hours = Math.floor(fit.hoursPerDay) + 1; hours <= MAX_HOURS_PER_DAY; hours += 1) {
    if (!checkFit(totalChars, studyDays, hours, available, maxSessions)) {
      raiseHours = hours;
      break;
    }
  }

  const daysAtCurrent = fit.needDays;
  let daysAtMax: number | null = null;
  if (daysAtCurrent === null && !fit.overCourse && fit.hoursPerDay < MAX_HOURS_PER_DAY) {
    const atMax = checkFit(totalChars, studyDays, MAX_HOURS_PER_DAY, available, maxSessions);
    daysAtMax = atMax ? atMax.needDays : null;
  }

  // Dù chọn hết ngày còn lại và học 4 giờ/ngày vẫn thiếu thì phải bỏ bớt tài liệu
  let cutPagesAtBest = 0;
  if (raiseHours === null && daysAtCurrent === null && daysAtMax === null) {
    const bestDays = Number.isFinite(available) ? Math.max(1, available) : studyDays;
    const best = checkFit(totalChars, bestDays, MAX_HOURS_PER_DAY, available, maxSessions);
    cutPagesAtBest = best ? Math.max(1, best.cutPages) : 0;
  }

  // Quy đổi "trang chữ dày" (2.500 ký tự) sang trang thật của tài liệu, không vượt tổng số trang
  const realPages = (pages: number) => {
    if (!totalPages || totalPages < 2) return pages;
    const ratio = Math.min(1, (pages * 2500) / Math.max(1, totalChars));
    return Math.min(totalPages - 1, Math.max(1, Math.ceil(ratio * totalPages)));
  };

  return {
    fit,
    raiseHours,
    daysAtCurrent,
    daysAtMax,
    cutPages: realPages(Math.max(1, fit.cutPages)),
    cutPagesAtBest: cutPagesAtBest ? realPages(cutPagesAtBest) : 0,
    overCourse: fit.overCourse,
    sessionLimit: maxSessions,
  };
}
