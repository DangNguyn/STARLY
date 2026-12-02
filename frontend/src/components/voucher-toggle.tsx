"use client";

/* Ô "Dùng phiếu giảm 10.000đ" khi mua gói môn: phiếu đổi bằng sao ở Khu đổi sao (backend/stars.py) */

import { useEffect } from "react";
import { tx } from "@/lib/i18n";
import { refreshStars, useStars } from "@/lib/stars";

export function useVouchers() {
  const { data } = useStars();
  useEffect(() => {
    if (!data) void refreshStars();
  }, [data]);
  return { count: data?.vouchers ?? 0, value: data?.voucher_value ?? 10000 };
}

export function VoucherToggle({ checked, onChange, count, value, disabled }: { checked: boolean; onChange: (value: boolean) => void; count: number; value: number; disabled?: boolean }) {
  if (count <= 0) return null;
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/70 px-3.5 py-2.5 text-[13.5px] text-emerald-900 dark:bg-transparent dark:text-emerald-200">
      <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span className="flex-1">
        🎟 <b>{tx("Dùng phiếu giảm {0}", [`${value.toLocaleString("vi-VN")}đ`])}</b> {tx("(còn {0} phiếu đổi bằng sao)", [count])}
      </span>
    </label>
  );
}
