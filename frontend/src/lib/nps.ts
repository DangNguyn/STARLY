/*
 * Khảo sát khi hoàn thành môn + NPS + đóng góp tài liệu cho cộng đồng STARLY (backend/feedback.py).
 * Trạng thái dùng chung giữa popup (components/nps-survey.tsx) và mục "Góp ý cho Starly" trong menu tài khoản.
 */
import { useSyncExternalStore } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

/* Môn vừa hoàn thành cần đánh giá; null = góp ý chung (mở từ menu tài khoản) */
export type NpsSubject = { exam_plan_id: string; name: string; first: boolean; can_share: boolean; share_only?: boolean };
export type NpsStatus = { eligible: boolean; submitted: boolean; due: boolean; subject?: NpsSubject | null; contributed?: boolean };
export type NpsAnswer = { csat: number; score: number; tags: string[]; comment: string; exam_plan_id?: string; share?: boolean };

type Snapshot = { status: NpsStatus | null; open: boolean };

let snapshot: Snapshot = { status: null, open: false };
const listeners = new Set<() => void>();

function set(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const serverSnapshot: Snapshot = { status: null, open: false };

export function useNps(): Snapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => serverSnapshot);
}

async function call(path: string, body?: unknown): Promise<NpsStatus> {
  const response = await fetch(`${API_URL}/api/feedback${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.detail || "Có lỗi xảy ra, vui lòng thử lại.");
  return data.data as NpsStatus;
}

/* Không làm phiền khi backend cũ chưa có API khảo sát hoặc đang lỗi */
export async function refreshNps(): Promise<NpsStatus | null> {
  try {
    const status = await call("/nps");
    set({ status });
    return status;
  } catch {
    return snapshot.status;
  }
}

export function openNps() {
  // Hỏi lại máy chủ trước khi mở: đã gửi đánh giá rồi (ở popup môn học hay ở nơi khác) thì không mở lần nữa
  void refreshNps().then((latest) => {
    if (latest && (!latest.eligible || (latest.submitted && !latest.subject?.share_only))) return;
    set({ open: true });
  });
}

export function closeNps() {
  set({ open: false });
}

export async function dismissNps() {
  set({ open: false });
  try {
    set({ status: await call("/nps/dismiss", { exam_plan_id: snapshot.status?.subject?.exam_plan_id ?? null }) });
  } catch {
    // Không lưu được lần tắt: lần sau vào trang chủ có thể hỏi lại, không sao
  }
}

/* Môn học xong sau lần đánh giá đầu: chỉ hỏi có đóng góp tài liệu không */
export async function submitShare(exam_plan_id: string, share: boolean): Promise<NpsStatus> {
  const status = await call("/share", { exam_plan_id, share });
  set({ status });
  return status;
}

export async function submitNps(answer: NpsAnswer): Promise<NpsStatus> {
  const status = await call("/nps", answer);
  set({ status });
  return status;
}

/* Tài liệu đã đóng góp (trang Cài đặt) */
export type Contribution = { exam_plan_id: string; subject: string; stats?: Record<string, number>; created_at?: string };

export async function listContributions(): Promise<Contribution[]> {
  try {
    const response = await fetch(`${API_URL}/api/feedback/contributions`);
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data?.data) ? data.data : [];
  } catch {
    return [];
  }
}

export async function withdrawContribution(examPlanId: string) {
  const response = await fetch(`${API_URL}/api/feedback/contributions/${encodeURIComponent(examPlanId)}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Chưa rút lại được, vui lòng thử lại.");
}

export function npsGroup(score: number): "detractor" | "passive" | "promoter" {
  return score >= 9 ? "promoter" : score >= 7 ? "passive" : "detractor";
}

/* Link giới thiệu: mặc định là địa chỉ trang đang chạy; NEXT_PUBLIC_SITE_URL để đặt link khác */
export function shareUrl(): string {
  const fixed = process.env.NEXT_PUBLIC_SITE_URL;
  if (fixed) return fixed;
  return typeof window === "undefined" ? "" : window.location.origin;
}
