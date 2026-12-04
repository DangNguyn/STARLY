/*
 * Cộng đồng STARLY (bản thật, 04/12/2026): mọi thứ lưu trên máy chủ (backend/community.py,
 * supabase_community.sql). Không còn tài khoản và bài mẫu: chỉ bài của người dùng thật mới hiện.
 * Hồ sơ (tên, Gmail, ảnh đại diện, ảnh bìa) đọc thẳng từ tài khoản nên đổi ảnh là mọi nơi thấy ngay.
 *
 * Ô "Chia sẻ bài ôn" đọc flashcard, bộ câu hỏi, kế hoạch của chính người dùng qua các API sẵn có
 * (chỉ đọc, không gọi AI). Khi đăng, bài viết giữ một "bản chụp" nội dung lúc chia sẻ.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { API_URL } from "@/lib/api";

/* Bật mặc định (cả trên hosting, 03/12/2026). Muốn tạm ẩn thì đặt NEXT_PUBLIC_COMMUNITY=0 */
export const COMMUNITY_ENABLED = process.env.NEXT_PUBLIC_COMMUNITY !== "0";

export type Person = {
  id: string;
  name: string;
  short: string;
  color: string;
  email?: string;
  avatar?: string | null;
  banner?: string | null;
  school?: string;
  bio?: string;
  joined?: string;
  me?: boolean;
  /* Mình đang theo dõi người này */
  following?: boolean;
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

export type Comment = { id: string; by: Person; text: string; at: number };

export type PostType = "status" | "lesson" | "review" | "progress" | "share";

export type Post = {
  id: string;
  by: Person;
  at: number;
  type: PostType;
  subject: string;
  text: string;
  item?: Snapshot | null;
  review?: { pack: string; variant: string; stars: number; tags: string[] } | null;
  progress?: { done: number; total: number; streak: number; label: string } | null;
  /* Bài chia sẻ lại: bài gốc (null = bài gốc đã bị xoá) */
  orig?: Post | null;
  likes: number;
  liked: boolean;
  shares: number;
  saved: boolean;
  comments: Comment[];
};

export type ProfileInfo = {
  person: Person;
  stats: { posts: number; followers: number; following: number; friends: number };
  follows_me: boolean;
  is_friend: boolean;
};

/* Mã trang cá nhân của một người ("me" là chính mình) */
export function personId(p: Person) {
  return p.me ? "me" : p.id;
}

export const REPORT_REASONS = [
  "Sai kiến thức, gây hiểu nhầm",
  "Đăng tài liệu có bản quyền",
  "Đáp án bài thi đang diễn ra",
  "Spam, quảng cáo",
  "Xúc phạm, công kích",
];

/* ---------- Gọi máy chủ ---------- */

type Row = Record<string, unknown>;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}/api/community${path}`, {
    cache: "no-store",
    ...init,
    headers: init?.body ? { "Content-Type": "application/json", ...(init?.headers || {}) } : init?.headers,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = (result as Row)?.detail;
    throw new Error(typeof detail === "string" ? detail : "Không kết nối được Cộng đồng, thử lại nhé.");
  }
  return ((result as Row)?.data ?? result) as T;
}

const time = (v: unknown) => {
  const t = typeof v === "number" ? v : Date.parse(String(v || ""));
  return Number.isFinite(t) ? t : Date.now();
};

function toPost(raw: Row): Post {
  const post = raw as unknown as Post & { at: unknown; comments: (Comment & { at: unknown })[]; orig?: Row | null };
  return {
    ...post,
    at: time(post.at),
    comments: (post.comments || []).map((c) => ({ ...c, at: time(c.at) })),
    orig: post.orig ? toPost(post.orig as Row) : post.orig === null ? null : undefined,
  };
}

export type FeedQuery = { tab?: string; subject?: string; author?: string };

export async function fetchFeed(query: FeedQuery = {}, before?: number): Promise<Post[]> {
  const params = new URLSearchParams();
  if (query.tab && query.tab !== "all") params.set("tab", query.tab);
  if (query.subject) params.set("subject", query.subject);
  if (query.author) params.set("author", query.author);
  if (before) params.set("before", new Date(before).toISOString());
  const rows = await call<Row[]>(`/feed?${params.toString()}`);
  return rows.map(toPost);
}

export type NewPost = {
  type: PostType;
  subject: string;
  text: string;
  item?: Snapshot;
  review?: Post["review"];
  progress?: Post["progress"];
  orig_id?: string;
  /* Bỏ qua, giữ cho chỗ gọi cũ (máy chủ tự lấy người đăng) */
  by?: unknown;
};

export async function addPost(post: NewPost): Promise<Post> {
  const { by: _ignored, ...body } = post;
  void _ignored;
  const created = await call<Row>("/posts", { method: "POST", body: JSON.stringify(body) });
  bumpSubjects(post.subject);
  return toPost(created);
}

export const removePost = (id: string) => call(`/posts/${id}`, { method: "DELETE" });
export const toggleLike = (id: string) => call<{ liked: boolean; likes: number }>(`/posts/${id}/like`, { method: "POST" });
export const toggleSave = (id: string) => call<{ saved: boolean }>(`/posts/${id}/save`, { method: "POST" });
export const reportPost = (id: string, reason: string) => call(`/posts/${id}/report`, { method: "POST", body: JSON.stringify({ reason }) });
export const removeComment = (id: string) => call(`/comments/${id}`, { method: "DELETE" });

export async function addComment(id: string, text: string): Promise<Comment> {
  const c = await call<Row>(`/posts/${id}/comments`, { method: "POST", body: JSON.stringify({ text }) });
  return { ...(c as unknown as Comment), at: time(c.at) };
}

export const toggleFollow = (personIdOrMe: string) => call<{ following: boolean }>(`/people/${personIdOrMe}/follow`, { method: "POST" });
export const searchPeople = (q: string) => call<Person[]>(`/people/search?q=${encodeURIComponent(q)}`);
export const fetchProfile = (pid: string) => call<ProfileInfo>(`/people/${pid}`);
export const fetchConnections = (pid: string, kind: "friends" | "following" | "followers") => call<Person[]>(`/people/${pid}/connections?kind=${kind}`);
export const fetchSuggestions = () => call<Person[]>("/suggestions");
export const fetchTrends = () => call<{ subject: string; posts: number }[]>("/trends");

/* ---------- Danh sách bài cho một trang (bảng tin, trang cá nhân, đã lưu) ---------- */

export function usePosts(query: FeedQuery | null) {
  const key = query ? JSON.stringify(query) : "";
  const [state, setState] = useState<{ key: string; posts: Post[]; loading: boolean; error: string; more: boolean }>({
    key: "", posts: [], loading: true, error: "", more: false,
  });

  const load = useCallback(async (append = false, before?: number) => {
    if (!key) return;
    setState((s) => ({ ...s, key, loading: true, error: "", ...(append ? {} : { posts: s.key === key ? s.posts : [] }) }));
    try {
      const posts = await fetchFeed(JSON.parse(key) as FeedQuery, before);
      setState((s) => (s.key !== key ? s : { key, posts: append ? [...s.posts, ...posts.filter((p) => !s.posts.some((x) => x.id === p.id))] : posts, loading: false, error: "", more: posts.length >= 30 }));
    } catch (e) {
      setState((s) => (s.key !== key ? s : { ...s, loading: false, error: e instanceof Error ? e.message : "Không tải được bài viết." }));
    }
  }, [key]);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = useCallback((id: string, change: (p: Post) => Post) => {
    setState((s) => ({ ...s, posts: s.posts.map((p) => (p.id === id ? change(p) : p.orig?.id === id ? { ...p, orig: change(p.orig) } : p)) }));
  }, []);
  const drop = useCallback((id: string) => setState((s) => ({ ...s, posts: s.posts.filter((p) => p.id !== id) })), []);
  const prepend = useCallback((post: Post) => setState((s) => ({ ...s, posts: [post, ...s.posts.filter((p) => p.id !== post.id)] })), []);
  const loadMore = useCallback(() => {
    const last = state.posts[state.posts.length - 1];
    if (last) void load(true, last.at);
  }, [load, state.posts]);

  return {
    posts: state.key === key ? state.posts : [],
    loading: state.key !== key || state.loading,
    error: state.key === key ? state.error : "",
    more: state.more,
    reload: () => void load(),
    loadMore,
    patch,
    drop,
    prepend,
  };
}

/* ---------- Trạng thái nhỏ dùng ở thanh bên: đã xem chưa, các môn có bài ---------- */

const SEEN_KEY = "sp-community-seen";
type Store = { seen: boolean; subjects: string[] };
let store: Store = { seen: true, subjects: [] };
let started = false;
const listeners = new Set<() => void>();

function emit(next: Store) {
  store = next;
  listeners.forEach((listener) => listener());
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  try {
    store = { ...store, seen: window.localStorage.getItem(SEEN_KEY) === "1" };
  } catch {
    // bỏ qua
  }
  call<string[]>("/subjects")
    .then((subjects) => emit({ ...store, subjects }))
    .catch(() => undefined);
}

function bumpSubjects(subject: string) {
  if (subject && subject !== "Chung" && !store.subjects.includes(subject)) emit({ ...store, subjects: [...store.subjects, subject].sort() });
}

export function useCommunity(): Store {
  return useSyncExternalStore(
    (listener) => {
      start();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => store,
    () => store,
  );
}

export function markCommunitySeen() {
  try {
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // bỏ qua
  }
  if (!store.seen) emit({ ...store, seen: true });
}

/* ---------- Bài ôn thật của người dùng ---------- */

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
    out.push({ key: `mindmap:${str(p.id)}`, kind: "mindmap", id: str(p.id), title: `Mindmap môn ${subject}`, subject, count: 0, sub: `${subject} · mindmap cả môn` });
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

const MIN = 60_000;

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
