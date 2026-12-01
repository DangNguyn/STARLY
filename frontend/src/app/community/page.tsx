"use client";

import { useEffect, useMemo, useState } from "react";
import { tx } from "@/lib/i18n";
import { useCurrentUserName } from "@/lib/current-user";
import { Modal, btn, btnGhost, card, mini, useToast } from "@/components/study-pack-ui";
import { Avatar, KIND_ICON, PersonName, PostBody, SnapshotCard, TYPE_LABEL } from "@/components/community-ui";
import {
  COMMUNITY_ENABLED,
  PEOPLE,
  REPORT_REASONS,
  addComment,
  addPost,
  agoText,
  countShare,
  initials,
  loadQuizQuestions,
  loadShareables,
  loadSubjectNames,
  markCommunitySeen,
  removePost,
  resetCommunity,
  toggleFollow,
  toggleLike,
  toggleSave,
  useCommunity,
  type Person,
  type Post,
  type PostType,
  type Shareable,
  type Snapshot,
} from "@/lib/community";

const SHOW_DEMO_TOOLS = process.env.NODE_ENV !== "production";
type Tab = "all" | "follow" | "lesson" | "review" | "saved";

export default function CommunityPage() {
  const s = useCommunity();
  const userName = useCurrentUserName();
  const me: Person = useMemo(() => ({ name: userName || tx("Bạn"), short: initials(userName || "B"), color: "#5b7fe3", school: "", me: true }), [userName]);
  const [now] = useState(() => Date.now());
  const [tab, setTab] = useState<Tab>("all");
  const [subject, setSubject] = useState("");
  const [composer, setComposer] = useState<PostType | null>(null);
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({ s4: true });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [sharing, setSharing] = useState<Post | null>(null);
  const [reporting, setReporting] = useState<Post | null>(null);
  const [preview, setPreview] = useState<Post | null>(null);
  const [toastNode, toast] = useToast();

  useEffect(() => {
    if (COMMUNITY_ENABLED) markCommunitySeen();
  }, []);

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

  const subjects = Array.from(new Set(s.posts.map((p) => p.subject))).filter((x) => x && x !== "Chung");
  const posts = s.posts.filter((p) => {
    if (hidden.includes(p.id)) return false;
    if (subject && p.subject !== subject) return false;
    if (tab === "follow") return p.by.me || s.following.includes(p.by.name);
    if (tab === "lesson") return p.type === "lesson" || (p.type === "share" && p.orig?.type === "lesson");
    if (tab === "review") return p.type === "review";
    if (tab === "saved") return p.saved;
    return true;
  });
  const trends = subjects
    .map((x) => [x, s.posts.filter((p) => p.subject === x).length] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  function sendComment(id: string) {
    const text = (drafts[id] || "").trim();
    if (!text) return;
    addComment(id, me, text);
    setDrafts((d) => ({ ...d, [id]: "" }));
  }

  function saveItem(p: Post) {
    if (!p.item) return;
    toast(p.item.kind === "quiz" ? tx("Bản thật sẽ mở bài làm thử") : tx('Bản thật sẽ chép "{0}" vào tài khoản của bạn', [p.item.title]));
  }

  const tabs: [Tab, string][] = [
    ["all", tx("Dành cho bạn")],
    ["follow", tx("Đang theo dõi")],
    ["lesson", tx("Bài ôn")],
    ["review", tx("Đánh giá")],
    ["saved", tx("Đã lưu")],
  ];

  function renderPost(p: Post) {
    const label = TYPE_LABEL[p.type];
    const open = openComments[p.id];
    return (
      <article key={p.id} className={`${card} mb-4 px-[18px] pb-1.5 pt-4`}>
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
                  ? [[tx("🗑 Xoá bài viết"), () => { removePost(p.id); toast(tx("Đã xoá bài viết")); }]]
                  : [
                      [tx("🙈 Ẩn bài này"), () => { setHidden((h) => [...h, p.id]); toast(tx("Đã ẩn bài viết khỏi bảng tin của bạn")); }],
                      [tx("🚩 Báo cáo bài viết"), () => setReporting(p)],
                      [s.following.includes(p.by.name) ? tx("Bỏ theo dõi {0}", [p.by.name]) : tx("Theo dõi {0}", [p.by.name]), () => toggleFollow(p.by.name)],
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

        <PostBody post={p} onPreview={setPreview} onSaveItem={saveItem} />
        {p.type === "share" && p.orig && (
          <div className="mt-3 rounded-2xl border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface-2)] p-3.5">
            <div className="flex items-center gap-2.5">
              <Avatar p={p.orig.by} size={34} />
              <div>
                <PersonName p={p.orig.by} className="text-[13.5px]" />
                <p className="text-[12px] text-[var(--sp-muted)]">{tx(p.orig.subject)}</p>
              </div>
            </div>
            <PostBody post={p.orig} onPreview={setPreview} onSaveItem={saveItem} />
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
            [p.liked ? "❤️" : "🤍", tx("Tim"), () => toggleLike(p.id), p.liked],
            ["💬", tx("Bình luận"), () => setOpenComments((o) => ({ ...o, [p.id]: !o[p.id] })), false],
            ["↗", tx("Chia sẻ"), () => setSharing(p), false],
            ["🔖", p.saved ? tx("Đã lưu") : tx("Lưu"), () => { toggleSave(p.id); toast(p.saved ? tx("Đã bỏ lưu") : tx("Đã lưu bài viết")); }, p.saved],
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
            {p.comments.map((c, i) => (
              <div key={i} className="mb-2.5 flex gap-2.5">
                <Avatar p={c.by} size={30} />
                <div>
                  <div className="rounded-2xl bg-[var(--sp-surface-2)] px-3 py-1.5 text-[13.5px] leading-6 text-[var(--sp-ink)]">
                    <b className="block text-[12.5px]">{c.by.name}</b>
                    {c.text}
                  </div>
                  <small className="ml-3 text-[11.5px] text-[var(--sp-muted)]">{tx(agoText(c.at, now))}</small>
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
    <div className="mx-auto grid max-w-[1000px] gap-6 xl:grid-cols-[minmax(0,640px)_300px]">
      {toastNode}
      <div className="min-w-0">
        <h1 className="text-[40px]">{tx("Cộng đồng ôn thi")}</h1>
        <p className="mb-4 mt-1.5 text-[14.5px] text-[var(--sp-text-2)]">{tx("Khoe tiến độ, chia sẻ bài ôn và đánh giá gói ôn với các bạn cùng môn.")}</p>

        <div className={`${card} p-4`}>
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
            {([["lesson", "📚 Chia sẻ bài ôn"], ["review", "⭐ Đánh giá gói"], ["progress", "🏁 Khoe tiến độ"]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setComposer(k)} className="h-9 min-w-[120px] flex-1 rounded-xl text-[13.5px] font-bold text-[var(--sp-text-2)] hover:bg-[var(--sp-lav)]">
                {tx(l)}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-1.5 mt-5 flex flex-wrap gap-1.5">
          {tabs.map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`h-9 rounded-full border-[1.5px] px-3.5 text-[13px] font-bold ${tab === k ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white" : "border-[var(--sp-line)] bg-[var(--sp-surface)] text-[var(--sp-purple-deep)]"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="mb-4 mt-2 flex flex-wrap gap-1.5">
          {["", ...subjects].map((x) => (
            <button
              key={x || "all"}
              type="button"
              onClick={() => setSubject(x)}
              className={`h-[30px] rounded-lg px-2.5 text-[12.5px] font-semibold ${subject === x ? "bg-[var(--sp-lav)] text-[var(--sp-peri-dark)] ring-[1.5px] ring-[var(--sp-peri)]" : "bg-[var(--sp-surface)] text-[var(--sp-text-2)] ring-1 ring-[var(--sp-line)]"}`}
            >
              {x ? tx(x) : tx("Tất cả môn")}
            </button>
          ))}
        </div>

        {posts.length ? (
          posts.map(renderPost)
        ) : (
          <div className={`${card} p-8 text-center text-[14px] text-[var(--sp-muted)]`}>
            {tab === "saved"
              ? tx("Chưa lưu bài nào. Bấm 🔖 Lưu ở bài viết để xem lại sau.")
              : tab === "follow"
                ? tx("Theo dõi vài bạn ở cột bên phải để xem bài của họ ở đây.")
                : tx("Chưa có bài viết nào ở mục này.")}
          </div>
        )}
        {SHOW_DEMO_TOOLS && (
          <button type="button" className="mt-2 text-[12px] text-[var(--sp-soft)] underline" onClick={resetCommunity}>
            {tx("Xem thử (chỉ hiện trên máy): làm lại bảng tin mẫu")}
          </button>
        )}
      </div>

      <div className="hidden flex-col gap-4 self-start xl:sticky xl:top-[100px] xl:flex">
        <div className={`${card} p-4`}>
          <h3 className="mb-2 text-[15px] font-bold">🔥 {tx("Môn đang sôi nổi")}</h3>
          {trends.map(([x, n], i) => (
            <div key={x} className="flex justify-between border-b border-dashed border-[var(--sp-line)] py-2 text-[13.5px] last:border-b-0">
              <span>
                <b className="text-[var(--sp-soft)]">#{i + 1}</b> {tx(x)}
              </span>
              <small className="text-[var(--sp-muted)]">{tx("{0} bài tuần này", [n * 37 + 12])}</small>
            </div>
          ))}
        </div>
        <div className={`${card} p-4`}>
          <h3 className="mb-2 text-[15px] font-bold">{tx("Gợi ý theo dõi")}</h3>
          {PEOPLE.slice(0, 5).map((p) => {
            const on = s.following.includes(p.name);
            return (
              <div key={p.name} className="flex items-center gap-2.5 py-1.5">
                <Avatar p={p} size={36} />
                <div className="min-w-0 flex-1 text-[13.5px]">
                  <b>{p.name}</b>
                  <small className="block truncate text-[12px] text-[var(--sp-muted)]">
                    {p.school} · {tx(p.note || "")}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => toggleFollow(p.name)}
                  className={`h-[30px] shrink-0 rounded-lg border-[1.5px] border-[var(--sp-purple-deep)] px-2.5 text-[12px] font-bold ${on ? "bg-[var(--sp-purple-deep)] text-white" : "text-[var(--sp-purple-deep)]"}`}
                >
                  {on ? tx("Đang theo dõi") : tx("＋ Theo dõi")}
                </button>
              </div>
            );
          })}
        </div>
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
          onPosted={() => {
            setComposer(null);
            setTab("all");
            setSubject("");
            toast(tx("Đã đăng bài viết"));
          }}
        />
      )}
      {sharing && (
        <ShareDialog
          post={sharing}
          me={me}
          onClose={() => setSharing(null)}
          onDone={(msg) => {
            setSharing(null);
            toast(msg);
          }}
        />
      )}
      {reporting && (
        <ReportDialog
          onClose={() => setReporting(null)}
          onSent={() => {
            setReporting(null);
            toast(tx("Cảm ơn bạn, nhóm sẽ xem xét bài viết này"));
          }}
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
              className={`min-h-[86px] rounded-xl border p-2.5 text-[13px] font-semibold ${flipped[i] ? "border-[var(--sp-lav-line)] bg-[var(--sp-lav)] text-[var(--sp-peri-dark)]" : "border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] text-[#24123a]"}`}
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
  return <p className="mt-4 rounded-xl bg-[var(--sp-surface-2)] p-6 text-center text-[14px] text-[var(--sp-muted)]">{tx("Bản thật sẽ hiện mindmap của môn này.")}</p>;
}

/* ---------- Ô đăng bài: phần "Bài ôn" đọc dữ liệu thật của người dùng ---------- */
function Composer({ me, kind, setKind, onClose, onPosted }: { me: Person; kind: PostType; setKind: (k: PostType) => void; onClose: () => void; onPosted: () => void }) {
  const [text, setText] = useState("");
  const [subject, setSubject] = useState("");
  const [items, setItems] = useState<Shareable[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [picked, setPicked] = useState<Shareable | null>(null);
  const [questions, setQuestions] = useState<Snapshot["questions"] | null>(null);
  const [qLoading, setQLoading] = useState(false);
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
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

  const ready =
    kind === "status" ? text.trim().length > 2 : kind === "lesson" ? Boolean(picked) && !qLoading : kind === "review" ? stars > 0 && text.trim().length > 4 : true;

  function publish() {
    const subj = subject || (kind === "status" ? "Chung" : "Lịch sử Đảng");
    if (kind === "lesson" && picked) {
      addPost({
        by: me, type: "lesson", subject: subject || picked.subject || subj, text: text.trim(),
        item: { kind: picked.kind, title: picked.title, sub: picked.sub, count: picked.count, cards: picked.cards, questions: questions || undefined },
      });
    } else if (kind === "review") {
      addPost({ by: me, type: "review", subject: "Lịch sử Đảng", text: text.trim(), review: { pack: "Lịch sử Đảng Cộng sản Việt Nam", variant: "Gói 2 tuần", stars, tags } });
    } else if (kind === "progress") {
      addPost({ by: me, type: "progress", subject: "Lịch sử Đảng", text: text.trim(), progress: { done: 12, total: 32, streak: 5, label: "Gói ôn sẵn Lịch sử Đảng · 2 tuần" } });
    } else {
      addPost({ by: me, type: "status", subject: subj, text: text.trim() });
    }
    onPosted();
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
      <div className="my-3 grid grid-cols-4 gap-1.5">
        {([["status", "✍️ Status"], ["lesson", "📚 Bài ôn"], ["review", "⭐ Đánh giá"], ["progress", "🏁 Tiến độ"]] as const).map(([k, l]) => (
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

      {kind === "review" && (
        <div>
          <p className="text-[14px] font-bold">{tx("Gói bạn đã mua")} <span className="font-normal text-[var(--sp-muted)]">({tx("mẫu")})</span></p>
          <div className="mt-1.5 flex items-center gap-2.5 rounded-xl border-[1.5px] border-[var(--sp-peri)] bg-[var(--sp-lav)] px-3 py-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border-[1.5px] border-[var(--sp-purple-deep)] bg-[#fdecec] text-[11px] font-extrabold text-[#33094a]">LSĐ</span>
            <span>
              <b className="block text-[13.5px]">Lịch sử Đảng Cộng sản Việt Nam</b>
              <small className="text-[12px] text-[var(--sp-muted)]">{tx("Gói 2 tuần · đã học 3/4 buổi")}</small>
            </span>
          </div>
          <p className="mt-3 text-[14px] font-bold">{tx("Chấm sao")}</p>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" onClick={() => setStars(n)} className={`text-[30px] leading-none ${n <= stars ? "text-[var(--sp-yellow)]" : "text-[var(--sp-line)]"}`}>
                ★
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {["Sát giáo trình", "Dễ hiểu", "Câu hỏi sát đề", "Đáng tiền", "Ngắn gọn"].map((t) => {
              const on = tags.includes(t);
              return (
                <button key={t} type="button" onClick={() => setTags((x) => (on ? x.filter((y) => y !== t) : [...x, t]))} className={`h-8 rounded-full border-[1.5px] px-3 text-[12.5px] font-bold ${on ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white" : "border-[var(--sp-line)] text-[var(--sp-text-2)]"}`}>
                  {tx(t)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {kind === "progress" && (
        <div>
          <p className="text-[12.5px] font-bold text-[var(--sp-muted)]">{tx("Tiến độ (mẫu)")}</p>
          <PostBody
            post={{ id: "x", by: me, at: 0, type: "progress", subject: "", text: "", likes: 0, liked: false, shares: 0, saved: false, comments: [], progress: { done: 12, total: 32, streak: 5, label: "Gói ôn sẵn Lịch sử Đảng · 2 tuần" } }}
            onPreview={() => {}}
            onSaveItem={() => {}}
          />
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
        <button type="button" className={btn} disabled={!ready} onClick={publish}>
          {tx("Đăng")}
        </button>
      </div>
    </Modal>
  );
}

function ShareDialog({ post, me, onClose, onDone }: { post: Post; me: Person; onClose: () => void; onDone: (msg: string) => void }) {
  const orig = post.type === "share" && post.orig ? post.orig : post;
  const [step, setStep] = useState<"menu" | "feed">("menu");
  const [note, setNote] = useState("");
  const opt = "mt-2 flex w-full items-center gap-3 rounded-2xl border-[1.5px] border-[var(--sp-line)] p-3 text-left text-[14px] font-semibold hover:border-[var(--sp-peri)] hover:bg-[var(--sp-lav)]";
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
              countShare(orig.id);
              onDone(tx("Đã sao chép liên kết"));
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
            <button
              type="button"
              className={btn}
              onClick={() => {
                countShare(orig.id);
                addPost({ by: me, type: "share", subject: orig.subject, text: note.trim(), orig });
                onDone(tx("Đã chia sẻ lên trang của bạn"));
              }}
            >
              {tx("Chia sẻ ngay")}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function ReportDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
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
        <button type="button" className={btn} onClick={onSent}>
          {tx("Gửi báo cáo")}
        </button>
      </div>
    </Modal>
  );
}
