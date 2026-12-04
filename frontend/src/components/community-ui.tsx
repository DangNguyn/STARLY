"use client";

/* Khối giao diện dùng chung giữa trang Cộng đồng và Trang cá nhân */

import Link from "next/link";
import { useState } from "react";
import { tx } from "@/lib/i18n";
import UserAvatar from "@/components/user-avatar";
import { mini, miniGhost } from "@/components/study-pack-ui";
import { personId, type Person, type Post, type PostType, type Snapshot } from "@/lib/community";

export const KIND_ICON = { flash: ["🗂", "#fff5d6"], quiz: ["✏️", "#eef1fd"], mindmap: ["🧠", "#e8f7ef"] } as const;
export const TYPE_LABEL: Partial<Record<PostType, [string, string]>> = {
  lesson: ["Bài ôn", "bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]"],
  review: ["Đánh giá", "bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]"],
  progress: ["Tiến độ", "bg-emerald-50 text-emerald-800"],
};

/* Ảnh hoặc chữ viết tắt của một người (không kèm liên kết) */
export function PersonFace({ p, size = 42, rounded = "rounded-xl" }: { p: Person; size?: number; rounded?: string }) {
  const [broken, setBroken] = useState("");
  if (p.me) return <UserAvatar size={size} rounded={rounded} className="h-full w-full" />;
  if (p.avatar && broken !== p.avatar) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={p.avatar}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(p.avatar || "")}
        className={`h-full w-full bg-[var(--sp-lav)] object-cover ${rounded}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span className={`flex h-full w-full items-center justify-center font-extrabold text-white ${rounded}`} style={{ background: p.color, fontSize: size * 0.34 }}>
      {p.short}
    </span>
  );
}

/* Ảnh đại diện; bấm vào mở trang cá nhân của người đó */
export function Avatar({ p, size = 42, link = true }: { p: Person; size?: number; link?: boolean }) {
  const inner = (
    <span className="block shrink-0 overflow-hidden rounded-xl border-2 border-[var(--sp-purple-deep)]" style={{ width: size, height: size }}>
      <PersonFace p={p} size={size - 4} rounded="rounded-[9px]" />
    </span>
  );
  const id = personId(p);
  return link && id ? (
    <Link href={`/profile/${id}`} aria-label={tx("Trang cá nhân của {0}", [p.name])} className="shrink-0">
      {inner}
    </Link>
  ) : (
    inner
  );
}

/* Tên người đăng, bấm vào mở trang cá nhân */
export function PersonName({ p, className = "" }: { p: Person; className?: string }) {
  const id = personId(p);
  return id ? (
    <Link href={`/profile/${id}`} className={`font-bold text-[var(--sp-ink)] hover:underline ${className}`}>
      {p.name}
    </Link>
  ) : (
    <b className={className}>{p.name}</b>
  );
}

export function SnapshotCard({ item, onPreview, onSave }: { item: Snapshot; onPreview?: () => void; onSave?: () => void }) {
  const [icon, bg] = KIND_ICON[item.kind];
  return (
    <div className="mt-3 overflow-hidden rounded-2xl border-2 border-[var(--sp-line)]">
      <div className="flex items-center gap-3 p-3.5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] text-[20px]" style={{ background: bg }}>
          {icon}
        </span>
        <div className="min-w-0">
          <h4 className="truncate text-[14.5px] font-bold text-[var(--sp-ink)]">{item.title}</h4>
          <p className="text-[12.5px] text-[var(--sp-muted)]">{item.sub}</p>
        </div>
      </div>
      {item.cards && item.cards.length > 0 && (
        <div className="flex gap-2 overflow-x-auto px-3.5 pb-3">
          {item.cards.slice(0, 4).map((c, i) => (
            <div key={i} className="flex h-[86px] min-w-[150px] max-w-[170px] items-center justify-center rounded-xl border border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] p-2.5 text-center text-[12.5px] font-semibold text-[#2f2a4a]">
              <span className="line-clamp-3">{c.front}</span>
            </div>
          ))}
        </div>
      )}
      {item.questions && item.questions.length > 0 && (
        <ol className="list-decimal space-y-1 px-3.5 pb-3 pl-8 text-[13px] text-[var(--sp-text-2)]">
          {item.questions.slice(0, 2).map((q, i) => (
            <li key={i} className="line-clamp-2">{q.text}</li>
          ))}
        </ol>
      )}
      {(onPreview || onSave) && (
        <div className="flex flex-wrap gap-2 px-3.5 pb-3">
          {onSave && (
            <button type="button" className={mini} onClick={onSave}>
              {item.kind === "quiz" ? tx("Làm thử") : tx("＋ Lưu vào của tôi")}
            </button>
          )}
          {onPreview && (
            <button type="button" className={miniGhost} onClick={onPreview}>
              {tx("Xem trước")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function PostBody({ post, onPreview }: { post: Post; onPreview: (p: Post) => void; onSaveItem?: (p: Post) => void }) {
  return (
    <>
      {post.type === "review" && post.review && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[18px] tracking-[1px] text-[var(--sp-yellow)]">
            {"★".repeat(post.review.stars)}
            <span className="text-[var(--sp-line)]">{"★".repeat(5 - post.review.stars)}</span>
          </span>
          {post.review.tags.map((t) => (
            <span key={t} className="rounded-md bg-[var(--sp-lav)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--sp-peri-dark)]">
              {tx(t)}
            </span>
          ))}
        </div>
      )}
      {post.text && <p className="mt-3 whitespace-pre-line text-[14.5px] leading-[1.65] text-[var(--sp-ink)]">{post.text}</p>}
      {post.type === "lesson" && post.item && (
        <SnapshotCard item={post.item} onPreview={() => onPreview(post)} />
      )}
      {post.type === "review" && post.review && (
        <div className="mt-3 flex items-center gap-3 rounded-2xl border-2 border-[var(--sp-line)] p-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[#fdecec] text-[12px] font-extrabold text-[#3d3f8f]">LSĐ</span>
          <div className="min-w-0 flex-1">
            <h4 className="text-[14.5px] font-bold text-[var(--sp-ink)]">{post.review.pack}</h4>
            <p className="text-[12.5px] text-[var(--sp-muted)]">
              {tx("Gói ôn sẵn")} · {post.review.variant} · ✓ {tx("Người viết đã mua")}
            </p>
          </div>
          <Link href="/study-packs" className={mini}>
            {tx("Xem gói")}
          </Link>
        </div>
      )}
      {post.type === "progress" && post.progress && (
        <div className="mt-3 rounded-2xl border-2 border-[var(--sp-line)] bg-gradient-to-br from-[#f4f7ff] to-[#fff7fb] p-3.5 dark:from-transparent dark:to-transparent">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] text-[20px]">🏁</span>
            <div>
              <h4 className="text-[14.5px] font-bold text-[var(--sp-ink)]">
                {tx("{0}/{1} buổi · {2}%", [post.progress.done, post.progress.total, Math.round((post.progress.done / post.progress.total) * 100)])}
              </h4>
              <p className="text-[12.5px] text-[var(--sp-muted)]">
                {post.progress.label} · 🔥 {tx("chuỗi {0} ngày", [post.progress.streak])}
              </p>
            </div>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--sp-surface-2)]">
            <div className="h-full rounded-full bg-gradient-to-r from-[var(--sp-peri)] to-[var(--sp-pink)]" style={{ width: `${(post.progress.done / post.progress.total) * 100}%` }} />
          </div>
        </div>
      )}
    </>
  );
}

