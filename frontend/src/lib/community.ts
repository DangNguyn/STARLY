/*
 * Cộng đồng (bản giao diện).
 *
 * Đã nối thật: ô "Chia sẻ bài ôn" đọc flashcard, bộ câu hỏi và kế hoạch ôn thi của chính người dùng
 * qua các API sẵn có (chỉ đọc, không gọi AI, không tốn chi phí). Khi đăng, bài viết giữ một
 * "bản chụp" nội dung lúc chia sẻ.
 *
 * Còn là bản demo: bảng tin, tim, bình luận, chia sẻ lại, lưu, theo dõi, báo cáo chỉ lưu trên
 * trình duyệt (localStorage); bài mẫu của người khác là dữ liệu giả. Khi làm backend sẽ thay
 * bằng các bảng community_posts / post_likes / post_comments / post_reports.
 */
import { useSyncExternalStore } from "react";
import { API_URL } from "@/lib/api";

/* Bật mặc định (cả trên hosting, 03/12/2026). Muốn tạm ẩn thì đặt NEXT_PUBLIC_COMMUNITY=0 */
export const COMMUNITY_ENABLED = process.env.NEXT_PUBLIC_COMMUNITY !== "0";

export type Person = {
  id?: string;
  name: string;
  short: string;
  color: string;
  school?: string;
  note?: string;
  me?: boolean;
  /* Phần dưới chỉ dùng cho trang cá nhân (dữ liệu mẫu) */
  major?: string;
  bio?: string;
  streak?: number;
  joined?: string;
  followsMe?: boolean;
  friends?: string[];
};

export type ShareKind = "flash" | "quiz" | "mindmap";

/* Một bài ôn của người dùng có thể chia sẻ (lấy từ dữ liệu thật) */
export type Shareable = {
  key: string;
  kind: ShareKind;
  id: string;
  title: string;
  sub: string;
  subject: string;
  count: number;
  cards?: { front: string; back: string }[];
};

/* Nội dung được chụp lại lúc đăng */
export type Snapshot = {
  kind: ShareKind;
  title: string;
  sub: string;
  count: number;
  cards?: { front: string; back: string }[];
  questions?: { text: string; options: string[] }[];
};

export type Comment = { by: Person; text: string; at: number };

export type PostType = "status" | "lesson" | "review" | "progress" | "share";

export type Post = {
  id: string;
  by: Person;
  at: number;
  type: PostType;
  subject: string;
  text: string;
  item?: Snapshot;
  review?: { pack: string; variant: string; stars: number; tags: string[] };
  progress?: { done: number; total: number; streak: number; label: string };
  orig?: Post;
  likes: number;
  liked: boolean;
  shares: number;
  saved: boolean;
  comments: Comment[];
};

export const PEOPLE: Person[] = [
  { id: "minh-anh", name: "Minh Anh", short: "MA", color: "#e0457b", school: "UEH", note: "Top đóng góp môn Lịch sử Đảng", major: "Kế toán · K48", bio: "Thích làm flashcard mốc thời gian ✨", streak: 14, joined: "10/2026", followsMe: true, friends: ["me", "gia-bao", "thu-ha", "bao-ngoc", "tuong-vy"] },
  { id: "gia-bao", name: "Gia Bảo", short: "GB", color: "#22a06b", school: "UEH", note: "Chuỗi học 21 ngày", major: "Tài chính · K49", bio: "Chuỗi học 21 ngày, chưa bỏ buổi nào 🔥", streak: 21, joined: "09/2026", followsMe: true, friends: ["me", "minh-anh", "khoa-le", "hoang-phuc"] },
  { id: "thu-ha", name: "Thu Hà", short: "TH", color: "#9a6400", school: "NEU", note: "Hay chia sẻ flashcard", major: "Kinh tế học · K66", bio: "Chia sẻ flashcard mỗi tuần", streak: 9, joined: "10/2026", friends: ["minh-anh", "bao-ngoc"] },
  { id: "khoa-le", name: "Khoa Lê", short: "KL", color: "#4a4fb8", school: "UEH", note: "Kinh tế vi mô", major: "Marketing · K49", bio: "Đang vật lộn với Kinh tế vi mô 😵", streak: 3, joined: "11/2026", followsMe: true, friends: ["me", "gia-bao", "hoang-phuc"] },
  { id: "bao-ngoc", name: "Bảo Ngọc", short: "BN", color: "#c42a63", school: "HCMUS", note: "Mindmap là chân ái", major: "Khoa học máy tính · K23", bio: "Mindmap là chân ái", streak: 6, joined: "11/2026", friends: ["minh-anh", "thu-ha"] },
  { id: "hoang-phuc", name: "Hoàng Phúc", short: "HP", color: "#4566d1", school: "UEH", note: "Luật", major: "Luật · K49", bio: "", streak: 2, joined: "11/2026", friends: ["gia-bao", "khoa-le"] },
  { id: "tuong-vy", name: "Tường Vy", short: "TV", color: "#2b8a8a", school: "UEH", note: "Tư tưởng HCM", major: "Quản trị · K48", bio: "Ôn thi cùng nhau nhé!", streak: 11, joined: "10/2026", followsMe: true, friends: ["me", "minh-anh"] },
];

