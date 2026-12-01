"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { tx } from "@/lib/i18n";
import { STUDY_PACKS_ENABLED, findPack, fmtDate, packState, daysLeft, usePackStore, vnd, packLearnHref, syncOwnedPacks } from "@/lib/study-packs";
import {
  CheckoutDialog,
  ComingSoon,
  OwnedChip,
  PackIcon,
  PreviewDialog,
  ReviewDialog,
  ReviewsBox,
  btn,
  card,
  mini,
  useToast,
} from "@/components/study-pack-ui";
import { IconChevronLeft, IconChevronRight } from "@/components/icons";

export default function StudyPackDetailPage() {
  const { id } = useParams<{ id: string }>();
  const pack = findPack(String(id));
  const s = usePackStore();
  const owned = pack ? s.owned.find((o) => o.packId === pack.id) : undefined;
  const [vi, setVi] = useState<number | null>(null);
  const [dialog, setDialog] = useState<"preview" | "buy" | "review" | null>(null);
  const [toastNode, toast] = useToast();

  useEffect(() => {
    if (STUDY_PACKS_ENABLED) void syncOwnedPacks();
  }, []);

  if (!STUDY_PACKS_ENABLED) return <ComingSoon />;
  if (!pack || pack.soon || pack.variants.length === 0) {
    return (
      <div className={`${card} mx-auto mt-10 max-w-lg p-8 text-center`}>
        <h1 className="text-[22px] font-bold text-[var(--sp-purple)]">{tx("Gói này chưa mở bán")}</h1>
        <Link href="/study-packs" className={`${mini} mt-4`}>
          {tx("← Về Gói ôn sẵn")}
        </Link>
      </div>
    );
  }

  // Đã mua thì hiện đúng gói đã mua; chưa mua thì mặc định gói phổ biến
  const ownedIndex = owned ? pack.variants.findIndex((v) => v.key === owned.variant) : -1;
  const index = vi ?? (ownedIndex >= 0 ? ownedIndex : pack.defaultVariant);
  const v = pack.variants[index];
  const state = owned ? packState(owned) : null;
  const arrow =
    "flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] text-[var(--sp-purple-deep)] disabled:border-[var(--sp-line)] disabled:text-[var(--sp-soft)]";

  return (
    <div className="space-y-6">
      {toastNode}
      <nav className="text-[14px] font-semibold text-[var(--sp-muted)]">
        <Link href="/study-packs" className="text-[var(--sp-peri-dark)] hover:underline">
          {tx("Gói ôn sẵn")}
        </Link>{" "}
        › <span className="text-[var(--sp-ink)]">{pack.name}</span>
      </nav>

      <div className="grid items-stretch gap-[22px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-[18px]">
          <section className={`${card} flex items-center gap-5 !bg-[var(--sp-purple-deep)] p-6 text-white !shadow-[5px_5px_0_var(--sp-pink)]`}>
            <span className="hidden sm:block">
              <PackIcon pack={pack} size={86} />
            </span>
            <div className="min-w-0">
              <p className="font-serif text-[15px] italic opacity-80">
                {tx("Gói ôn sẵn")} · {pack.version}
              </p>
              <h1 className="font-[family-name:var(--font-sp-display)] text-[28px] leading-tight !text-white sm:text-[36px]">{pack.name}</h1>
              <p className="mt-1 text-[13px] opacity-85">
                <span className="font-bold text-[var(--sp-yellow)]">★ {pack.rating.toString().replace(".", ",")}</span> ·{" "}
                {tx("{0} lượt mua", [pack.sold])}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5 text-[12px] font-bold">
                {[tx("✓ Starly biên soạn"), tx("{0} chương", [pack.chapters]), tx("{0} buổi", [v.sessions]), tx("{0} câu hỏi", [v.questions])].map((t) => (
                  <span key={t} className="rounded-full bg-white/15 px-2.5 py-1">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          </section>
          <ReviewsBox pack={pack} onWrite={() => setDialog("review")} />
        </div>

        {/* Khung mua: cao bằng cột trái, nút Mua luôn ở đáy */}
        <aside className={`${card} flex flex-col gap-2 p-[18px]`}>
          <b className="text-[16px] text-[var(--sp-ink)]">{owned ? tx("Gói của bạn") : pack.variants.length > 1 ? tx("Chọn thời gian ôn") : tx("Gói ôn {0}", [tx(v.label)])}</b>
          {pack.variants.length > 1 ? (
            <>
              <div className="flex items-center gap-2 rounded-2xl border-2 border-[var(--sp-purple-deep)] p-1.5">
                <button type="button" className={arrow} disabled={index === 0} onClick={() => setVi(index - 1)} aria-label={tx("Gói ngắn hơn")}>
                  <IconChevronLeft size={18} />
                </button>
                <div className="flex-1 text-center leading-tight">
                  <b className="block text-[19px] text-[var(--sp-ink)]">{tx(v.label)}</b>
                  <small className="text-[12px] text-[var(--sp-muted)]">{tx(v.tier)}</small>
                </div>
                <button
                  type="button"
                  className={arrow}
                  disabled={index === pack.variants.length - 1}
                  onClick={() => setVi(index + 1)}
                  aria-label={tx("Gói dài hơn")}
                >
                  <IconChevronRight size={18} />
                </button>
              </div>
              <div className="flex gap-1.5">
                {pack.variants.map((x, i) => (
                  <button
                    key={x.key}
                    type="button"
                    onClick={() => setVi(i)}
                    className={`h-8 flex-1 whitespace-nowrap rounded-full border-2 text-[12px] font-bold ${
                      i === index ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white" : "border-[var(--sp-line)] text-[var(--sp-text-2)]"
                    }`}
                  >
                    {tx(x.label)} · {x.price / 1000}k
                  </button>
                ))}
              </div>

            </>
          ) : (
            <div className="flex items-center gap-3 rounded-2xl border-2 border-[var(--sp-purple-deep)] px-3.5 py-2.5">
              <span className="text-[22px]">⏳</span>
              <span className="leading-tight">
                <b className="block text-[19px] text-[var(--sp-ink)]">{tx(v.label)}</b>
                <small className="text-[12px] text-[var(--sp-muted)]">{tx("{0} buổi · {1} câu hỏi", [v.sessions, v.questions])}</small>
              </span>
            </div>
          )}

          {owned && owned.variant === v.key ? (
            <>
              <div className="mt-2 flex items-center gap-2">
                <OwnedChip owned={owned} />
              </div>
              <ul className="my-1.5 flex flex-1 list-disc flex-col justify-evenly pl-[18px] text-[13px] leading-[1.7] text-[var(--sp-text-2)]">
                <li>{tx("Mua ngày {0}", [fmtDate(owned.boughtAt)])}</li>
                <li>
                  {state === "expired"
                    ? tx("Hết hạn ngày {0}", [fmtDate(owned.expiresAt)])
                    : tx("Hạn đến {0} (còn {1} ngày)", [fmtDate(owned.expiresAt), daysLeft(owned)])}
                </li>
                <li>{tx("Đã học {0}/{1} buổi", [owned.done, owned.sessions])}</li>
                <li>{state === "expired" ? tx("Xem lại phần đã học, không học buổi mới") : tx("Mở khoá tất cả buổi, học theo nhịp của bạn")}</li>
              </ul>
              <Link href={packLearnHref(owned) ?? "/study-packs"} className={`${btn} mt-auto`}>
                {state === "expired" ? tx("Gia hạn hoặc xem lại →") : tx("Vào học →")}
              </Link>
            </>
          ) : (
            <>
              <p className="mt-1 font-[family-name:var(--font-sp-display)] text-[40px] leading-none text-[var(--sp-pink)]">{vnd(v.price)}</p>
              <p className="text-[13px] font-semibold text-[var(--sp-peri-dark)]">{tx("Hợp với: {0}", [tx(v.fit)])}</p>
              <ul className="my-1.5 flex flex-1 list-disc flex-col justify-evenly pl-[18px] text-[13px] leading-[1.7] text-[var(--sp-text-2)]">
                <li>{tx("{0} buổi học soạn sẵn, {1} câu hỏi", [v.sessions, v.questions])}</li>
                {v.perks.map((x) => (
                  <li key={x}>{tx(x)}</li>
                ))}
                <li>{tx("Thời hạn {0} kể từ khi mua, mở khoá tất cả buổi", [tx(v.label)])}</li>
                <li>{tx("Nhắc trước khi hết hạn · không trừ lượt môn")}</li>
              </ul>
              {owned && (
                <p className="text-[12px] font-semibold text-[var(--sp-amber-dark)]">
                  {tx("Bạn đang có gói {0}. Mua gói này sẽ thay gói cũ.", [tx(pack.variants[ownedIndex]?.label ?? "")])}
                </p>
              )}
              <button type="button" className={`${btn} mt-auto`} onClick={() => setDialog("buy")}>
                {tx("Mua gói · {0}", [vnd(v.price)])}
              </button>
              <p className="text-center text-[11.5px] font-semibold text-[var(--sp-soft)]">{tx("QR ngân hàng · mở khoá ngay · Không tự gia hạn")}</p>
            </>
          )}
        </aside>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [v.sessions, tx("buổi học")],
          [v.questions, tx("câu hỏi luyện tập")],
          [pack.chapters, tx("chương · 1 mindmap")],
          [`~${Math.round((v.sessions * 35) / 60)} ${tx("giờ")}`, tx("tổng thời gian học")],
        ].map(([n, l]) => (
          <div key={String(l)} className="rounded-[18px] border-2 border-[var(--sp-line)] bg-[var(--sp-surface)] px-4 py-3">
            <b className="block text-[22px] text-[var(--sp-ink)]">{n}</b>
            <span className="text-[13px] text-[var(--sp-muted)]">{l}</span>
          </div>
        ))}
      </div>

      <section className={card}>
        <div className="flex items-center justify-between gap-3 border-b-2 border-[var(--sp-line)] px-5 py-4">
          <h2 className="text-[17px] font-bold text-[var(--sp-ink)]">{tx("Nội dung gói")}</h2>
          <span className="text-[13px] text-[var(--sp-muted)]">{tx("Buổi đầu được xem thử miễn phí")}</span>
        </div>
        {v.rows.map(([no, name, sessions, qs], i) => (
          <div key={name} className="flex flex-wrap items-center gap-3 border-b border-[var(--sp-line)] px-5 py-3.5 last:border-b-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--sp-lav)] font-bold text-[var(--sp-peri-dark)]">{no}</span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14.5px] font-bold text-[var(--sp-ink)]">{tx(name)}</h3>
              <p className="text-[12.5px] text-[var(--sp-muted)]">{tx("{0} buổi · {1} câu hỏi", [sessions, qs])}</p>
            </div>
            {owned && owned.variant === v.key && state !== "expired" ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[12px] font-bold text-emerald-800">✓ {tx("Mở khoá")}</span>
            ) : i === 0 ? (
              <button type="button" className={mini} onClick={() => setDialog("preview")}>
                {tx("Xem thử buổi 1")}
              </button>
            ) : (
              <span className="text-[12.5px] font-semibold text-[var(--sp-soft)]">🔒 {tx("Mua gói để mở")}</span>
            )}
          </div>
        ))}
      </section>

      {dialog === "preview" && <PreviewDialog pack={pack} variant={v} onClose={() => setDialog(null)} onBuy={() => setDialog("buy")} />}
      {dialog === "buy" && (
        <CheckoutDialog
          pack={pack}
          variant={v}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setVi(null);
            toast(tx("Đã mở khoá gói {0}. Chúc bạn ôn tốt!", [tx(v.label)]));
          }}
        />
      )}
      {dialog === "review" && owned && (
        <ReviewDialog
          pack={pack}
          owned={owned}
          onClose={() => setDialog(null)}
          onSent={() => {
            setDialog(null);
            toast(tx("Cảm ơn bạn đã đánh giá!"));
          }}
        />
      )}
    </div>
  );
}
