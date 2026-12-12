/*
 * Gói môn, gói nạp thêm, mã kích hoạt.
 *
 * Giá, số lượt và hạn mức do máy chủ quyết định (backend/billing.py). Trình duyệt chỉ hiển thị.
 * - Gói môn: thanh toán xong máy chủ gửi mã 6 ký tự vào Gmail; nhập mã (POST /redeem) mới cộng lượt.
 * - Gói nạp: thanh toán xong áp dụng ngay cho môn đã chọn.
 * - Mã dùng thử: nhập cùng ô với mã gói.
 *
 * NEXT_PUBLIC_BILLING_DEMO=true: dữ liệu giả trong bộ nhớ để xem giao diện khi chưa có backend.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export const BILLING_DEMO = process.env.NEXT_PUBLIC_BILLING_DEMO === "true";

export type Limits = { pages: number; files: number; sessions: number };
export type TrialLimits = Limits & { file_mb: number };

export type SubjectUsage = {
  exam_plan_id: string;
  name: string;
  used: Limits;
  limit: Limits;
  addons: number;
};

export type CodeInfo = {
  masked: string;
  product: string;
  name: string;
  created_at: string | null;
  expires_at: string | null;
  used: boolean;
};

export type Wallet = {
  credits: number;
  expires_at: string | null;
  purchases: number;
  has_access: boolean;
  trial?: boolean;
  trial_limits?: TrialLimits | null;
  subjects: SubjectUsage[];
  /* Chưa kích hoạt gói / dùng thử: trang chủ bị khoá, phải nhập mã */
  locked?: boolean;
  trial_offer?: { active: boolean; ends_at: string | null };
  codes?: CodeInfo[];
};

export type CourseCode = "course_1" | "course_3" | "course_5";
export type ProductCode = CourseCode | "addon_100";

export type Product = {
  code: CourseCode;
  name: string;
  price: number;
  credits: number;
  perCourse: number;
  save: number;
  badge?: string;
};

export type OrderRequest =
  | { product: CourseCode; use_voucher?: boolean }
  | { product: "addon_100"; exam_plan_id: string; quantity: number }
  | { product: `pack:${string}` }; // gói ôn soạn sẵn (backend/study_packs.py)

export type Order = {
  code: string;
  amount: number;
  status: "pending" | "paid" | "expired" | "review";
  qr_url: string | null;
  expires_at: string | null;
  /* BILLING_ALLOW_SIMULATE=true (chạy thử trên máy): dưới QR có thêm nút "Chạy thử: ngân hàng báo đã nhận tiền" */
  simulate?: boolean;
  /* Số tiền đã giảm nhờ phiếu đổi bằng sao */
  discount?: number;
};

export type RedeemResult = {
  kind: "course" | "trial";
  name?: string;
  added: number;
  credits: number;
  expires_at: string;
  /* Nhập mã dùng thử chung (vd STARLY): người thứ mấy / còn bao nhiêu lượt */
  promo?: { code: string; rank: number; left: number; max: number };
};

/* Giá hiển thị; máy chủ vẫn tự tính lại khi tạo đơn */
export const ADDON_PRICE = 29000;
export const ADDON_MAX_PER_SUBJECT = 2;
export const ADDON_STEP: Limits = { pages: 100, files: 2, sessions: 25 };
export const BASE_LIMITS: Limits = { pages: 300, files: 5, sessions: 50 };
export const TRIAL_LIMITS: TrialLimits = { pages: 30, files: 1, sessions: 5, file_mb: 20 };
export const TRIAL_DAYS = 7;
export const CODE_LENGTH = 6;

export const PRODUCTS: Product[] = [
  { code: "course_1", name: "Gói 1 môn", price: 59000, credits: 1, perCourse: 59000, save: 0 },
  { code: "course_3", name: "Gói 3 môn", price: 159000, credits: 3, perCourse: 53000, save: 18000, badge: "Phổ biến" },
  { code: "course_5", name: "Gói 5 môn", price: 259000, credits: 5, perCourse: 51800, save: 36000, badge: "Rẻ nhất" },
];

