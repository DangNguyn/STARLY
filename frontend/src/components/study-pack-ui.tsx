"use client";

/* Các khối giao diện dùng chung cho Gói ôn sẵn (lib/study-packs.ts) */

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createOrder, fetchOrder, simulatePaid, type Order } from "@/lib/billing";
import PaymentThanks from "@/components/payment-thanks";
import { createPortal } from "react-dom";
import { tx } from "@/lib/i18n";
import {
  REVIEW_CRITERIA,
  REVIEW_TAGS,
  RENEW_PRICE,
  addReview,
  activatePack,
  daysLeft,
  findPack,
  findVariant,
  fmtDate,
  packState,
  reviewsOf,
  usePackStore,
  vnd,
  type OwnedPack,
  type PackVariant,
  type StudyPack,
} from "@/lib/study-packs";
import { IconX } from "@/components/icons";

export const card =
  "rounded-[22px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] shadow-[4px_4px_0_var(--sp-purple-deep)]";
export const btn =
  "inline-flex h-11 items-center justify-center gap-2 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] px-5 text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-50";
export const btnGhost =
  "inline-flex h-11 items-center justify-center gap-2 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] px-5 text-[14.5px] font-bold text-[var(--sp-purple-deep)] transition hover:bg-[var(--sp-lav)]";
export const mini =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] px-3.5 text-[13px] font-bold text-white shadow-[2px_2px_0_var(--sp-purple-deep)]";
export const miniGhost =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border-2 border-[var(--sp-line)] bg-[var(--sp-surface)] px-3.5 text-[13px] font-bold text-[var(--sp-text-2)] hover:border-[var(--sp-purple-deep)]";

export function PackIcon({ pack, size = 54 }: { pack: StudyPack; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] font-extrabold text-[#3d3f8f]"
      style={{ width: size, height: size, background: pack.tint, fontSize: size * (pack.code.length > 3 ? 0.26 : 0.32) }}
    >
      {pack.code}
    </span>
  );
}

export function Stars({ n, className = "" }: { n: number; className?: string }) {
  return (
    <span className={`tracking-[1px] text-[var(--sp-yellow)] ${className}`} aria-label={tx("{0} sao", [n])}>
      {"★".repeat(n)}
      <span className="text-[var(--sp-line)]">{"★".repeat(5 - n)}</span>
    </span>
  );
}

export function Modal({ onClose, children, wide = false }: { onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2f2a4a]/45 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div role="dialog" aria-modal="true" className={`${card} relative max-h-[92vh] w-full overflow-y-auto p-6 ${wide ? "max-w-[620px]" : "max-w-[500px]"}`}>
        <button type="button" onClick={onClose} aria-label={tx("Đóng")} className="absolute right-4 top-4 rounded-lg p-1 text-[var(--sp-muted)] hover:bg-[var(--sp-lav)]">
          <IconX size={18} />
        </button>
        {children}
      </div>
    </div>,
    document.body
  );
}

export function useToast() {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg
    ? createPortal(
        <div className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] px-4 py-2.5 text-[14px] font-semibold text-white shadow-[3px_3px_0_var(--sp-pink)]">
          {msg}
        </div>,
        document.body
      )
    : null;
  return [node, setMsg] as const;
}

