"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import StarlyModel from "@/components/starly-model";
import { tx } from "@/lib/i18n";

/*
 * Popup "Bạn muốn nộp bài không?" (demo duyệt 03/12/2026), thay cho hộp confirm() của trình duyệt.
 * Starly 3D đang suy nghĩ, trên đầu có dấu "?" nhún nhẹ. Còn câu chưa làm thì nhắc số câu.
 * Phím Enter = Có, Esc / bấm ra ngoài = Không.
 */
const THINK = ["Think", "Unsure", "Think", "LookAround"];

export default function SubmitConfirm({ missing, busy = false, onYes, onNo }: { missing: number; busy?: boolean; onYes: () => void; onNo: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const timer = window.setInterval(() => setStep((value) => value + 1), 3200);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onNo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNo]);

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(36,18,58,.45)] p-4" onClick={onNo}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="submit-confirm-title"
        aria-describedby="submit-confirm-desc"
        onClick={(event) => event.stopPropagation()}
        className="sp-pop-in flex w-full max-w-[380px] flex-col items-center rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] px-6 pb-6 pt-4 text-center shadow-[7px_7px_0_var(--sp-purple-deep)]"
      >
        <div className="relative h-[150px] w-[150px]">
          <span
            aria-hidden="true"
            className="sp-question-mark absolute left-1/2 top-0 z-10 -translate-x-1/2 text-[34px] font-black leading-none text-[var(--sp-purple-deep)]"
          >
            ?
          </span>
          <div className="absolute inset-x-0 bottom-0 top-5">
            <StarlyModel clip={THINK[step % THINK.length]} pose="worried" />
          </div>
        </div>
        <h2 id="submit-confirm-title" className="mt-1 text-[22px] font-extrabold leading-tight text-[var(--sp-purple-deep)]">
          {tx("Bạn muốn nộp bài không?")}
        </h2>
        <p id="submit-confirm-desc" className="mt-1.5 text-[14px] leading-relaxed text-[var(--sp-text-2)]">
          {missing > 0 ? (
            <>
              {tx("Bạn còn")} <b className="text-[var(--sp-pink-dark)]">{tx("{0} câu chưa trả lời", [missing])}</b>. {tx("Nộp rồi thì không sửa được nữa.")}
            </>
          ) : (
            tx("Nộp rồi thì không sửa được nữa. Đáp án và giải thích hiện ngay sau khi nộp.")
          )}
        </p>
        <div className="mt-5 flex w-full gap-2.5">
          <button
            type="button"
            onClick={onNo}
            className="h-12 flex-1 rounded-2xl border-2 border-[var(--sp-line)] bg-[var(--sp-surface)] text-[15px] font-bold text-[var(--sp-purple-deep)] hover:border-[var(--sp-purple-deep)]"
          >
            {tx("Không")}
          </button>
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={onYes}
            className="h-12 flex-1 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-[15px] font-extrabold text-white shadow-[3px_3px_0_var(--sp-pink)] transition hover:-translate-y-0.5 disabled:opacity-60"
          >
            {tx("Có, nộp bài")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