/* Siêu sale 12.12 (11/12/2026): gói môn giảm 50% trong ngày 12/12 giờ VN. Chỉ để HIỂN THỊ:
   số tiền thật do máy chủ tính khi tạo đơn (backend/billing.py course_price, cùng khung giờ). */
export const SALE = { start: Date.parse("2026-12-12T00:00:00+07:00"), end: Date.parse("2026-12-13T00:00:00+07:00"), percent: 50 };

/* Hết sale đúng 0h00 ngày 13/12 kể cả khi trang đang mở: gọi done() lúc sale kết thúc (để vẽ lại giá thường). */
export function onSaleEnd(done: () => void): () => void {
  const ms = SALE.end - Date.now();
  if (ms <= 0 || ms > 2 * 24 * 3600 * 1000) return () => {};
  const timer = window.setTimeout(done, ms + 300);
  return () => window.clearTimeout(timer);
}

export function saleOn(now: number = Date.now()): boolean {
  return now >= SALE.start && now < SALE.end;
}

export function priceOf(item: Product, now: number = Date.now()): { price: number; was: number | null; perCourse: number } {
  if (!saleOn(now)) return { price: item.price, was: null, perCourse: item.perCourse };
  const price = Math.floor((item.price * (100 - SALE.percent)) / 100 / 500) * 500;
  return { price, was: item.price, perCourse: Math.round(price / item.credits / 100) * 100 };
}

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

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function normalizeCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, CODE_LENGTH);
}

/* ---------- Dữ liệu giả khi chưa có backend (chỉ khi BILLING_DEMO) ---------- */

const demo = {
  wallet: {
    credits: 0,
    expires_at: null,
    purchases: 0,
    trial: false,
    locked: true,
    has_access: false,
    trial_offer: { active: true, ends_at: "2026-12-31" },
    codes: [],
    subjects: [],
  } as Wallet,
  pending: null as (OrderRequest & { code: string; amount: number }) | null,
  issued: [] as { code: string; product: CourseCode; used: boolean }[],
  trialUsed: false,
};

function demoCopy(): Wallet {
  const wallet = demo.wallet;
  wallet.codes = demo.issued.map((item) => ({
    masked: `••••${item.code.slice(-2)}`,
    product: item.product,
    name: PRODUCTS.find((p) => p.code === item.product)?.name ?? "",
    created_at: null,
    expires_at: null,
    used: item.used,
  }));
  wallet.locked = wallet.purchases === 0 && !wallet.trial;
  wallet.has_access = !wallet.locked;
  wallet.trial_offer = { active: !demo.trialUsed && wallet.purchases === 0, ends_at: "2026-12-31" };
  return JSON.parse(JSON.stringify(wallet)) as Wallet;
}

function demoCode(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: CODE_LENGTH }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
}

function demoPay(): string | null {
  const order = demo.pending;
  if (!order) return null;
  demo.pending = null;
  if (order.product === "addon_100") {
    const subject = demo.wallet.subjects.find((item) => item.exam_plan_id === order.exam_plan_id);
    if (subject) {
      subject.addons = Math.min(ADDON_MAX_PER_SUBJECT, subject.addons + order.quantity);
      subject.limit = limitsWith(subject.addons);
    }
    return null;
  }
  if (order.product.startsWith("pack:")) return null; // gói ôn soạn sẵn: không có mã kích hoạt
  const code = demoCode();
  demo.issued.push({ code, product: order.product as CourseCode, used: false });
  return code;
}

