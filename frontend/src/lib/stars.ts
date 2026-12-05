/*
 * Sao Starly (backend/stars.py): sao được tính lại từ dữ liệu học thật mỗi lần tải,
 * người dùng không tự cộng được. Dùng chung giữa nút ⭐ ở thanh trên và bảng Sao Starly.
 */
import { useEffect, useSyncExternalStore } from "react";
import { API_URL } from "@/lib/api";

export type StarTask = {
  key: string;
  /* Khoá gửi lên khi bấm Nhận (nhiệm vụ ngày có ngày trong khoá) */
  claim_key: string;
  group: "daily" | "streak" | "once";
  title: string;
  desc: string;
  reward: number;
  /* todo: chưa xong · ready: xong, chờ bấm Nhận · claimed: đã nhận */
  state: "todo" | "ready" | "claimed";
  progress: { value: number; goal: number };
  /* Mốc chuỗi kế tiếp (số ngày) */
  next?: number;
  /* Nhiệm vụ "Chia sẻ thành tích học xong môn" */
  subject?: SubjectDone;
  /* Sao đã nhân đôi nhờ thẻ Nhân đôi sao */
  boosted?: boolean;
};

export type SubjectDone = {
  plan_id: string;
  name: string;
  sessions: number;
  days: number;
  avg_score: number | null;
  last_score: number | null;
  finished: string;
  days_left: number;
};

/* Mở popup chia sẻ thành tích học xong môn (từ bảng Sao Starly) */
export const OPEN_SUBJECT_SHARE_EVENT = "sp-open-subject-share";
export function openSubjectShare(planId: string) {
  window.dispatchEvent(new CustomEvent(OPEN_SUBJECT_SHARE_EVENT, { detail: planId }));
}

export type StarEvent = { date: string; kind: string; stars: number; label: string };

export type StreakClock = {
  now: string;
  last_at: string | null;
  deadline: string | null;
  window_hours: number;
  freezes: number;
  freeze_max: number;
  leave_used: boolean;
  /* Thẻ trong túi: khôi phục chuỗi, ngày nghỉ phép; các ngày đã chọn nghỉ phép */
  restores?: number;
  leaves?: number;
  leave_days?: string[];
  broken: null | { length: number; broke_at: string; restore_until: string; price: number; can_restore: boolean; reason: string };
};

export type StarSummary = {
  /* false = máy chủ chưa chạy supabase_stars.sql, chưa nhận sao được */
  ready_ledger?: boolean;
  balance: number;
  /* Món đã mở bằng sao ("outfit.pajama", "house.rug"...) và bảng giá Khu đổi sao */
  owned?: string[];
  shop?: Record<string, number>;
  /* Chuỗi 24 giờ: hạn chót tính từ lần học gần nhất (ISO, UTC) */
  streak_clock?: StreakClock;
  /* Thẻ Nhân đôi sao đang chạy (24 giờ kể từ lúc đổi): sao nhiệm vụ ngày ×2 */
  double_today?: boolean;
  /* Thẻ Nhân đôi sao hết hiệu lực lúc nào (ISO) */
  double_until?: string | null;
  /* Phiếu giảm giá còn dùng được khi mua gói môn */
  vouchers?: number;
  voucher_value?: number;
  voucher_month?: boolean;
  today: number;
  /* Số nhiệm vụ đã xong chờ bấm Nhận */
  ready: number;
  streak: number;
  best_streak: number;
  study_days: number;
  tasks: StarTask[];
  history: StarEvent[];
  /* Chuỗi: học từ streak_seconds giây trong ngày là giữ chuỗi */
  streak_seconds?: number;
  today_seconds?: number;
  studied_today?: boolean;
  calendar?: {
    days: string[];
    /* Ngày được thẻ đóng băng / nghỉ phép / khôi phục che */
    frozen?: string[];
    milestones: { date: string; stars: number; label: string }[];
    next: { date: string; length: number; stars: number };
  };
};

type Snapshot = { data: StarSummary | null; error: boolean };

let snapshot: Snapshot = { data: null, error: false };
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;
let snapshotVersion = 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const serverSnapshot: Snapshot = { data: null, error: false };

export function useStars(): Snapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => serverSnapshot);
}

/* Tải lại số sao; lỗi (vd backend cũ chưa có API) thì ẩn nút, không làm phiền */
export function refreshStars(): Promise<void> {
  if (inflight) return inflight;
  const version = snapshotVersion;
  inflight = fetch(API(), { cache: "no-store" })
    .then(async (response) => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.data) throw new Error("stars");
      if (version === snapshotVersion) snapshot = { data: result.data as StarSummary, error: false };
    })
    .catch(() => {
      if (version === snapshotVersion) snapshot = { ...snapshot, error: true };
    })
    .finally(() => {
      inflight = null;
      listeners.forEach((listener) => listener());
    });
  return inflight;
}

