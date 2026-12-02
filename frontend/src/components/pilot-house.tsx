"use client";

import { currentLocale, tx } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import StarlyModel from "@/components/starly-model";
import {
  DEFAULT_OUTFIT,
  HOUSE_ITEMS,
  NEED_TEXT,
  OUTFIT_TAKES,
  WARDROBE,
  WEAR_SLOTS,
  savePilotHouse,
  savePilotOutfit,
  usePilotHouse,
  usePilotOutfit,
  wearItem,
  type HouseId,
  type HouseLayout,
  type PilotOutfit,
  type WearSlot,
} from "@/components/pilot-wear";
import { IconCheck, IconLock, IconMoon, IconX } from "@/components/icons";
import { isUnlocked, pilotProgress, type PilotProgress } from "@/lib/pilot-progress";
import { refreshStars, unlockWithStars, useStars } from "@/lib/stars";

/* Trang khác (vd Cài đặt) mở nhà bằng window.dispatchEvent(new Event(OPEN_PILOT_HOUSE_EVENT)) */
export const OPEN_PILOT_HOUSE_EVENT = "sp-open-pilot-house";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const PRAISE = [
  tx("Hợp với mình ghê!"),
  tx("Trông mình ngầu không?"),
  tx("Mặc cái này đi học nha~"),
  tx("Xinh xỉu luôn!"),
  tx("Mình thích cái này!"),
];
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

function todayKey() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function loadList<T>(path: string): Promise<T[]> {
  const response = await fetch(`${API_BASE_URL}${path}`, { cache: "no-store" });
  if (!response.ok) throw new Error(String(response.status));
  const data = await response.json();
  // API trả { data: [...] }
  const list = Array.isArray(data) ? data : data?.data;
  return Array.isArray(list) ? list : [];
}

/* Sao và điều kiện mở khoá, tính từ buổi học + bài quiz đã nộp */
function usePilotProgress(active: boolean) {
  const [progress, setProgress] = useState<PilotProgress | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    Promise.all([
      loadList<{ status?: string }>("/api/study-sessions"),
      loadList<{ score?: number; submitted_at?: string }>("/api/quiz-attempts"),
    ])
      .then(([sessions, attempts]) => {
        if (!alive) return;
        setProgress(
          pilotProgress({
            sessionStatuses: sessions.map((session) => session.status || ""),
            attempts: attempts.map((attempt) => ({ score: Number(attempt.score) || 0, submittedAt: attempt.submitted_at })),
            todayKey: todayKey(),
          }),
        );
      })
      .catch(() => {
        // Không tải được thì chỉ khoá các món cần điều kiện, vẫn cho thay đồ thường
        if (alive) setProgress(pilotProgress({ sessionStatuses: [], attempts: [], todayKey: todayKey() }));
      });
    return () => {
      alive = false;
    };
  }, [active]);
  return progress;
}

const CHRISTMAS_OUTFIT: PilotOutfit = {
  hat: "santa", glasses: "holly", scarf: "noel", held: "cane", cover: "mint", gloves: "noel", shoes: "noel", outfit: "none",
};

function outfitSummary(outfit: PilotOutfit) {
  const names: string[] = [];
  const suit = outfit.outfit !== "none";
  if (suit) names.push(wearItem("outfit", outfit.outfit)?.name || "");
  for (const slot of WEAR_SLOTS) {
    const id = outfit[slot];
    if (id === "none" || slot === "outfit" || (suit && OUTFIT_TAKES.includes(slot))) continue;
    const name = wearItem(slot, id)?.name || "";
    names.push(slot === "cover" ? tx("balo {0}", [name.toLowerCase()]) : name);
  }
  return names.join(" · ");
}