function demoRedeem(code: string): RedeemResult {
  const issued = demo.issued.find((item) => item.code === code);
  const expires = new Date();
  if (issued) {
    if (issued.used) throw new Error("Mã này đã được kích hoạt rồi.");
    issued.used = true;
    const product = PRODUCTS.find((p) => p.code === issued.product)!;
    expires.setMonth(expires.getMonth() + 6);
    demo.wallet = { ...demo.wallet, credits: demo.wallet.credits + product.credits, purchases: demo.wallet.purchases + 1, trial: false, expires_at: expires.toISOString() };
    return { kind: "course", name: product.name, added: product.credits, credits: demo.wallet.credits, expires_at: demo.wallet.expires_at as string };
  }
  if (code === "THU7NG") {
    if (demo.trialUsed || demo.wallet.purchases > 0) throw new Error("Tài khoản đã dùng thử hoặc đã kích hoạt gói.");
    demo.trialUsed = true;
    expires.setDate(expires.getDate() + TRIAL_DAYS);
    demo.wallet = { ...demo.wallet, credits: 1, trial: true, trial_limits: TRIAL_LIMITS, expires_at: expires.toISOString() };
    return { kind: "trial", added: 1, credits: 1, expires_at: demo.wallet.expires_at as string };
  }
  throw new Error("Mã không đúng. Xem lại mã trong Gmail.");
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

/* null = backend cũ chưa có API gói (404) và không bật chế độ demo */
/* Ví vừa tải lại: báo cho mọi nơi đang giữ ví (khung chính, nút Gói) cập nhật cùng lúc.
   (05/12/2026: nhập mã dùng thử ở bảng gói xong, khung chính vẫn giữ ví cũ nên lại hiện màn chọn gói) */
export const WALLET_EVENT = "sp-wallet";

function announceWallet(wallet: Wallet | null) {
  if (wallet && typeof window !== "undefined") window.dispatchEvent(new CustomEvent<Wallet>(WALLET_EVENT, { detail: wallet }));
  return wallet;
}

export async function fetchWallet(): Promise<Wallet | null> {
  if (BILLING_DEMO) return announceWallet(demoCopy());
  try {
    const result = await call<{ data: Wallet }>("/me");
    const wallet = result.data;
    // Backend cũ chỉ trả "locked": suy ra has_access để không khoá nhầm tài khoản đã kích hoạt gói
    if (typeof wallet.has_access !== "boolean") wallet.has_access = wallet.locked !== true;
    return announceWallet(wallet);
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 404) return null;
    if (status === undefined) throw new Error("Không kết nối được backend. Hãy kiểm tra backend (cổng 8000) đang chạy.");
    throw error;
  }
}

export async function createOrder(request: OrderRequest): Promise<Order> {
  if (BILLING_DEMO) {
    const code = `SP${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    const amount = request.product === "addon_100" ? ADDON_PRICE * request.quantity : priceOf(PRODUCTS.find((p) => p.code === request.product)!).price;
    demo.pending = { ...request, code, amount };
    return { code, amount, status: "pending", qr_url: null, expires_at: null, simulate: true };
  }
  const result = await call<{ data: Order }>("/orders", { method: "POST", body: JSON.stringify(request) });
  return result.data;
}

export async function fetchOrder(code: string): Promise<Order> {
  const result = await call<{ data: Order }>(`/orders/${encodeURIComponent(code)}`);
  return result.data;
}

/* Chạy ở máy: coi như ngân hàng báo đã nhận tiền. Gói môn trả về mã kích hoạt (trên hosting không có) */
export async function simulatePaid(code: string): Promise<string | null> {
  if (BILLING_DEMO) return demoPay();
  const result = await call<{ data: { activation_code?: string | null } }>(`/orders/${encodeURIComponent(code)}/simulate-paid`, {
    method: "POST",
  });
  return result.data.activation_code ?? null;
}

/* Nhập mã: mã gói đã mua hoặc mã dùng thử */
export async function redeemCode(code: string): Promise<RedeemResult> {
  const value = normalizeCode(code);
  if (BILLING_DEMO) return demoRedeem(value);
  const result = await call<{ data: RedeemResult }>("/redeem", { method: "POST", body: JSON.stringify({ code: value }) });
  return result.data;
}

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

export async function claimOrder(code: string, token: string): Promise<{ added: number }> {
  const result = await call<{ data: { added?: number } }>(`/orders/${encodeURIComponent(code)}/claim`, {
    method: "POST",
    body: JSON.stringify({ token }),
  });
  return { added: result.data.added ?? 0 };
}
