/*
 * Quyền vào "Ôn tập cá nhân" khi bật Cộng đồng (COMMUNITY_ENABLED).
 *
 * - Cộng đồng, Gói ôn sẵn, Trang cá nhân, Cài đặt: vào tự do, không cần gói.
 * - Ôn tập cá nhân (Tổng quan, Kế hoạch, Tài liệu, Flashcards, Kiểm tra, Đánh giá năng lực):
 *   chưa kích hoạt gói / dùng thử thì bấm vào sẽ mở bảng gói (có nút ✕ để đóng).
 * - Đăng nhập xong vào thẳng Cộng đồng.
 * Tắt Cộng đồng (mặc định trên hosting) thì mọi thứ giữ như cũ: cửa sổ gói bắt buộc ngay sau đăng nhập.
 */
import { useSyncExternalStore } from "react";
import { COMMUNITY_ENABLED } from "@/lib/community";

export const COMMUNITY_FIRST = COMMUNITY_ENABLED;
export const OPEN_PLANS_EVENT = "sp-open-plans";

// Gói ôn sẵn cũng vào tự do: chưa có gói vẫn xem và mua được
const FREE_PREFIXES = ["/community", "/study-packs", "/profile", "/settings"];

export function isPersonalPath(pathname: string) {
  return !FREE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/* Trang đầu tiên sau khi đăng nhập */
export function homeAfterLogin(next: string | null) {
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (COMMUNITY_FIRST && safe === "/") return "/community";
  return safe;
}

/* Mở bảng gói (nút "Ôn tập cá nhân" khi chưa kích hoạt) */
export function openPlans() {
  window.dispatchEvent(new Event(OPEN_PLANS_EVENT));
}

/* Tài khoản chưa kích hoạt gói: null = chưa biết (đang tải ví) */
let locked: boolean | null = null;
const listeners = new Set<() => void>();

export function setPersonalLocked(value: boolean | null) {
  if (locked === value) return;
  locked = value;
  listeners.forEach((listener) => listener());
}

export function usePersonalLocked(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => locked === true,
    () => false
  );
}

/* Đăng xuất (để đăng nhập tài khoản khác): xoá trạng thái của tài khoản cũ và không nhớ trang đang mở,
   để tài khoản mới đăng nhập xong vẫn vào Cộng đồng trước */
let signingOut = false;

export function beginSignOut() {
  signingOut = true;
  setPersonalLocked(null);
}

export function consumeSignOut() {
  const value = signingOut;
  signingOut = false;
  return value;
}
