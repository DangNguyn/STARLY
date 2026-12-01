/*
 * Gói ôn sẵn (bản giao diện).
 *
 * Nhóm Starly soạn sẵn gói ôn cho từng môn. Hiện bán một gói: 2 tuần, 39.000đ.
 * Kích hoạt gói gọi backend (POST /api/study-packs/{id}/activate, backend/study_packs.py): máy chủ sao chép
 * 4 buổi + 60 câu soạn sẵn thành một môn của người dùng (exam_plans.source = "study_pack", chỉ kiểm tra 1 lần).
 * Thanh toán thật (đơn SePay) CHƯA có: máy chủ chỉ cho kích hoạt khi chạy trên máy (giả lập thanh toán).
 * Danh mục, đánh giá, gia hạn vẫn là dữ liệu giao diện lưu trên trình duyệt.
 *
 * Quy ước đã chốt:
 *  - Thời hạn tính từ lúc thanh toán; mở khoá tất cả buổi ngay, học nhanh chậm tuỳ người dùng.
 *  - Nhắc trước khi hết hạn 2 ngày.
 *  - Hết hạn: vẫn xem lại phần đã học, không học buổi mới được nữa.
 *  - Người mua không bị trừ lượt tạo môn, AI không tạo lại nội dung.
 */
import { useSyncExternalStore } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

/* Bật trên máy (npm run dev). Trên hosting chỉ bật khi đặt NEXT_PUBLIC_STUDY_PACKS=1 */
export const STUDY_PACKS_ENABLED =
  process.env.NEXT_PUBLIC_STUDY_PACKS === "1" || process.env.NODE_ENV !== "production";

export const WARN_DAYS = 2;
export const RENEW_PRICE = 15000;
export const RENEW_DAYS = 7;

/* [số chương, tên chương, số buổi, số câu hỏi] */
export type PackRow = [string, string, number, number];

export type PackVariant = {
  key: string;
  weeks: number;
  label: string;
  tier: string;
  sessions: number;
  questions: number;
  price: number;
  fit: string;
  perks: string[];
  rows: PackRow[];
  popular?: boolean;
};

export type StudyPack = {
  id: string;
  code: string;
  tint: string;
  name: string;
  version: string;
  chapters: number;
  rating: number;
  reviewCount: number;
  sold: number;
  badge?: string;
  soon?: boolean;
  variants: PackVariant[];
  defaultVariant: number;
};

export type PackReview = {
  id: string;
  packId: string;
  name: string;
  school?: string;
  variant: string;
  stars: number;
  done: number;
  total: number;
  daysAgo: number;
  tags: string[];
  text: string;
  helpful: number;
  mine?: boolean;
};

export const PACKS: StudyPack[] = [
  {
    id: "lich-su-dang",
    code: "LSĐ",
    tint: "#fdecec",
    name: "Lịch sử Đảng Cộng sản Việt Nam",
    version: "Giáo trình 2021",
    chapters: 3,
    rating: 4.7,
    reviewCount: 3,
    sold: 212,
    badge: "Bán chạy",
    defaultVariant: 0,
    variants: [
      {
        key: "2w", weeks: 2, label: "2 tuần", tier: "Gói tiêu chuẩn", sessions: 4, questions: 60, price: 39000,
        fit: "Ôn đủ 3 chương trong 2 tuần · mỗi tuần 2 buổi",
        perks: ["Đủ 3 chương của giáo trình", "Mỗi tuần 2 buổi, mỗi buổi 15 câu", "Flashcard đủ mốc và khái niệm", "1 mindmap toàn môn"],
        rows: [
          ["1", "Chương 1: Đảng ra đời và lãnh đạo đấu tranh giành chính quyền (1930–1945)", 1, 15],
          ["2", "Chương 2 (I): Kháng chiến chống thực dân Pháp (1945–1954)", 1, 15],
          ["3", "Chương 2 (II): Kháng chiến chống Mỹ, thống nhất đất nước (1954–1975)", 1, 15],
          ["4", "Chương 3: Cả nước đi lên CNXH và công cuộc đổi mới (1975–nay)", 1, 15],
        ],
      },
    ],
  },
];

