"use client";

/*
 * Khu đổi sao (trang sau của "Nhật ký chuỗi học" trong bảng Sao Starly) và hộp đồng hồ chuỗi 24 giờ.
 * Giá và luật do backend/stars.py quyết định (SHOP, unlock()); ở đây chỉ hiển thị và gọi POST /api/stars/unlock.
 */

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { currentLocale, tx } from "@/lib/i18n";
import { unlockWithStars, useStars, type StarSummary } from "@/lib/stars";
import { IconArrowLeft, IconLock, IconX } from "@/components/icons";

type Data = StarSummary;

/* Đường vẽ biểu tượng 24×24 cho các thẻ (nét, không tô) */
const PATHS = {
  snow: "M12 2v20M4.9 6.5l14.2 11M19.1 6.5L4.9 17.5M9 3.5l3 2 3-2M9 20.5l3-2 3 2",
  flame: "M12 22c4 0 7-2.7 7-6.8 0-3.4-2.3-5.6-4-7.7-.4 2-1.5 3.2-2.7 3.7.3-3.2-1-6.3-3.8-9.2-.3 3.6-2.5 5.9-3.6 8.1C4.3 11.3 5 13 5 15.2 5 19.3 8 22 12 22z",
  cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4",
  x2: "M4 8l6 8M10 8l-6 8M14 10a2 2 0 1 1 4 0c0 2-4 3.5-4 6h4.5",
  ticket: "M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4zM9 6v12",
};

type ShopItem = { id: string; name: string; desc: string; img?: string; icon?: keyof typeof PATHS; tint?: string; ink?: string };

export const SHOP_SECTIONS: { side: "left" | "right"; title: string; items: ShopItem[] }[] = [
  {
    side: "left",
    title: "Giữ chuỗi",
    items: [
      { id: "streak.freeze", name: "Đóng băng chuỗi", desc: "Đổi sẵn để phòng hờ: lỡ quá 24 giờ chưa học thì thẻ tự dùng, chuỗi không đứt. Giữ tối đa 2 thẻ.", icon: "snow", tint: "#e3f3ff", ink: "#2f7fc1" },
      { id: "streak.restore", name: "Khôi phục chuỗi", desc: "Thẻ cất vào túi. Khi chuỗi đứt, trong 48 giờ bấm thẻ Khôi phục ở trang Nhật ký để nối lại chuỗi. Mỗi 30 ngày dùng 1 lần.", icon: "flame", tint: "#ffe9e3", ink: "#d4472a" },
      { id: "streak.leave", name: "Ngày nghỉ phép", desc: "Thẻ cất vào túi. Bấm thẻ Nghỉ phép ở trang Nhật ký rồi chọn ngày trên lịch: ngày đó không học vẫn giữ chuỗi.", icon: "cal", tint: "#efeafb", ink: "#4a4fb8" },
    ],
  },
  {
    side: "left",
    title: "Ưu đãi",
    items: [
      { id: "boost.double", name: "Nhân đôi sao 24 giờ", desc: "Sao từ nhiệm vụ hằng ngày được ×2 trong 24 giờ kể từ lúc đổi.", icon: "x2", tint: "#fff1c7", ink: "#a06a00" },
      { id: "voucher.10k", name: "Phiếu giảm 10.000đ", desc: "Dùng khi mua gói môn. Mỗi tháng đổi 1 phiếu.", icon: "ticket", tint: "#e6f6ee", ink: "#1f8a5b" },
    ],
  },
  {
    side: "right",
    title: "Trang phục Starly",
    items: [
      { id: "outfit.pajama", name: "Đồ ngủ chuối", desc: "Áo, quần, nón ngủ, dép bông và gối nằm.", img: "/mascot/wardrobe/outfit.pajama.png" },
      { id: "outfit.grad", name: "Đồ tốt nghiệp", desc: "Áo choàng, dải băng STARLY, mũ và cuộn bằng.", img: "/mascot/wardrobe/outfit.grad.png" },
      { id: "outfit.aodai", name: "Áo dài, nón lá", desc: "Áo dài đỏ hai vạt, quần trắng và nón lá.", img: "/mascot/wardrobe/outfit.aodai.png" },
    ],
  },
  {
    side: "right",
    title: "Nhà của Starly",
    items: [
      { id: "house.rug", name: "Thảm chuối", desc: "Thay thảm tròn bằng thảm hình quả chuối.", img: "/mascot/house/rug.svg" },
      { id: "house.lights", name: "Dây đèn lấp lánh", desc: "Giăng ngang tường, tắt đèn là sáng màu.", img: "/mascot/house/lights.svg" },
      { id: "house.lamp", name: "Đèn ngủ ngôi sao", desc: "Treo giữa phòng, tắt đèn là trần có sao.", img: "/mascot/house/lamp.svg" },
      { id: "house.tree", name: "Cây chuối con", desc: "Thay chậu cây cũ, có buồng chuối nhỏ.", img: "/mascot/house/tree.svg" },
      { id: "house.bag", name: "Ghế lười", desc: "Ghế lười tím cho Starly ngồi đọc sách.", img: "/mascot/house/bag.svg" },
      { id: "house.fish", name: "Bể cá mini", desc: "Cá vàng bơi tung tăng trên kệ gỗ.", img: "/mascot/house/fish.svg" },
    ],
  },
];

