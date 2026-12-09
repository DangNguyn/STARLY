"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { tx } from "@/lib/i18n";
import { useStars } from "@/lib/stars";

/**
 * Kiki đói / Kiki no ở trang chủ (9/12/2026).
 * - Hôm nay chưa học xong buổi nào mà còn việc đến hạn (hoặc đang có chuỗi): Kiki nằm ôm bụng, mặt xanh xao.
 * - Học xong (nộp quiz) ít nhất 1 buổi hôm nay: Kiki vui vẻ cầm chuối.
 * - Không có môn / không có việc và chưa có chuỗi: không hiện gì.
 */
export function KikiMood({
  loading,
  hasPlan,
  studiedToday,
  openCount,
  minutesText,
  href,
}: {
  loading: boolean;
  hasPlan: boolean;
  studiedToday: boolean;
  openCount: number;
  minutesText: string;
  href: string;
}) {
  const { data } = useStars();
  const streak = data?.streak ?? 0;
  const deadline = data?.streak_clock?.deadline ?? null;
  const left = useTimeLeft(deadline);

  if (loading || !hasPlan) return null;
  const hungry = !studiedToday && (openCount > 0 || streak > 0);
  if (!studiedToday && !hungry) return null;

  if (!hungry) {
    return (
      <section aria-live="polite" className="flex flex-col items-center gap-4 rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-white p-5 text-center shadow-[6px_6px_0_var(--sp-lav-line)] sm:flex-row sm:p-6 sm:text-left">
        <img src="/mascot/kiki/kiki-vui.png" alt={tx("Kiki vui vẻ cầm trái chuối")} width={150} height={174} className="h-auto w-[130px] shrink-0 sm:w-[150px]" />
        <div className="min-w-0 flex-1">
          <h2 className="text-[24px] leading-tight text-[#1c6b4c]">{tx("Kiki no rồi, cảm ơn bạn!")}</h2>
          <p className="mt-1 text-[15px] text-[var(--sp-text-2)]">
            {streak > 0 ? (
              <>
                {tx("Chuỗi học của bạn đang là")} <b className="text-[var(--sp-ink)]">{tx("{0} ngày", [streak])}</b>
                {tx(". Hẹn gặp lại ngày mai nhé.")}
              </>
            ) : (
              tx("Hôm nay bạn đã học xong một buổi. Hẹn gặp lại ngày mai nhé.")
            )}
          </p>
          {openCount > 0 && (
            <Link href={href} className="mt-3 inline-flex h-11 items-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[#e6f4ee] px-4 text-[14.5px] font-bold text-[var(--sp-ink)] shadow-[3px_3px_0_var(--sp-purple-deep)]">
              {tx("Học thêm · còn {0} việc", [openCount])}
            </Link>
          )}
        </div>
      </section>
    );
  }

  return (
    <section aria-live="polite" className="flex flex-col items-center gap-4 rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-white p-5 text-center shadow-[6px_6px_0_var(--sp-purple-deep)] sm:flex-row sm:p-6 sm:text-left">
      <img src="/mascot/kiki/kiki-nam-doi.png" alt={tx("Kiki nằm ôm bụng, mặt xanh xao vì đói")} width={300} height={178} className="h-auto w-full max-w-[300px] shrink-0" />
      <div className="min-w-0 flex-1">
        <h2 className="text-[26px] leading-tight text-[var(--sp-pink-dark)]">{tx("Kiki đói lả rồi!")}</h2>
        <p className="mt-1 text-[15px] text-[var(--sp-text-2)]">
          {tx("Bạn chưa học buổi nào hôm nay. Học 1 buổi để đưa trái chuối cho Kiki")}
          {streak > 0 ? (
            <>
              {tx(" và giữ chuỗi")} <b className="text-[var(--sp-ink)]">{tx("{0} ngày", [streak])}</b>
            </>
          ) : null}
          {tx(".")}
        </p>
        {left && (
          <p className="mt-2 inline-flex rounded-full bg-[var(--sp-amber-bg)] px-3 py-1 text-[13px] font-bold text-[var(--sp-amber-dark)]">
            {tx("Chuỗi sẽ mất sau {0}", [left])}
          </p>
        )}
        <div className="mt-3">
          <Link href={href} className="inline-flex h-12 items-center gap-2 rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] px-5 text-[15px] font-extrabold text-[var(--sp-ink)] shadow-[3px_3px_0_var(--sp-purple-deep)]">
            <img src="/mascot/kiki/chuoi.png" alt="" width={28} height={17} className="h-auto w-7" />
            {openCount > 0 ? tx("Cho Kiki ăn chuối · {0}", [minutesText]) : tx("Cho Kiki ăn chuối")}
          </Link>
        </div>
      </div>
    </section>
  );
}

/* "3 giờ 05 phút" còn lại tới hạn chuỗi, cập nhật mỗi phút; hết hạn hoặc không có chuỗi thì null */
function useTimeLeft(deadline: string | null): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [deadline]);
  if (!deadline) return null;
  const ms = new Date(deadline).getTime() - now;
  if (!(ms > 0)) return null;
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return tx("{0} giờ {1} phút", [hours, String(minutes).padStart(2, "0")]);
}
