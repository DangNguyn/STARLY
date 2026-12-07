/*
 * Nguồn người dùng (07/12/2026, 10 ngày kiểm chứng): link có đuôi ?src=nhom1, ?src=gap, ?ref=lan, ?src=email...
 * - Mở web bằng link đó: ghi một lượt mở (chưa cần đăng nhập) và nhớ link đầu tiên trong trình duyệt.
 * - Đăng nhập xong: gửi nguồn đó về máy chủ một lần (backend/attribution.py). Người đến từ link chưa có
 *   mã trong Gmail thì máy chủ mở luôn 7 ngày dùng thử.
 * Báo cáo: các view report_nguon, report_nhat_ky trên Supabase (backend/supabase_do_nguon.sql).
 */
import { API_URL } from "@/lib/api";

const KEY = "sp-src";
const VISITOR_KEY = "sp-visitor";

type Stored = { src: string | null; ref: string | null; at: string; path: string; claimed?: string[] };

function clean(value: string | null): string | null {
  const tag = (value || "").trim().toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, 40);
  return tag || null;
}

function visitorId(): string {
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}

function read(): Stored | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function write(value: Stored) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* trình duyệt chặn lưu: bỏ qua */
  }
}

/* Gọi khi mở web (trước khi chuyển sang trang đăng nhập, vì lúc đó đuôi link bị mất) */
export function captureSource() {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  const src = clean(params.get("src") || params.get("utm_source"));
  const ref = clean(params.get("ref"));
  if (!src && !ref) return;
  const path = window.location.pathname;
  void fetch(`${API_URL}/api/m/v`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visitor: visitorId(), src, ref, path }),
    keepalive: true,
  }).catch(() => undefined);
  // Giữ link đầu tiên; chỉ thay khi chưa có hoặc link cũ đã gửi về máy chủ rồi
  const old = read();
  if (!old || old.claimed?.length) write({ src, ref, at: new Date().toISOString(), path });
}

/* Gọi một lần sau khi đăng nhập. Trả về true nếu máy chủ vừa mở dùng thử từ link. */
export async function claimSource(userId: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const stored = read();
  if (!stored || (!stored.src && !stored.ref) || stored.claimed?.includes(userId)) return false;
  try {
    const response = await fetch(`${API_URL}/api/attribution`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ src: stored.src, ref: stored.ref, visitor: visitorId(), landed_at: stored.at, path: stored.path }),
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { trial?: unknown };
    write({ ...stored, claimed: [...(stored.claimed || []), userId] });
    return Boolean(data.trial);
  } catch {
    return false;
  }
}