export async function refreshStarsAfterActivity(): Promise<void> {
  await inflight;
  return refreshStars();
}

const API = () => `${API_URL}/api/stars`;

/* Bấm Nhận: trả về số sao vừa nhận và cập nhật bảng ngay */
export async function claimStar(claimKey: string): Promise<{ stars: number; title: string }> {
  const response = await fetch(`${API()}/claim`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ claim_key: claimKey }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 409) void refreshStarsAfterActivity();
    throw new Error(result?.detail || "Không nhận được sao, thử lại nhé.");
  }
  snapshotVersion += 1;
  snapshot = { data: result.data.summary as StarSummary, error: false };
  listeners.forEach((listener) => listener());
  void refreshStarsAfterActivity();
  return { stars: result.data.stars, title: result.data.title };
}

/* Mở một món tủ đồ bằng sao (vd "outfit.pajama"): máy chủ trừ sao và trả bảng sao mới */
export async function unlockWithStars(item: string): Promise<{ price: number; name: string }> {
  const response = await fetch(`${API()}/unlock`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ item }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    void refreshStarsAfterActivity();
    throw new Error(result?.detail || "Chưa mở được, thử lại nhé.");
  }
  snapshotVersion += 1;
  snapshot = { data: result.data.summary as StarSummary, error: false };
  listeners.forEach((listener) => listener());
  return { price: result.data.price, name: result.data.name };
}

/* Dùng thẻ trong túi: khôi phục chuỗi vừa đứt, hoặc chọn ngày nghỉ phép (YYYY-MM-DD) */
export async function applyStarCard(item: "streak.restore" | "streak.leave", day?: string): Promise<void> {
  const response = await fetch(`${API()}/use`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(day ? { item, day } : { item }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    void refreshStarsAfterActivity();
    throw new Error(result?.detail || "Chưa dùng được thẻ, thử lại nhé.");
  }
  snapshotVersion += 1;
  snapshot = { data: result.data.summary as StarSummary, error: false };
  listeners.forEach((listener) => listener());
}

/* Nhiệm vụ vừa hoàn thành mà chưa báo (nhớ theo trình duyệt để không báo lại khi tải trang) */
const NOTIFIED_KEY = "sp-stars-notified";

export function takeNewlyReady(tasks: StarTask[]): StarTask[] {
  // Học xong môn đã có popup riêng, không báo trùng
  const ready = tasks.filter((t) => t.state === "ready" && t.key !== "subject_done");
  if (!ready.length) return [];
  let seen: string[] = [];
  try {
    seen = JSON.parse(window.localStorage.getItem(NOTIFIED_KEY) || "[]");
  } catch {
    seen = [];
  }
  const fresh = ready.filter((t) => !seen.includes(t.claim_key));
  if (fresh.length) {
    try {
      // Giữ tối đa 200 khoá gần nhất
      window.localStorage.setItem(NOTIFIED_KEY, JSON.stringify([...seen, ...fresh.map((t) => t.claim_key)].slice(-200)));
    } catch {
      // Không lưu được thì lần sau có thể báo lại, không sao
    }
  }
  return fresh;
}

/* Đăng xuất: bỏ số sao của tài khoản cũ */
export function resetStars() {
  snapshotVersion += 1;
  snapshot = { data: null, error: false };
  listeners.forEach((listener) => listener());
}

/* Giữ chuỗi: đang đọc bài thì 15 giây gửi một nhịp (chỉ khi tab đang mở và có thao tác trong 1 phút qua).
   Máy chủ đo khoảng cách giữa các nhịp nên đọc khoảng 30 giây là đủ giữ chuỗi hôm nay. */
export function useStudyPing(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let lastInput = Date.now();
    const mark = () => {
      lastInput = Date.now();
    };
    const events = ["pointermove", "pointerdown", "keydown", "scroll", "touchstart", "wheel"] as const;
    events.forEach((name) => window.addEventListener(name, mark, { passive: true, capture: true }));
    const ping = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastInput > 60_000) return;
      void fetch(`${API_URL}/api/stars/study-ping`, { method: "POST" }).catch(() => undefined);
    };
    ping();
    const timer = window.setInterval(ping, 15_000);
    return () => {
      window.clearInterval(timer);
      events.forEach((name) => window.removeEventListener(name, mark, { capture: true }));
    };
  }, [active]);
}
