"use client";

import { useEffect, useMemo, useState } from "react";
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
      <section className={`${card} overflow-hidden !bg-[var(--sp-purple-deep)] p-6 text-white sm:p-8`}>
        <p className="font-serif text-[15px] italic opacity-80">{tx("Do nhóm Starly biên soạn")}</p>
        <h1 className="mt-1 font-[family-name:var(--font-sp-display)] text-[34px] leading-tight !text-white sm:text-[40px]">{tx("Gói ôn sẵn")}</h1>
        <p className="mt-2 max-w-[620px] text-[14.5px] leading-6 opacity-90">
          {tx("Bài học, câu hỏi và đề luyện đã soạn sẵn theo giáo trình. Gói ôn 2 tuần, mua xong học ngay, không trừ lượt tạo môn.")}
        </p>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tx("Tìm môn học…")}
          className="mt-5 h-11 w-full max-w-[420px] rounded-2xl border-2 border-white/30 bg-white/10 px-4 text-[14.5px] text-white placeholder:text-white/60 outline-none focus:border-white"
        />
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
        <div className="mb-3 flex items-end justify-between gap-3">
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
