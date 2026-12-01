"use client";

import { useCallback, useSyncExternalStore } from "react";

/*
 * Cài đặt "Cho Starly nghỉ" (Cài đặt → Linh vật). Từ 01/12/2026 Starly không còn bay/né chuột quanh
 * trang Tổng quan; Starly đứng ở khung chào (components/starly-stage.tsx), nghỉ thì hiện ảnh Starly ngủ.
 */

/* ----- Cho Starly nghỉ: nhớ trên trình duyệt ----- */
const REST_KEY = "sp-pilot-rest";
let restMemory = false;
function readRest() {
  try {
    return localStorage.getItem(REST_KEY) === "1";
  } catch {
    return restMemory;
  }
}
function subscribeRest(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(REST_KEY, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(REST_KEY, callback);
  };
}
export function usePilotRest() {
  const rest = useSyncExternalStore(subscribeRest, readRest, () => false);
  const setRest = useCallback((value: boolean) => {
    restMemory = value;
    try {
      localStorage.setItem(REST_KEY, value ? "1" : "");
    } catch {}
    window.dispatchEvent(new Event(REST_KEY));
  }, []);
  return [rest, setRest] as const;
}