const SAMPLE_REVIEWS: PackReview[] = [
  { id: "r1", packId: "lich-su-dang", name: "Minh Anh", school: "UEH", variant: "2w", stars: 5, done: 4, total: 4, daysAgo: 2, tags: ["Sát giáo trình", "Câu hỏi sát đề"], text: "Học đúng 2 tuần là xong, câu hỏi cuối buổi giống đề giữa kỳ của lớp mình tới 70%. Phần mốc thời gian có flashcard nên nhớ nhanh.", helpful: 24 },
  { id: "r4", packId: "lich-su-dang", name: "Khoa Lê", school: "UEH", variant: "2w", stars: 4, done: 3, total: 4, daysAgo: 12, tags: ["Câu hỏi sát đề"], text: "Ổn, buổi chương 3 hơi dài, mình chia ra học 2 tối. Nhắc học qua Gmail khá tiện.", helpful: 5 },
  { id: "r5", packId: "lich-su-dang", name: "Thu Hà", school: "NEU", variant: "2w", stars: 5, done: 4, total: 4, daysAgo: 15, tags: ["Dễ hiểu", "Đáng tiền"], text: "Rẻ hơn mua đề cương ngoài tiệm mà có cả câu hỏi luyện tập, làm sai còn được giải thích.", helpful: 7 },
];

export const REVIEW_CRITERIA: [string, number][] = [
  ["Sát giáo trình", 4.9],
  ["Dễ hiểu", 4.7],
  ["Câu hỏi sát đề", 4.8],
  ["Đáng tiền", 4.8],
];

export const REVIEW_TAGS = ["Sát giáo trình", "Dễ hiểu", "Câu hỏi sát đề", "Đáng tiền", "Ngắn gọn", "Cần thêm đề"];

/* ---------- Gói đã mua (lưu trên trình duyệt) ---------- */

export type OwnedPack = {
  packId: string;
  variant: string;
  boughtAt: number;
  expiresAt: number;
  sessions: number;
  done: number;
  /* Môn đã tạo trên máy chủ khi kích hoạt (mở học ở /study-plans/{id}) */
  examPlanId?: string;
};

type Store = { owned: OwnedPack[]; myReviews: PackReview[]; seen: boolean };

const STORAGE_KEY = "sp-study-packs-demo";
const DAY = 24 * 60 * 60 * 1000;
const EMPTY: Store = { owned: [], myReviews: [], seen: false };

let store: Store | null = null;
const listeners = new Set<() => void>();

function load(): Store {
  if (store) return store;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    store = raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
  } catch {
    store = EMPTY;
  }
  return store as Store;
}