/* Mã trang cá nhân của một người ("me" là chính mình) */
export function personId(p: Person) {
  if (p.me) return "me";
  return p.id || PEOPLE.find((x) => x.name === p.name)?.id || "";
}

export function findPerson(id: string) {
  return PEOPLE.find((p) => p.id === id);
}

/* Bạn bè = theo dõi lẫn nhau (bản demo). Với chính mình: người mình theo dõi và cũng theo dõi lại mình */
export function friendIds(id: string, following: string[]): string[] {
  if (id === "me") return PEOPLE.filter((p) => p.followsMe && following.includes(p.name)).map((p) => p.id as string);
  const p = findPerson(id);
  return (p?.friends || []).filter((f) => f !== "me" || (p?.followsMe && following.includes(p.name)));
}

export function followingIds(id: string, following: string[]): string[] {
  if (id === "me") return PEOPLE.filter((p) => following.includes(p.name)).map((p) => p.id as string);
  return findPerson(id)?.friends || [];
}

export const REPORT_REASONS = [
  "Sai kiến thức, gây hiểu nhầm",
  "Đăng tài liệu có bản quyền",
  "Đáp án bài thi đang diễn ra",
  "Spam, quảng cáo",
  "Xúc phạm, công kích",
];

const MIN = 60_000;

function seed(now: number): Post[] {
  const [ma, gb, th, kl, bn, , tv] = PEOPLE;
  const base = { liked: false, saved: false };
  return [
    {
      ...base, id: "s1", by: ma, at: now - 12 * MIN, type: "lesson", subject: "Lịch sử Đảng", likes: 48, shares: 9,
      text: "Mình tổng hợp mốc sự kiện chương 1 thành flashcard, ai ôn giữa kỳ thì lưu về học nhé. Mấy mốc tháng 10/1930 với 5/1941 hay ra lắm 🙌",
      item: {
        kind: "flash", title: "Flashcard mốc sự kiện 1930–1945", sub: "Lịch sử Đảng", count: 24,
        cards: [
          { front: "3/2/1930", back: "Hội nghị thành lập Đảng" },
          { front: "10/1930", back: "Luận cương chính trị" },
          { front: "5/1941", back: "Hội nghị Trung ương 8" },
          { front: "19/8/1945", back: "Khởi nghĩa giành chính quyền ở Hà Nội" },
        ],
      },
      comments: [
        { by: gb, text: "Cảm ơn bạn, đúng lúc mình đang ôn chương này!", at: now - 8 * MIN },
        { by: th, text: "Thêm mốc 2/1951 Đại hội II nữa là đủ bộ 😄", at: now - 5 * MIN },
      ],
    },
    {
      ...base, id: "s2", by: gb, at: now - 40 * MIN, type: "progress", subject: "Lịch sử Đảng", likes: 112, shares: 2,
      text: "Xong gói 2 tuần rồi! 14 ngày liên tục không bỏ buổi nào, mai thi rồi chúc mình may mắn 🍀",
      progress: { done: 32, total: 32, streak: 14, label: "Gói ôn sẵn Lịch sử Đảng · 2 tuần" },
      comments: [{ by: ma, text: "Chúc thi tốt nha!!", at: now - 30 * MIN }],
    },
    {
      ...base, id: "s3", by: th, at: now - 95 * MIN, type: "review", subject: "Lịch sử Đảng", likes: 31, shares: 4,
      text: "Rẻ hơn mua đề cương ngoài tiệm mà có cả câu hỏi luyện tập, làm sai còn được giải thích. Chương 3 hơi dài nhưng chia nhỏ ra học là ổn.",
      review: { pack: "Lịch sử Đảng Cộng sản Việt Nam", variant: "Gói 2 tuần", stars: 5, tags: ["Dễ hiểu", "Đáng tiền"] },
      comments: [],
    },
    {
      ...base, id: "s4", by: kl, at: now - 180 * MIN, type: "status", subject: "Kinh tế vi mô", likes: 7, shares: 0,
      text: "Có ai giải thích giúp mình vì sao đường cung ngắn hạn của doanh nghiệp cạnh tranh hoàn hảo là phần MC nằm trên AVC không? Đọc hoài vẫn chưa thông 😵",
      comments: [{ by: ma, text: "Vì dưới AVC thì sản xuất lỗ nhiều hơn đóng cửa, nên doanh nghiệp thà đóng cửa. Trên AVC thì chọn sản lượng P = MC.", at: now - 150 * MIN }],
    },
    {
      ...base, id: "s5", by: bn, at: now - 300 * MIN, type: "lesson", subject: "Triết học", likes: 26, shares: 6,
      text: "Mindmap chương 2 mình vẽ lại cho dễ nhớ, 3 quy luật + 6 cặp phạm trù.",
      item: { kind: "mindmap", title: "Mindmap Triết học chương 2", sub: "Triết học · 18 nhánh", count: 0 },
      comments: [],
    },
    {
      ...base, id: "s6", by: tv, at: now - 1500 * MIN, type: "progress", subject: "Tư tưởng HCM", likes: 40, shares: 1,
      text: "Nửa chặng đường rồi 💪",
      progress: { done: 15, total: 30, streak: 11, label: "Tư tưởng Hồ Chí Minh" },
      comments: [],
    },
  ];
}