/* Thẻ gói trong danh sách */
export function PackCard({ pack }: { pack: StudyPack }) {
  const s = usePackStore();
  const owned = s.owned.find((o) => o.packId === pack.id);
  const from = pack.variants.length ? Math.min(...pack.variants.map((v) => v.price)) : 0;
  const inner = (
    <>
      <div className="flex items-start gap-3">
        <PackIcon pack={pack} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-bold leading-snug text-[var(--sp-ink)]">{pack.name}</h3>
          <p className="mt-0.5 text-[12.5px] text-[var(--sp-muted)]">
            {pack.version} · {tx("{0} chương", [pack.chapters])}
          </p>
        </div>
        {pack.badge && (
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              pack.soon ? "bg-[var(--sp-surface-2)] text-[var(--sp-muted)]" : "bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]"
            }`}
          >
            {tx(pack.badge)}
          </span>
        )}
      </div>
      <div className="mt-auto flex items-end justify-between gap-2 pt-4">
        {pack.soon ? (
          <span className="text-[13px] font-semibold text-[var(--sp-muted)]">{tx("Nhóm đang soạn nội dung")}</span>
        ) : (
          <div>
            <p className="text-[12.5px] text-[var(--sp-muted)]">
              <span className="font-bold text-[var(--sp-amber-dark)]">★ {pack.rating.toString().replace(".", ",")}</span> ·{" "}
              {tx("{0} lượt mua", [pack.sold])}
            </p>
            <p className="mt-0.5 text-[13px] text-[var(--sp-text-2)]">
              {pack.variants.length > 1 ? tx("{0} gói · từ", [pack.variants.length]) : tx("Gói {0} ·", [tx(pack.variants[0].label)])}{" "}
              <b className="text-[18px] text-[var(--sp-pink)]">{vnd(from)}</b>
            </p>
          </div>
        )}
        {owned && <OwnedChip owned={owned} />}
      </div>
    </>
  );
  const cls = `${card} flex min-h-[170px] flex-col p-5 transition`;
  return pack.soon ? (
    <div className={`${cls} opacity-75`}>{inner}</div>
  ) : (
    <Link href={`/study-packs/${pack.id}`} className={`${cls} hover:-translate-y-0.5`}>
      {inner}
    </Link>
  );
}

export function OwnedChip({ owned }: { owned: OwnedPack }) {
  const st = packState(owned);
  const left = daysLeft(owned);
  const map = {
    active: ["bg-emerald-50 text-emerald-800", tx("Đã mua · còn {0} ngày", [left])],
    warn: ["bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]", tx("Sắp hết hạn · còn {0} ngày", [left])],
    expired: ["bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]", tx("Đã hết hạn")],
  } as const;
  return <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-bold ${map[st][0]}`}>{map[st][1]}</span>;
}

/* Thẻ "Gói của tôi" kèm thời hạn và nút học / gia hạn */
export function OwnedPackRow({ owned, onLearn, onRenew }: { owned: OwnedPack; onLearn: () => void; onRenew: () => void }) {
  const pack = findPack(owned.packId);
  const variant = pack && findVariant(pack, owned.variant);
  if (!pack || !variant) return null;
  const st = packState(owned);
  const left = daysLeft(owned);
  const total = variant.weeks * 7;
  const pct = Math.min(100, Math.max(0, Math.round(((total - Math.max(left, 0)) / total) * 100)));
  const tone =
    st === "expired"
      ? "border-[var(--sp-red-line)] bg-[var(--sp-red-bg)]"
      : st === "warn"
        ? "border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)]"
        : "border-[var(--sp-line)] bg-[var(--sp-surface)]";
  return (
    <div className={`rounded-[18px] border-2 p-4 ${tone}`}>
      <div className="flex flex-wrap items-center gap-3">
        <PackIcon pack={pack} size={46} />
        <div className="min-w-0 flex-1">
          <Link href={`/study-packs/${pack.id}`} className="font-bold text-[var(--sp-ink)] hover:underline">
            {pack.name}
          </Link>
          <p className="text-[12.5px] text-[var(--sp-muted)]">
            {tx(variant.tier)} {tx(variant.label)} · {tx("{0}/{1} buổi", [owned.done, owned.sessions])} ·{" "}
            {st === "expired" ? tx("hết hạn ngày {0}", [fmtDate(owned.expiresAt)]) : tx("hạn đến {0}", [fmtDate(owned.expiresAt)])}
          </p>
        </div>
        <OwnedChip owned={owned} />
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--sp-surface-2)]" aria-hidden="true">
        <div
          className={`h-full rounded-full ${st === "expired" ? "bg-[var(--sp-red)]" : st === "warn" ? "bg-[var(--sp-yellow)]" : "bg-[var(--sp-peri)]"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {st !== "active" && (
        <p className="mt-2.5 text-[13px] font-semibold text-[var(--sp-text-2)]">
          {st === "warn"
            ? tx("Gói sẽ đóng sau {0} ngày. Gia hạn thêm 1 tuần nếu cần học tiếp.", [left])
            : tx("Gói đã đóng: bạn vẫn xem lại được phần đã học, nhưng không học buổi mới.")}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={mini} onClick={onLearn}>
          {st === "expired" ? tx("Xem lại") : tx("Học tiếp →")}
        </button>
        {st !== "active" && (
          <button type="button" className={miniGhost} onClick={onRenew}>
            {tx("Gia hạn 1 tuần · {0}", [vnd(RENEW_PRICE)])}
          </button>
        )}
      </div>
    </div>
  );
}

/* Ô đánh giá: tóm tắt một dòng, lọc theo gói, danh sách cuộn được */
export function ReviewsBox({ pack, onWrite }: { pack: StudyPack; onWrite: () => void }) {
  const s = usePackStore();
  const [filter, setFilter] = useState("all");
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const all = reviewsOf(s, pack.id);
  const list = all.filter((r) => filter === "all" || r.variant === filter);
  const owned = s.owned.find((o) => o.packId === pack.id);
  const wrote = s.myReviews.some((r) => r.packId === pack.id);
  const total = pack.reviewCount + s.myReviews.filter((r) => r.packId === pack.id).length;
  const vLabel = (k: string) => {
    const v = findVariant(pack, k);
    return v ? tx("Gói {0}", [tx(v.label)]) : "";
  };

  return (
    <section className={`${card} flex min-h-[400px] flex-1 basis-0 flex-col overflow-hidden p-5`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-bold text-[var(--sp-ink)]">{tx("Đánh giá từ người đã mua")}</h2>
        {owned && !wrote && (
          <button type="button" className={mini} onClick={onWrite}>
            ✍️ {tx("Viết đánh giá")}
          </button>
        )}
      </div>

      {all.length === 0 ? (
        <p className="mt-3 text-[14px] text-[var(--sp-muted)]">{tx("Chưa có đánh giá. Hãy là người đầu tiên đánh giá sau khi học.")}</p>
      ) : (
        <>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--sp-line)] pb-3">
            <div className="flex items-center gap-2.5">
              <span className="font-[family-name:var(--font-sp-display)] text-[34px] leading-none text-[var(--sp-purple)]">
                {pack.rating.toString().replace(".", ",")}
              </span>
              <span className="leading-tight">
                <Stars n={5} className="text-[13px]" />
                <small className="block text-[12px] text-[var(--sp-muted)]">{tx("{0} đánh giá", [total])}</small>
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {REVIEW_CRITERIA.map(([k, v]) => (
                <span key={k} className="rounded-full bg-[var(--sp-surface-2)] px-2.5 py-1 text-[12px] text-[var(--sp-text-2)]">
                  {tx(k)} <b className="text-[var(--sp-amber-dark)]">{v.toString().replace(".", ",")}</b>
                </span>
              ))}
            </div>
          </div>

          {pack.variants.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[["all", tx("Tất cả")], ...pack.variants.map((v) => [v.key, tx(v.label)])].map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={`h-8 rounded-full border-2 px-3.5 text-[12.5px] font-bold ${
                    filter === k
                      ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white"
                      : "border-[var(--sp-line)] text-[var(--sp-text-2)] hover:border-[var(--sp-purple-deep)]"
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}

          <div
            tabIndex={0}
            aria-label={tx("Danh sách đánh giá, cuộn để xem thêm")}
            className="mt-2 min-h-0 flex-1 basis-0 overflow-y-auto pr-1 [mask-image:linear-gradient(to_bottom,#000_calc(100%-16px),transparent)]"
          >
            {list.length === 0 && <p className="py-3 text-[14px] text-[var(--sp-muted)]">{tx("Chưa có đánh giá cho gói này.")}</p>}
            {list.map((r) => {
              const anon = r.name === "Ẩn danh";
              return (
                <article
                  key={r.id}
                  className={`border-b border-dashed border-[var(--sp-line)] py-3 last:border-b-0 ${r.mine ? "-mx-2 rounded-xl bg-[var(--sp-lav)] px-2" : ""}`}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white"
                      style={{ background: anon ? "#8d84a3" : "#5b7fe3" }}
                    >
                      {anon ? "?" : r.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <b className="text-[14px] text-[var(--sp-ink)]">{anon ? tx("Ẩn danh") : r.name}</b>
                      {r.school && <small className="text-[12px] text-[var(--sp-muted)]"> · {r.school}</small>}
                      {r.mine && <small className="ml-1.5 rounded-full bg-[var(--sp-peri)] px-2 py-0.5 text-[10.5px] font-bold text-white">{tx("Của bạn")}</small>}
                      <div className="text-[12px] text-[var(--sp-muted)]">
                        <Stars n={r.stars} className="text-[12px]" /> · {vLabel(r.variant)} ·{" "}
                        {r.daysAgo === 0 ? tx("vừa xong") : tx("{0} ngày trước", [r.daysAgo])}
                      </div>
                    </div>
                    <span className="hidden shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 sm:inline">
                      ✓ {tx("Đã mua · học {0}/{1} buổi", [r.done, r.total])}
                    </span>
                  </div>
                  {r.tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 pl-10">
                      {r.tags.map((t) => (
                        <span key={t} className="rounded-md bg-[var(--sp-lav)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--sp-peri-dark)]">
                          {tx(t)}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="mt-1.5 pl-10 text-[14px] leading-6 text-[var(--sp-text-2)]">{r.text}</p>
                  {!r.mine && (
                    <button
                      type="button"
                      onClick={() => setLiked((m) => ({ ...m, [r.id]: !m[r.id] }))}
                      className={`ml-10 mt-1 text-[12.5px] font-semibold ${liked[r.id] ? "text-[var(--sp-peri-dark)]" : "text-[var(--sp-muted)]"}`}
                    >
                      👍 {tx("Hữu ích ({0})", [r.helpful + (liked[r.id] ? 1 : 0)])}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

export function ReviewDialog({ pack, owned, onClose, onSent }: { pack: StudyPack; owned: OwnedPack; onClose: () => void; onSent: () => void }) {
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [anon, setAnon] = useState(false);
  const variant = findVariant(pack, owned.variant);
  function send() {
    addReview({ packId: pack.id, name: anon ? "Ẩn danh" : tx("Bạn"), variant: owned.variant, stars, done: owned.done, total: owned.sessions, tags, text: text.trim() });
    onSent();
  }
  return (
    <Modal onClose={onClose}>
      <h3 className="pr-8 text-[20px] font-bold text-[var(--sp-ink)]">{tx("Đánh giá gói ôn")}</h3>
      <p className="mt-1 text-[13px] text-[var(--sp-muted)]">
        {pack.name} · {variant ? tx("Gói {0}", [tx(variant.label)]) : ""}
      </p>
      <p className="mt-4 text-[14px] font-semibold text-[var(--sp-text-2)]">{tx("Bạn chấm gói này mấy sao?")}</p>
      <div className="mt-1.5 flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setStars(n)}
            aria-label={tx("{0} sao", [n])}
            className={`text-[30px] leading-none transition ${n <= stars ? "text-[var(--sp-yellow)]" : "text-[var(--sp-line)] hover:text-[var(--sp-amber-line)]"}`}
          >
            ★
          </button>
        ))}
      </div>
      <p className="mt-4 text-[14px] font-semibold text-[var(--sp-text-2)]">{tx("Điểm nổi bật (chọn nhiều)")}</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {REVIEW_TAGS.map((t) => {
          const on = tags.includes(t);
          return (
            <button
              key={t}
              type="button"
              onClick={() => setTags((x) => (on ? x.filter((y) => y !== t) : [...x, t]))}
              className={`h-8 rounded-full border-2 px-3 text-[12.5px] font-bold ${on ? "border-[var(--sp-peri)] bg-[var(--sp-peri)] text-white" : "border-[var(--sp-line)] text-[var(--sp-text-2)]"}`}
            >
              {tx(t)}
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-[14px] font-semibold text-[var(--sp-text-2)]">{tx("Nhận xét")}</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={600}
        placeholder={tx("Gói này giúp bạn thế nào? Phần nào nên cải thiện?")}
        className="mt-1.5 min-h-[90px] w-full rounded-xl border-2 border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-[14px] text-[var(--sp-ink)] outline-none focus:border-[var(--sp-peri)]"
      />
      <label className="mt-2.5 flex items-center gap-2 text-[13.5px] text-[var(--sp-text-2)]">
        <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> {tx("Đăng ẩn danh")}
      </label>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>
          {tx("Để sau")}
        </button>
        <button type="button" className={btn} disabled={!stars || text.trim().length < 5} onClick={send}>
          {tx("Gửi đánh giá")}
        </button>
      </div>
    </Modal>
  );
}

export function PreviewDialog({ pack, variant, onClose, onBuy }: { pack: StudyPack; variant: PackVariant; onClose: () => void; onBuy: () => void }) {
  const [answer, setAnswer] = useState<number | null>(null);
  const options = ["Giữa nông dân và địa chủ", "Giữa dân tộc Việt Nam và thực dân Pháp", "Giữa công nhân và tư sản"];
  return (
    <Modal onClose={onClose} wide>
      <p className="text-[12.5px] font-semibold text-[var(--sp-muted)]">{tx("Xem thử miễn phí · {0}", [pack.name])}</p>
      <h3 className="mt-1 pr-8 text-[20px] font-bold text-[var(--sp-ink)]">{tx("Buổi 1 · Bối cảnh lịch sử và yêu cầu khách quan")}</h3>
      <div className="mt-3 rounded-2xl bg-[var(--sp-surface-2)] p-4 text-[14px] leading-7 text-[var(--sp-text-2)]">
        {tx(
          "Cuối thế kỷ XIX, thực dân Pháp hoàn thành xâm lược và khai thác thuộc địa, làm xã hội Việt Nam biến đổi sâu sắc: xuất hiện giai cấp mới, mâu thuẫn dân tộc trở thành mâu thuẫn chủ yếu. Các phong trào yêu nước theo khuynh hướng phong kiến và dân chủ tư sản lần lượt thất bại, đặt ra yêu cầu tìm con đường cứu nước mới…"
        )}
      </div>
      <p className="mt-4 text-[14.5px] font-bold text-[var(--sp-ink)]">{tx("Câu hỏi thử: Mâu thuẫn chủ yếu của xã hội Việt Nam đầu thế kỷ XX là gì?")}</p>
      <div className="mt-2 flex flex-col gap-2">
        {options.map((o, i) => {
          const picked = answer === i;
          const right = i === 1;
          return (
            <button
              key={o}
              type="button"
              onClick={() => setAnswer(i)}
              className={`rounded-xl border-2 px-3.5 py-2.5 text-left text-[14px] font-semibold ${
                answer === null
                  ? "border-[var(--sp-line)] text-[var(--sp-text-2)] hover:border-[var(--sp-peri)]"
                  : right
                    ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                    : picked
                      ? "border-[var(--sp-red)] bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]"
                      : "border-[var(--sp-line)] text-[var(--sp-muted)]"
              }`}
            >
              {tx(o)}
            </button>
          );
        })}
      </div>
      <div className="relative mt-4 overflow-hidden rounded-2xl border-2 border-dashed border-[var(--sp-line)] p-4">
        <p className="select-none text-[13.5px] text-[var(--sp-muted)] blur-[3px]">
          {tx("Buổi 2 · Nguyễn Ái Quốc tìm đường cứu nước… Buổi 3 · Hội nghị thành lập Đảng đầu năm 1930… Flashcard: 24 thẻ mốc sự kiện…")}
        </p>
        <span className="absolute inset-0 flex items-center justify-center text-[14px] font-bold text-[var(--sp-purple)]">
          🔒 {tx("Mua gói để học tiếp {0} buổi", [variant.sessions - 1])}
        </span>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>
          {tx("Đóng")}
        </button>
        <button type="button" className={btn} onClick={onBuy}>
          {tx("Mua gói · {0}", [vnd(variant.price)])}
        </button>
      </div>
    </Modal>
  );
}

/* Thanh toán gói ôn: mở ra là có QR luôn. Ngân hàng báo nhận đủ tiền thì máy chủ mở gói, giao diện tự chuyển */
export function CheckoutDialog({ pack, variant, onClose, onDone }: { pack: StudyPack; variant: PackVariant; onClose: () => void; onDone: () => void }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [thanks, setThanks] = useState(false);
  const end = Date.now() + variant.weeks * 7 * 24 * 60 * 60 * 1000;

  // Tạo đơn (hoặc dùng lại đơn đang chờ) ngay khi mở
  useEffect(() => {
    let alive = true;
    setError("");
    createOrder({ product: `pack:${pack.id}` })
      .then((created) => alive && setOrder(created))
      .catch((err) => alive && setError(err instanceof Error ? tx(err.message) : tx("Chưa tạo được mã QR, hãy thử lại.")));
    return () => {
      alive = false;
    };
  }, [pack.id, attempt]);

  const open = useCallback(async () => {
    setOpening(true);
    try {
      await activatePack(pack, variant); // máy chủ đã mở gói khi nhận tiền; gọi lại để lấy dữ liệu gói
      setThanks(true); // popup "Starly cảm ơn bạn đã thanh toán!", bấm nút mới vào học
    } catch (err) {
      setError(err instanceof Error ? tx(err.message) : tx("Chưa mở được gói, hãy thử lại."));
    } finally {
      setOpening(false);
    }
  }, [pack, variant]);

  // Chờ ngân hàng báo: hỏi trạng thái đơn vài giây một lần
  useEffect(() => {
    if (!order || order.status !== "pending" || order.simulate) return;
    const timer = window.setInterval(async () => {
      const latest = await fetchOrder(order.code).catch(() => null);
      if (!latest || latest.status === "pending") return;
      window.clearInterval(timer);
      setOrder(latest);
      if (latest.status === "paid") void open();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [order, open]);

  if (thanks) {
    return (
      <PaymentThanks
        detail={tx("Gói ôn {0} đã mở: {1} buổi đã vào lịch. Hoá đơn đã gửi vào Gmail của bạn.", [pack.name, variant.sessions])}
        cta={tx("Bắt đầu học")}
        onClose={onDone}
      />
    );
  }

  return (
    <Modal onClose={onClose}>
      <h3 className="pr-8 text-[20px] font-bold text-[var(--sp-ink)]">{tx("Mua gói ôn")}</h3>
      <p className="mt-1 text-[13px] text-[var(--sp-muted)]">
        {pack.name} · {tx(variant.tier)} {tx(variant.label)} · {tx("{0} buổi", [variant.sessions])}
      </p>

      {!order && !error && (
        <p className="mt-6 flex items-center justify-center gap-2 text-[14px] font-semibold text-[var(--sp-purple-deep)]">
          <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--sp-peri)]" />
          {tx("Đang tạo mã QR...")}
        </p>
      )}

      {order && order.status === "pending" && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl bg-[var(--sp-surface-2)] p-4">
            {order.qr_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={order.qr_url} alt={tx("Mã QR chuyển khoản")} width={168} height={168} className="h-[168px] w-[168px] shrink-0 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white object-contain" />
            ) : (
              <div className="flex h-[168px] w-[168px] shrink-0 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white text-[12px] font-semibold text-[var(--sp-muted)]">QR</div>
            )}
            <div className="min-w-0 text-[14px] leading-relaxed">
              <p className="text-[16px] font-bold text-[var(--sp-ink)]">{tx("Quét mã để chuyển khoản")}</p>
              <p>
                {tx("Số tiền:")} <b>{vnd(order.amount)}</b>
              </p>
              <p>
                {tx("Nội dung:")} <b>{order.code}</b>
              </p>
              <p className="text-[12.5px] text-[var(--sp-muted)]">{tx("Đơn giữ trong 30 phút. Chuyển đúng số tiền và nội dung để gói tự mở.")}</p>
            </div>
          </div>
          <p className="mt-3 flex items-center gap-2 text-[14px] font-semibold text-[var(--sp-pink-dark)]">
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--sp-pink)]" />
            {opening ? tx("Đã nhận tiền, đang mở gói…") : tx("Đang chờ ngân hàng xác nhận...")}
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] leading-6 text-[var(--sp-text-2)]">
            <li>{tx("Thời hạn {0}: {1} ngày, đến hết {2}", [tx(variant.label), variant.weeks * 7, fmtDate(end)])}</li>
            <li>{tx("Mở khoá tất cả {0} buổi ngay, học nhanh hay chậm tuỳ bạn", [variant.sessions])}</li>
            <li>{tx("Không trừ lượt tạo môn của bạn")}</li>
          </ul>
          {order.simulate && (
            <button
              type="button"
              className={`${btnGhost} mt-3 w-full`}
              disabled={opening}
              onClick={async () => {
                try {
                  await simulatePaid(order.code);
                  setOrder({ ...order, status: "paid" });
                  await open();
                } catch (err) {
                  setError(err instanceof Error ? tx(err.message) : tx("Có lỗi xảy ra, vui lòng thử lại."));
                }
              }}
            >
              {tx("Chạy thử: ngân hàng báo đã nhận tiền")}
            </button>
          )}
        </>
      )}

      {order && order.status === "paid" && (
        <div className="mt-4 rounded-2xl border-2 border-emerald-700 bg-emerald-50 p-4 text-[14px] text-emerald-900">
          <b className="block text-[16px]">{tx("Thanh toán thành công")}</b>
          {opening ? tx("Đang mở gói…") : tx("Gói đã mở. Hoá đơn đã gửi vào Gmail của bạn.")}
        </div>
      )}

      {order && (order.status === "expired" || order.status === "review") && (
        <div className="mt-4 flex flex-col gap-2">
          <p role="alert" className="rounded-xl bg-[var(--sp-amber-bg)] px-3 py-2 text-[13px] font-semibold text-[var(--sp-amber-dark)]">
            {order.status === "expired"
              ? tx("Đơn đã hết hạn. Nếu bạn đã chuyển khoản, hãy liên hệ hỗ trợ kèm mã đơn {0}.", [order.code])
              : tx("Giao dịch cần kiểm tra thủ công (sai số tiền hoặc nội dung). Liên hệ hỗ trợ kèm mã đơn {0}.", [order.code])}
          </p>
          {order.status === "expired" && (
            <button type="button" className={btn} onClick={() => { setOrder(null); setAttempt((n) => n + 1); }}>
              {tx("Tạo mã QR mới")}
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="mt-3 flex flex-col gap-2">
          <p role="alert" className="rounded-xl bg-[var(--sp-red-bg)] px-3 py-2 text-[13px] font-semibold text-[var(--sp-red-dark)]">
            {error}
          </p>
          {!order && (
            <button type="button" className={btnGhost} onClick={() => setAttempt((n) => n + 1)}>
              {tx("Thử lại")}
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}

export function ComingSoon() {
  return (
    <div className={`${card} mx-auto mt-10 max-w-lg p-8 text-center`}>
      <p className="text-[40px]">📦</p>
      <h1 className="mt-2 text-[24px] font-bold text-[var(--sp-purple)]">{tx("Gói ôn sẵn sắp ra mắt")}</h1>
      <p className="mt-2 text-[14.5px] text-[var(--sp-muted)]">{tx("Nhóm Starly đang soạn các gói ôn theo từng môn. Quay lại sau nhé!")}</p>
      <Link href="/" className={`${btnGhost} mt-5`}>
        {tx("Về Tổng quan")}
      </Link>
    </div>
  );
}
