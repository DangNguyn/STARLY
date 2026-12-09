"use client";

/*
 * Kiki đói / no ở trang chủ (09/12/2026). Kiki 3D ở khung chào (components/starly-stage.tsx) nằm ôm bụng,
 * mặt xanh xao khi hôm nay chưa học xong buổi nào; học xong thì ngồi dậy ăn chuối rồi vui lại.
 * File này giữ phần đếm giờ còn lại tới hạn chuỗi (dùng trong bong bóng lời nói của Kiki).
 */
import { useEffect, useState } from "react";
import { tx } from "@/lib/i18n";

const HUNGRY_KEY = "sp-kiki-hungry";

/* "3 giờ 05 phút" còn lại tới hạn chuỗi, cập nhật mỗi phút; hết hạn hoặc không có chuỗi thì null */
export function useStreakTimeLeft(deadline: string | null | undefined): string | null {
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

/* Nhớ "hôm nay Kiki đã đói" để lúc học xong quay lại trang chủ thì Kiki ăn chuối mừng một lần */
export function markKikiHungry(day: string) {
  try {
    window.localStorage.setItem(HUNGRY_KEY, day);
  } catch {
    /* bỏ qua */
  }
}

export function takeKikiFed(day: string): boolean {
  try {
    if (window.localStorage.getItem(HUNGRY_KEY) !== day) return false;
    window.localStorage.removeItem(HUNGRY_KEY);
    return true;
  } catch {
    return false;
  }
}
