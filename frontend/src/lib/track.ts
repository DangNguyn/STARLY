/*
 * Đo lượt dùng web (06/12/2026): ghi lượt mở trang và lượt bấm nút / liên kết, gửi gộp về máy chủ
 * (backend/analytics.py). Không ghi nội dung người dùng gõ. Liên kết ghi theo địa chỉ (không ghi chữ,
 * vì chữ có thể là tên người). Muốn đặt tên dễ đọc cho một nút: thêm data-track="Tên tính năng".
 * Phần nào không muốn đo: bọc trong phần tử có data-no-track.
 */
import { API_URL } from "@/lib/api";

type TrackEvent = { name: "page_view" | "click"; path: string; label?: string; session: string };

const queue: TrackEvent[] = [];
let timer = 0;
let disabled = false;
let started = false;

function sessionId() {
  try {
    let id = window.sessionStorage.getItem("sp-session");
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      window.sessionStorage.setItem("sp-session", id);
    }
    return id;
  } catch {
    return "";
  }
}

function flush() {
  window.clearTimeout(timer);
  timer = 0;
  if (disabled || !queue.length) return;
  const events = queue.splice(0, 50);
  void fetch(`${API_URL}/api/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ events }),
    keepalive: true,
  })
    .then((response) => {
      // Máy chủ chưa bật (chưa chạy SQL): thôi gửi trong phiên này cho đỡ tốn
      if (response.status === 503 || response.status === 404) disabled = true;
    })
    .catch(() => undefined);
  if (queue.length) timer = window.setTimeout(flush, 1000);
}

export function track(name: TrackEvent["name"], label = "") {
  if (typeof window === "undefined" || disabled) return;
  queue.push({ name, path: window.location.pathname, label: label.slice(0, 80), session: sessionId() });
  if (queue.length >= 20) flush();
  else if (!timer) timer = window.setTimeout(flush, 8000);
}

function labelOf(element: HTMLElement): string {
  const named = element.closest<HTMLElement>("[data-track]");
  if (named?.dataset.track) return named.dataset.track;
  if (element instanceof HTMLAnchorElement) {
    try {
      const url = new URL(element.href, window.location.href);
      return url.origin === window.location.origin ? `→ ${url.pathname}` : `→ ${url.hostname}`;
    } catch {
      return "→ liên kết";
    }
  }
  const text = element.getAttribute("aria-label") || element.textContent || "";
  return text.replace(/\s+/g, " ").trim().slice(0, 60) || element.getAttribute("title") || "(nút không tên)";
}

/* Gắn một lần ở khung chính: bắt mọi lần bấm nút / liên kết */
export function startClickTracking() {
  if (started || typeof window === "undefined") return;
  started = true;
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target as HTMLElement | null;
      const element = target?.closest<HTMLElement>("a, button, [role='button'], [role='tab'], [data-track]");
      if (!element || element.closest("[data-no-track]")) return;
      track("click", labelOf(element));
    },
    { capture: true },
  );
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}