/* ---------- Kho lưu trên trình duyệt ---------- */

type Store = { posts: Post[]; following: string[]; seen: boolean };

const STORAGE_KEY = "sp-community-demo-v3";
const EMPTY: Store = { posts: [], following: [], seen: false };
let store: Store | null = null;
const listeners = new Set<() => void>();

function fresh(): Store {
  return { posts: seed(Date.now()), following: ["Minh Anh", "Gia Bảo"], seen: false };
}

function load(): Store {
  if (store) return store;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    store = raw ? { ...EMPTY, ...JSON.parse(raw) } : fresh();
  } catch {
    store = fresh();
  }
  return store as Store;
}

function save(next: Store) {
  store = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Không lưu được thì vẫn chạy trong phiên này
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCommunity(): Store {
  return useSyncExternalStore(subscribe, load, () => EMPTY);
}

function patchPost(id: string, change: (p: Post) => Post) {
  save({ ...load(), posts: load().posts.map((p) => (p.id === id ? change(p) : p)) });
}

export function markCommunitySeen() {
  if (!load().seen) save({ ...load(), seen: true });
}

export function resetCommunity() {
  save({ ...fresh(), seen: true });
}

export function addPost(post: Omit<Post, "id" | "at" | "likes" | "liked" | "shares" | "saved" | "comments">) {
  const full: Post = { ...post, id: `p${Date.now()}`, at: Date.now(), likes: 0, liked: false, shares: 0, saved: false, comments: [] };
  save({ ...load(), posts: [full, ...load().posts] });
}

export function toggleLike(id: string) {
  patchPost(id, (p) => ({ ...p, liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) }));
}

export function toggleSave(id: string) {
  patchPost(id, (p) => ({ ...p, saved: !p.saved }));
}

export function addComment(id: string, by: Person, text: string) {
  patchPost(id, (p) => ({ ...p, comments: [...p.comments, { by, text, at: Date.now() }] }));
}

export function countShare(id: string) {
  patchPost(id, (p) => ({ ...p, shares: p.shares + 1 }));
}

export function removePost(id: string) {
  save({ ...load(), posts: load().posts.filter((p) => p.id !== id) });
}

export function toggleFollow(name: string) {
  const f = load().following;
  save({ ...load(), following: f.includes(name) ? f.filter((x) => x !== name) : [...f, name] });
}

/* ---------- Bài ôn thật của người dùng ---------- */

type Row = Record<string, unknown>;

