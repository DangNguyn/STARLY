"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import StarlyModel from "@/components/starly-model";
import { useRouter } from "next/navigation";
import { tx } from "@/lib/i18n";
import {
  PACKS,
  RENEW_DAYS,
  RENEW_PRICE,
  STUDY_PACKS_ENABLED,
  findPack,
  markPacksSeen,
  removeOwned,
  renewPack,
  simulateExpiry,
  usePackStore,
  packLearnHref,
  syncOwnedPacks,
  vnd,
} from "@/lib/study-packs";
import { ComingSoon, Modal, OwnedPackRow, PackCard, btn, btnGhost, card, useToast } from "@/components/study-pack-ui";

const SHOW_DEMO_TOOLS = process.env.NODE_ENV !== "production";

export default function StudyPacksPage() {
  const s = usePackStore();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [renewId, setRenewId] = useState<string | null>(null);
  const [toastNode, toast] = useToast();

  useEffect(() => {
    if (!STUDY_PACKS_ENABLED) return;
    markPacksSeen();
    void syncOwnedPacks();
  }, []);

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return PACKS.filter((p) => !k || p.name.toLowerCase().includes(k) || p.code.toLowerCase().includes(k));
  }, [q]);

  if (!STUDY_PACKS_ENABLED) return <ComingSoon />;

  const renewPackInfo = renewId ? findPack(renewId) : null;

  return (
    <div className="space-y-7">
      {toastNode}
      <section className={`${card} relative overflow-hidden !bg-[var(--sp-purple)] text-white`}>
        <span aria-hidden className="pointer-events-none absolute right-[230px] top-5 text-[18px] text-[var(--sp-yellow)]">✦</span>
        <span aria-hidden className="pointer-events-none absolute right-8 top-7 text-[13px] text-[var(--sp-pink-line)]">✦</span>
        <div className="grid items-end gap-4 px-6 pb-5 pt-6 sm:px-8 md:grid-cols-[minmax(0,1fr)_240px]">
          <div className="pb-1">
            <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] px-3 py-0.5 text-[12px] font-bold text-[#5c3b00]">
              ✦ {tx("Do nhóm Starly biên soạn")}
            </span>
            <h1 className="mt-3 font-[family-name:var(--font-sp-display)] text-[34px] font-bold leading-[1.1] !text-white sm:text-[42px]">
              {tx("Gói ôn sẵn,")} <span className="sp-accent font-normal italic text-[var(--sp-yellow)]">{tx("mở ra là học")}</span>
            </h1>
            <p className="mt-2 max-w-[520px] text-[14.5px] leading-6 text-white/85">
              {tx("Bài học, câu hỏi và đề luyện soạn theo giáo trình. Không trừ lượt tạo môn.")}
            </p>
            <form
              className="mt-5 grid max-w-[460px] grid-cols-[minmax(0,1fr)_96px] gap-1.5 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-1.5 shadow-[3px_3px_0_var(--sp-purple-deep)]"
              onSubmit={(e) => {
                e.preventDefault();
                document.getElementById("all-packs")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              <label className="flex items-center gap-2 px-2.5 text-[var(--sp-muted)]">
                <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={tx("Tìm môn học…")}
                  aria-label={tx("Tìm môn học…")}
                  className="h-9 w-full bg-transparent text-[14.5px] text-[var(--sp-ink)] outline-none placeholder:text-[var(--sp-soft)]"
                />
              </label>
              <button type="submit" className="sp-btn sp-btn-primary h-10 text-[14px]">{tx("Tìm")}</button>
            </form>
          </div>
          <div className="relative -mb-5 hidden flex-col items-center md:flex">
            <p className="relative -mb-2 w-max max-w-[230px] rounded-[18px] border-2 border-[var(--sp-purple-deep)] bg-white px-3.5 py-1.5 text-center text-[13px] font-bold text-[var(--sp-ink)] shadow-[3px_3px_0_var(--sp-pink-line)] after:absolute after:left-1/2 after:top-full after:-translate-x-1/2 after:border-8 after:border-b-0 after:border-transparent after:border-t-[var(--sp-purple-deep)]">
              {tx("Mình học cùng bạn nhé!")}
            </p>
            <div className="relative h-[220px] w-[220px]">
              <span aria-hidden className="absolute bottom-3 left-1/2 h-4 w-[120px] -translate-x-1/2 rounded-[50%] bg-[var(--sp-purple-deep)]/60" />
              <StarlyModel clip="Idle" interactive />
            </div>
          </div>
        </div>
        <ol className="grid gap-2 border-t-2 border-[var(--sp-purple-deep)] bg-white/10 px-6 py-3 sm:grid-cols-[minmax(0,1fr)_20px_minmax(0,1fr)_20px_minmax(0,1fr)] sm:items-center sm:px-8">
          {[tx("Chọn môn, thanh toán"), tx("Học buổi soạn sẵn"), tx("Làm bài 15 câu mỗi buổi")].map((label, i) => (
            <Fragment key={label}>
              {i > 0 && <span aria-hidden className="hidden text-center text-white/60 sm:block">→</span>}
              <li className="flex items-center gap-2.5 text-[13.5px] font-semibold">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] text-[13px] font-bold text-[#5c3b00]">
                  {i + 1}
                </span>
                {label}
              </li>
            </Fragment>
          ))}
        </ol>
      </section>

      {s.owned.length > 0 && (
        <section>
          <h2 className="mb-3 text-[18px] font-bold text-[var(--sp-ink)]">{tx("Gói của tôi")}</h2>
          <div className="grid gap-3 xl:grid-cols-2">
            {s.owned.map((o) => (
              <div key={o.packId}>
                <OwnedPackRow
                  owned={o}
                  onLearn={() => {
                    const href = packLearnHref(o);
                    if (href) router.push(href);
                    else toast(tx("Gói này chưa có bài học trên máy chủ. Hãy mua lại để mở bài học."));
                  }}
                  onRenew={() => setRenewId(o.packId)}
                />
                {SHOW_DEMO_TOOLS && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 px-1 text-[12px] text-[var(--sp-soft)]">
                    {tx("Xem thử (chỉ hiện trên máy):")}
                    <button type="button" className="underline" onClick={() => simulateExpiry(o.packId, 2)}>
                      {tx("còn 2 ngày")}
                    </button>
                    <button type="button" className="underline" onClick={() => simulateExpiry(o.packId, 0)}>
                      {tx("hết hạn")}
                    </button>
                    <button type="button" className="underline" onClick={() => removeOwned(o.packId)}>
                      {tx("xoá gói đã mua")}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <div id="all-packs" className="mb-3 flex scroll-mt-6 items-end justify-between gap-3">
          <h2 className="text-[18px] font-bold text-[var(--sp-ink)]">{tx("Tất cả gói")}</h2>
          <span className="text-[13px] text-[var(--sp-muted)]">{tx("{0} môn", [list.length])}</span>
        </div>
        {list.length === 0 ? (
          <p className="text-[14px] text-[var(--sp-muted)]">{tx("Không tìm thấy môn phù hợp.")}</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {list.map((p) => (
              <PackCard key={p.id} pack={p} />
            ))}
          </div>
        )}
      </section>

      {renewPackInfo && (
        <Modal onClose={() => setRenewId(null)}>
          <h3 className="pr-8 text-[20px] font-bold text-[var(--sp-ink)]">{tx("Gia hạn gói ôn")}</h3>
          <p className="mt-1 text-[13px] text-[var(--sp-muted)]">{renewPackInfo.name}</p>
          <p className="mt-4 text-[14.5px] text-[var(--sp-text-2)]">
            {tx("Thêm {0} ngày học, giữ nguyên tiến độ đã học.", [RENEW_DAYS])}{" "}
            <b className="text-[var(--sp-pink-dark)]">{vnd(RENEW_PRICE)}</b>
          </p>
          <p className="mt-3 rounded-xl bg-[var(--sp-amber-bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--sp-amber-dark)]">
            {tx("Bản xem trước: chưa thu tiền thật.")}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setRenewId(null)}>
              {tx("Để sau")}
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => {
                renewPack(renewPackInfo.id);
                setRenewId(null);
                toast(tx("Đã gia hạn thêm {0} ngày", [RENEW_DAYS]));
              }}
            >
              {tx("Giả lập gia hạn · {0}", [vnd(RENEW_PRICE)])}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
