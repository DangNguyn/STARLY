"use client";

/* Pop-up quảng cáo Siêu sale 12.12 (12/12/2026): hiện 1 lần mỗi ngày sau khi đăng nhập, trong khung giờ sale
   (lib/billing SALE). Ảnh lấy từ poster, giá lấy từ priceOf (giống bảng gói), nút "Xem gói" nhún nhẹ tại chỗ.
   Không hiện khi đang mở màn nhập mã chung (?ma=) hoặc vừa bấm "Mua gói" từ thư (?goi=1). */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { OPEN_PLANS_EVENT } from "@/lib/access";
import { PRODUCTS, SALE, formatVnd, priceOf, saleOn } from "@/lib/billing";
import { tx } from "@/lib/i18n";
import { pendingPromo } from "@/lib/promo";

const SEEN_KEY = "sp-sale-1212-seen";

function vnDay(now: number): string {
  return new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function left(now: number): string {
  const s = Math.max(0, Math.floor((SALE.end - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export default function SalePopup({ force = false }: { force?: boolean }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!force) {
      if (!saleOn() || pendingPromo()) return;
      try {
        if (window.localStorage.getItem(SEEN_KEY) === vnDay(Date.now())) return;
        if (window.localStorage.getItem("sp-open-plans")) return; // vừa bấm "Mua gói" trong thư: bảng gói tự mở
      } catch {
        /* không đọc được bộ nhớ: vẫn hiện */
      }
    }
    const timer = window.setTimeout(() => setOpen(true), 700);
    return () => window.clearTimeout(timer);
  }, [force]);

  useEffect(() => {
    if (!open) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close() {
    setOpen(false);
    try {
      window.localStorage.setItem(SEEN_KEY, vnDay(Date.now()));
    } catch {
      /* bỏ qua */
    }
  }

  function seePlans() {
    close();
    window.dispatchEvent(new CustomEvent(OPEN_PLANS_EVENT));
  }

  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(30,6,14,0.62)] p-3 backdrop-blur-[2px] sale-pop-fade"
      onClick={close}
      role="dialog"
      aria-modal="true"
      aria-label={tx("Siêu sale 12.12: giảm 50% mọi gói môn")}
    >
      <div
        className="sale-pop-in relative w-full max-w-[400px] overflow-hidden rounded-[26px] border-[3px] border-[#f3c86a] bg-[#a3111f] shadow-[0_0_0_4px_#7a0a16,0_24px_60px_rgba(0,0,0,0.45)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={close}
          aria-label={tx("Đóng")}
          className="absolute right-2.5 top-2.5 z-10 grid h-9 w-9 place-items-center rounded-full border-2 border-[#f3c86a] bg-[#7a0a16]/85 text-[18px] font-bold leading-none text-[#ffe7a8] hover:bg-[#7a0a16]"
        >
          ×
        </button>

        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mail/sale-1212-hero.jpg"
            alt={tx("Starly 12.12 Siêu sale: giảm 50%")}
            className="block h-auto max-h-[46vh] w-full object-cover object-top"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-b from-transparent to-[#a3111f]" />
        </div>

        <div className="relative -mt-6 px-3.5 pb-4">
          <div className="mx-auto mb-3 w-fit rounded-full border-2 border-[#f3c86a] bg-[#7a0a16] px-3.5 py-1 text-[12.5px] font-bold text-[#ffe7a8]">
            ⏰ {tx("Sale kết thúc sau")} <span className="font-mono tabular-nums">{left(now)}</span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {PRODUCTS.map((item) => {
              const priced = priceOf(item, now);
              return (
                <div key={item.code} className="overflow-hidden rounded-[14px] border-2 border-[#f3c86a] bg-[#fff6e6] text-center shadow-[0_3px_0_#6b0913]">
                  <div className="bg-gradient-to-b from-[#d4243a] to-[#b0141f] py-1 text-[13px] font-extrabold tracking-wide text-[#ffe7a8]">
                    {item.credits} {tx("MÔN")}
                  </div>
                  <div className="px-1 py-1.5">
                    {priced.was !== null && (
                      <div className="text-[11.5px] font-semibold text-[#8a6f6a] line-through">{formatVnd(priced.was)}</div>
                    )}
                    <div className="text-[17px] font-extrabold leading-tight text-[#b3121f] sm:text-[18px]">{formatVnd(priced.price)}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={seePlans}
            className="sale-pop-bob mx-auto mt-4 flex w-full max-w-[290px] items-center justify-center gap-2 rounded-[16px] border-[3px] border-[#7a0a16] bg-gradient-to-b from-[#ffe9a6] via-[#f6c95c] to-[#e2a531] px-5 py-3 text-[17px] font-extrabold text-[#7a0a16] shadow-[0_5px_0_#6b0913]"
          >
            🎁 {tx("Xem gói ngay")} →
          </button>
          <button type="button" onClick={close} className="mx-auto mt-2.5 block text-[13px] font-semibold text-[#ffd9a0]/90 underline-offset-2 hover:underline">
            {tx("Để sau")}
          </button>
          <p className="mt-2 text-center text-[11.5px] leading-snug text-[#ffd9a0]/75">
            {tx("Giá đã giảm sẵn trong bảng gói, không cần mã. Áp dụng 0h00 đến 23h59 ngày 12/12.")}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
