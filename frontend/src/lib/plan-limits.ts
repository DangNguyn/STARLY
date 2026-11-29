/* Mức trần mỗi môn (chốt 29/11/2026). Số trang / số buổi để riêng thành tham số: gói nạp thêm chỉ cần tăng hai số này. */

export const MAX_SESSIONS = 50;
export const MAX_HOURS_PER_DAY = 4; // tối đa 4 buổi 60' mỗi ngày
export const REVIEW_SHARE = 0.2; // chừa thời gian ôn lại, làm lại bài kiểm tra
export const SESSION_MAX_CHARS = 11_250; // buổi 60': 15' câu hỏi + bài kiểm tra, 45' đọc (~250 ký tự/phút)
const CHARS_PER_PAGE = 2500;

export type FitProblem = {
  needHours: number; // giờ học bài mới cần để chứa hết tài liệu
  newHours: number; // giờ lịch này dành được cho bài mới
  studyDays: number;
  hoursPerDay: number; // giờ đã chọn (tối đa 4)
  needDays: number | null; // số ngày học cần có; null: thêm ngày cũng không đủ (vượt trần môn hoặc không còn đủ ngày)
  overCourse: boolean; // vượt trần số buổi của môn
  cutPages: number; // cần bỏ bớt khoảng bấy nhiêu trang chữ dày
};

/* Số buổi tối đa của môn: 50, và không quá 4 buổi mỗi ngày học (khớp backend/plan_limits.py) */
export function sessionCap(studyDays: number) {
  return Math.max(1, Math.min(MAX_SESSIONS, studyDays * 4));
}

/* null = vừa lịch. Giờ cho bài mới = số ngày × min(giờ đã chọn, 4) × 80%, và không quá 50 buổi 60'. */
export function checkFit(
  totalChars: number,
  studyDays: number,
  dailyHours: number,
  availableDays = Infinity, // số ngày còn lại trước ngày thi
  maxCourseSessions = MAX_SESSIONS
): FitProblem | null {
  if (!totalChars || studyDays <= 0 || dailyHours <= 0) return null;
  const hoursPerDay = Math.min(MAX_HOURS_PER_DAY, dailyHours);
  const newPerDay = hoursPerDay * (1 - REVIEW_SHARE);
  const newHours = Math.min(maxCourseSessions, studyDays * newPerDay);
  const need = totalChars / SESSION_MAX_CHARS;
  if (need <= newHours) return null;
  const overCourse = need > maxCourseSessions;
  const days = Math.ceil(need / newPerDay);
  return {
    needHours: Math.ceil(need),
    newHours: Math.round(newHours * 10) / 10,
    studyDays,
    hoursPerDay,
    needDays: !overCourse && days <= availableDays ? days : null,
    overCourse,
    cutPages: Math.ceil((totalChars - newHours * SESSION_MAX_CHARS) / CHARS_PER_PAGE),
  };
}
