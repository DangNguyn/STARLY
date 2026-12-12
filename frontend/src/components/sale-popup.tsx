"use client";

/* Pop-up quảng cáo Siêu sale 12.12 (12/12/2026): hiện MỖI LẦN vào web (mọi tài khoản, kể cả đã mua gói) trong
   khung giờ sale (lib/billing SALE). Bấm × / "Để sau" thì không hiện nữa cho tới khi tải lại trang (F5 / mở lại web).
   Ảnh lấy từ poster, giá lấy từ priceOf (giống bảng gói), nút "Xem gói" nhún nhẹ tại chỗ.
   Không chen vào khi đang mở màn nhập mã chung (?ma= từ QR tờ rơi) hoặc vừa bấm "Mua gói" từ thư (?goi=1). */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { saleLeft as left, useNow } from "@/components/sale-ui";
import { OPEN_PLANS_EVENT } from "@/lib/access";
import { PRODUCTS, formatVnd, onSaleEnd, priceOf, saleOn } from "@/lib/billing";
import { tx } from "@/lib/i18n";
import { pendingPromo, takeSaleEnded } from "@/lib/promo";

// Nhớ trong bộ nhớ trang (không lưu trình duyệt): đổi trang trong web không hiện lại, tải lại trang thì hiện lại.
let dismissed = false;

/* Bấm link thư sale khi sự kiện đã hết (từ 0h 13/12): báo "đã kết thúc", Kiki buồn đội mũ Noel. */
function SaleEndedPopup({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(36,18,58,0.55)] p-3 backdrop-blur-[2px] sale-pop-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={tx("Sự kiện Siêu sale 12.12 đã kết thúc")}
    >
      <div
        className="sale-pop-in relative w-full max-w-[380px] overflow-hidden rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-[#fbf8f1] text-center shadow-[6px_6px_0_var(--sp-purple-deep)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={tx("Đóng")}
          className="absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full border-2 border-[var(--sp-purple-deep)] bg-white text-[18px] font-bold leading-none text-[var(--sp-purple-deep)]"
        >
          ×
        </button>
        <div className="relative bg-gradient-to-b from-[#e9e4f3] to-[#fbf8f1] px-6 pb-2 pt-7">
          <span className="absolute left-4 top-4 -rotate-[8deg] rounded-[8px] border-2 border-[#a3111f]/70 px-2 py-0.5 text-[12px] font-extrabold tracking-[0.12em] text-[#a3111f]/80">
            {tx("ĐÃ KẾT THÚC")}
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mail/kiki-buon.png" alt={tx("Kiki buồn")} className="sale-ended-kiki mx-auto h-[150px] w-auto" />
        </div>
        <div className="px-6 pb-6">
          <h2 className="font-[family-name:var(--font-sp-display)] text-[22px] font-bold leading-tight text-[var(--sp-purple-deep)]">
            {tx("Siêu sale 12.12 đã kết thúc rồi")} 🥺
          </h2>
          <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--sp-text-2)]">
            {tx("Kiki tiếc quá… ưu đãi giảm 50% đã hết lúc 23h59 ngày 12/12. Cảm ơn bạn đã quan tâm Starly! Bạn vẫn học được với giá thường, và nhóm sẽ báo bạn ngay khi có ưu đãi mới.")}
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              window.dispatchEvent(new CustomEvent(OPEN_PLANS_EVENT));
            }}
            className="mt-4 w-full rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] px-5 py-3 text-[16px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
          >
            {tx("Xem các gói học")}
          </button>
          <button type="button" onClick={onClose} className="mt-2.5 text-[13.5px] font-semibold text-[var(--sp-muted)] hover:underline">
            {tx("Để sau")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function SalePopup({ force = false }: { force?: boolean }) {
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    // Đọc cờ bên trong hẹn giờ: chế độ StrictMode chạy effect 2 lần cũng không làm mất pop-up
    const timer = window.setTimeout(() => takeSaleEnded() && setEnded(true), 600);
    return () => window.clearTimeout(timer);
  }, []);
  const [open, setOpen] = useState(false);
  const now = useNow(open);

  useEffect(() => {
    if (!force) {
      if (dismissed || !saleOn() || pendingPromo()) return;
      try {
        if (window.localStorage.getItem("sp-open-plans")) return; // vừa bấm "Mua gói" trong thư: bảng gói tự mở
      } catch {
        /* không đọc được bộ nhớ: vẫn hiện */
      }
    }
    const timer = window.setTimeout(() => setOpen(true), 700);
    return () => window.clearTimeout(timer);
  }, [force]);

  useEffect(() => (open ? onSaleEnd(() => setOpen(false)) : undefined), [open]); // 0h 13/12: tự đóng pop-up

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close() {
    dismissed = true;
    setOpen(false);
  }

  function seePlans() {
    close();
    window.dispatchEvent(new CustomEvent(OPEN_PLANS_EVENT));
  }

  if (ended) return <SaleEndedPopup onClose={() => setEnded(false)} />;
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