function save(next: Store) {
  store = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Trình duyệt chặn lưu: vẫn chạy trong phiên này
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePackStore(): Store {
  return useSyncExternalStore(subscribe, load, () => EMPTY);
}

export function findPack(id: string) {
  return PACKS.find((p) => p.id === id);
}

export function findVariant(pack: StudyPack, key: string) {
  return pack.variants.find((v) => v.key === key);
}

export function markPacksSeen() {
  if (!load().seen) save({ ...load(), seen: true });
}

export function ownedOf(s: Store, packId: string) {
  return s.owned.find((o) => o.packId === packId);
}

export function renewPack(packId: string) {
  save({
    ...load(),
    owned: load().owned.map((o) =>
      o.packId === packId ? { ...o, expiresAt: Math.max(o.expiresAt, Date.now()) + RENEW_DAYS * DAY } : o
    ),
  });
}

/* Chỉ để xem thử giao diện: dời ngày hết hạn */
export function simulateExpiry(packId: string, daysLeft: number) {
  save({
    ...load(),
    owned: load().owned.map((o) => (o.packId === packId ? { ...o, expiresAt: Date.now() + daysLeft * DAY - 60_000 } : o)),
  });
}

export function removeOwned(packId: string) {
  save({ ...load(), owned: load().owned.filter((o) => o.packId !== packId) });
}

export function addReview(review: Omit<PackReview, "id" | "mine" | "helpful" | "daysAgo">) {
  const rest = load().myReviews.filter((r) => r.packId !== review.packId);
  save({ ...load(), myReviews: [{ ...review, id: `me-${Date.now()}`, helpful: 0, daysAgo: 0, mine: true }, ...rest] });
}

export function reviewsOf(s: Store, packId: string): PackReview[] {
  return [...s.myReviews.filter((r) => r.packId === packId), ...SAMPLE_REVIEWS.filter((r) => r.packId === packId)];
}

/* ---------- Thời hạn ---------- */

export type PackState = "active" | "warn" | "expired";

export function daysLeft(o: OwnedPack, now = Date.now()) {
  return Math.ceil((o.expiresAt - now) / DAY);
}

export function packState(o: OwnedPack, now = Date.now()): PackState {
  const left = daysLeft(o, now);
  if (left <= 0) return "expired";
  return left <= WARN_DAYS ? "warn" : "active";
}

export function vnd(n: number) {
  return `${n.toLocaleString("vi-VN")}đ`;
}

export function fmtDate(ms: number) {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

/* ---------- Máy chủ ---------- */

type ServerPack = {
  pack_id: string;
  variant: string;
  exam_plan_id: string;
  activated_at: string;
  expires_at: string;
  sessions?: number;
  done?: number;
};

function fromServer(p: ServerPack, prev?: OwnedPack): OwnedPack {
  const pack = findPack(p.pack_id);
  const variant = pack ? findVariant(pack, p.variant) : undefined;
  return {
    packId: p.pack_id,
    variant: p.variant,
    boughtAt: Date.parse(p.activated_at) || Date.now(),
    expiresAt: Date.parse(p.expires_at) || Date.now(),
    sessions: p.sessions ?? prev?.sessions ?? variant?.sessions ?? 0,
    done: p.done ?? prev?.done ?? 0,
    examPlanId: p.exam_plan_id,
  };
}

async function readError(res: Response, fallback: string) {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") return body.detail;
  } catch {
    // không phải JSON
  }
  return fallback;
}

/* Kích hoạt gói trên máy chủ (đã thanh toán). Trả gói đã lưu vào kho trên trình duyệt. */
export async function activatePack(pack: StudyPack, variant: PackVariant): Promise<OwnedPack> {
  const res = await fetch(`${API_URL}/api/study-packs/${encodeURIComponent(pack.id)}/activate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ variant: variant.key }),
  });
  if (!res.ok) throw new Error(await readError(res, "Chưa kích hoạt được gói, hãy thử lại."));
  const body = await res.json();
  const prev = ownedOf(load(), pack.id);
  const owned = fromServer(body.data as ServerPack, prev);
  save({ ...load(), owned: [...load().owned.filter((o) => o.packId !== pack.id), owned] });
  return owned;
}

/* Đồng bộ "Gói của tôi" theo máy chủ (giữ gói giả lập cũ nếu máy chủ chưa có bảng). */
export async function syncOwnedPacks() {
  try {
    const res = await fetch(`${API_URL}/api/study-packs/mine`);
    if (!res.ok) return;
    const body = await res.json();
    if (body.setup_required) return;
    const list = (body.data || []) as ServerPack[];
    const current = load().owned;
    save({ ...load(), owned: list.map((p) => fromServer(p, current.find((o) => o.packId === p.pack_id))) });
  } catch {
    // mất mạng: giữ dữ liệu đang có
  }
}

/* Trang học của gói (môn trên máy chủ) */
export function packLearnHref(o: OwnedPack) {
  return o.examPlanId ? `/study-plans/${encodeURIComponent(o.examPlanId)}` : null;
}
