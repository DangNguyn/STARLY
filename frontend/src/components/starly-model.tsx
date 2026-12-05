"use client";

import { useEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { loadViewer } from "@/components/starly-house";
import { DEFAULT_OUTFIT, normalizeOutfit, type PilotOutfit } from "@/components/pilot-wear";
import { useAuth } from "@/components/auth-provider";
import { tx } from "@/lib/i18n";

/* ?v=2: file đã nén (05/12/2026, 12,7 → 9,6 MB). Thay file .glb thì tăng số này (và ở app/layout.tsx) */
export const STARLY_SOURCE = "/mascot/starly-wardrobe.glb?v=2";
const SOURCE = STARLY_SOURCE;
type Node = { name: string; mesh?: number; extras?: { wearMesh?: number } };
type Model = { nodes: Node[]; materials: { name: string; pbrMetallicRoughness: { baseColorFactor: number[] } }[] };
let modelData: Promise<ArrayBuffer> | undefined;
let plainUrl: Promise<string> | undefined;
/* Tải file mô hình đúng một lần cho cả phiên (đồ gốc hay đồ mặc thêm đều dùng chung) */
function sourceData() {
  modelData ??= fetch(SOURCE).then(response => {
    if (!response.ok) throw new Error("Could not load Starly");
    return response.arrayBuffer();
  }).catch(error => {
    modelData = undefined;
    throw error;
  });
  return modelData;
}
/** Bắt đầu tải Starly 3D sớm (trước khi biết người dùng mặc đồ gì) để lúc hiện là có 3D ngay */
export function warmStarly() {
  if (typeof window === "undefined") return;
  void loadViewer().catch(() => {});
  void sourceData().catch(() => {});
}
// Mỗi bộ đồ một URL dùng lại suốt phiên: model-viewer nhớ mô hình theo URL nên đổi trang không phải dựng lại.
const dressed = new Map<string, Promise<string>>();
function modelUrl(key: string) {
  if (!key) {
    // Đồ gốc: dùng lại dữ liệu đã tải, khỏi để model-viewer tải file lần thứ hai
    plainUrl ??= sourceData().then(data => URL.createObjectURL(new Blob([data], { type: "model/gltf-binary" })));
    plainUrl.catch(() => { plainUrl = undefined; });
    return plainUrl;
  }
  let url = dressed.get(key);
  if (!url) {
    url = dressedModel(JSON.parse(key));
    url.catch(() => dressed.delete(key));
    dressed.set(key, url);
    if (dressed.size > 4) {
      const [oldest, old] = dressed.entries().next().value!;
      dressed.delete(oldest);
      void old.then(URL.revokeObjectURL, () => {});
    }
  }
  return url;
}
/** Địa chỉ mô hình Starly đã mặc sẵn bộ đồ (dùng cho màn hình chào sau đăng nhập). Đồ gốc thì trả về file gốc. */
export function starlyModelUrl(outfit?: PilotOutfit | null) {
  const key = outfit ? JSON.stringify(normalizeOutfit(outfit)) : "";
  return modelUrl(key === JSON.stringify(DEFAULT_OUTFIT) ? "" : key);
}
const colors = { purple: [.33, .12, .55], blue: [.09, .31, .68], mint: [.10, .59, .40], pink: [.84, .21, .43], sun: [.91, .36, .08] };

async function dressedModel(outfit: PilotOutfit) {
  const source = await sourceData();
  const length = new DataView(source).getUint32(12, true);
  const model: Model = JSON.parse(new TextDecoder().decode(new Uint8Array(source, 20, length)));
  const options: Record<string, string> = { ...outfit, gloveL: outfit.gloves, gloveR: outfit.gloves };
  // Đồ bộ: các phần của bộ nằm ở 4 nút (thân, đầu, tay trái + đồ cầm, tay phải); mũ, khăn, đồ cầm, giày lấy theo bộ
  const suit = outfit.outfit && outfit.outfit !== "none" ? outfit.outfit : "";
  if (suit) {
    for (const key of ["hat", "scarf", "held", "shoes"]) options[key] = "";
    options.outfitHead = options.outfitL = options.outfitR = suit;
  }
  for (const node of model.nodes) {
    const [, slot, id] = node.name.split(".");
    if (node.extras?.wearMesh !== undefined && options[slot] === id) node.mesh = node.extras.wearMesh;
    if (((outfit.hat !== "none" || suit) && node.name.startsWith("Crown |"))
      || (outfit.glasses !== "round" && /^(Round rim|Bridge \||Temple\.|Endpiece\.)/.test(node.name))
      || (suit && /^(Backpack \||Buckle \||Carry loop|Main compartment|Pouch \||Shoulder strap|Side pocket|Zip \|)/.test(node.name))) delete node.mesh;
  }
  const bag = model.materials.find(material => material.name.startsWith("Cornflower"));
  if (bag) bag.pbrMetallicRoughness.baseColorFactor = [...colors[outfit.cover], 1];
  const json = new TextEncoder().encode(JSON.stringify(model));
  const padded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(32);
  padded.set(json);
  const binary = new Uint8Array(source, 20 + length);
  const header = new DataView(new ArrayBuffer(20));
  [0x46546c67, 2, 20 + padded.length + binary.length, padded.length, 0x4e4f534a]
    .forEach((word, index) => header.setUint32(index * 4, word, true));
  return URL.createObjectURL(new Blob([header.buffer, padded, binary], { type: "model/gltf-binary" }));
}

type Viewer = HTMLElement & {
  animationName: string;
  currentTime: number;
  duration: number;
  updateComplete: Promise<unknown>;
  positionAndNormalFromPoint?: (x: number, y: number) => { position: { y: number } } | null;
  play: () => void;
  pause: () => void;
};

const ambient = ["Idle", "LookAround", "Wink", "Stretch", "Eureka", "Shy", "Read", "Giggle", "Think", "Unsure", "Guide"];
const reactions = ["Wave", "Jump", "Cheer", "Encourage", "Spin", "Dance"];
const poseImage: Record<string, string> = { Read: "read", Wave: "wave", Cheer: "cheer", Startle: "surprised", Doze: "sleep", Concern: "worried" };

export default function StarlyModel({ clip = "Idle", action, outfit, interactive = false, active = true, still = false, onPoke, className = "", pose }: {
  clip?: string;
  /* Ảnh dự phòng cố định (khi chưa tải xong 3D); mặc định theo clip. Dùng khi clip đổi liên tục để ảnh không nhảy */
  pose?: string;
  action?: { clip: string };
  outfit?: PilotOutfit;
  interactive?: boolean;
  active?: boolean;
  still?: boolean;
  onPoke?: (event: MouseEvent<HTMLDivElement>) => void;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const actor = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [ready, setReady] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [reaction, setReaction] = useState<{ clip: string }>();
  const displayClip = reaction ?? action ?? clip;
  const startClip = useRef(clip);
  useEffect(() => { startClip.current = clip; }, [clip]);
  const [dragging, setDragging] = useState(false);
  const suppress = useRef(false);
  const taps = useRef(0);
  const xOffset = useRef(0);
  const pet = useRef({ x: 0, distance: 0, last: 0, sampled: 0 });
  const pointer = useRef<{ id: number; x: number; y: number; origin: number; held: boolean; timer: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const { user, loading: authLoading } = useAuth();
  const saved = user?.user_metadata?.sp_pilot_outfit;
  const outfitKey = outfit ? JSON.stringify(outfit) : saved ? JSON.stringify(normalizeOutfit(saved)) : "";
  const waitAuth = !outfit && authLoading;

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => { if (!still) warmStarly(); }, [still]);

  useEffect(() => {
    const box = host.current;
    // Chờ biết bộ đồ đã lưu (đang tải sẵn file ở warmStarly) rồi mới dựng, tránh dựng đồ gốc xong lại dựng lại
    if (!box || still || waitAuth) return;
    let disposed = false;
    let model: Viewer | undefined;
    Promise.all([loadViewer(), modelUrl(outfitKey === JSON.stringify(DEFAULT_OUTFIT) ? "" : outfitKey)]).then(([, url]) => {
      if (disposed) return;
      model = document.createElement("model-viewer") as Viewer;
      for (const [key, value] of Object.entries({
        loading: "lazy", reveal: "auto", alt: "", "camera-orbit": "-12deg 82deg 6.0m",
        "camera-target": "0m 1.15m 0m", "field-of-view": "30deg", "interaction-prompt": "none",
        "animation-crossfade-duration": "360", "animation-name": startClip.current,
      })) model.setAttribute(key, value);
      const progress = document.createElement("span");
      progress.slot = "progress-bar";
      model.append(progress);
      // Chờ khung hình đầu đúng tư thế rồi mới hiện 3D, tránh nháy tư thế gốc.
      model.addEventListener("load", () => {
        requestAnimationFrame(() => requestAnimationFrame(() => { if (!disposed) setReady(true); }));
      });
      viewer.current = model;
      box.append(model);
      model.setAttribute("src", url);
    }).catch(() => { /* ảnh dự phòng vẫn hiển thị */ });
    return () => {
      disposed = true;
      model?.remove();
      viewer.current = null;
      setReady(false);
    };
  }, [outfitKey, still, waitAuth]);

  useEffect(() => {
    const model = viewer.current;
    if (!model || !ready) return;
    if (reduced || !active) { model.pause(); return; }
    let stopped = false;
    let timer = 0;
    let index = 0;
    let current = typeof displayClip === "string" ? displayClip : displayClip.clip;
    const advance = async () => {
      if (model.animationName === current && typeof displayClip !== "string") model.currentTime = 0;
      model.animationName = current;
      await model.updateComplete;
      if (stopped) return;
      model.play();
      if (typeof displayClip !== "string" && index === 0) {
        timer = window.setTimeout(() => {
          if (displayClip === reaction) setReaction(undefined);
          else { index++; current = clip; void advance(); }
        }, Math.max(650, (model.duration - .22) * 1000));
      } else if (clip === "Idle" && !dragging) {
        timer = window.setTimeout(() => {
          current = ambient[++index % ambient.length];
          void advance();
        }, Math.max(850, (model.duration - .24) * 1000));
      }
    };
    void advance();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [active, clip, displayClip, dragging, reaction, ready, reduced]);

  useEffect(() => () => window.clearTimeout(pointer.current?.timer), []);
  const react = (name: string) => setReaction({ clip: name });
  const hit = (event: { clientX: number; clientY: number }) =>
    viewer.current?.positionAndNormalFromPoint?.(event.clientX, event.clientY);

  function move(event: PointerEvent<HTMLDivElement>) {
    const hand = pointer.current;
    if (hand && !hand.held && hand.id === event.pointerId && Math.hypot(event.clientX - hand.x, event.clientY - hand.y) > 10) {
      window.clearTimeout(hand.timer);
      pointer.current = null;
      suppress.current = true;
      return;
    }
    if (hand?.held && hand.id === event.pointerId && actor.current && root.current) {
      if (event.buttons && !root.current.hasPointerCapture(hand.id)) root.current.setPointerCapture(hand.id);
      const max = root.current.clientWidth * .23;
      xOffset.current = Math.max(-max, Math.min(max, hand.origin + event.clientX - hand.x));
      const y = Math.min(0, Math.max(-48, event.clientY - hand.y));
      actor.current.style.transform = `translate3d(${xOffset.current}px,${y}px,0)`;
    } else if (!hand && ready && !event.buttons && event.pointerType === "mouse") {
      if (performance.now() - pet.current.sampled < 35) return;
      pet.current.sampled = performance.now();
      if ((hit(event)?.position.y ?? 0) < 1.15) { pet.current.distance = 0; pet.current.x = 0; return; }
      const stroke = pet.current;
      if (stroke.x) stroke.distance += Math.abs(event.clientX - stroke.x);
      stroke.x = event.clientX;
      if (stroke.distance > 55 && performance.now() - stroke.last > 1400) {
        stroke.distance = 0;
        stroke.last = performance.now();
        react("Giggle");
      }
    }
  }
  function release(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const hand = pointer.current;
    if (!hand || hand.id !== event.pointerId) return;
    pointer.current = null;
    window.clearTimeout(hand.timer);
    if (!hand.held) return;
    setDragging(false);
    if (actor.current) actor.current.style.transform = `translate3d(${xOffset.current}px,0,0)`;
    if (!cancelled) react("Proud");
  }

  return (
    <div ref={root} className={`sp-model ${className}`} role={interactive ? "button" : "img"} tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? tx("Chạm vào Starly") : tx("Starly, chú khỉ linh vật")}
      data-interactive={interactive || undefined} data-dragging={dragging || undefined}
      onClick={interactive ? event => {
        if (suppress.current) { suppress.current = false; return; }
        const contact = event.detail && ready ? hit(event) : null;
        if (event.detail && ready && !contact) return;
        react((contact?.position.y ?? 0) > 1.15 ? "Wink" : reactions[taps.current++ % reactions.length]);
        onPoke?.(event);
      } : undefined}
      onKeyDown={interactive ? event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); suppress.current = false; event.currentTarget.click(); }
      } : undefined}
      onPointerDown={interactive ? event => {
        if (!event.isPrimary || event.button !== 0) return;
        suppress.current = false;
        if (reduced || (ready && !hit(event))) return;
        const { pointerId: id, clientX: x, clientY: y, currentTarget } = event;
        currentTarget.setPointerCapture(id);
        const timer = window.setTimeout(() => {
          if (!pointer.current) return;
          pointer.current.held = true;
          suppress.current = true;
          setDragging(true);
          react("Startle");
        }, 330);
        pointer.current = { id, x, y, origin: xOffset.current, held: false, timer };
      } : undefined}
      onPointerMove={interactive ? move : undefined}
      onPointerUp={interactive ? event => release(event) : undefined}
      onPointerCancel={interactive ? event => release(event, true) : undefined}
      onLostPointerCapture={interactive ? event => { if (!event.buttons) release(event, true); } : undefined}
      onPointerLeave={interactive ? event => { pet.current.distance = 0; pet.current.x = 0; if (!pointer.current?.held) release(event, true); } : undefined}
    >
      <div className="sp-model-actor" ref={actor}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pose ? `/mascot/starly/${pose}.png` : poseImage[clip] ? `/mascot/starly/${poseImage[clip]}.png` : "/mascot/wardrobe/base.idle.png"} alt="" className={ready ? "is-ready" : ""} />
        <div ref={host} className={`sp-model-viewer${ready ? " is-ready" : ""}`} aria-hidden="true" />
      </div>
    </div>
  );
}
