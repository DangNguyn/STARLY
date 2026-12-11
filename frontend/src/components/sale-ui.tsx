"use client";

/* Giao diện Siêu sale 12.12 trong bảng gói (plan-wallet, purchase-gate): băng đỏ vàng như poster và thẻ giá kiểu
   "vé" (đầu đỏ, thân kem, viền vàng). Chỉ dùng khi saleOn(); giá lấy từ priceOf (máy chủ tính cùng giá). */

import { useEffect, useState } from "react";

import { SALE, formatVnd, priceOf, type Product } from "@/lib/billing";
import { tx } from "@/lib/i18n";

export function saleLeft(now: number): string {
  const s = Math.max(0, Math.floor((SALE.end - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export function useNow(active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [active]);
  return now;
}

export function SaleBanner() {
  const now = useNow();
  const [h, m, sec] = saleLeft(now).split(":");
  return (
    <div
      className="sale-banner relative flex items-center gap-2 overflow-hidden rounded-[18px] border-2 border-[#e9b65a] p-2 pr-3 sm:gap-4 sm:pr-5"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/mail/sale-1212-title.jpg" alt="12.12 Siêu sale" className="sale-banner-title h-[60px] w-auto shrink-0 min-[420px]:h-[70px] sm:h-[84px]" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <div className="sale-marquee relative rounded-[12px] px-4 py-1.5 sm:px-5">
          <span className="relative z-[1] flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-[14px] font-extrabold tracking-wide text-[#8e0b1f] sm:text-[16px]">{tx("GIẢM")}</span>
            <span className="font-[family-name:var(--font-sp-display)] text-[30px] font-black leading-none text-[#a3111f] sm:text-[38px]">50%</span>
          </span>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="text-[11.5px] font-bold uppercase tracking-[0.08em] text-[#ffe2a6]/90">{tx("Kết thúc sau")}</span>
          <span className="flex items-center gap-1 font-mono text-[15px] font-bold tabular-nums text-[#7a0a16] sm:text-[17px]">
            {[h, m, sec].map((part, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <span className="text-[#ffe2a6]">:</span>}
                <span className="rounded-[6px] bg-gradient-to-b from-[#fff6dc] to-[#f3c86a] px-1.5 py-0.5 shadow-[0_2px_0_#6b0913]">{part}</span>
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

export function SaleCard({
  item,
  on,
  disabled,
  onPick,
}: {
  item: Product;
  on: boolean;
  disabled?: boolean;
  onPick: () => void;
}) {
  const priced = priceOf(item);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={onPick}
      className={`relative flex flex-col overflow-hidden rounded-[18px] border-[3px] text-left transition disabled:opacity-45 ${
        on
          ? "-translate-y-1 border-[#f3c86a] shadow-[0_0_0_3px_#b3121f,0_7px_0_#6b0913]"
          : "border-[#f3c86a] shadow-[0_4px_0_#6b0913] hover:-translate-y-0.5"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 bg-gradient-to-b from-[#d4243a] to-[#a5101d] px-3 py-1.5">
        <span className="whitespace-nowrap font-[family-name:var(--font-sp-display)] text-[17px] font-extrabold tracking-wide text-[#ffe7a8] sm:text-[15px] xl:text-[17px]">
          {item.credits} {tx("MÔN")}
        </span>
        {item.badge ? (
          <span className="whitespace-nowrap rounded-full bg-[#ffe7a8] px-1.5 py-0.5 text-[10.5px] font-extrabold text-[#8e0b1f]">{tx(item.badge)}</span>
        ) : (
          <span className="whitespace-nowrap rounded-full bg-[#ffe7a8] px-1.5 py-0.5 text-[10.5px] font-extrabold text-[#8e0b1f]">−50%</span>
        )}
      </div>
      <div className={`flex flex-1 flex-col items-start gap-0.5 px-3 py-2.5 ${on ? "bg-[#fff1d6]" : "bg-[#fff8ec]"}`}>
        <span className="text-[13.5px] font-bold text-[#5a2a2a]">{tx(item.name)}</span>
        {priced.was !== null && <span className="text-[13px] font-semibold text-[#9a7f78] line-through">{formatVnd(priced.was)}</span>}
        <span className="whitespace-nowrap font-[family-name:var(--font-sp-display)] text-[28px] font-extrabold leading-tight text-[#b3121f] sm:text-[22px] xl:text-[26px]">{formatVnd(priced.price)}</span>
        <span className="text-[12.5px] text-[#7d6660]">{tx("{0} mỗi môn", [formatVnd(priced.perCourse)])}</span>
        {priced.was !== null && (
          <span className="mt-1 whitespace-nowrap rounded-full bg-[#e8f6ee] px-2 py-0.5 text-[11.5px] font-bold text-emerald-700">
            {tx("Tiết kiệm {0}", [formatVnd(priced.was - priced.price)])}
          </span>
        )}
      </div>
      {on && (
        <span className="absolute right-2 top-[40px] grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-[#b3121f] text-[13px] font-bold text-white" aria-hidden="true">
          ✓
        </span>
      )}
    </button>
  );
}
