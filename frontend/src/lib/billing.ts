/*
 * Gói môn và gói nạp thêm.
 *
 * Giá, số lượt và hạn mức do máy chủ quyết định (GET /api/billing/me, POST /api/billing/orders).
 * Trình duyệt chỉ hiển thị, không tự cộng lượt.
 *
 * Khi backend chưa có các API này: nếu NEXT_PUBLIC_BILLING_DEMO=true thì dùng dữ liệu giả
 * trong bộ nhớ để xem giao diện (bấm "Giả lập: đã nhận tiền"); không bật thì ẩn nút gói.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export const BILLING_DEMO = process.env.NEXT_PUBLIC_BILLING_DEMO === "true";

export type Limits = { pages: number; files: number; sessions: number };

export type SubjectUsage = {
  exam_plan_id: string;
  name: string;
  used: Limits;
  limit: Limits;
  addons: number;
};

export type TrialLimits = { pages: number; files: number; sessions: number; file_mb: number };

export type Wallet = {
  credits: number;
  expires_at: string | null;
  purchases: number;
  trial?: boolean;
  trial_limits?: TrialLimits | null;
  subjects: SubjectUsage[];
};

export type ProductCode = "course_1" | "course_3" | "course_5" | "addon_100";

export type Product = {
  code: ProductCode;
  name: string;
  price: number;
  credits: number;
  perCourse: number;
  save: number;
  badge?: string;
};

export type OrderRequest =
  | { product: Exclude<ProductCode, "addon_100"> }
  | { product: "addon_100"; exam_plan_id: string; quantity: number };

export type Order = {
  code: string;
  amount: number;
  status: "pending" | "paid" | "expired" | "review";
  qr_url: string | null;
  expires_at: string | null;
  /* Máy chủ bật BILLING_ALLOW_SIMULATE: hiện nút "Giả lập: đã nhận tiền" (chỉ để chạy thử) */
  simulate?: boolean;
};

export const TRIAL_LIMITS: TrialLimits = { pages: 30, files: 1, sessions: 5, file_mb: 20 };
export const TRIAL_DAYS = 7;

/* Giá hiển thị; máy chủ vẫn tự tính lại khi tạo đơn */
export const ADDON_PRICE = 29000;
export const ADDON_MAX_PER_SUBJECT = 2;
export const ADDON_STEP: Limits = { pages: 100, files: 2, sessions: 25 };
export const BASE_LIMITS: Limits = { pages: 300, files: 5, sessions: 50 };

export const PRODUCTS: Product[] = [
  { code: "course_1", name: "Gói 1 môn", price: 59000, credits: 1, perCourse: 59000, save: 0 },
  { code: "course_3", name: "Gói 3 môn", price: 159000, credits: 3, perCourse: 53000, save: 18000, badge: "Phổ biến" },
  { code: "course_5", name: "Gói 5 môn", price: 259000, credits: 5, perCourse: 51800, save: 36000, badge: "Rẻ nhất" },
];

export function limitsWith(addons: number): Limits {
  return {
    pages: BASE_LIMITS.pages + ADDON_STEP.pages * addons,
    files: BASE_LIMITS.files + ADDON_STEP.files * addons,
    sessions: BASE_LIMITS.sessions + ADDON_STEP.sessions * addons,
  };
}

export function formatVnd(amount: number): string {
  return `${amount.toLocaleString("vi-VN")}đ`;
}

export function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/* ---------- Dữ liệu giả khi chưa có backend (chỉ khi BILLING_DEMO) ---------- */

const demo = {
  wallet: {
    credits: 2,
    expires_at: "2027-04-15",
    purchases: 1,
    subjects: [
      {
        exam_plan_id: "demo-micro",
        name: "Kinh tế vi mô",
        used: { pages: 210, files: 3, sessions: 38 },
        limit: limitsWith(0),
        addons: 0,
      },
      {
        exam_plan_id: "demo-history",
        name: "Lịch sử Đảng",
        used: { pages: 148, files: 2, sessions: 18 },
        limit: limitsWith(0),
        addons: 0,
      },
    ],
  } as Wallet,
  pending: null as (OrderRequest & { code: string; amount: number }) | null,
  paidGuest: null as string | null,
};

function demoCopy(): Wallet {
  return JSON.parse(JSON.stringify(demo.wallet)) as Wallet;
}

function priceOf(request: OrderRequest): number {
  if (request.product === "addon_100") return ADDON_PRICE * request.quantity;
  return PRODUCTS.find((item) => item.code === request.product)?.price ?? 0;
}

/* Cộng quyền trong bộ nhớ, mô phỏng việc máy chủ làm khi webhook báo tiền vào */
export function demoConfirmPayment(): void {
  const order = demo.pending;
  if (!order) return;
  if (order.product === "addon_100") {
    const subject = demo.wallet.subjects.find((item) => item.exam_plan_id === order.exam_plan_id);
    if (subject) {
      subject.addons = Math.min(ADDON_MAX_PER_SUBJECT, subject.addons + order.quantity);
      subject.limit = limitsWith(subject.addons);
    }
  } else {
    const product = PRODUCTS.find((item) => item.code === order.product);
    demo.wallet.credits += product?.credits ?? 0;
    const expires = new Date();
    expires.setMonth(expires.getMonth() + 6);
    demo.wallet.expires_at = expires.toISOString().slice(0, 10);
  }
  demo.wallet.purchases += 1;
  demo.pending = { ...order, code: `${order.code}-paid` };
}

/* ---------- Gọi API ---------- */

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}/api/billing${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.detail || "Có lỗi xảy ra, vui lòng thử lại.") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return data as T;
}