async function list(path: string): Promise<Row[]> {
  const response = await fetch(`${API_URL}${path}`, { cache: "no-store" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result?.detail || "Không tải được dữ liệu.");
  return Array.isArray(result?.data) ? result.data : [];
}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

export async function loadShareables(): Promise<Shareable[]> {
  const [subjects, plans, topics, cards, decks, quizzes] = await Promise.all([
    list("/api/subjects"),
    list("/api/exam-plans"),
    list("/api/topics").catch(() => []),
    list("/api/flashcards"),
    list("/api/flashcard-decks").catch(() => []),
    list("/api/quizzes").catch(() => []),
  ]);
  const subjectName = new Map<string, string>(subjects.map((s): [string, string] => [str(s.id), str(s.name)]));
  const planSubject = new Map<string, string>(plans.map((p): [string, string] => [str(p.id), subjectName.get(str(p.subject_id)) || str(p.title) || "Môn học"]));
  const topicPlan = new Map<string, string>((topics as Row[]).map((t): [string, string] => [str(t.id), str(t.exam_plan_id)]));
  const out: Shareable[] = [];

  // Flashcard: gom theo kế hoạch ôn thi (qua chủ đề) và theo bộ thẻ tự tải lên
  const groups = new Map<string, { title: string; subject: string; cards: { front: string; back: string }[]; kind: "plan" | "deck" }>();
  for (const deck of decks) groups.set(`deck:${str(deck.id)}`, { title: str(deck.name) || "Bộ thẻ", subject: "Chung", cards: [], kind: "deck" });
  for (const card of cards) {
    const deckId = str(card.deck_id);
    const planId = topicPlan.get(str(card.topic_id));
    const key = deckId ? `deck:${deckId}` : planId ? `plan:${planId}` : "";
    if (!key) continue;
    if (!groups.has(key) && planId) {
      const subject = planSubject.get(planId) || "Môn học";
      groups.set(key, { title: `Flashcard ${subject}`, subject, cards: [], kind: "plan" });
    }
    groups.get(key)?.cards.push({ front: str(card.front), back: str(card.back) });
  }
  for (const [key, g] of groups) {
    if (!g.cards.length) continue;
    out.push({
      key: `flash:${key}`, kind: "flash", id: key, title: g.title, subject: g.subject, count: g.cards.length,
      sub: `${g.kind === "deck" ? "Bộ thẻ tự tải" : g.subject} · ${g.cards.length} thẻ`,
      cards: g.cards.slice(0, 30),
    });
  }

  // Bộ câu hỏi đã tạo (bỏ bài chưa mở khoá)
  for (const q of quizzes) {
    if (q.is_unlocked === false) continue;
    const subject = str(q.subject_name) || planSubject.get(str(q.exam_plan_id)) || "Môn học";
    const count = Number(q.question_count) || 0;
    out.push({
      key: `quiz:${str(q.id)}`, kind: "quiz", id: str(q.id), title: str(q.title) || "Bộ câu hỏi", subject, count,
      sub: `${subject}${str(q.topic_name) ? ` · ${str(q.topic_name)}` : ""}${count ? ` · ${count} câu` : ""}`,
    });
  }

  // Mindmap: mỗi kế hoạch một mục (chỉ chia sẻ tên; không tạo mindmap mới để khỏi tốn AI)
  for (const p of plans) {
    const subject = planSubject.get(str(p.id)) || "Môn học";
    out.push({ key: `mindmap:${str(p.id)}`, kind: "mindmap", id: str(p.id), title: `Mindmap môn ${subject}`, subject, count: 0, sub: `${subject} · mindmap theo chương` });
  }
  return out;
}

/* Tên các môn người dùng đã tạo (để gắn môn cho bài viết) */
export async function loadSubjectNames(): Promise<string[]> {
  const rows = await list("/api/subjects");
  return Array.from(new Set(rows.map((r) => str(r.name).trim()).filter(Boolean)));
}

/* Lựa chọn có thể là mảng {key, text} hoặc object {A: "...", B: "..."} */
function optionTexts(options: unknown): string[] {
  if (Array.isArray(options)) return options.map((o) => (typeof o === "string" ? o : str((o as Row)?.text))).filter(Boolean);
  if (options && typeof options === "object") return Object.values(options as Row).map(str).filter(Boolean);
  return [];
}

/* Câu hỏi của một bộ (không có đáp án: API chỉ trả đề và lựa chọn) */
export async function loadQuizQuestions(quizId: string) {
  const rows = await list(`/api/quizzes/${quizId}/questions`);
  return rows.slice(0, 10).map((r) => ({
    text: str(r.question_text),
    options: optionTexts(r.options),
  }));
}

export function agoText(at: number, now: number) {
  const m = Math.max(0, Math.floor((now - at) / MIN));
  if (m < 1) return "vừa xong";
  if (m < 60) return `${m} phút`;
  if (m < 1440) return `${Math.floor(m / 60)} giờ`;
  return `${Math.floor(m / 1440)} ngày`;
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]).join("").toUpperCase() || "?";
}
