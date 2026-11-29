/* Nhiều kế hoạch: thứ tự hiện + kế hoạch đang chọn (trang Tổng quan và thanh "Bạn ở đây" dùng chung) */

export const HOME_PLAN_KEY = "sp-home-plan";
export const HOME_PLAN_EVENT = "sp-home-plan-change";

type PlanLike = { id: string; exam_date?: string | null; created_at?: string | null };

/**
 * Kế hoạch chưa thi, xếp: ngày thi gần nhất → có việc sớm nhất (buổi chưa xong) → tạo mới hơn.
 * nextKey(id): ngày (YYYY-MM-DD) của buổi chưa xong sớm nhất, null nếu không còn buổi.
 */
export function orderPlans<P extends PlanLike>(plans: P[], todayKey: string, nextKey: (planId: string) => string | null): P[] {
  const upcoming = plans.filter((plan) => !plan.exam_date || plan.exam_date.slice(0, 10) >= todayKey);
  return (upcoming.length ? upcoming : plans)
    .map((plan) => ({ plan, next: nextKey(plan.id) || "9999" }))
    .sort(
      (a, b) =>
        String(a.plan.exam_date || "9999").localeCompare(String(b.plan.exam_date || "9999")) ||
        a.next.localeCompare(b.next) ||
        String(b.plan.created_at || "").localeCompare(String(a.plan.created_at || ""))
    )
    .map((item) => item.plan);
}

export function readHomePlan(): string | null {
  try {
    return window.localStorage.getItem(HOME_PLAN_KEY);
  } catch {
    return null;
  }
}

export function saveHomePlan(planId: string) {
  try {
    window.localStorage.setItem(HOME_PLAN_KEY, planId);
  } catch {
    // chế độ riêng tư: chỉ đổi trong lần mở này
  }
  window.dispatchEvent(new CustomEvent(HOME_PLAN_EVENT, { detail: planId }));
}

/* Kế hoạch đang chọn: đã chọn (nếu còn) → kế hoạch đầu theo orderPlans */
export function pickPlan<P extends PlanLike>(ordered: P[], chosen: string | null): P | undefined {
  return ordered.find((plan) => plan.id === chosen) || ordered[0];
}