/* Đồng hồ chạy từng giây (cho đếm ngược hạn giữ chuỗi) */
export function useNow(active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const two = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, "0");
export function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${two(s / 3600)}:${two((s % 3600) / 60)}:${two(s % 60)}`;
}
function clockLabel(iso: string, now: number) {
  const d = new Date(iso);
  const today = new Date(now);
  const time = d.toLocaleTimeString(currentLocale(), { hour: "2-digit", minute: "2-digit" });
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return tx("{0} hôm nay", [time]);
  if (d.toDateString() === tomorrow.toDateString()) return tx("{0} ngày mai", [time]);
  return tx("{0} hôm qua", [time]);
}

/* Hộp trạng thái chuỗi: đồng hồ 24 giờ từ lần học gần nhất */
export function StreakClockBox({ data, onGo, onRestore, onUseRestore }: { data: Data; onGo: () => void; onRestore: () => void; onUseRestore: () => void }) {
  const clock = data.streak_clock;
  const now = useNow(Boolean(clock));
  const need = data.streak_seconds ?? 30;
  const secs = Math.min(need, data.today_seconds ?? 0);
  const studyLink = (
    <Link href="/study-materials" onClick={onGo} className="mt-2 inline-block text-[12.5px] font-bold text-[var(--sp-peri-dark)] hover:underline">
      {tx("Vào học")} →
    </Link>
  );
  const progress = !data.studied_today && (
    <div className="mt-2 flex items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/70 dark:bg-black/20">
        <div className="h-full rounded-full bg-[var(--sp-pink)]" style={{ width: `${(secs / need) * 100}%` }} />
      </div>
      <small className="text-[12px] font-bold text-[var(--sp-pink-dark)]">{secs}/{need}s</small>
    </div>
  );
  const freezes = clock && clock.freezes > 0 && (
    <span className="rounded-full bg-[#e3f3ff] px-2 py-0.5 text-[11.5px] font-extrabold text-[#2f7fc1]">❄ {tx("{0} thẻ đóng băng", [clock.freezes])}</span>
  );

  const broken = clock?.broken && !clock.deadline ? clock.broken : null;
  if (broken) {
    const left = new Date(broken.restore_until).getTime() - now;
    return (
      <Box tone="red">
        <Row title={tx("Chuỗi {0} ngày đã đứt lúc {1}", [broken.length, clockLabel(broken.broke_at, now)])} right={broken.can_restore && left > 0 ? tx("còn {0}", [countdown(left)]) : ""} />
        <p className="mt-1 text-[12.5px] leading-relaxed">
          {broken.can_restore && left > 0
            ? (clock?.restores ?? 0) > 0
              ? tx("Quá 24 giờ chưa học nên chuỗi về 0. Bạn đang có {0} thẻ khôi phục, dùng ngay để nối lại chuỗi.", [clock?.restores ?? 0])
              : tx("Quá 24 giờ chưa học nên chuỗi về 0. Đổi thẻ Khôi phục chuỗi ({0} sao) rồi dùng để nối lại.", [data.shop?.["streak.restore"] ?? broken.price])
            : broken.reason || tx("Đã quá 48 giờ nên không khôi phục được nữa. Học 30 giây để bắt đầu chuỗi mới nhé.")}
        </p>
        {broken.can_restore && left > 0 ? (
          <button type="button" onClick={(clock?.restores ?? 0) > 0 ? onUseRestore : onRestore} className="mt-2 h-9 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] px-3 text-[13px] font-extrabold text-[#2b2a52]">
            {(clock?.restores ?? 0) > 0 ? tx("Dùng thẻ khôi phục chuỗi") : `${tx("Đổi thẻ ở Khu đổi sao")} →`}
          </button>
        ) : (
          <>
            {progress}
            {studyLink}
          </>
        )}
      </Box>
    );
  }

  if (!clock?.deadline) {
    return (
      <Box tone="pink">
        <p className="text-[13.5px] font-bold text-[var(--sp-pink-dark)]">{tx("Vào học bài {0} giây để bắt đầu chuỗi", [need])}</p>
        {progress}
        {studyLink}
      </Box>
    );
  }

  const deadline = new Date(clock.deadline).getTime();
  const left = deadline - now;
  const windowMs = clock.window_hours * 3600_000;
  const urgent = left <= 3 * 3600_000;
  const tone = data.studied_today && !urgent ? "green" : urgent ? "pink" : "lav";
  return (
    <Box tone={tone}>
      <Row
        title={
          data.studied_today && !urgent
            ? tx("Đã giữ chuỗi hôm nay ✓")
            : urgent
              ? tx("Sắp mất chuỗi! Học trước {0}", [clockLabel(clock.deadline, now)])
              : tx("Học trước {0} để giữ chuỗi", [clockLabel(clock.deadline, now)])
        }
        right={tx("còn {0}", [countdown(left)])}
      />
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/10">
        <div className={`h-full rounded-full ${urgent ? "bg-[var(--sp-pink)]" : tone === "green" ? "bg-emerald-500" : "bg-[var(--sp-peri)]"}`} style={{ width: `${Math.min(100, Math.max(2, 100 - (left / Math.max(windowMs, left)) * 100))}%` }} />
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] leading-relaxed">
        <span>
          {clock.last_at && tx("Lần học gần nhất: {0}.", [clockLabel(clock.last_at, now)])} {tx("Quá {0} giờ không học là chuỗi về 0.", [clock.window_hours])}
        </span>
        {freezes}
        {clock.leave_used && <span className="rounded-full bg-[var(--sp-lav)] px-2 py-0.5 text-[11.5px] font-extrabold text-[var(--sp-purple-deep)]">{tx("Đang nghỉ phép +24 giờ")}</span>}
      </p>
      {progress}
      {!data.studied_today && studyLink}
    </Box>
  );
}

function Box({ tone, children }: { tone: "red" | "pink" | "green" | "lav"; children: ReactNode }) {
  const tones = {
    red: "border-[#f2b3a6] bg-[#fff1ee] text-[#8f2f1d]",
    pink: "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]",
    green: "border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:bg-transparent dark:text-emerald-300",
    lav: "border-[var(--sp-lav-line)] bg-[var(--sp-lav)] text-[var(--sp-purple-deep)]",
  };
  return <div className={`mt-3 rounded-2xl border-[1.5px] px-3.5 py-3 ${tones[tone]}`}>{children}</div>;
}

function Row({ title, right }: { title: string; right: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p className="text-[13.5px] font-bold">{title}</p>
      {right && <b className="shrink-0 font-[family-name:var(--font-sp-display)] text-[17px] tabular-nums">{right}</b>}
    </div>
  );
}

/* Trạng thái nút của từng món. block: chưa dùng được lúc này, bấm vào thì hiện hướng dẫn */
function itemState(item: ShopItem, data: Data): { label: string; ready: boolean; price: number; note?: string; done?: boolean; block?: string } {
  const price = data.shop?.[item.id] ?? 0;
  const clock = data.streak_clock;
  const owned = new Set(data.owned ?? []);
  const off = (label: string, note?: string) => ({ label, ready: false, price, note, done: true });
  if (item.id.startsWith("outfit.") || item.id.startsWith("house.")) {
    if (owned.has(item.id)) return off(tx("Đã có ✓"), item.id.startsWith("house.") ? tx("Vào Nhà của Starly để bày đồ.") : tx("Vào Nhà của Starly để mặc."));
  }
  if (item.id === "streak.freeze" && clock && clock.freezes >= clock.freeze_max) return off(tx("Đã đủ {0}/{0}", [clock.freeze_max]));
  if (item.id === "boost.double" && data.double_today) {
    const until = data.double_until ? new Date(data.double_until) : null;
    const when = until && !Number.isNaN(until.getTime())
      ? `${String(until.getHours()).padStart(2, "0")}:${String(until.getMinutes()).padStart(2, "0")} ${until.getDate()}/${until.getMonth() + 1}`
      : "";
    return off(tx("Đang ×2"), when ? tx("Hiệu lực tới {0}", [when]) : undefined);
  }
  if (item.id === "voucher.10k" && data.voucher_month) return off(tx("Đã đổi tháng này"));
  let block: string | undefined;
  return { label: `${data.balance < price ? "🔒" : "⭐"} ${tx("{0} sao", [price])}`, ready: true, price, block };
}

/* Một trang của Khu đổi sao (trái: Giữ chuỗi + Ưu đãi; phải: Trang phục + Nhà) */
export function ShopPage({ side, data, onBack, onBought }: { side: "left" | "right"; data: Data; onBack?: () => void; onBought: (name: string) => void }) {
  const [buy, setBuy] = useState<(ShopItem & { block?: string }) | null>(null);
  return (
    <div className="px-5 pb-6 pt-6 md:pt-7">
      {side === "left" ? (
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-[family-name:var(--font-sp-accent)] text-[15px] italic text-[var(--sp-pink-dark)]">{tx("Trang sau của nhật ký")}</p>
            <h3 className="text-[22px] font-bold leading-tight text-[var(--sp-ink)]">{tx("Khu đổi sao")}</h3>
          </div>
          {onBack && (
            <button type="button" onClick={onBack} className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-[1.5px] border-[var(--sp-purple-deep)] px-3 text-[13px] font-bold text-[var(--sp-purple-deep)] hover:bg-[var(--sp-lav)]">
              <IconArrowLeft size={15} /> {tx("Nhật ký")}
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 pr-10">
          <p className="font-[family-name:var(--font-sp-accent)] text-[15px] italic text-[var(--sp-pink-dark)]">{tx("Khu đổi sao · trang 2")}</p>
          <span className="rounded-full bg-[var(--sp-amber-bg)] px-2.5 py-1 text-[12.5px] font-extrabold text-[var(--sp-amber-dark)]">⭐ {data.balance.toLocaleString(currentLocale())}</span>
        </div>
      )}
      {side === "left" && (data.vouchers ?? 0) > 0 && (
        <p className="mt-2 rounded-xl bg-[#e6f6ee] px-3 py-2 text-[12.5px] font-semibold text-[#1f6e49]">
          🎟 {tx("Bạn đang có {0} phiếu giảm {1}. Chọn dùng phiếu khi mua gói môn.", [data.vouchers ?? 0, `${(data.voucher_value ?? 10000).toLocaleString("vi-VN")}đ`])}
        </p>
      )}
      {SHOP_SECTIONS.filter((section) => section.side === side).map((section) => (
        <div key={section.title} className="mt-4">
          <p className="mb-2 text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--sp-soft)]">{tx(section.title)}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {section.items.map((item) => {
              const state = itemState(item, data);
              return (
                <div key={item.id} className="flex flex-col gap-1 rounded-2xl border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface)] p-2.5">
                  <div className="flex h-[58px] items-center justify-center">
                    {item.img ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.img} alt="" className="max-h-[58px] max-w-full object-contain" loading="lazy" />
                    ) : (
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl" style={{ background: item.tint }}>
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={item.ink} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d={PATHS[item.icon!]} />
                        </svg>
                      </span>
                    )}
                  </div>
                  <b className="text-center text-[13px] leading-snug text-[var(--sp-ink)]">{tx(item.name)}</b>
                  {(item.id === "streak.restore" || item.id === "streak.leave" || item.id === "streak.freeze") && (
                    <span className="self-center rounded-full bg-[var(--sp-lav)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--sp-purple-deep)]">
                      {tx("Trong túi: {0}", [item.id === "streak.restore" ? data.streak_clock?.restores ?? 0 : item.id === "streak.leave" ? data.streak_clock?.leaves ?? 0 : data.streak_clock?.freezes ?? 0])}
                    </span>
                  )}
                  <p className="flex-1 text-justify text-[11.5px] leading-snug text-[var(--sp-muted)] [text-align-last:left]">
                    {tx(item.desc)}
                  </p>
                  <button
                    type="button"
                    onClick={() => state.ready && setBuy({ ...item, block: state.block })}
                    title={state.note}
                    aria-disabled={!state.ready}
                    className={`mt-1 h-8 rounded-[10px] border-[1.5px] text-[12.5px] font-extrabold ${
                      !state.ready
                        ? state.done
                          ? "cursor-default border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-transparent dark:text-emerald-300"
                          : "cursor-default border-[var(--sp-line)] bg-[var(--sp-surface-2)] text-[var(--sp-muted)]"
                        : data.balance < state.price || state.block
                          ? "border-[var(--sp-line)] text-[var(--sp-muted)]"
                          : "border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] text-[#2b2a52] shadow-[2px_2px_0_var(--sp-purple-deep)]"
                    }`}
                  >
                    {state.label}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {buy && <BuyDialog item={buy} data={data} onClose={() => setBuy(null)} onBought={onBought} />}
    </div>
  );
}

function BuyDialog({ item, data, onClose, onBought }: { item: ShopItem & { block?: string }; data: Data; onClose: () => void; onBought: (name: string) => void }) {
  const live = useStars().data ?? data;
  const price = live.shop?.[item.id] ?? 0;
  const balance = live.balance;
  const short = Math.max(0, price - balance);
  const block = item.block;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = tx(item.name);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await unlockWithStars(item.id);
      onClose();
      onBought(name);
    } catch (e) {
      setError(e instanceof Error ? e.message : tx("Chưa đổi được, thử lại nhé."));
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#2f2a4a]/45 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="star-buy-title" className="sp-dialog-pop relative w-[min(380px,100%)] rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-5 text-center shadow-[5px_5px_0_var(--sp-purple-deep)]">
        <button type="button" onClick={onClose} aria-label={tx("Đóng")} className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sp-muted)] hover:bg-[var(--sp-lav)]">
          <IconX size={16} />
        </button>
        <div className="mx-auto flex h-[110px] items-center justify-center">
          {item.img ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.img} alt="" className="max-h-[110px] max-w-[200px] object-contain" />
          ) : (
            <span className="flex h-20 w-20 items-center justify-center rounded-[24px]" style={{ background: item.tint }}>
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke={item.ink} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={PATHS[item.icon!]} />
              </svg>
            </span>
          )}
        </div>
        <h3 id="star-buy-title" className="mt-1 font-[family-name:var(--font-sp-display)] text-[22px] leading-tight text-[var(--sp-purple)]">
          {block ? tx("Chưa dùng được lúc này") : short > 0 ? tx("Chưa đủ sao") : tx("Đổi {0}?", [name])}
        </h3>
        <p className="mt-2 text-[14px] leading-relaxed text-[var(--sp-text-2)]">
          {block
            ? block
            : short > 0
            ? tx("Bạn cần {0} sao để đổi {1}. Bạn đang có {2} sao, còn thiếu {3} sao. Làm nhiệm vụ hằng ngày để nhận thêm nhé!", [price, name, balance, short])
            : tx("Bạn có muốn dùng {0} sao để đổi {1} không? Bạn đang có {2} sao, đổi xong còn {3} sao.", [price, name, balance, balance - price])}
        </p>
        {error && <p role="alert" className="mt-2 text-[13px] font-semibold text-[var(--sp-red-dark)]">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="h-11 flex-1 rounded-[14px] border-2 border-[var(--sp-purple-deep)] text-[13.5px] font-extrabold text-[var(--sp-purple-deep)]">
            {short > 0 || block ? tx("Đã hiểu") : tx("Để sau")}
          </button>
          {short === 0 && !block && (
            <button type="button" disabled={busy} onClick={() => void confirm()} className="sp-btn sp-btn-primary h-11 flex-1 justify-center rounded-[14px] text-[13.5px] font-extrabold disabled:opacity-60">
              {busy ? tx("Đang đổi...") : tx("Đổi với ⭐ {0}", [price])}
            </button>
          )}
        </div>
        {short > 0 && !block && (
          <p className="mt-3 flex items-center justify-center gap-1 text-[12px] text-[var(--sp-muted)]">
            <IconLock size={12} /> {tx("Món sẽ mở khi bạn đủ sao.")}
          </p>
        )}
      </div>
    </div>,
    document.body
  );
}

/* Hộp thoại xác nhận / thông báo dùng chung cho thẻ trong túi */
export function CardDialog({
  icon,
  title,
  text,
  confirmLabel,
  onConfirm,
  onClose,
  extra,
}: {
  icon: string;
  title: string;
  text: string;
  confirmLabel?: string;
  onConfirm?: () => Promise<void> | void;
  onClose: () => void;
  extra?: { label: string; onClick: () => void };
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    if (!onConfirm) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : tx("Chưa dùng được thẻ, thử lại nhé."));
    } finally {
      setBusy(false);
    }
  }
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#2f2a4a]/45 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="star-card-title" className="sp-dialog-pop relative w-[min(380px,100%)] rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-5 text-center shadow-[5px_5px_0_var(--sp-purple-deep)]">
        <button type="button" onClick={onClose} aria-label={tx("Đóng")} className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sp-muted)] hover:bg-[var(--sp-lav)]">
          <IconX size={16} />
        </button>
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[20px] bg-[var(--sp-lav)] text-[32px]">{icon}</div>
        <h3 id="star-card-title" className="mt-2 font-[family-name:var(--font-sp-display)] text-[21px] leading-tight text-[var(--sp-purple)]">{title}</h3>
        <p className="mt-2 text-[14px] leading-relaxed text-[var(--sp-text-2)]">{text}</p>
        {error && <p role="alert" className="mt-2 text-[13px] font-semibold text-[var(--sp-red-dark)]">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="h-11 flex-1 rounded-[14px] border-2 border-[var(--sp-purple-deep)] text-[13.5px] font-extrabold text-[var(--sp-purple-deep)]">
            {onConfirm || extra ? tx("Để sau") : tx("Đã hiểu")}
          </button>
          {onConfirm && (
            <button type="button" disabled={busy} onClick={() => void confirm()} className="sp-btn sp-btn-primary h-11 flex-1 justify-center rounded-[14px] text-[13.5px] font-extrabold disabled:opacity-60">
              {busy ? tx("Đang dùng...") : confirmLabel || tx("Đồng ý")}
            </button>
          )}
          {!onConfirm && extra && (
            <button type="button" onClick={() => { onClose(); extra.onClick(); }} className="sp-btn sp-btn-primary h-11 flex-1 justify-center rounded-[14px] text-[13.5px] font-extrabold">
              {extra.label}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
