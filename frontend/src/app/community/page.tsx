"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCommunityFilters } from "@/components/community-filters";
import { tx } from "@/lib/i18n";
import { useCurrentUserName } from "@/lib/current-user";
import { useAuth } from "@/components/auth-provider";
import { Modal, btn, btnGhost, card, mini, useToast } from "@/components/study-pack-ui";
import { Avatar, KIND_ICON, PersonFace, PersonName, PostBody, SnapshotCard, TYPE_LABEL } from "@/components/community-ui";
import {
  COMMUNITY_ENABLED,
  REPORT_REASONS,
  addComment,
  addPost,
  agoText,
  fetchSuggestions,
  fetchTrends,
  initials,
  loadQuizQuestions,
  loadShareables,
  loadSubjectNames,
  markCommunitySeen,
  removeComment,
  removePost,
  reportPost,
  searchPeople,
  toggleFollow,
  toggleLike,
  toggleSave,
  usePosts,
  type Person,
  type Post,
  type PostType,
  type Shareable,
  type Snapshot,
} from "@/lib/community";

const errText = (e: unknown) => (e instanceof Error && e.message ? tx(e.message) : tx("Có lỗi xảy ra, vui lòng thử lại."));

export default function CommunityPage() {
  const userName = useCurrentUserName();
  const { user } = useAuth();
  const me: Person = useMemo(
    () => ({ id: user?.id || "me", name: userName || tx("Bạn"), short: initials(userName || "B"), color: "#5b7fe3", email: user?.email || "", me: true }),
    [userName, user?.id, user?.email],
  );
  const [now, setNow] = useState(() => Date.now());
  const { tab, subject, setTab, setSubject } = useCommunityFilters();
  const feed = usePosts(COMMUNITY_ENABLED ? { tab, subject } : null);
  const [composer, setComposer] = useState<PostType | null>(null);
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [sharing, setSharing] = useState<Post | null>(null);
  const [reporting, setReporting] = useState<Post | null>(null);
  const [preview, setPreview] = useState<Post | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [trends, setTrends] = useState<{ subject: string; posts: number }[]>([]);
  const [toastNode, toast] = useToast();

  useEffect(() => {
    if (!COMMUNITY_ENABLED) return;
    markCommunitySeen();
    fetchSuggestions().then(setPeople).catch(() => undefined);
    fetchTrends().then(setTrends).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!feed.loading) setNow(Date.now());
  }, [feed.loading]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menu]);

  if (!COMMUNITY_ENABLED) {
    return (
      <div className={`${card} mx-auto mt-10 max-w-lg p-8 text-center`}>
        <p className="text-[40px]">👥</p>
        <h1 className="mt-2 text-[24px] font-bold">{tx("Cộng đồng sắp ra mắt")}</h1>
        <p className="mt-2 text-[14.5px] text-[var(--sp-muted)]">{tx("Nơi chia sẻ bài ôn và tiến độ với các bạn cùng môn. Quay lại sau nhé!")}</p>
      </div>
    );
  }

  const posts = feed.posts.filter((p) => !hidden.includes(p.id));

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      toast(errText(e));
    }
  }

  function follow(person: Person) {
    void act(async () => {
      const { following } = await toggleFollow(person.id);
      const mark = (p: Post): Post => ({
        ...p,
        by: p.by.id === person.id ? { ...p.by, following } : p.by,
        orig: p.orig && p.orig.by.id === person.id ? { ...p.orig, by: { ...p.orig.by, following } } : p.orig,
      });
      feed.posts.forEach((p) => feed.patch(p.id, mark));
      setPeople((list) => list.map((x) => (x.id === person.id ? { ...x, following } : x)));
      toast(following ? tx("Đã theo dõi {0}", [person.name]) : tx("Đã bỏ theo dõi {0}", [person.name]));
    });
  }

  function like(p: Post) {
    feed.patch(p.id, (x) => ({ ...x, liked: !x.liked, likes: x.likes + (x.liked ? -1 : 1) }));
    void act(async () => {
      const r = await toggleLike(p.id);
      feed.patch(p.id, (x) => ({ ...x, liked: r.liked, likes: r.likes }));
    });
  }

  function save(p: Post) {
    void act(async () => {
      const r = await toggleSave(p.id);
      feed.patch(p.id, (x) => ({ ...x, saved: r.saved }));
      if (tab === "saved" && !r.saved) feed.drop(p.id);
      toast(r.saved ? tx("Đã lưu bài viết") : tx("Đã bỏ lưu"));
    });
  }

  function sendComment(id: string) {
    const text = (drafts[id] || "").trim();
    if (!text) return;
    setDrafts((d) => ({ ...d, [id]: "" }));
    void act(async () => {
      const c = await addComment(id, text);
      feed.patch(id, (x) => ({ ...x, comments: [...x.comments, c] }));
    });
  }

  function deleteComment(postId: string, commentId: string) {
    void act(async () => {
      await removeComment(commentId);
      feed.patch(postId, (x) => ({ ...x, comments: x.comments.filter((c) => c.id !== commentId) }));
    });
  }

  function renderPost(p: Post) {
    const label = TYPE_LABEL[p.type];
    const open = openComments[p.id];
    return (
      <article key={p.id} id={p.id} className={`${card} mb-4 px-[18px] pb-1.5 pt-4`}>
        <div className="flex items-start gap-3">
          <Avatar p={p.by} />
          <div className="min-w-0 flex-1">
            <PersonName p={p.by} className="text-[14.5px]" />
            {p.by.school && <span className="text-[12.5px] text-[var(--sp-muted)]"> · {p.by.school}</span>}
            {label && <span className={`ml-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-bold ${label[1]}`}>{tx(label[0])}</span>}
            {p.type === "share" && <span className="text-[12.5px] text-[var(--sp-muted)]"> {tx("đã chia sẻ một bài viết")}</span>}
            <p className="mt-0.5 text-[12.5px] text-[var(--sp-muted)]">
              {tx(agoText(p.at, now))} · 🌏 {tx("Công khai")} ·{" "}
              <span className="rounded-md bg-[var(--sp-lav)] px-1.5 text-[11.5px] font-bold text-[var(--sp-peri-dark)]">{tx(p.subject)}</span>
            </p>
          </div>
          <div className="relative">
            <button
              type="button"
              aria-label={tx("Tuỳ chọn")}
              className="h-8 w-8 rounded-lg text-[18px] text-[var(--sp-muted)] hover:bg-[var(--sp-lav)]"
              onClick={(e) => {
                e.stopPropagation();
                setMenu(menu === p.id ? null : p.id);
              }}
            >
              ⋯
            </button>
            {menu === p.id && (
              <div className="absolute right-0 top-9 z-10 w-[210px] rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-1.5 shadow-[3px_3px_0_var(--sp-purple-deep)]">
                {(p.by.me
                  ? [[tx("🗑 Xoá bài viết"), () => void act(async () => { await removePost(p.id); feed.drop(p.id); toast(tx("Đã xoá bài viết")); })]]
                  : [
                      [tx("🙈 Ẩn bài này"), () => { setHidden((h) => [...h, p.id]); toast(tx("Đã ẩn bài viết khỏi bảng tin của bạn")); }],
                      [tx("🚩 Báo cáo bài viết"), () => setReporting(p)],
                      [p.by.following ? tx("Bỏ theo dõi {0}", [p.by.name]) : tx("Theo dõi {0}", [p.by.name]), () => follow(p.by)],
                    ]
                ).map(([l, fn]) => (
                  <button key={l as string} type="button" onClick={fn as () => void} className="block w-full rounded-lg px-2.5 py-2 text-left text-[13.5px] font-semibold text-[var(--sp-text-2)] hover:bg-[var(--sp-lav)]">
                    {l as string}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <PostBody post={p} onPreview={setPreview} />
        {p.type === "share" && (
          <div className="mt-3 rounded-2xl border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface-2)] p-3.5">
            {p.orig ? (
              <>
                <div className="flex items-center gap-2.5">
                  <Avatar p={p.orig.by} size={34} />
                  <div>
                    <PersonName p={p.orig.by} className="text-[13.5px]" />
                    <p className="text-[12px] text-[var(--sp-muted)]">{tx(p.orig.subject)}</p>
                  </div>
                </div>
                <PostBody post={p.orig} onPreview={setPreview} />
              </>
            ) : (
              <p className="text-[13.5px] text-[var(--sp-muted)]">{tx("Bài viết gốc đã bị xoá.")}</p>
            )}
          </div>
        )}

        <div className="flex justify-between px-0.5 pb-2 pt-3 text-[12.5px] text-[var(--sp-muted)]">
          <span>{p.likes > 0 && `❤️ ${p.likes}`}</span>
          <span>
            {p.comments.length > 0 && tx("{0} bình luận", [p.comments.length])}
            {p.shares > 0 && ` · ${tx("{0} lượt chia sẻ", [p.shares])}`}
          </span>
        </div>
        <div className="flex border-t border-[var(--sp-line)] py-1">
          {[
            [p.liked ? "❤️" : "🤍", tx("Tim"), () => like(p), p.liked],
            ["💬", tx("Bình luận"), () => setOpenComments((o) => ({ ...o, [p.id]: !o[p.id] })), false],
            ["↗", tx("Chia sẻ"), () => setSharing(p), false],
            ["🔖", p.saved ? tx("Đã lưu") : tx("Lưu"), () => save(p), p.saved],
          ].map(([icon, l, fn, on]) => (
            <button
              key={l as string}
              type="button"
              onClick={fn as () => void}
              className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-[13.5px] font-bold hover:bg-[var(--sp-surface-2)] ${on ? "text-[var(--sp-pink)]" : "text-[var(--sp-text-2)]"}`}
            >
              <span className={on && icon === "❤️" ? "sp-heart-pop" : ""}>{icon as string}</span> {l as string}
            </button>
          ))}
        </div>
        {open && (
          <div className="border-t border-[var(--sp-line)] py-3">
            {p.comments.map((c) => (
              <div key={c.id} className="group mb-2.5 flex gap-2.5">
                <Avatar p={c.by} size={30} />
                <div className="min-w-0">
                  <div className="rounded-2xl bg-[var(--sp-surface-2)] px-3 py-1.5 text-[13.5px] leading-6 text-[var(--sp-ink)]">
                    <PersonName p={c.by} className="block text-[12.5px]" />
                    {c.text}
                  </div>
                  <small className="ml-3 text-[11.5px] text-[var(--sp-muted)]">
                    {tx(agoText(c.at, now))}
                    {(c.by.me || p.by.me) && (
                      <button type="button" className="ml-2 font-bold hover:text-[var(--sp-pink-dark)]" onClick={() => deleteComment(p.id, c.id)}>
                        {tx("Xoá")}
                      </button>
                    )}
                  </small>
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <Avatar p={me} size={30} />
              <input
                value={drafts[p.id] || ""}
                onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                onKeyDown={(e) => e.key === "Enter" && sendComment(p.id)}
                maxLength={400}
                placeholder={tx("Viết bình luận…")}
                className="h-9 flex-1 rounded-full border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface)] px-3.5 text-[13.5px] text-[var(--sp-ink)] outline-none focus:border-[var(--sp-peri)]"
              />
              <button type="button" className={mini} onClick={() => sendComment(p.id)}>
                {tx("Gửi")}
              </button>
            </div>
          </div>
        )}
      </article>
    );
  }

  return (
    <div className="grid w-full gap-6 xl:grid-cols-[minmax(0,1fr)_clamp(280px,25%,380px)]">
      {toastNode}
      <div className="min-w-0">
        <h1 className="text-[40px]">{tx("Cộng đồng ôn thi")}</h1>
        <p className="mb-4 mt-1.5 text-[14.5px] text-[var(--sp-text-2)]">{tx("Khoe tiến độ, chia sẻ bài ôn và đánh giá gói ôn với các bạn cùng môn.")}</p>

        <PeopleSearch />

        <div className={`${card} mb-5 p-4`}>
          <div className="flex items-center gap-3">
            <Avatar p={me} />
            <button
              type="button"
              onClick={() => setComposer("status")}
              className="h-11 flex-1 rounded-full border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface-2)] px-4 text-left text-[14.5px] text-[var(--sp-muted)] hover:border-[var(--sp-peri)]"
            >
              {tx("{0} ơi, hôm nay bạn ôn gì?", [me.name.split(" ").slice(-1)[0]])}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[var(--sp-line)] pt-3">
            {([["status", "✍️ Viết status"], ["lesson", "📚 Chia sẻ bài ôn"]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setComposer(k)} className="h-9 min-w-[120px] flex-1 rounded-xl text-[13.5px] font-bold text-[var(--sp-text-2)] hover:bg-[var(--sp-lav)]">
                {tx(l)}
              </button>
            ))}
          </div>
        </div>

        {feed.error && (
          <div className={`${card} mb-4 p-5 text-center text-[14px] text-[var(--sp-red-dark)]`}>
            {feed.error}
            <button type="button" className={`${btnGhost} ml-3`} onClick={feed.reload}>
              {tx("Thử lại")}
            </button>
          </div>
        )}
        {feed.loading && !posts.length && !feed.error && <div className={`${card} p-8 text-center text-[14px] text-[var(--sp-muted)]`}>{tx("Đang tải bảng tin…")}</div>}
        {posts.map(renderPost)}
        {!feed.loading && !feed.error && !posts.length && (
          <div className={`${card} p-8 text-center text-[14px] text-[var(--sp-muted)]`}>
            {tab === "saved"
              ? tx("Chưa lưu bài nào. Bấm 🔖 Lưu ở bài viết để xem lại sau.")
              : tab === "follow"
                ? tx("Tìm bạn bè bằng ô tìm kiếm phía trên rồi bấm Theo dõi để xem bài của họ ở đây.")
                : tx("Chưa có bài viết nào. Hãy là người đầu tiên chia sẻ nhé!")}
          </div>
        )}
        {feed.more && !feed.loading && (
          <button type="button" className={`${btnGhost} mb-4 w-full`} onClick={feed.loadMore}>
            {tx("Xem thêm bài viết")}
          </button>
        )}
      </div>

      <div className="hidden flex-col gap-4 self-start xl:sticky xl:top-[100px] xl:flex">
        {trends.length > 0 && (
          <div className={`${card} p-4`}>
            <h3 className="mb-2 text-[15px] font-bold">🔥 {tx("Môn đang sôi nổi")}</h3>
            {trends.slice(0, 4).map((t, i) => (
              <button
                key={t.subject}
                type="button"
                onClick={() => setSubject(t.subject)}
                className="flex w-full justify-between border-b border-dashed border-[var(--sp-line)] py-2 text-left text-[13.5px] last:border-b-0 hover:text-[var(--sp-peri-dark)]"
              >
                <span>
                  <b className="text-[var(--sp-soft)]">#{i + 1}</b> {tx(t.subject)}
                </span>
                <small className="text-[var(--sp-muted)]">{tx("{0} bài tuần này", [t.posts])}</small>
              </button>
            ))}
          </div>
        )}
        {people.length > 0 && (
          <div className={`${card} p-4`}>
            <h3 className="mb-2 text-[15px] font-bold">{tx("Gợi ý theo dõi")}</h3>
            {people.map((p) => (
              <div key={p.id} className="flex items-center gap-2.5 py-1.5">
                <Avatar p={p} size={36} />
                <div className="min-w-0 flex-1 text-[13.5px]">
                  <PersonName p={p} />
                  <small className="block truncate text-[12px] text-[var(--sp-muted)]">{p.school || p.email}</small>
                </div>
                <button
                  type="button"
                  onClick={() => follow(p)}
                  className={`h-[30px] shrink-0 rounded-lg border-[1.5px] border-[var(--sp-purple-deep)] px-2.5 text-[12px] font-bold ${p.following ? "bg-[var(--sp-purple-deep)] text-white" : "text-[var(--sp-purple-deep)]"}`}
                >
                  {p.following ? tx("Đang theo dõi") : tx("＋ Theo dõi")}
                </button>
              </div>
            ))}
          </div>
        )}
        <div className={`${card} p-4`}>
          <h3 className="mb-2 text-[15px] font-bold">{tx("Quy tắc cộng đồng")}</h3>
          <ul className="list-disc space-y-1 pl-[18px] text-[13px] leading-6 text-[var(--sp-text-2)]">
            <li>{tx("Chia sẻ bài ôn do bạn tạo, không đăng nguyên tài liệu có bản quyền.")}</li>
            <li>{tx("Không đăng đáp án bài thi đang diễn ra.")}</li>
            <li>{tx("Tôn trọng nhau, không công kích cá nhân.")}</li>
            <li>{tx("Thấy bài không phù hợp, bấm ⋯ để báo cáo.")}</li>
          </ul>
        </div>
      </div>

      {composer && (
        <Composer
          me={me}
          kind={composer}
          setKind={setComposer}
          onClose={() => setComposer(null)}
          onPosted={(post) => {
            setComposer(null);
            if (tab !== "all" || subject) {
              setTab("all");
              setSubject("");
            } else {
              feed.prepend(post);
            }
            toast(tx("Đã đăng bài viết"));
          }}
          onError={(e) => toast(errText(e))}
        />
      )}
      {sharing && (
        <ShareDialog
          post={sharing}
          onClose={() => setSharing(null)}
          onShared={(post) => {
            setSharing(null);
            const origId = sharing.orig?.id || sharing.id;
            feed.patch(origId, (x) => ({ ...x, shares: x.shares + 1 }));
            if (tab === "all" && !subject) feed.prepend(post);
            toast(tx("Đã chia sẻ lên trang của bạn"));
          }}
          onCopied={() => {
            setSharing(null);
            toast(tx("Đã sao chép liên kết"));
          }}
          onError={(e) => toast(errText(e))}
        />
      )}
      {reporting && (
        <ReportDialog
          onClose={() => setReporting(null)}
          onSend={(reason) =>
            void act(async () => {
              await reportPost(reporting.id, reason);
              setReporting(null);
              toast(tx("Cảm ơn bạn, nhóm sẽ xem xét bài viết này"));
            })
          }
        />
      )}
      {preview?.item && (
        <Modal onClose={() => setPreview(null)} wide>
          <h3 className="pr-8 text-[20px] font-bold">{preview.item.title}</h3>
          <p className="text-[13px] text-[var(--sp-muted)]">
            {preview.item.sub} · {tx("chia sẻ bởi {0}", [preview.by.name])}
          </p>
          <SnapshotPreview item={preview.item} />
        </Modal>
      )}
    </div>
  );
}

/* ---------- Tìm tài khoản theo tên hoặc Gmail ---------- */
function PeopleSearch() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setResults(null);
      setError("");
      return;
    }
    let alive = true;
    setBusy(true);
    const timer = window.setTimeout(() => {
      searchPeople(text)
        .then((list) => alive && (setResults(list), setError("")))
        .catch((e) => alive && setError(errText(e)))
        .finally(() => alive && setBusy(false));
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [q]);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div ref={box} className="relative mb-4">
      <label className="relative block">
        <span className="sr-only">{tx("Tìm tài khoản")}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--sp-muted)]">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          maxLength={80}
          placeholder={tx("Tìm tài khoản theo tên hoặc Gmail…")}
          className="h-12 w-full rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] pl-11 pr-4 text-[14.5px] text-[var(--sp-ink)] shadow-[3px_3px_0_var(--sp-purple-deep)] outline-none placeholder:text-[var(--sp-muted)] focus:border-[var(--sp-peri)]"
        />
      </label>
      {open && q.trim().length >= 2 && (
        <div className="absolute inset-x-0 top-[56px] z-30 max-h-[380px] overflow-y-auto rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-1.5 shadow-[4px_4px_0_var(--sp-purple-deep)]">
          {error ? (
            <p className="px-3 py-4 text-center text-[13.5px] text-[var(--sp-red-dark)]">{error}</p>
          ) : busy && !results ? (
            <p className="px-3 py-4 text-center text-[13.5px] text-[var(--sp-muted)]">{tx("Đang tìm…")}</p>
          ) : results && results.length === 0 ? (
            <p className="px-3 py-4 text-center text-[13.5px] text-[var(--sp-muted)]">{tx("Không tìm thấy tài khoản nào.")}</p>
          ) : (
            (results || []).map((p) => (
              <Link
                key={p.id}
                href={`/profile/${p.me ? "me" : p.id}`}
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-[var(--sp-lav)]"
              >
                <span className="block shrink-0 overflow-hidden rounded-xl border-2 border-[var(--sp-purple-deep)]" style={{ width: 44, height: 44 }}>
                  <PersonFace p={p} size={40} rounded="rounded-[9px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[14px] text-[var(--sp-ink)]">
                    {p.name} {p.me && <small className="font-semibold text-[var(--sp-muted)]">({tx("bạn")})</small>}
                  </b>
                  <small className="block truncate text-[12.5px] text-[var(--sp-muted)]">
                    {p.email}
                    {p.school ? ` · ${p.school}` : ""}
                  </small>
                </span>
                {p.following && <span className="shrink-0 rounded-full bg-[var(--sp-lav)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--sp-peri-dark)]">{tx("Đang theo dõi")}</span>}
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function SnapshotPreview({ item }: { item: Snapshot }) {
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});
  if (item.cards?.length) {
    return (
      <>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {item.cards.slice(0, 8).map((c, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setFlipped((f) => ({ ...f, [i]: !f[i] }))}
              className={`min-h-[86px] rounded-xl border p-2.5 text-[13px] font-semibold ${flipped[i] ? "border-[var(--sp-lav-line)] bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]" : "border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] text-[#2f2a4a]"}`}
            >
              {flipped[i] ? c.back : c.front}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[12.5px] text-[var(--sp-muted)]">
          {tx("Bấm vào thẻ để lật.")} {item.count > 8 ? tx("… và {0} thẻ khác", [item.count - 8]) : ""}
        </p>
      </>
    );
  }
  if (item.questions?.length) {
    return (
      <ol className="mt-4 list-decimal space-y-3 pl-5 text-[14px] text-[var(--sp-ink)]">
        {item.questions.map((q, i) => (
          <li key={i}>
            <p className="font-semibold">{q.text}</p>
            {q.options.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-[13px] text-[var(--sp-text-2)]">
                {q.options.map((o, j) => (
                  <li key={j}>
                    {String.fromCharCode(65 + j)}. {o}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    );
  }
  return <p className="mt-4 rounded-xl bg-[var(--sp-surface-2)] p-6 text-center text-[14px] text-[var(--sp-muted)]">{tx("Mindmap được chia sẻ dạng tóm tắt. Mở môn này trong STARLY để xem đầy đủ.")}</p>;
}

/* ---------- Ô đăng bài: phần "Bài ôn" đọc dữ liệu thật của người dùng ---------- */
function Composer({ me, kind, setKind, onClose, onPosted, onError }: { me: Person; kind: PostType; setKind: (k: PostType) => void; onClose: () => void; onPosted: (post: Post) => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [subject, setSubject] = useState("");
  const [items, setItems] = useState<Shareable[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [picked, setPicked] = useState<Shareable | null>(null);
  const [questions, setQuestions] = useState<Snapshot["questions"] | null>(null);
  const [qLoading, setQLoading] = useState(false);
  const [subjectList, setSubjectList] = useState<string[] | null>(null);

  // Danh sách môn thật của người dùng để gắn vào bài viết
  useEffect(() => {
    let alive = true;
    loadSubjectNames()
      .then((names) => alive && setSubjectList(names))
      .catch(() => alive && setSubjectList([]));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (kind !== "lesson" || items) return;
    let alive = true;
    loadShareables()
      .then((list) => alive && setItems(list))
      .catch((e: Error) => alive && setLoadError(e.message || tx("Không tải được bài ôn của bạn.")));
    return () => {
      alive = false;
    };
  }, [kind, items]);

  function pick(item: Shareable) {
    setPicked(item);
    if (!subject) setSubject(item.subject);
    setQuestions(null);
    if (item.kind === "quiz") {
      setQLoading(true);
      loadQuizQuestions(item.id)
        .then(setQuestions)
        .catch(() => setQuestions([]))
        .finally(() => setQLoading(false));
    }
  }

  const ready = !busy && (kind === "status" ? text.trim().length > 2 : kind === "lesson" ? Boolean(picked) && !qLoading : false);

  async function publish() {
    if (busy) return;
    setBusy(true);
    try {
      const post =
        kind === "lesson" && picked
          ? await addPost({
              type: "lesson", subject: subject || picked.subject || "Chung", text: text.trim(),
              item: { kind: picked.kind, title: picked.title, sub: picked.sub, count: picked.count, cards: picked.cards, questions: questions || undefined },
            })
          : await addPost({ type: "status", subject: subject || "Chung", text: text.trim() });
      onPosted(post);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  const groups: [string, Shareable[]][] = items
    ? ([
        [tx("Flashcard"), items.filter((x) => x.kind === "flash")],
        [tx("Bộ câu hỏi"), items.filter((x) => x.kind === "quiz")],
        [tx("Mindmap"), items.filter((x) => x.kind === "mindmap")],
      ] as [string, Shareable[]][]).filter(([, l]) => l.length)
    : [];
  const placeholder = {
    status: tx("Hôm nay bạn ôn gì? Có chỗ nào khó cần hỏi không?"),
    lesson: tx("Viết vài dòng giới thiệu bài ôn…"),
    review: tx("Gói này giúp bạn thế nào? Phần nào nên cải thiện?"),
    progress: tx("Kể chút về hành trình ôn thi của bạn…"),
    share: "",
  }[kind];

  return (
    <Modal onClose={onClose} wide>
      <h3 className="text-[20px] font-bold">{tx("Tạo bài viết")}</h3>
      <div className="mt-2.5 flex items-center gap-2.5">
        <Avatar p={me} />
        <div>
          <b className="text-[14px]">{me.name}</b>
          <p className="text-[12px] text-[var(--sp-muted)]">🌏 {tx("Công khai trong Starly")}</p>
        </div>
      </div>
      <div className="my-3 grid grid-cols-2 gap-1.5">
        {([["status", "✍️ Status"], ["lesson", "📚 Bài ôn"]] as const).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`h-9 rounded-xl border-[1.5px] text-[12.5px] font-bold ${kind === k ? "border-[var(--sp-peri)] bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]" : "border-[var(--sp-line)] text-[var(--sp-text-2)]"}`}
          >
            {tx(l)}
          </button>
        ))}
      </div>
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={1500}
        placeholder={placeholder}
        className="min-h-[90px] w-full resize-y bg-transparent text-[15.5px] leading-7 text-[var(--sp-ink)] outline-none"
      />

      {kind === "lesson" && (
        <div>
          <p className="text-[14px] font-bold">{tx("Chọn bài ôn của bạn để chia sẻ")}</p>
          {!items && !loadError && <p className="mt-2 text-[13.5px] text-[var(--sp-muted)]">{tx("Đang tải bài ôn của bạn…")}</p>}
          {loadError && <p className="mt-2 rounded-xl bg-[var(--sp-red-bg)] px-3 py-2 text-[13px] text-[var(--sp-red-dark)]">{loadError}</p>}
          {items && items.length === 0 && (
            <p className="mt-2 rounded-xl bg-[var(--sp-surface-2)] px-3 py-3 text-[13.5px] text-[var(--sp-muted)]">
              {tx("Bạn chưa có flashcard hay bộ câu hỏi nào. Tạo kế hoạch ôn thi rồi học vài buổi là có bài để chia sẻ.")}
            </p>
          )}
          <div className="mt-2 max-h-[260px] space-y-3 overflow-y-auto pr-1">
            {groups.map(([label, list]) => (
              <div key={label}>
                <p className="mb-1.5 text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--sp-soft)]">{label}</p>
                <div className="space-y-1.5">
                  {list.map((it) => {
                    const [icon, bg] = KIND_ICON[it.kind];
                    const on = picked?.key === it.key;
                    return (
                      <button
                        key={it.key}
                        type="button"
                        onClick={() => pick(it)}
                        className={`flex w-full items-center gap-2.5 rounded-xl border-[1.5px] px-3 py-2 text-left ${on ? "border-[var(--sp-peri)] bg-[var(--sp-lav)]" : "border-[var(--sp-line)] hover:border-[var(--sp-peri)]"}`}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-[var(--sp-purple-deep)] text-[17px]" style={{ background: bg }}>
                          {icon}
                        </span>
                        <span className="min-w-0">
                          <b className="block truncate text-[13.5px] text-[var(--sp-ink)]">{it.title}</b>
                          <small className="text-[12px] text-[var(--sp-muted)]">{it.sub}</small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {picked && (
            <div>
              <p className="mt-3 text-[12.5px] font-bold text-[var(--sp-muted)]">{tx("Người khác sẽ thấy:")}</p>
              {qLoading ? (
                <p className="mt-1 text-[13px] text-[var(--sp-muted)]">{tx("Đang tải câu hỏi…")}</p>
              ) : (
                <SnapshotCard item={{ kind: picked.kind, title: picked.title, sub: picked.sub, count: picked.count, cards: picked.cards, questions: questions || undefined }} />
              )}
            </div>
          )}
          <p className="mt-2 text-[12px] text-[var(--sp-muted)]">
            {tx("Chỉ chia sẻ bài AI tạo cho bạn (flashcard, câu hỏi không kèm đáp án, mindmap). Tài liệu gốc và điểm số của bạn không được đăng kèm.")}
          </p>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--sp-line)] pt-3">
        {kind === "status" || kind === "lesson" ? (
          <select
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            disabled={!subjectList}
            aria-label={tx("Chọn môn")}
            className="h-9 max-w-[260px] rounded-xl border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface)] px-2.5 text-[13px] font-semibold text-[var(--sp-text-2)] outline-none focus:border-[var(--sp-peri)]"
          >
            <option value="">{subjectList ? tx("🏷 Chọn môn (tuỳ chọn)") : tx("Đang tải môn…")}</option>
            {Array.from(new Set([...(subjectList || []), ...(subject ? [subject] : [])])).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          <span />
        )}
        <button type="button" className={btn} disabled={!ready} onClick={() => void publish()}>
          {busy ? tx("Đang đăng…") : tx("Đăng")}
        </button>
      </div>
    </Modal>
  );
}

function ShareDialog({
  post, onClose, onShared, onCopied, onError,
}: { post: Post; onClose: () => void; onShared: (post: Post) => void; onCopied: () => void; onError: (e: unknown) => void }) {
  const orig = post.type === "share" && post.orig ? post.orig : post;
  const [step, setStep] = useState<"menu" | "feed">("menu");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const opt = "mt-2 flex w-full items-center gap-3 rounded-2xl border-[1.5px] border-[var(--sp-line)] p-3 text-left text-[14px] font-semibold hover:border-[var(--sp-peri)] hover:bg-[var(--sp-lav)]";

  async function share() {
    if (busy) return;
    setBusy(true);
    try {
      onShared(await addPost({ type: "share", subject: orig.subject, text: note.trim(), orig_id: orig.id }));
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal onClose={onClose}>
      {step === "menu" ? (
        <>
          <h3 className="text-[20px] font-bold">{tx("Chia sẻ bài viết")}</h3>
          <p className="text-[13px] text-[var(--sp-muted)]">{tx("Bài của {0} · {1}", [orig.by.name, orig.subject])}</p>
          <button type="button" className={opt} onClick={() => setStep("feed")}>
            <span className="text-[20px]">🔁</span>
            <span>
              {tx("Chia sẻ lên Cộng đồng")}
              <small className="block font-normal text-[var(--sp-muted)]">{tx("Hiện trên trang của bạn, kèm lời nhắn")}</small>
            </span>
          </button>
          <button
            type="button"
            className={opt}
            onClick={() => {
              void navigator.clipboard?.writeText(`${window.location.origin}/community#${orig.id}`).catch(() => {});
              onCopied();
            }}
          >
            <span className="text-[20px]">🔗</span>
            <span>
              {tx("Sao chép liên kết")}
              <small className="block font-normal text-[var(--sp-muted)]">{tx("Gửi cho bạn bè qua Zalo, Messenger…")}</small>
            </span>
          </button>
        </>
      ) : (
        <>
          <h3 className="text-[20px] font-bold">{tx("Chia sẻ lên Cộng đồng")}</h3>
          <textarea
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder={tx("Nói gì đó về bài viết này…")}
            className="mt-3 min-h-[70px] w-full bg-transparent text-[15px] text-[var(--sp-ink)] outline-none"
          />
          <div className="rounded-2xl border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface-2)] p-3 text-[13.5px]">
            <b>{orig.by.name}</b>
            <p className="mt-1 line-clamp-3 text-[var(--sp-text-2)]">{orig.text || orig.item?.title}</p>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setStep("menu")}>
              {tx("Quay lại")}
            </button>
            <button type="button" className={btn} disabled={busy} onClick={() => void share()}>
              {busy ? tx("Đang chia sẻ…") : tx("Chia sẻ ngay")}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function ReportDialog({ onClose, onSend }: { onClose: () => void; onSend: (reason: string) => void }) {
  const [reason, setReason] = useState(0);
  return (
    <Modal onClose={onClose}>
      <h3 className="text-[20px] font-bold">{tx("Báo cáo bài viết")}</h3>
      <p className="mb-2 text-[13px] text-[var(--sp-muted)]">{tx("Nhóm Starly sẽ xem xét trong 24 giờ. Người đăng không biết ai báo cáo.")}</p>
      {REPORT_REASONS.map((r, i) => (
        <label key={r} className="flex items-center gap-2 py-1.5 text-[14px]">
          <input type="radio" name="report" checked={reason === i} onChange={() => setReason(i)} /> {tx(r)}
        </label>
      ))}
      <div className="mt-4 flex justify-end">
        <button type="button" className={btn} onClick={() => onSend(REPORT_REASONS[reason])}>
          {tx("Gửi báo cáo")}
        </button>
      </div>
    </Modal>
  );
}