/* null = chưa có API gói (backend cũ) và không bật chế độ demo: giao diện ẩn nút gói */
export async function fetchWallet(): Promise<Wallet | null> {
  try {
    const result = await call<{ data: Wallet }>("/me");
    return result.data;
  } catch (error) {
    if (BILLING_DEMO) return demoCopy();
    const status = (error as { status?: number }).status;
    if (status === 404) return null;
    if (status === undefined) throw new Error("Không kết nối được backend. Hãy kiểm tra backend (cổng 8000) đang chạy.");
    throw error;
  }
}

export async function createOrder(request: OrderRequest): Promise<Order> {
  if (BILLING_DEMO) {
    const code = `SP${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const amount = priceOf(request);
    demo.pending = { ...request, code, amount };
    return { code, amount, status: "pending", qr_url: null, expires_at: null };
  }
  const result = await call<{ data: Order }>("/orders", { method: "POST", body: JSON.stringify(request) });
  return result.data;
}

export async function fetchOrder(code: string): Promise<Order> {
  if (BILLING_DEMO) {
    const paid = demo.pending?.code === `${code}-paid`;
    return { code, amount: demo.pending?.amount ?? 0, status: paid ? "paid" : "pending", qr_url: null, expires_at: null };
  }
  const result = await call<{ data: Order }>(`/orders/${encodeURIComponent(code)}`);
  return result.data;
}

/* Giả lập ngân hàng báo đã nhận tiền (máy chủ chỉ cho khi BILLING_ALLOW_SIMULATE=true) */
export async function simulatePaid(code: string): Promise<void> {
  if (BILLING_DEMO) {
    demoConfirmPayment();
    return;
  }
  await call(`/orders/${encodeURIComponent(code)}/simulate-paid`, { method: "POST" });
}

/* ---------- Mua ở màn đăng nhập (chưa có tài khoản) ---------- */

export type GuestOrder = Order & { claim_token: string };

export async function createGuestOrder(product: Exclude<ProductCode, "addon_100">): Promise<GuestOrder> {
  if (BILLING_DEMO) {
    const order = await createOrder({ product });
    return { ...order, claim_token: "demo" };
  }
  const result = await call<{ data: GuestOrder }>("/guest/orders", { method: "POST", body: JSON.stringify({ product }) });
  return result.data;
}

export async function fetchGuestOrder(code: string, token: string): Promise<Order> {
  if (BILLING_DEMO) return fetchOrder(code);
  const result = await call<{ data: Order }>(`/guest/orders/${encodeURIComponent(code)}?token=${encodeURIComponent(token)}`);
  return result.data;
}

export async function simulateGuestPaid(code: string, token: string): Promise<void> {
  if (BILLING_DEMO) {
    demo.paidGuest = code;
    return;
  }
  await call(`/guest/orders/${encodeURIComponent(code)}/simulate-paid?token=${encodeURIComponent(token)}`, { method: "POST" });
}

/* Đăng nhập xong: gắn đơn đã trả vào tài khoản, máy chủ cộng lượt và gửi thư hoá đơn */
export async function claimOrder(code: string, token: string): Promise<{ added: number }> {
  if (BILLING_DEMO) {
    if (demo.paidGuest === code) demoConfirmPayment();
    demo.paidGuest = null;
    return { added: 0 };
  }
  const result = await call<{ data: { added?: number } }>(`/orders/${encodeURIComponent(code)}/claim`, {
    method: "POST",
    body: JSON.stringify({ token }),
  });
  return { added: result.data.added ?? 0 };
}

/* Kích hoạt bản dùng thử bằng mã SP-XXXXX */
export async function redeemTrial(code: string): Promise<{ credits: number; expires_at: string }> {
  if (BILLING_DEMO) {
    const expires = new Date();
    expires.setDate(expires.getDate() + TRIAL_DAYS);
    demo.wallet = { ...demo.wallet, credits: 1, purchases: 0, trial: true, trial_limits: TRIAL_LIMITS, expires_at: expires.toISOString().slice(0, 10) };
    return { credits: 1, expires_at: demo.wallet.expires_at as string };
  }
  const result = await call<{ data: { credits: number; expires_at: string } }>("/trial", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  return result.data;
}

/* ---------- Lựa chọn ở màn đăng nhập, dùng sau khi đăng nhập xong ---------- */

export type PurchaseIntent =
  | { kind: "pack"; product: Exclude<ProductCode, "addon_100"> }
  | { kind: "trial"; code: string }
  | { kind: "claim"; product: Exclude<ProductCode, "addon_100">; code: string; token: string };

const INTENT_KEY = "sp-buy-intent";
const INTENT_MAX_AGE = 24 * 60 * 60 * 1000;

export function savePurchaseIntent(intent: PurchaseIntent): void {
  try {
    window.localStorage.setItem(INTENT_KEY, JSON.stringify({ ...intent, at: Date.now() }));
  } catch {
    /* trình duyệt chặn lưu trữ: người dùng mua lại sau khi đăng nhập */
  }
}

export function peekPurchaseIntent(): PurchaseIntent | null {
  try {
    const raw = window.localStorage.getItem(INTENT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as PurchaseIntent & { at?: number };
    if (!data.at || Date.now() - data.at > INTENT_MAX_AGE) {
      window.localStorage.removeItem(INTENT_KEY);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function clearPurchaseIntent(): void {
  try {
    window.localStorage.removeItem(INTENT_KEY);
  } catch {
    /* bỏ qua */
  }
}
