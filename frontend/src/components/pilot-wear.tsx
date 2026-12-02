"use client";

import { tx } from "@/lib/i18n";
import { useAuth } from "@/components/auth-provider";
import { getAuthClient } from "@/lib/auth";
import type { UnlockRule } from "@/lib/pilot-progress";

/*
 * Tủ đồ của Starly (danh sách món, mở khoá, lưu trữ). Các món 3D nằm trong starly-wardrobe.glb,
 * dùng chung cho mọi chỗ có Starly. Trang phục lưu theo tài khoản ở user_metadata.sp_pilot_outfit.
 * Đồ Noel (27/11/2026) chỉ là món thêm, đồ cũ giữ nguyên; bộ đã lưu thiếu ngăn mới thì lấy đồ gốc.
 */

export type PilotOutfit = { hat: HatId; glasses: GlassesId; scarf: ScarfId; held: HeldId; cover: CoverId; gloves: GlovesId; shoes: ShoesId };
type HatId = "pilot" | "none" | "beanie" | "bow" | "grad" | "crown" | "santa" | "antler" | "xmasbeanie";
type GlassesId = "none" | "round" | "sun" | "star" | "holly";
type ScarfId = "pink" | "none" | "blue" | "yellow" | "stripe" | "noel";
type HeldId = "page" | "none" | "pencil" | "mug" | "trophy" | "gift" | "cane";
type CoverId = "purple" | "blue" | "pink" | "mint" | "sun";
type GlovesId = "white" | "noel";
type ShoesId = "plain" | "noel";

export const DEFAULT_OUTFIT: PilotOutfit = {
  hat: "none",
  glasses: "none",
  scarf: "pink",
  held: "page",
  cover: "purple",
  gloves: "white",
  shoes: "plain",
};

/* noel: đồ mùa Giáng sinh (hiện dấu 🎄 trong tủ đồ) */
export type WearItem = { name: string; need?: UnlockRule; noel?: boolean };

export const NEED_TEXT: Record<UnlockRule, string> = {
  streak5: tx("Học 5 ngày liền"),
  streak7: tx("Học 7 ngày liền"),
  good3: tx("3 bài quiz ≥ 80%"),
  perfect1: tx("1 bài quiz 100%"),
  sessions10: tx("Xong 10 buổi học"),
};

export const WARDROBE = {
  hat: {
    label: tx("Mũ"),
    items: {
      pilot: { name: tx("Mũ phi công") },
      none: { name: tx("Không đội") },
      beanie: { name: tx("Mũ len") },
      bow: { name: tx("Nơ xinh") },
      grad: { name: tx("Mũ tốt nghiệp"), need: "good3" },
      crown: { name: tx("Vương miện"), need: "sessions10" },
      santa: { name: tx("Mũ Noel"), noel: true },
      antler: { name: tx("Gạc tuần lộc"), noel: true },
      xmasbeanie: { name: tx("Mũ len Noel"), noel: true },
    } satisfies Record<HatId, WearItem>,
  },
  glasses: {
    label: tx("Kính"),
    items: {
      none: { name: tx("Không đeo") },
      round: { name: tx("Kính tròn") },
      sun: { name: tx("Kính râm") },
      star: { name: tx("Kính ngôi sao"), need: "streak7" },
      holly: { name: tx("Kính lá nhựa ruồi"), noel: true },
    } satisfies Record<GlassesId, WearItem>,
  },
  scarf: {
    label: tx("Khăn"),
    items: {
      pink: { name: tx("Khăn hồng") },
      none: { name: tx("Không quàng") },
      blue: { name: tx("Khăn xanh") },
      yellow: { name: tx("Khăn vàng") },
      stripe: { name: tx("Khăn sọc") },
      noel: { name: tx("Khăn tuyết có chuông"), noel: true },
    } satisfies Record<ScarfId, WearItem>,
  },
  held: {
    label: tx("Cầm tay"),
    items: {
      page: { name: tx("Trang sách") },
      none: { name: tx("Không cầm") },
      pencil: { name: tx("Bút chì") },
      mug: { name: tx("Cốc ca cao") },
      trophy: { name: tx("Cúp vàng"), need: "perfect1" },
      gift: { name: tx("Hộp quà"), noel: true },
      cane: { name: tx("Gậy kẹo"), noel: true },
    } satisfies Record<HeldId, WearItem>,
  },
  cover: {
    label: tx("Màu balo"),
    items: {
      purple: { name: tx("Tím gốc") },
      blue: { name: tx("Xanh biển") },
      pink: { name: tx("Hồng dâu") },
      mint: { name: tx("Bạc hà") },
      sun: { name: tx("Cam nắng"), need: "streak5" },
    } satisfies Record<CoverId, WearItem>,
  },
  gloves: {
    label: tx("Găng tay"),
    items: {
      white: { name: tx("Găng trắng") },
      noel: { name: tx("Găng đỏ viền lông"), noel: true },
    } satisfies Record<GlovesId, WearItem>,
  },
  shoes: {
    label: tx("Giày"),
    items: {
      plain: { name: tx("Giày thường") },
      noel: { name: tx("Giày cổ lông"), noel: true },
    } satisfies Record<ShoesId, WearItem>,
  },
} as const;

export type WearSlot = keyof PilotOutfit;
export const WEAR_SLOTS: WearSlot[] = ["hat", "glasses", "scarf", "held", "cover", "gloves", "shoes"];

export function wearItem(slot: WearSlot, id: string): WearItem | undefined {
  return (WARDROBE[slot].items as Record<string, WearItem>)[id];
}

/* Đọc trang phục đã lưu; món lạ hoặc thiếu thì dùng đồ gốc */
export function normalizeOutfit(value: unknown): PilotOutfit {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const outfit = { ...DEFAULT_OUTFIT };
  for (const slot of WEAR_SLOTS) {
    const id = raw[slot];
    if (typeof id === "string" && wearItem(slot, id)) (outfit as Record<WearSlot, string>)[slot] = id;
  }
  return outfit;
}

export function usePilotOutfit(): PilotOutfit {
  const { user } = useAuth();
  return normalizeOutfit(user?.user_metadata?.sp_pilot_outfit);
}

export async function savePilotOutfit(outfit: PilotOutfit) {
  const client = getAuthClient();
  if (!client) throw new Error(tx("Chưa kết nối Supabase"));
  const { error } = await client.auth.updateUser({ data: { sp_pilot_outfit: outfit } });
  if (error) throw error;
}

/* light: đỉnh thân (ánh bóng), main: thân/tay/chân, spine: gáy, shoe: giày */
const COVERS: Record<CoverId, { light: string; main: string; spine: string; shoe: string }> = {
  purple: { light: "#7a3cbc", main: "#5a2596", spine: "#4f1d86", shoe: "#6b2fa6" },
  blue: { light: "#7d9cf0", main: "#4f72db", spine: "#3d5cc2", shoe: "#5b7fe3" },
  pink: { light: "#f08ab3", main: "#d4558a", spine: "#b83a6d", shoe: "#e0699a" },
  mint: { light: "#63c9a5", main: "#36a07e", spine: "#278468", shoe: "#3fae8c" },
  sun: { light: "#f7ae6b", main: "#e98636", spine: "#c96d22", shoe: "#f0954a" },
};

export function coverColors(outfit: PilotOutfit) {
  return COVERS[outfit.cover];
}