export default function PilotHouse({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <PilotHouseDialog onClose={onClose} />;
}

function PilotHouseDialog({ onClose }: { onClose: () => void }) {
  const saved = usePilotOutfit();
  const progress = usePilotProgress(true);
  /* Số sao lấy chung sổ sao với trang chủ (StarsWallet), không tự đếm riêng */
  const { data: starData } = useStars();
  useEffect(() => {
    void refreshStars();
  }, []);
  const [trying, setTrying] = useState<PilotOutfit>(saved);
  const [slot, setSlot] = useState<WearSlot>("hat");
  const [night, setNight] = useState(false);
  const [bubble, setBubble] = useState<{ text: string; at: number } | null>(null);
  /* Starly mừng rỡ một lúc sau mỗi lần đổi đồ */
  const [action, setAction] = useState<{ clip: string }>();
  const [saving, setSaving] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const bubbleTimer = useRef<number | undefined>(undefined);
  const bubbleSeq = useRef(0);

  const changed = JSON.stringify(trying) !== JSON.stringify(saved);

  function say(text: string) {
    setBubble({ text, at: ++bubbleSeq.current });
    window.clearTimeout(bubbleTimer.current);
    bubbleTimer.current = window.setTimeout(() => setBubble(null), 2000);
  }
  function wear(next: PilotOutfit, line: string) {
    setTrying(next);
    setAction({ clip: "Cheer" });
    say(line);
  }

  useEffect(() => {
    closeRef.current?.focus();
    const greet = window.setTimeout(() => say(tx("Chào mừng tới nhà mình!")), 300);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    // Khoá cuộn trang phía sau khi đang mở nhà
    document.documentElement.classList.add("overflow-hidden");
    return () => {
      window.clearTimeout(greet);
      window.clearTimeout(bubbleTimer.current);
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("overflow-hidden");
    };
  }, [onClose]);

  const unlocked = (rule: Parameters<typeof isUnlocked>[0]) => (progress ? isUnlocked(rule, progress) : !rule);
  /* Món mở bằng sao: giá lấy từ máy chủ (nếu có), đã mở thì nằm trong owned */
  const owned = new Set(starData?.owned ?? []);
  const priceOf = (slot: WearSlot, id: string, item: { price?: number }) => (item.price ? starData?.shop?.[`${slot}.${id}`] ?? item.price : 0);
  const isOpen = (slot: WearSlot, id: string, item: { need?: Parameters<typeof isUnlocked>[0]; price?: number }) =>
    unlocked(item.need) && (!item.price || owned.has(`${slot}.${id}`));
  const [buy, setBuy] = useState<{ slot: WearSlot | "house"; id: string; name: string; price: number } | null>(null);
  /* Phụ kiện nhà: đã mua (owned "house.<id>") và đang bày (mặc định bày khi vừa mua) */
  const savedHouse = usePilotHouse();
  const [house, setHouse] = useState<HouseLayout>(savedHouse);
  const [houseOpen, setHouseOpen] = useState(false);
  const hasHouse = (id: HouseId) => owned.has(`house.${id}`);
  const shows = (id: HouseId) => hasHouse(id) && house[id] !== false;
  function toggleHouse(id: HouseId) {
    const next = { ...house, [id]: !shows(id) };
    setHouse(next);
    say(next[id] ? tx("Đẹp ghê! Để chỗ này nha~") : tx("Cất vào kho rồi nè"));
    void savePilotHouse(next).catch(() => say(tx("Chưa lưu được, thử lại nha…")));
  }
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState("");

  async function confirmBuy() {
    if (!buy) return;
    setBuying(true);
    setBuyError("");
    try {
      await unlockWithStars(`${buy.slot}.${buy.id}`);
      setBuy(null);
      if (buy.slot === "house") {
        const next = { ...house, [buy.id]: true };
        setHouse(next);
        setAction({ clip: "Cheer" });
        say(tx("Đã mở {0}! Cảm ơn bạn ✦", [buy.name]));
        void savePilotHouse(next).catch(() => undefined);
        return;
      }
      const next = { ...trying, [buy.slot]: buy.id } as PilotOutfit;
      wear(next, tx("Đã mở {0}! Cảm ơn bạn ✦", [buy.name]));
    } catch (error) {
      setBuyError(error instanceof Error ? error.message : tx("Chưa mở được, thử lại nhé."));
    } finally {
      setBuying(false);
    }
  }

  function randomOutfit() {
    const next = { ...trying };
    for (const key of WEAR_SLOTS) {
      const ids = Object.entries(WARDROBE[key].items as Record<string, { need?: Parameters<typeof isUnlocked>[0]; price?: number }>)
        .filter(([id, item]) => isOpen(key, id, item))
        .map(([id]) => id);
      (next as Record<WearSlot, string>)[key] = pick(ids);
    }
    // Đồ bộ che gần hết món lẻ: chỉ thỉnh thoảng mới bốc trúng
    if (Math.random() < 0.7) next.outfit = "none";
    wear(next, tx("Tèn ten! Phong cách mới!"));
  }

  async function save() {
    setSaving(true);
    try {
      await savePilotOutfit(trying);
      setAction({ clip: "Cheer" });
      say(tx("Đã lưu! Mình mặc thế này nha ✦"));
    } catch {
      say(tx("Chưa lưu được, thử lại nha…"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sp-dialog-veil fixed inset-0 z-50 flex items-center justify-center bg-[rgba(47,42,74,.45)] p-4" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tx("Nhà của Starly")}
        className="sp-dialog-pop relative grid h-[min(640px,calc(100dvh-32px))] w-[min(1060px,100%)] max-md:h-[calc(100dvh-32px)] grid-rows-[minmax(160px,30%)_minmax(0,1fr)] overflow-hidden rounded-[28px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] shadow-[6px_6px_0_var(--sp-purple-deep)] md:grid-cols-[1.1fr_1fr] md:grid-rows-1"
      >
        {/* Căn phòng */}
        <div className={`sp-house-room relative overflow-hidden border-b-2 border-[var(--sp-purple-deep)] md:border-b-0 md:border-r-2 ${night ? "is-night" : ""}`}>
          <div className="sp-house-wall" />
          <div className="sp-house-floor" />
          <div className="sp-house-window"><span /></div>
          <div className="sp-house-shelf" aria-hidden="true">
            <div className="flex items-end gap-[3px] pl-2.5">
              <i style={{ height: 34, background: "#5b7fe3" }} />
              <i style={{ height: 42, background: "#e0457b" }} />
              <i style={{ height: 30, background: "#f6c343" }} />
              <i style={{ height: 38, background: "#5b2a86" }} />
              <svg width="30" height="30" viewBox="0 0 30 30" className="ml-2.5">
                <path d="M8 4 h14 v7 q0 9 -7 9 q-7 0 -7 -9 Z" fill="#f6c343" stroke="#3d3f8f" strokeWidth="2.5" />
                <rect x="10" y="22" width="10" height="6" rx="1" fill="#c98d4f" stroke="#3d3f8f" strokeWidth="2.5" />
              </svg>
            </div>
            <div className="sp-house-board" />
          </div>
          <div className="sp-house-frame" aria-hidden="true">A+ ✦</div>
          <svg className="sp-house-lamp" viewBox="0 0 40 90" aria-hidden="true">
            <path d="M6 30 L34 30 L28 6 L12 6 Z" fill="#f6c343" stroke="#3d3f8f" strokeWidth="3" strokeLinejoin="round" />
            <rect x="18" y="30" width="4" height="50" fill="#3d3f8f" />
            <rect x="8" y="80" width="24" height="7" rx="3" fill="#3d3f8f" />
          </svg>
          {!shows("tree") && (
            <svg className="sp-house-plant" viewBox="0 0 52 70" aria-hidden="true">
              <path d="M26 40 C10 34 6 18 12 10 C22 14 28 26 26 40 Z" fill="#3fae8c" stroke="#3d3f8f" strokeWidth="2.5" />
              <path d="M26 40 C40 32 46 18 40 8 C30 14 24 26 26 40 Z" fill="#5cc8a3" stroke="#3d3f8f" strokeWidth="2.5" />
              <path d="M12 40 h28 l-4 28 h-20 Z" fill="#e0457b" stroke="#3d3f8f" strokeWidth="3" strokeLinejoin="round" />
            </svg>
          )}
          {shows("rug") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="sp-house-acc" src="/mascot/house/rug.svg" alt="" style={{ left: "17%", bottom: "2%", width: "66%" }} />
          ) : (
            <div className="sp-house-rug" />
          )}
          {/* eslint-disable @next/next/no-img-element */}
          {shows("tree") && <img className="sp-house-acc" src="/mascot/house/tree.svg" alt="" style={{ right: "2%", bottom: "24%", width: "20%" }} />}
          {shows("fish") && <img className="sp-house-acc" src="/mascot/house/fish.svg" alt="" style={{ right: "24%", bottom: "30%", width: "13%" }} />}
          {shows("bag") && <img className="sp-house-acc" src="/mascot/house/bag.svg" alt="" style={{ left: "3%", bottom: "4%", width: "26%", zIndex: 3 }} />}
          <div className="sp-house-dim" />
          {shows("lights") && <img className="sp-house-acc sp-house-glow" src="/mascot/house/lights.svg" alt="" style={{ left: "4%", top: "9%", width: "92%", zIndex: 2 }} />}
          {shows("lamp") && (
            <>
              <img className="sp-house-acc sp-house-glow sp-house-sway" src="/mascot/house/lamp.svg" alt="" style={{ left: "46%", top: "12%", width: "10%", zIndex: 2 }} />
              <div className="sp-house-sky" aria-hidden="true">
                {[[22, 18], [34, 30], [61, 16], [72, 34], [86, 22], [14, 44], [93, 48], [52, 40], [40, 12]].map(([x, y], i) => (
                  <i key={i} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${(i * 0.27).toFixed(2)}s`, width: 8 + (i % 3) * 4, height: 8 + (i % 3) * 4 }} />
                ))}
              </div>
            </>
          )}
          {/* eslint-enable @next/next/no-img-element */}

          <div className="sp-house-stage size-[min(24dvh,200px)] md:size-[230px]">
            <StarlyModel clip={night ? "Doze" : "Idle"} action={action} outfit={trying}
              interactive onPoke={() => say(pick(PRAISE))} />
          </div>
          {bubble && (
            <p key={bubble.at} className="sp-house-bubble" role="status">
              {bubble.text}
            </p>
          )}

          <div className="absolute inset-x-4 top-4 z-[3] flex items-center justify-between gap-2">
            <span className="rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-white px-3.5 py-1 shadow-[3px_3px_0_var(--sp-purple-deep)]">
              <b className="font-[family-name:var(--font-sp-display)] text-[22px] font-normal text-[#4a4fb8]">{tx("Nhà của Starly")}</b>
            </span>
            <span className="flex gap-2">
              <span
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#3d3f8f] bg-[#fff5d6] px-3 text-[13px] font-extrabold text-[#9a6400]"
                title={tx("Số sao bạn đang có, giống ở trang chủ")}
              >
                ⭐ {starData ? tx("{0} sao", [starData.balance.toLocaleString(currentLocale())]) : "…"}
              </span>
              <button
                type="button"
                onClick={() => setHouseOpen((value) => !value)}
                aria-expanded={houseOpen}
                aria-label={tx("Đồ trong nhà")}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-[#3d3f8f] bg-white px-3 text-[13px] font-bold text-[#3d3f8f]"
              >
                🪴 <span className="max-sm:hidden">{tx("Bày đồ")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setNight((value) => !value);
                  setAction(undefined);
                  say(night ? tx("Sáng rồi, học thôi!") : tx("Buồn ngủ quá… zzz"));
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#3d3f8f] bg-white px-3 text-[13px] font-bold text-[#3d3f8f]"
              >
                <IconMoon size={15} />
                {night ? tx("Bật đèn") : tx("Tắt đèn")}
              </button>
            </span>
          </div>
        </div>

        {houseOpen && (
          <div className="absolute left-4 top-[68px] z-[15] w-[min(300px,calc(100%-32px))] rounded-[20px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-3 shadow-[4px_4px_0_var(--sp-purple-deep)]">
            <div className="mb-2 flex items-center justify-between">
              <b className="text-[14px] text-[var(--sp-purple)]">{tx("Đồ trong nhà")}</b>
              <button type="button" onClick={() => setHouseOpen(false)} aria-label={tx("Đóng")} className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--sp-muted)] hover:bg-[var(--sp-lav)]">
                <IconX size={15} />
              </button>
            </div>
            <ul className="space-y-1.5">
              {HOUSE_ITEMS.map((item) => {
                const mine = hasHouse(item.id);
                const price = starData?.shop?.[`house.${item.id}`] ?? item.price;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (mine) return toggleHouse(item.id);
                        setBuyError("");
                        setBuy({ slot: "house", id: item.id, name: item.name, price });
                      }}
                      aria-pressed={mine ? shows(item.id) : undefined}
                      className={`flex w-full items-center gap-2.5 rounded-xl border-[1.5px] px-2 py-1.5 text-left ${mine && shows(item.id) ? "border-[var(--sp-purple-deep)] bg-[var(--sp-lav)]" : "border-[var(--sp-line)]"}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/mascot/house/${item.id}.svg`} alt="" className={`h-9 w-12 object-contain ${mine ? "" : "opacity-50 grayscale"}`} />
                      <span className="flex-1 text-[13px] font-bold text-[var(--sp-ink)]">{item.name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${mine ? (shows(item.id) ? "bg-[var(--sp-purple)] text-white" : "bg-[var(--sp-surface-2)] text-[var(--sp-muted)]") : "bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]"}`}>
                        {mine ? (shows(item.id) ? tx("Đang bày") : tx("Đã cất")) : `🔒 ${price}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-[11.5px] leading-snug text-[var(--sp-muted)]">{tx("Bấm món đã có để bày hoặc cất. Món khoá đổi bằng sao.")}</p>
          </div>
        )}

        {/* Tủ đồ */}
        <div className="flex min-h-0 flex-col max-md:overflow-y-auto">
          <div className="flex items-start justify-between gap-3 px-6 pb-3.5 pt-5">
            <div>
              <h2 className="font-[family-name:var(--font-sp-display)] text-[28px] leading-none text-[var(--sp-purple)]">{tx("Tủ đồ")}</h2>
              <p className="mt-1.5 text-[13px] text-[var(--sp-muted)]">{tx("Chọn đồ để Starly mặc thử. Bấm Lưu để Starly mặc như vậy ở mọi trang.")}</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label={tx("Đóng")}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-[var(--sp-line)] bg-[var(--sp-surface)] text-[var(--sp-text-2)] hover:border-[var(--sp-purple-deep)]"
            >
              <IconX size={18} />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5 px-6" role="tablist">
            {WEAR_SLOTS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={slot === key}
                onClick={() => setSlot(key)}
                className={`h-10 rounded-xl border-2 text-[13px] font-bold ${
                  slot === key
                    ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple)] text-white shadow-[2px_2px_0_var(--sp-pink)]"
                    : "border-[var(--sp-line)] bg-[var(--sp-surface)] text-[var(--sp-text-2)]"
                }`}
              >
                {WARDROBE[key].label}
              </button>
            ))}
          </div>

          {trying.outfit !== "none" && OUTFIT_TAKES.includes(slot) && (
            <p className="mx-6 mt-2 rounded-xl bg-[var(--sp-lav)] px-3 py-1.5 text-[12px] font-semibold text-[var(--sp-purple-deep)]">
              {tx("Starly đang mặc đồ bộ. Chọn món ở đây sẽ cởi đồ bộ ra.")}
            </p>
          )}

          <div className="grid min-h-0 max-md:min-h-[135px] flex-1 auto-rows-min grid-cols-3 gap-3 overflow-y-auto px-6 py-4">
            {Object.entries(WARDROBE[slot].items as Record<string, { name: string; need?: Parameters<typeof isUnlocked>[0]; noel?: boolean; price?: number }>).map(([id, item]) => {
              const on = trying[slot] === id;
              const open = isOpen(slot, id, item);
              const price = priceOf(slot, id, item);
              const forSale = !open && price > 0 && unlocked(item.need);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  aria-disabled={!open}
                  onClick={() => {
                    if (forSale) {
                      setBuyError("");
                      return setBuy({ slot, id, name: item.name, price });
                    }
                    if (!open) return say(tx("Học thêm chút nữa để mở nha!"));
                    const next = { ...trying, [slot]: id } as PilotOutfit;
                    // Đang mặc đồ bộ mà chọn mũ / khăn / đồ cầm / balo / giày: cởi đồ bộ để thấy món vừa chọn
                    if (OUTFIT_TAKES.includes(slot)) next.outfit = "none";
                    wear(next, pick(PRAISE));
                  }}
                  className={`relative rounded-[18px] border-2 px-1.5 pb-2 pt-1.5 text-center transition ${
                    on
                      ? "border-[var(--sp-purple-deep)] bg-[var(--sp-lav)] shadow-[3px_3px_0_var(--sp-peri)]"
                      : "border-[var(--sp-line)] bg-[var(--sp-surface-2)] hover:border-[var(--sp-peri)]"
                  } ${open || forSale ? "" : "cursor-not-allowed"}`}
                >
                  {on && (
                    <span className="absolute right-1.5 top-1.5 flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-white">
                      <IconCheck size={12} />
                    </span>
                  )}
                  <span className={`flex justify-center ${open ? "" : "opacity-30 grayscale"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/mascot/wardrobe/${id === "none" && slot !== "glasses" ? "base.idle" : `${slot}.${id}`}.png`}
                      alt="" loading="lazy" width={92} height={92} />
                  </span>
                  {item.noel && (
                    <span className="absolute left-1.5 top-1.5 rounded-full border-2 border-[#f3c0c7] bg-[#fff5f6] px-1.5 text-[10.5px] font-extrabold text-[#c62f45]">
                      {tx("Noel")}
                    </span>
                  )}
                  <span className="mt-0.5 block text-[12.5px] font-bold text-[var(--sp-text-2)]">{item.name}</span>
                  {!open && (item.need && !unlocked(item.need) ? (
                    <span className="absolute inset-x-2 top-[38px] flex items-center justify-center gap-1 rounded-lg border border-[var(--sp-pink-line)] bg-[var(--sp-surface)] px-1 py-[3px] text-[10.5px] font-bold leading-tight text-[var(--sp-pink-dark)]">
                      <IconLock size={11} />
                      {NEED_TEXT[item.need]}
                    </span>
                  ) : forSale ? (
                    <span className="absolute inset-x-2 top-[38px] flex items-center justify-center gap-1 rounded-lg border border-[var(--sp-pink-line)] bg-[var(--sp-surface)] px-1 py-[3px] text-[10.5px] font-bold leading-tight text-[var(--sp-pink-dark)]">
                      <IconLock size={11} />
                      {tx("{0} sao", [price])}
                    </span>
                  ) : null)}
                </button>
              );
            })}
          </div>

          <button type="button" onClick={() => wear(CHRISTMAS_OUTFIT, tx("Giáng sinh vui vẻ!"))}
            className="mx-6 mb-2 rounded-xl border-2 border-[var(--sp-line)] px-3 py-2 text-sm font-bold hover:bg-[var(--sp-lav)]">
            🎄 {tx("Mặc bộ Giáng sinh")}
          </button>
          <div className="grid grid-cols-[1fr_1fr_1.4fr] items-center gap-2 border-t-2 border-[var(--sp-line)] px-6 pb-4 pt-3">
            <p className="col-span-3 text-[12.5px] leading-snug text-[var(--sp-muted)]">
              <b className={changed ? "text-[var(--sp-pink-dark)]" : "text-[var(--sp-ink)]"}>{changed ? tx("Đang thử:") : tx("Đang mặc:")}</b>{" "}
              {outfitSummary(trying)}
            </p>
            <button type="button" onClick={randomOutfit} className="h-11 rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] text-[13.5px] font-extrabold text-[var(--sp-purple-deep)]">
              🎲 {tx("Ngẫu nhiên")}
            </button>
            <button type="button" onClick={() => wear(DEFAULT_OUTFIT, tx("Về đồ gốc nè~"))} className="h-11 rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] text-[13.5px] font-extrabold text-[var(--sp-purple-deep)]">
              {tx("Đồ gốc")}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || !changed}
              className="sp-btn sp-btn-primary h-11 justify-center rounded-[14px] text-[13.5px] font-extrabold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? tx("Đang lưu...") : changed ? tx("Lưu trang phục") : tx("Đã lưu")}
            </button>
          </div>
        </div>

        {buy && (() => {
          const balance = starData?.balance ?? 0;
          const short = Math.max(0, buy.price - balance);
          return (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[rgba(47,42,74,.45)] p-4" onMouseDown={(event) => event.target === event.currentTarget && !buying && setBuy(null)}>
              <div role="alertdialog" aria-modal="true" aria-labelledby="buy-title" className="sp-dialog-pop w-[min(380px,100%)] rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-5 text-center shadow-[5px_5px_0_var(--sp-purple-deep)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={buy.slot === "house" ? `/mascot/house/${buy.id}.svg` : `/mascot/wardrobe/${buy.slot}.${buy.id}.png`} alt="" width={120} height={120} className="mx-auto -mt-2 max-h-[120px] object-contain" />
                <h3 id="buy-title" className="font-[family-name:var(--font-sp-display)] text-[22px] leading-tight text-[var(--sp-purple)]">
                  {tx("Mở {0}?", [buy.name])}
                </h3>
                <p className="mt-2 text-[14px] leading-relaxed text-[var(--sp-text-2)]">
                  {short > 0
                    ? tx("Bạn cần {0} sao để mở phụ kiện {1}. Bạn đang có {2} sao, còn thiếu {3} sao. Làm nhiệm vụ hằng ngày để nhận thêm sao nhé!", [buy.price, buy.name, balance, short])
                    : tx("Bạn có muốn dùng {0} sao để mở phụ kiện {1} không? Bạn đang có {2} sao.", [buy.price, buy.name, balance])}
                </p>
                {buyError && <p role="alert" className="mt-2 text-[13px] font-semibold text-[var(--sp-red-dark)]">{buyError}</p>}
                <div className="mt-4 flex gap-2">
                  <button type="button" disabled={buying} onClick={() => setBuy(null)}
                    className="h-11 flex-1 rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] text-[13.5px] font-extrabold text-[var(--sp-purple-deep)]">
                    {short > 0 ? tx("Đã hiểu") : tx("Để sau")}
                  </button>
                  {short === 0 && (
                    <button type="button" disabled={buying} onClick={() => void confirmBuy()}
                      className="sp-btn sp-btn-primary h-11 flex-1 justify-center rounded-[14px] text-[13.5px] font-extrabold disabled:opacity-60">
                      {buying ? tx("Đang mở...") : tx("Mở với ⭐ {0}", [buy.price])}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
