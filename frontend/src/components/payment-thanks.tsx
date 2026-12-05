"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import StarlyModel from "@/components/starly-model";
import { tx } from "@/lib/i18n";

/*
 * Popup "Starly cảm ơn bạn đã thanh toán!" (demo duyệt 03/12/2026): hiện khi ngân hàng báo đã nhận đủ tiền.
 * Starly 3D nhảy mừng thật (luân phiên các động tác vui), không phải ảnh tĩnh nhún lên xuống.
 * Máy giảm chuyển động / chưa tải được 3D thì hiện ảnh Starly cổ vũ.
 */
const HAPPY = ["Cheer", "Jump", "Dance", "Cheer", "Spin"];

export default function PaymentThanks({ detail, cta, onClose, badge, heading }: {
  detail: string;
  cta: string;
  onClose: () => void;
  /* Dùng lại cho "nhập mã thành công" (06/12/2026): đổi nhãn và tiêu đề */
  badge?: string;
  heading?: [string, string];
}) {
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const timer = window.setInterval(() => setStep((value) => value + 1), 2600);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(36,18,58,.55)] p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pay-thanks-title"
        onClick={(event) => event.stopPropagation()}
        className="sp-pop-in flex w-full max-w-[440px] flex-col items-center gap-2.5 rounded-[28px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] px-6 pb-6 pt-7 text-center shadow-[8px_8px_0_var(--sp-purple-deep)]"
      >
        <span className="rounded-full border-[1.5px] border-emerald-200 bg-emerald-50 px-3 py-1 text-[12.5px] font-bold text-emerald-800">
          ✓ {badge ?? tx("Thanh toán thành công")}
        </span>
        <h2 id="pay-thanks-title" className="mt-1 text-[26px] font-extrabold leading-tight text-[var(--sp-purple-deep)]">
          {heading ? heading[0] : tx("Starly cảm ơn bạn")}
          <br />
          {heading ? heading[1] : tx("đã thanh toán!")}
        </h2>
        <p className="text-[14.5px] leading-relaxed text-[var(--sp-text-2)]">{detail}</p>
        <div className="h-[220px] w-[220px]" aria-label={tx("Starly đang nhảy mừng")}>
          <StarlyModel clip={HAPPY[step % HAPPY.length]} pose="cheer" />
        </div>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="mt-1 h-[50px] w-full rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-[16px] font-extrabold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] transition hover:-translate-y-0.5"
        >
          {cta}
        </button>
      </div>
    </div>,
    document.body,
  );
}
