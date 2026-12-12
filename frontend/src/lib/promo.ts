/*
 * Mã dùng thử CHUNG (09/12/2026): poster in mã QR trỏ tới starlyweb.onrender.com/?ma=STARLY&src=qr.
 * - Mở web bằng link đó: nhớ mã trong trình duyệt (trước khi bị chuyển sang trang đăng nhập, đuôi link sẽ mất).
 * - Đăng nhập xong mà tài khoản chưa kích hoạt: bảng gói mở thẳng màn "Nhập mã kích hoạt", điền sẵn mã
 *   và hiện "Còn N/100 lượt" (backend: GET /api/billing/promo, bảng trial_promos).
 */
import { API_URL } from "@/lib/api";
import { CODE_LENGTH, SALE, normalizeCode } from "@/lib/billing";

const KEY = "sp-promo";
const MAX_AGE = 14 * 24 * 60 * 60 * 1000;

export type PromoStatus = {
  code: string; left: number; max: number; trial_days: number; open: boolean;
  /* Gói dùng thử từ mã này hết hạn muộn nhất lúc này (vd hết 15/12/2026) */
  trial_until?: string | null;
};

/* "15/12" theo giờ Việt Nam */
export function promoUntilText(status: PromoStatus): string | null {
  if (!status.trial_until) return null;
  const parts = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).formatToParts(new Date(status.trial_until));
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("day")}/${pick("month")}`;
}

export function capturePromo() {
  if (typeof window === "undefined") return;
  const raw = new URLSearchParams(window.location.search).get("ma");
  const code = normalizeCode(raw || "");
  if (code.length !== CODE_LENGTH) return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    /* trình duyệt chặn lưu: người dùng vẫn gõ mã trên poster được */
  }
  // Xoá ?ma khỏi thanh địa chỉ (đã nhớ ở trên): F5 không mở lại màn nhập mã, pop-up quảng cáo hiện như thường
  const url = new URL(window.location.href);
  url.searchParams.delete("ma");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

export function pendingPromo(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { code?: string; at?: number };
    if (!saved.code || !saved.at || Date.now() - saved.at > MAX_AGE) {
      window.localStorage.removeItem(KEY);
      return null;
    }
    return saved.code;
  } catch {
    return null;
  }
}

export function clearPromo() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* bỏ qua */
  }
}

/* null: không phải mã chung (hoặc backend cũ) */
export async function fetchPromo(code: string): Promise<PromoStatus | null> {
  try {
    const response = await fetch(`${API_URL}/api/billing/promo?code=${encodeURIComponent(normalizeCode(code))}`, { cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { data?: PromoStatus };
    return data.data ?? null;
  } catch {
    return null;
  }
}

/* Link "Mua gói" trong thư (vd thư Siêu sale 12.12): ?goi=1 -> đăng nhập xong mở thẳng bảng gói (11/12/2026).
   Nhớ trong trình duyệt vì đuôi link mất khi bị chuyển sang trang đăng nhập. Hết hiệu lực sau 1 ngày. */
const SHOP_KEY = "sp-open-plans";

/* Bấm link thư Siêu sale 12.12 SAU khi sale đã hết (13/12 trở đi): không mở bảng gói ngay mà báo
   "sự kiện đã kết thúc" (Kiki buồn). Link thư sale có ?goi=1 và &c=sale-1212 (backend gắn khi bấm). */
const SALE_ENDED_KEY = "sp-sale-ended";
let saleEndedOnce = false;

export function captureShop() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const fromSaleMail = (url.searchParams.get("c") || "").startsWith("sale-1212");
  // Link "nhập mã STARLY" trong thư sale vẫn dùng được sau 12/12: không báo hết sale (capturePromo chạy trước, đã xoá ?ma)
  const viaCode = url.searchParams.has("ma") || pendingPromo() !== null;
  if (!url.searchParams.has("goi") && !(fromSaleMail && !viaCode)) return;
  try {
    if (Date.now() >= SALE.end && (fromSaleMail || url.searchParams.has("goi"))) {
      window.sessionStorage.setItem(SALE_ENDED_KEY, "1");
    } else if (url.searchParams.has("goi")) {
      window.localStorage.setItem(SHOP_KEY, String(Date.now()));
    }
  } catch {
    /* bỏ qua: người dùng vẫn bấm nút Gói được */
  }
  // Xoá ?goi khỏi thanh địa chỉ: tải lại trang (F5) sẽ không tự mở bảng gói nữa mà hiện pop-up quảng cáo như thường
  url.searchParams.delete("goi");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

/** Vừa bấm link thư sale khi sale đã hết? (chỉ trả true 1 lần mỗi lần mở link) */
export function takeSaleEnded(): boolean {
  if (typeof window === "undefined" || saleEndedOnce) return false;
  try {
    if (window.sessionStorage.getItem(SALE_ENDED_KEY) !== "1") return false;
    window.sessionStorage.removeItem(SALE_ENDED_KEY);
    saleEndedOnce = true;
    return true;
  } catch {
    return false;
  }
}

export function takeShop(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const at = Number(window.localStorage.getItem(SHOP_KEY) || 0);
    if (!at) return false;
    window.localStorage.removeItem(SHOP_KEY);
    return Date.now() - at < 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}
