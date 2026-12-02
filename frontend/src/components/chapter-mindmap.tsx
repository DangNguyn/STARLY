"use client";

import { tx } from "@/lib/i18n";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { IconChevronLeft, IconChevronRight, IconLock, Sparkle } from "@/components/icons";
import PaymentPanel, { type PaymentOrder } from "@/components/payment-panel";

/*
 * Mindmap kiến thức (gói Pro), bản 28/11/2026 theo demo đã duyệt:
 * - Cây nhiều tầng theo cấu trúc tài liệu: 1 chương (chương → đề mục → mục → ý) hoặc cả môn (môn → chương → …).
 * - Không hiện số đề mục (backend đã bỏ), ★ ý trọng tâm, nét đứt hồng = ý liên quan (đi vòng ngoài, không che thẻ).
 * - Zoom: chụm 2 ngón / Ctrl+cuộn, kéo để di chuyển, nút ＋ − ⤢, toàn màn hình; thu nhỏ thì ẩn ý chính.
 * - Căn chữ: gốc căn giữa; thẻ khác căn giữa dọc, nhánh phải căn trái, nhánh trái căn phải (đối xứng).
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type TreeNode = { title: string; tag?: string | null; star?: boolean; topic_ids?: string[]; pages?: number[]; kids?: TreeNode[] };
type MapData = { central: string; tag?: string | null; tree: TreeNode[]; links: { from: number[]; to: number[]; label: string }[] };
type Response = {
  locked: boolean;
  can_switch?: boolean;
  chapters?: string[];
  lessons: { id: string; name: string; pages: number[] }[];
  data?: MapData & { summary?: string };
  skeleton?: { central: string; tree: TreeNode[] };
};
type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; response: Response };
type Scope = "chapter" | "subject";

const CHAPTER_PREFIX = /^\s*(?:chương|chapter|unit|phần|part)\s*([0-9]+|[ivxlc]+)\s*[:.\-–—]?\s*/i;
function chapterParts(chapter: string, index = 0) {
  const match = chapter.match(CHAPTER_PREFIX);
  return {
    label: tx("Chương {0}", [match ? match[1].toUpperCase() : index + 1]),
    title: chapter.replace(CHAPTER_PREFIX, "").trim() || chapter,
  };
}

/* ================= Bố cục cây ================= */

const COLORS = ["#5b6fd8", "#d14d7a", "#e08a1e", "#2f9e6e", "#8a5cd6", "#c0392b"];
const ICONS = ["⚙️", "🧭", "📊", "🔁", "💡", "🛡️"];
// Kiểu vẽ theo cấp: 0 gốc, 1 khối màu, 2 thẻ viền, 3 thẻ nhỏ, 4 ý chính (lá)
const W = [250, 230, 214, 200, 224];
const GAPX = [80, 60, 48, 40];
const LINE = [24, 20, 18, 17, 17];
const FS = [19, 15, 14, 13, 12.5];
const PADY = [16, 14, 11, 10, 9];
const INNER = [210, 150, 170, 166, 178];
const TAG = [30, 16, 0, 0, 0];
const CPL = FS.map((size, index) => Math.floor(INNER[index] / (size * 0.56)));
const LOD_HIDE_BELOW = 0.45;

type Laid = {
  path: string;
  label: string;
  tag?: string | null;
  star?: boolean;
  topicIds?: string[];
  depth: number;
  leaf: boolean;
  style: number;
  color: string;
  icon: string;
  lines: string[];
  h: number;
  sh: number;
  gap: number;
  x: number;
  y: number;
  side: number;
  kids: Laid[];
  allKids: number;
};

function greedy(text: string, max: number) {
  const out: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    if ((current + " " + word).trim().length > max && current) {
      out.push(current);
      current = word;
    } else current = (current + " " + word).trim();
  }
  if (current) out.push(current);
  return out;
}
/* Giữ số dòng tối thiểu nhưng chia đều độ dài, không để chữ lẻ rơi xuống dòng cuối */
function wrap(text: string, max: number) {
  const first = greedy(text, max);
  if (first.length < 2) return first;
  for (let width = Math.ceil(text.length / first.length); width <= max; width++) {
    const lines = greedy(text, width);
    if (lines.length === first.length) return lines;
  }
  return first;
}

function build(node: TreeNode, depth: number, path: string, color: string, icon: string, collapsed: Set<string>): Laid {
  const allKids = node.kids || [];
  const leaf = allKids.length === 0;
  const style = leaf && depth > 0 ? 4 : Math.min(depth, 3);
  const lines = wrap(node.title, CPL[style]);
  const kids = collapsed.has(path)
    ? []
    : allKids.map((kid, index) =>
        build(kid, depth + 1, `${path}/${index}`, depth === 0 ? COLORS[index % COLORS.length] : color, depth === 0 ? ICONS[index % ICONS.length] : icon, collapsed)
      );
  return {
    path,
    label: node.title,
    tag: node.tag,
    star: node.star,
    topicIds: node.topic_ids,
    depth,
    leaf,
    style,
    color,
    icon,
    lines,
    h: PADY[style] * 2 + (node.tag ? TAG[style] : 0) + lines.length * LINE[style],
    sh: 0,
    gap: depth === 0 ? 34 : depth === 1 ? 22 : 12,
    x: 0,
    y: 0,
    side: 0,
    kids,
    allKids: allKids.length,
  };
}

function measure(node: Laid): number {
  node.sh = node.kids.length
    ? Math.max(node.h, node.kids.reduce((sum, kid) => sum + measure(kid), 0) + node.gap * (node.kids.length - 1))
    : node.h;
  return node.sh;
}

function place(node: Laid, x: number, top: number, side: number) {
  node.x = x;
  node.side = side;
  node.y = top + node.sh / 2;
  const total = node.kids.reduce((sum, kid) => sum + kid.sh, 0) + node.gap * Math.max(0, node.kids.length - 1);
  let y = top + (node.sh - total) / 2;
  for (const kid of node.kids) {
    place(kid, x + (W[node.style] / 2 + GAPX[Math.min(node.depth, 3)] + W[kid.style] / 2) * side, y, side);
    y += kid.sh + node.gap;
  }
}

function layout(data: MapData, collapsed: Set<string>) {
  const root = build({ title: data.central, tag: data.tag, kids: data.tree }, 0, "r", "#4b1d6b", "", collapsed);
  root.kids.forEach(measure);
  const right: Laid[] = [];
  const left: Laid[] = [];
  let heightRight = 0;
  let heightLeft = 0;
  for (const kid of root.kids) {
    if (heightRight <= heightLeft) {
      right.push(kid);
      heightRight += kid.sh + 34;
    } else {
      left.push(kid);
      heightLeft += kid.sh + 34;
    }
  }
  for (const [list, side] of [[right, 1], [left, -1]] as const) {
    const total = list.reduce((sum, kid) => sum + kid.sh, 0) + 34 * Math.max(0, list.length - 1);
    let y = -total / 2;
    for (const kid of list) {
      place(kid, (W[0] / 2 + GAPX[0] + W[kid.style] / 2) * side, y, side);
      y += kid.sh + 34;
    }
  }
  const all: Laid[] = [];
  const collect = (node: Laid) => {
    all.push(node);
    node.kids.forEach(collect);
  };
  collect(root);
  return { root, all };
}

function shade(hex: string, alpha: number) {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16},${(value >> 8) & 255},${value & 255},${alpha})`;
}
/* Dải thon: dày w1 ở gốc, w2 ở ngọn */
function ribbon(x1: number, y1: number, x2: number, y2: number, w1: number, w2: number) {
  const mx = (x1 + x2) / 2;
  return `M${x1} ${y1 - w1} C${mx} ${y1 - w1} ${mx} ${y2 - w2} ${x2} ${y2 - w2} L${x2} ${y2 + w2} C${mx} ${y2 + w2} ${mx} ${y1 + w1} ${x1} ${y1 + w1} Z`;
}
function rounded(points: number[][], radius = 16) {
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let index = 1; index < points.length - 1; index++) {
    const [p, c, n] = [points[index - 1], points[index], points[index + 1]];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const l2 = Math.hypot(n[0] - c[0], n[1] - c[1]);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    const a = [c[0] + ((p[0] - c[0]) * r) / l1, c[1] + ((p[1] - c[1]) * r) / l1];
    const b = [c[0] + ((n[0] - c[0]) * r) / l2, c[1] + ((n[1] - c[1]) * r) / l2];
    d += ` L${a[0]} ${a[1]} Q${c[0]} ${c[1]} ${b[0]} ${b[1]}`;
  }
  const end = points[points.length - 1];
  return `${d} L${end[0]} ${end[1]}`;
}

/* ================= Bản vẽ ================= */

function MindmapCanvas({
  data,
  placeholder = false,
  onOpenTopic,
}: {
  data: MapData;
  placeholder?: boolean;
  onOpenTopic?: (topicId: string) => void;
}) {
  const leafParents = useMemo(() => leafParentPaths(data.tree), [data]);
  const totalLeaves = useMemo(() => {
    let count = 0;
    const walk = (node: TreeNode) => ((node.kids || []).length ? node.kids!.forEach(walk) : count++);
    data.tree.forEach(walk);
    return count;
  }, [data]);
  // Nhiều ý chính (> 10): mở đầu ở dạng gọn (mục + huy hiệu "N ý"), bấm mục để xem ý
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(totalLeaves > 10 ? leafParents : []));
  const allOpen = leafParents.every((path) => !collapsed.has(path));
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const contentRef = useRef<SVGGElement>(null);
  const viewRef = useRef(view);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);
  const moved = useRef(false);
  const uid = `mm${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const { root, all } = useMemo(() => layout(data, collapsed), [data, collapsed]);

  const fit = useCallback(() => {
    const svg = svgRef.current;
    const content = contentRef.current;
    if (!svg || !content) return;
    const box = content.getBBox();
    const rect = svg.getBoundingClientRect();
    if (!box.width || !rect.width) return;
    const k = Math.min(1.4, Math.max(0.25, Math.min((rect.width - 100) / box.width, (rect.height - 70) / box.height)));
    // Đặt tâm theo khung hình học (bỏ qua transform hiện tại vì getBBox tính trong toạ độ riêng của nhóm)
    setView({ k, x: rect.width / 2 - (box.x + box.width / 2) * k, y: rect.height / 2 - (box.y + box.height / 2) * k });
  }, []);

  // Vừa khung lần đầu và khi đổi dữ liệu / bật tắt toàn màn hình
  useEffect(() => {
    const id = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(id);
  }, [fit, data, full, allOpen]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const current = viewRef.current;
    const k = Math.min(2.5, Math.max(0.25, current.k * factor));
    const px = cx ?? rect.width / 2;
    const py = cy ?? rect.height / 2;
    setView({ k, x: px - ((px - current.x) * k) / current.k, y: py - ((py - current.y) * k) / current.k });
  }, []);

  // Bàn di chuột: chụm 2 ngón (= wheel + ctrlKey) để zoom; ở chế độ toàn màn hình cuộn 2 ngón để lướt,
  // ở chế độ thường cuộn vẫn cuộn trang (không giữ chuột của người dùng)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || placeholder) return;
    const onWheel = (event: WheelEvent) => {
      const rect = svg.getBoundingClientRect();
      if (event.ctrlKey) {
        event.preventDefault();
        zoomAt(Math.exp(-event.deltaY * 0.01), event.clientX - rect.left, event.clientY - rect.top);
      } else if (full) {
        event.preventDefault();
        setView((current) => ({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }));
      }
    };
    let gestureStart = 1;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureStart = viewRef.current.k;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const gesture = event as Event & { scale: number; clientX: number; clientY: number };
      const rect = svg.getBoundingClientRect();
      zoomAt((gestureStart * gesture.scale) / viewRef.current.k, gesture.clientX - rect.left, gesture.clientY - rect.top);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    svg.addEventListener("gesturestart", onGestureStart);
    svg.addEventListener("gesturechange", onGestureChange);
    return () => {
      svg.removeEventListener("wheel", onWheel);
      svg.removeEventListener("gesturestart", onGestureStart);
      svg.removeEventListener("gesturechange", onGestureChange);
    };
  }, [zoomAt, full, placeholder]);

  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFull(false);
      if (event.key === "+" || event.key === "=") zoomAt(1.25);
      if (event.key === "-") zoomAt(0.8);
      if (event.key === "0") fit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full, zoomAt, fit]);

  const toggle = (path: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const on = (path: string) => !hover || hover.startsWith(path) || path.startsWith(hover);
  const far = view.k < LOD_HIDE_BELOW;

  /* Đường liên quan: ra mép ngoài, chạy trên làn bao quanh cây, không cắt qua thẻ */
  const byPath = new Map(all.map((node) => [node.path, node]));
  const edgeX: Record<string, number> = { "1": -Infinity, "-1": Infinity };
  let topY = Infinity;
  let bottomY = -Infinity;
  for (const node of all) {
    const width = W[node.style];
    topY = Math.min(topY, node.y - node.h / 2);
    bottomY = Math.max(bottomY, node.y + node.h / 2);
    if (node.side >= 0) edgeX["1"] = Math.max(edgeX["1"], node.x + width / 2);
    if (node.side <= 0) edgeX["-1"] = Math.min(edgeX["-1"], node.x - width / 2);
  }
  const lane: Record<string, number> = { "1": 0, "-1": 0, top: 0, bottom: 0 };
  const links = data.links
    .map((link) => {
      const a = byPath.get(["r", ...link.from].join("/"));
      const b = byPath.get(["r", ...link.to].join("/"));
      if (!a || !b) return null;
      const outA = [a.x + (W[a.style] / 2) * a.side, a.y];
      const outB = [b.x + (W[b.style] / 2) * b.side, b.y];
      const width = link.label.length * 6.6 + 34;
      let points: number[][];
      let tx: number;
      let ty: number;
      if (a.side === b.side) {
        const side = a.side;
        const laneX = edgeX[String(side)] + (40 + lane[String(side)]++ * 30) * side;
        points = [outA, [laneX, a.y], [laneX, b.y], outB];
        tx = laneX + (width / 2 + 10) * side;
        ty = (a.y + b.y) / 2;
      } else {
        const useTop = (a.y + b.y) / 2 <= (topY + bottomY) / 2;
        const key = useTop ? "top" : "bottom";
        const laneY = useTop ? topY - (44 + lane[key]++ * 30) : bottomY + 44 + lane[key]++ * 30;
        const xa = edgeX[String(a.side)] + 26 * a.side;
        const xb = edgeX[String(b.side)] + 26 * b.side;
        points = [outA, [xa, a.y], [xa, laneY], [xb, laneY], [xb, b.y], outB];
        tx = 0;
        ty = laneY;
      }
      return { key: `${a.path}-${b.path}`, d: rounded(points), tx, ty, width, label: link.label, a: a.path, b: b.path };
    })
    .filter(Boolean) as { key: string; d: string; tx: number; ty: number; width: number; label: string; a: string; b: string }[];
  const linkOn = (link: { a: string; b: string }) => !hover || [link.a, link.b].some((path) => path.startsWith(hover) || hover.startsWith(path));

  const leaves = totalLeaves;
  const stars = useMemo(() => {
    let count = 0;
    const walk = (node: TreeNode) => {
      if (node.star) count++;
      (node.kids || []).forEach(walk);
    };
    data.tree.forEach(walk);
    return count;
  }, [data]);

  const tool =
    "flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white text-[18px] font-extrabold text-[var(--sp-purple-deep)] shadow-[2px_2px_0_var(--sp-purple-deep)] hover:bg-[var(--sp-yellow)]";

  return (
    <div className={full ? "fixed inset-0 z-[80] flex flex-col bg-[var(--sp-paper)] p-3 sm:p-5" : ""}>
      {!placeholder && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="sp-chip border-2 border-[var(--sp-line)] bg-white text-[12px] text-[var(--sp-muted)]">
            {tx("{0} nhánh", [data.tree.length])}
          </span>
          <span className="sp-chip border-2 border-[var(--sp-line)] bg-white text-[12px] text-[var(--sp-muted)]">{tx("{0} ý chính", [leaves])}</span>
          {stars > 0 && (
            <span className="sp-chip border-2 border-[#f2d39a] bg-[#fff8df] text-[12px] text-[#a06b00]">{tx("★ {0} trọng tâm", [stars])}</span>
          )}
          {leafParents.length > 0 && (
            <button
              type="button"
              onClick={() => setCollapsed(allOpen ? new Set(leafParents) : new Set())}
              className="sp-btn sp-btn-secondary px-3 py-1 text-[12.5px]"
            >
              {allOpen ? tx("Thu gọn ý chính") : tx("Mở hết ý chính")}
            </button>
          )}
          {full && (
            <button type="button" onClick={() => setFull(false)} className="sp-btn sp-btn-secondary ml-auto px-3 py-1.5 text-[13px]">
              {tx("Thoát toàn màn hình")}
            </button>
          )}
        </div>
      )}
      <div
        className={`relative overflow-hidden rounded-[20px] border-2 border-[var(--sp-line)] ${full ? "min-h-0 flex-1" : "h-[600px]"} ${
          placeholder ? "" : "cursor-grab active:cursor-grabbing"
        }`}
        style={{
          touchAction: "none",
          background:
            "radial-gradient(600px 360px at 18% 20%,rgba(209,77,122,.10),transparent 60%),radial-gradient(640px 400px at 85% 80%,rgba(91,111,216,.12),transparent 60%),radial-gradient(#e9e2d3 1.2px,transparent 1.2px) 0 0/24px 24px,linear-gradient(#fffdf9,#fbf7ff)",
        }}
      >
        {!placeholder && (
          <>
            <div className="absolute right-3 top-3 z-[2] flex flex-col gap-1.5">
              <button type="button" className={tool} onClick={() => zoomAt(1.25)} title={tx("Phóng to")} aria-label={tx("Phóng to")}>
                ＋
              </button>
              <button type="button" className={tool} onClick={() => zoomAt(0.8)} title={tx("Thu nhỏ")} aria-label={tx("Thu nhỏ")}>
                −
              </button>
              <button type="button" className={tool} onClick={fit} title={tx("Vừa khung")} aria-label={tx("Vừa khung")}>
                ⤢
              </button>
              <button
                type="button"
                className={tool}
                onClick={() => setFull((value) => !value)}
                title={full ? tx("Thoát toàn màn hình") : tx("Toàn màn hình")}
                aria-label={full ? tx("Thoát toàn màn hình") : tx("Toàn màn hình")}
              >
                {full ? "✕" : "⛶"}
              </button>
            </div>
            <div className="absolute left-3 top-3 z-[2] grid gap-1 rounded-xl border-2 border-[var(--sp-line)] bg-white/95 px-2.5 py-2 text-[11.5px] text-[var(--sp-muted)]">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-[4px] border-2 border-[#e0b23b] bg-[#fff8df]" /> {tx("★ Ý trọng tâm")}
              </span>
              <span className="flex items-center gap-1.5">
                <svg width="20" height="6" aria-hidden="true">
                  <path d="M1 3 H19" stroke="#d14d7a" strokeWidth="2.5" strokeDasharray="5 4" />
                </svg>
                {tx("Ý liên quan")}
              </span>
            </div>
            <p className="absolute bottom-3 left-3 z-[2] max-w-[70%] rounded-xl border-2 border-[var(--sp-line)] bg-white/95 px-2.5 py-1.5 text-[11.5px] text-[var(--sp-muted)]">
              {full
                ? tx("Chụm 2 ngón hoặc Ctrl + cuộn để zoom · cuộn 2 ngón hoặc kéo để di chuyển · bấm mục để thu gọn, bấm đúp để mở bài")
                : tx("Chụm 2 ngón hoặc Ctrl + cuộn để zoom · kéo để di chuyển · bấm mục để thu gọn, bấm đúp để mở bài")}
            </p>
            <span className="absolute bottom-3 right-3 z-[2] rounded-full border-2 border-[var(--sp-purple-deep)] bg-white px-2.5 py-0.5 text-[12px] font-extrabold text-[var(--sp-purple-deep)] shadow-[2px_2px_0_var(--sp-purple-deep)]">
              {Math.round(view.k * 100)}%
            </span>
          </>
        )}
        <svg
          ref={svgRef}
          className="block h-full w-full select-none"
          role="img"
          aria-label={tx("Mindmap {0}", [data.central])}
          onPointerDown={(event) => {
            if (placeholder) return;
            drag.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y, moved: false };
            moved.current = false;
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (!current) return;
            const dx = event.clientX - current.x;
            const dy = event.clientY - current.y;
            if (Math.abs(dx) + Math.abs(dy) > 4) moved.current = true;
            setView((value) => ({ ...value, x: current.vx + dx, y: current.vy + dy }));
          }}
          onPointerUp={() => {
            drag.current = null;
            window.setTimeout(() => (moved.current = false), 0);
          }}
          onPointerLeave={() => {
            drag.current = null;
          }}
        >
          <defs>
            <filter id={`${uid}-soft`} x="-20%" y="-20%" width="140%" height="160%">
              <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#2b2d6e" floodOpacity="0.14" />
            </filter>
            <radialGradient id={`${uid}-root`} cx=".35" cy=".3" r=".9">
              <stop offset="0" stopColor="#7a3cbc" />
              <stop offset="1" stopColor="#3c1259" />
            </radialGradient>
            {all.flatMap((node) =>
              node.kids.map((kid) => {
                const x1 = node.x + (W[node.style] / 2 - 4) * kid.side;
                const x2 = kid.x - (W[kid.style] / 2) * kid.side;
                return (
                  <linearGradient key={kid.path} id={`${uid}-e${kid.path.replace(/\//g, "_")}`} gradientUnits="userSpaceOnUse" x1={x1} y1={node.y} x2={x2} y2={kid.y}>
                    <stop offset="0" stopColor={node.depth === 0 ? "#7a3cbc" : kid.color} />
                    <stop offset="1" stopColor={kid.color} stopOpacity={kid.leaf ? 0.55 : 0.95} />
                  </linearGradient>
                );
              })
            )}
          </defs>
          <g ref={contentRef} transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
            {/* quầng sáng trung tâm */}
            <circle r={Math.max(W[0], root.h) * 0.85} fill="none" stroke="#d14d7a" strokeWidth="2" strokeDasharray="3 10" opacity=".35" />
            <circle r={Math.max(W[0], root.h) * 0.68} fill="rgba(246,195,67,.10)" />

            {/* nhánh: dải thon chuyển màu */}
            {all.flatMap((node) =>
              node.kids.map((kid) => {
                const x1 = node.x + (W[node.style] / 2 - 4) * kid.side;
                const x2 = kid.x - (W[kid.style] / 2) * kid.side;
                const w1 = [9, 6, 3.6, 2.4][Math.min(node.depth, 3)];
                const w2 = [5, 3.2, 2, 1.2][Math.min(node.depth, 3)];
                const mx = (x1 + x2) / 2;
                return (
                  <g
                    key={kid.path}
                    style={{ opacity: !on(kid.path) ? 0.15 : kid.leaf && far ? 0 : 1, transition: "opacity .2s" }}
                  >
                    <path d={ribbon(x1, node.y, x2, kid.y, w1 + 4, w2 + 3)} fill={shade(kid.color, 0.1)} />
                    <path d={ribbon(x1, node.y, x2, kid.y, w1, w2)} fill={`url(#${uid}-e${kid.path.replace(/\//g, "_")})`} />
                    {node.depth <= 1 && !kid.leaf && !placeholder && (
                      <path
                        className="sp-mm-flow"
                        d={`M${x1} ${node.y} C${mx} ${node.y} ${mx} ${kid.y} ${x2} ${kid.y}`}
                        fill="none"
                        stroke="#fff"
                        strokeWidth={node.depth === 0 ? 3 : 2}
                        strokeLinecap="round"
                        opacity=".9"
                      />
                    )}
                    <circle cx={x2} cy={kid.y} r={kid.leaf ? 3 : 4.5} fill="#fff" stroke={kid.color} strokeWidth="2.5" />
                  </g>
                );
              })
            )}

            {/* ý liên quan */}
            {!placeholder &&
              links.map((link) => (
                <path
                  key={link.key}
                  d={link.d}
                  fill="none"
                  stroke="#d14d7a"
                  strokeWidth="2.5"
                  strokeDasharray="8 7"
                  strokeLinecap="round"
                  className="sp-mm-xflow"
                  style={{ opacity: far ? 0 : linkOn(link) ? 1 : 0.1, transition: "opacity .2s" }}
                />
              ))}

            {/* thẻ */}
            {all.map((node) => (
              <MapNode
                key={node.path}
                node={node}
                uid={uid}
                dimmed={!on(node.path)}
                hidden={node.leaf && far}
                collapsed={collapsed.has(node.path)}
                showCount={(collapsed.has(node.path) && leafParents.includes(node.path)) || (far && isLeafParent(node))}
                placeholder={placeholder}
                onToggle={() => {
                  if (moved.current || node.leaf || node.depth === 0) return;
                  toggle(node.path);
                }}
                onOpen={node.topicIds?.[0] && onOpenTopic ? () => onOpenTopic(node.topicIds![0]) : undefined}
                onHover={(value) => setHover(value ? node.path : null)}
              />
            ))}

            {/* nhãn ý liên quan (trên cùng, ngoài vùng nội dung) */}
            {!placeholder &&
              links.map((link) => (
                <g key={`${link.key}-label`} style={{ opacity: far ? 0 : linkOn(link) ? 1 : 0.1, transition: "opacity .2s" }}>
                  <rect x={link.tx - link.width / 2 + 2} y={link.ty - 9} width={link.width} height="24" rx="12" fill="#2b2d6e" opacity=".9" />
                  <rect x={link.tx - link.width / 2} y={link.ty - 12} width={link.width} height="24" rx="12" fill="#fff0f5" stroke="#2b2d6e" strokeWidth="2" />
                  <text x={link.tx - link.width / 2 + 12} y={link.ty + 4.5} fontSize="11">
                    🔗
                  </text>
                  <text x={link.tx + 6} y={link.ty + 4.5} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#b23a63">
                    {link.label}
                  </text>
                </g>
              ))}
          </g>
        </svg>
      </div>
    </div>
  );
}

/* Đường dẫn các mục chỉ chứa ý chính: mặc định thu gọn để mở đầu nhìn được tổng thể, bấm mục mới bung ý */
function leafParentPaths(tree: TreeNode[]) {
  const out: string[] = [];
  const walk = (node: TreeNode, path: string) => {
    const kids = node.kids || [];
    if (kids.length && kids.every((kid) => !(kid.kids || []).length)) out.push(path);
    else kids.forEach((kid, index) => walk(kid, `${path}/${index}`));
  };
  tree.forEach((node, index) => walk(node, `r/${index}`));
  return out;
}

function isLeafParent(node: Laid) {
  return node.kids.length > 0 && node.kids.every((kid) => kid.leaf);
}

function MapNode({
  node,
  uid,
  dimmed,
  hidden,
  collapsed,
  showCount,
  placeholder,
  onToggle,
  onOpen,
  onHover,
}: {
  node: Laid;
  uid: string;
  dimmed: boolean;
  hidden: boolean;
  collapsed: boolean;
  showCount: boolean;
  placeholder: boolean;
  onToggle: () => void;
  onOpen?: () => void;
  onHover: (on: boolean) => void;
}) {
  const style = node.style;
  const width = W[style];
  const right = node.side >= 0;
  const anchor = right ? "start" : "end";
  const at = (distance: number) => (right ? distance : width - distance);
  // Khối chữ căn giữa theo chiều dọc trong vùng [top, top + avail]
  const block = (x: number, textAnchor: "start" | "end" | "middle", fill: string, top: number, avail: number, weight: number) => {
    const y0 = top + (avail - node.lines.length * LINE[style]) / 2;
    return node.lines.map((line, index) => (
      <text
        key={index}
        x={x}
        y={y0 + index * LINE[style] + LINE[style] * 0.5 + FS[style] * 0.35}
        textAnchor={textAnchor}
        fontSize={FS[style]}
        fontWeight={weight}
        fill={fill}
      >
        {line}
      </text>
    ));
  };

  let body: React.ReactNode;
  if (style === 0) {
    let top = PADY[0];
    const tagWidth = node.tag ? node.tag.length * 7.5 + 22 : 0;
    const tagEl = node.tag ? (
      <>
        <rect x={width / 2 - tagWidth / 2} y={top} width={tagWidth} height="22" rx="11" fill="#f6c343" stroke="#2b2d6e" strokeWidth="2" />
        <text x={width / 2} y={top + 15.5} textAnchor="middle" fontSize="12" fontWeight="800" fill="#2b2d6e">
          {node.tag}
        </text>
      </>
    ) : null;
    if (node.tag) top += TAG[0];
    body = (
      <>
        <rect x="4" y="5" width={width} height={node.h} rx="26" fill="#2b2d6e" />
        <rect width={width} height={node.h} rx="26" fill={`url(#${uid}-root)`} stroke="#2b2d6e" strokeWidth="3" />
        <rect x="12" y="6" width={width - 24} height="9" rx="4.5" fill="#fff" opacity=".16" />
        {tagEl}
        {block(width / 2, "middle", "#fff", top, node.h - top - PADY[0], 800)}
        {!placeholder &&
          [
            [-14, -10, 7],
            [width + 12, node.h + 6, 6],
            [width + 6, -14, 5],
          ].map(([x, y, r], index) => (
            <text key={index} className="sp-twinkle" x={x} y={y} fontSize={r * 2.4} fill="#f6c343">
              ✦
            </text>
          ))}
      </>
    );
  } else if (style === 1) {
    let top = PADY[1];
    const tagEl = node.tag ? (
      <text x={at(58)} y={top + 10} textAnchor={anchor} fontSize="11" fontWeight="800" fill="#fff" opacity=".85" letterSpacing=".08em">
        {node.tag.toUpperCase()}
      </text>
    ) : null;
    if (node.tag) top += TAG[1];
    body = (
      <>
        <rect x="3" y="4" width={width} height={node.h} rx="18" fill="#2b2d6e" />
        <rect width={width} height={node.h} rx="18" fill={node.color} stroke="#2b2d6e" strokeWidth="2.5" />
        <rect x="10" y="5" width={width - 20} height="7" rx="3.5" fill="#fff" opacity=".22" />
        <circle cx={at(31)} cy={node.h / 2} r="17" fill="#fff" stroke="#2b2d6e" strokeWidth="2" />
        <text x={at(31)} y={node.h / 2 + 6} textAnchor="middle" fontSize="17">
          {node.icon}
        </text>
        {tagEl}
        {block(at(58), anchor, "#fff", top, node.h - top - PADY[1], 800)}
      </>
    );
  } else if (style === 2) {
    body = (
      <>
        <rect x="3" y="3" width={width} height={node.h} rx="14" fill={shade(node.color, 0.35)} />
        <rect width={width} height={node.h} rx="14" fill="#fff" stroke={node.color} strokeWidth="2.5" />
        <rect width={width} height={node.h} rx="14" fill={shade(node.color, 0.07)} />
        <circle cx={at(17)} cy={node.h / 2} r="5" fill={node.color} />
        {block(at(30), anchor, "#1f1535", PADY[2], node.h - PADY[2] * 2, 800)}
      </>
    );
  } else if (style === 3) {
    body = (
      <>
        <rect width={width} height={node.h} rx="12" fill="#fff" stroke={shade(node.color, 0.6)} strokeWidth="2" filter={`url(#${uid}-soft)`} />
        <rect x={right ? 0 : width - 6} width="6" height={node.h} rx="3" fill={node.color} />
        {block(at(18), anchor, "#1f1535", PADY[3], node.h - PADY[3] * 2, 700)}
      </>
    );
  } else {
    body = (
      <>
        <rect
          width={width}
          height={node.h}
          rx="11"
          fill={node.star ? "#fff8df" : "#fff"}
          stroke={node.star ? "#e0b23b" : shade(node.color, 0.35)}
          strokeWidth={node.star ? 2 : 1.5}
          filter={`url(#${uid}-soft)`}
        />
        {node.star ? (
          <>
            <circle cx={at(17)} cy={node.h / 2} r="8.5" fill="#f6c343" stroke="#2b2d6e" strokeWidth="1.5" />
            <text x={at(17)} y={node.h / 2 + 3.8} textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#2b2d6e">
              ★
            </text>
          </>
        ) : (
          <circle cx={at(15)} cy={node.h / 2} r="3.8" fill={node.color} />
        )}
        {block(at(node.star ? 32 : 27), anchor, "#3a3150", PADY[4], node.h - PADY[4] * 2, node.star ? 700 : 600)}
      </>
    );
  }

  const outer = right ? width : 0;
  return (
    <g
      transform={`translate(${node.x - width / 2} ${node.y - node.h / 2})`}
      style={{ opacity: dimmed ? 0.15 : hidden ? 0 : 1, pointerEvents: hidden ? "none" : undefined, transition: "opacity .2s", cursor: node.leaf ? "default" : "pointer" }}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      onDoubleClick={onOpen}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      {body}
      {!node.leaf && node.depth > 0 && (
        <g transform={`translate(${outer} ${node.h / 2})`}>
          <circle r="11" fill="#fff" stroke="#2b2d6e" strokeWidth="2" />
          <text y="4.5" textAnchor="middle" fontSize="14" fontWeight="800" fill="#2b2d6e">
            {collapsed ? "+" : "−"}
          </text>
        </g>
      )}
      {showCount && (
        <g>
          <rect x={right ? width - 44 : 8} y="-10" width="36" height="18" rx="9" fill={node.color} />
          <text x={(right ? width - 44 : 8) + 18} y="3" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff">
            {tx("{0} ý", [node.allKids])}
          </text>
        </g>
      )}
    </g>
  );
}

/* ================= Thẻ mindmap (chương hoặc cả môn) ================= */

export type ChapterProgress = "done" | "now" | "todo";
const PROGRESS_DOT: Record<ChapterProgress, string> = {
  done: "bg-emerald-500",
  now: "bg-[var(--sp-pink)]",
  todo: "bg-[var(--sp-line)]",
};

/*
 * Một khung duy nhất cho cả môn (demo duyệt 28/11/2026): thanh chọn "Cả môn" + từng chương theo thứ tự học,
 * chỉ tải mindmap của lựa chọn hiện tại (không gọi AI cho mọi chương cùng lúc). Môn 1 chương thì ẩn thanh chọn.
 */
export default function ChapterMindmap({
  planId,
  chapters,
  progress = [],
  initial = 0,
  onOpenTopic,
}: {
  planId: string;
  /* Các chương theo thứ tự học */
  chapters: string[];
  /* Tiến độ từng chương (cùng thứ tự), để vẽ chấm màu trên thanh chọn */
  progress?: ChapterProgress[];
  /* Lựa chọn lúc mở: chỉ số chương, hoặc -1 = cả môn */
  initial?: number;
  onOpenTopic?: (topicId: string) => void;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const multi = chapters.length > 1;
  const [selected, setSelected] = useState(() => Math.max(multi ? -1 : 0, Math.min(initial, chapters.length - 1)));
  const scope: Scope = selected < 0 ? "subject" : "chapter";
  const chapter = chapters[Math.max(0, selected)] || "";
  const { label, title } = chapterParts(chapter, Math.max(0, selected));
  const chipsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chapter) return;
    let cancelled = false;
    fetch(`${API_URL}/api/exam-plans/${planId}/chapter-mindmap`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chapter, scope }),
    })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result?.detail || tx("Chưa tải được mindmap."));
        if (!cancelled) setState({ status: "ready", response: result });
      })
      .catch((error) => {
        if (!cancelled) setState({ status: "error", message: error instanceof Error ? error.message : tx("Chưa tải được mindmap.") });
      });
    return () => {
      cancelled = true;
    };
  }, [planId, chapter, scope, reloadKey]);

  // Đưa nút đang chọn vào giữa thanh (chỉ cuộn thanh, không cuộn cả trang)
  useEffect(() => {
    const box = chipsRef.current;
    const chip = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !chip) return;
    box.scrollTo({ left: chip.offsetLeft - box.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2, behavior: "smooth" });
  }, [selected]);

  const choose = (index: number) => {
    if (index === selected || index < -1 || index >= chapters.length) return;
    setState({ status: "loading" });
    setSelected(index);
  };
  const reload = () => {
    setState({ status: "loading" });
    setReloadKey((value) => value + 1);
  };
  const response = state.status === "ready" ? state.response : null;
  const mapData: MapData | null = response?.data
    ? { central: response.data.central, tag: scope === "chapter" ? label : null, tree: response.data.tree || [], links: response.data.links || [] }
    : null;
  const shortName = (name: string) => {
    const text = chapterParts(name).title;
    return text.length > 22 ? `${text.slice(0, 21)}…` : text;
  };

  return (
    <section
      id={`mindmap-${planId}`}
      className="mt-6 scroll-mt-6 rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-white p-4 shadow-[5px_5px_0_var(--sp-peri)] sm:p-6"
    >
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] text-[22px] shadow-[2px_2px_0_var(--sp-purple-deep)]">
          🧠
        </span>
        <div className="min-w-0 flex-1">
          <p className="sp-accent text-[17px] text-[var(--sp-pink)]">
            {scope === "subject" ? tx("Tổng kết cả môn") : tx("Tổng kết {0}", [label.toLowerCase()])}
          </p>
          <h3 className="flex items-center gap-2 text-[22px] text-[var(--sp-ink)]">
            Mindmap: {scope === "subject" ? mapData?.central || response?.skeleton?.central || "" : title}
            <Sparkle size={16} className="sp-twinkle shrink-0 text-[var(--sp-yellow)]" />
          </h3>
        </div>
        <span className="sp-chip flex shrink-0 items-center gap-1 border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] text-[var(--sp-purple-deep)]">
          <Sparkle size={11} />
          Pro
        </span>
      </div>

      {multi && (
        <div className="mb-4 flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => choose(selected - 1)}
            disabled={selected < 0}
            aria-label={tx("Chương trước")}
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[var(--sp-line)] bg-white text-[var(--sp-purple-deep)] disabled:opacity-35 sm:flex"
          >
            <IconChevronLeft size={16} />
          </button>
          <div
            ref={chipsRef}
            role="group"
            aria-label={tx("Phạm vi mindmap")}
            className="flex min-w-0 flex-1 gap-2 overflow-x-auto px-0.5 pb-1.5 pt-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <button
              type="button"
              aria-pressed={selected < 0}
              onClick={() => choose(-1)}
              className={`flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-2 px-3.5 text-[13.5px] font-bold ${
                selected < 0
                  ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white shadow-[2px_2px_0_var(--sp-peri)]"
                  : "border-dashed border-[var(--sp-peri)] bg-white text-[var(--sp-peri)] hover:bg-[var(--sp-lav)]"
              }`}
            >
              <Sparkle size={12} />
              {tx("Cả môn")}
            </button>
            {chapters.map((name, index) => {
              const active = index === selected;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={active}
                  title={name}
                  onClick={() => choose(index)}
                  className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border-2 px-3.5 text-[13.5px] ${
                    active
                      ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white shadow-[2px_2px_0_var(--sp-peri)]"
                      : "border-[var(--sp-line)] bg-white text-[var(--sp-text-2)] hover:border-[var(--sp-lav-line)] hover:bg-[var(--sp-lav)]"
                  }`}
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${PROGRESS_DOT[progress[index] || "todo"]}`} />
                  <b className={active ? "text-white" : "text-[var(--sp-ink)]"}>{chapterParts(name, index).label}</b>
                  <span>· {shortName(name)}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => choose(selected + 1)}
            disabled={selected >= chapters.length - 1}
            aria-label={tx("Chương sau")}
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[var(--sp-line)] bg-white text-[var(--sp-purple-deep)] disabled:opacity-35 sm:flex"
          >
            <IconChevronRight size={16} />
          </button>
          <span className="hidden w-[64px] shrink-0 text-right text-[13px] text-[var(--sp-muted)] sm:block">
            {selected < 0 ? tx("Cả môn") : `${selected + 1} / ${chapters.length}`}
          </span>
        </div>
      )}

      {state.status === "loading" && (
        <div className="rounded-2xl bg-[var(--sp-surface-2)] px-5 py-10 text-center text-sm text-[var(--sp-muted)]">
          <Sparkle size={20} className="sp-twinkle mx-auto mb-2 text-[var(--sp-pink)]" />
          {tx("Đang chuẩn bị mindmap… Lần đầu AI cần khoảng 10–20 giây.")}
        </div>
      )}

      {state.status === "error" && (
        <div className="rounded-2xl bg-[var(--sp-pink-bg)] px-5 py-4 text-sm text-[var(--sp-pink-dark)]">
          {state.message}{" "}
          <button type="button" onClick={reload} className="font-bold underline underline-offset-2">
            {tx("Thử lại")}
          </button>
        </div>
      )}

      {response &&
        (response.locked || !mapData ? (
          <LockedMindmap
            skeleton={{
              central: response.skeleton?.central || title,
              tag: scope === "chapter" ? label : null,
              tree: response.skeleton?.tree || [],
              links: [],
            }}
            lessonCount={response.lessons.length}
            canSwitch={Boolean(response.can_switch)}
            onUnlocked={reload}
          />
        ) : (
          <MindmapCanvas key={`${scope}-${chapter}`} data={mapData} onOpenTopic={onOpenTopic} />
        ))}
    </section>
  );
}

/* ================= Bản bị khóa (gói miễn phí) ================= */

function LockedMindmap({
  skeleton,
  lessonCount,
  canSwitch,
  onUnlocked,
}: {
  skeleton: MapData;
  lessonCount: number;
  canSwitch: boolean;
  onUnlocked: () => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const [order, setOrder] = useState<PaymentOrder | null>(null);

  async function upgrade() {
    setBusy(true);
    setMessage("");
    try {
      const response = canSwitch
        ? await fetch(`${API_URL}/api/account/plan`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ plan: "pro" }),
          })
        : await fetch(`${API_URL}/api/payments/checkout`, { method: "POST" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result?.detail || tx("Chưa nâng cấp được."));
      if (canSwitch) onUnlocked();
      else setOrder(result as PaymentOrder);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : tx("Chưa nâng cấp được."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`relative overflow-hidden rounded-2xl ${order ? "min-h-[600px]" : ""}`}>
      {/* Khung cây thật (dựng từ đề mục tài liệu, không gọi AI) được làm mờ */}
      <div aria-hidden="true" className="pointer-events-none select-none opacity-70 blur-[6px]">
        <MindmapCanvas data={skeleton} placeholder />
      </div>
      <div className="absolute inset-0 flex items-center justify-center bg-white/35 p-4">
        {order ? (
          <PaymentPanel order={order} onCancel={() => setOrder(null)} onPaid={onUnlocked} />
        ) : (
        <div className="w-full max-w-[360px] rounded-[22px] border-2 border-[var(--sp-purple-deep)] bg-white px-6 py-6 text-center shadow-[5px_5px_0_var(--sp-pink)]">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]">
            <IconLock size={22} />
          </span>
          <p className="mt-3 text-[18px] font-extrabold text-[var(--sp-ink)]">{tx("Mindmap có trong gói Pro")}</p>
          <p className="mt-1.5 text-[14px] leading-6 text-[var(--sp-text-2)]">
            {tx("Có {0} bài trong sơ đồ này. Nâng cấp để xem cây kiến thức theo đề mục, ý trọng tâm và các ý liên quan, ôn lại cả chương chỉ trong vài phút.", [lessonCount])}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void upgrade()}
            className="sp-btn sp-btn-primary mt-4 w-full justify-center py-2.5 text-sm disabled:opacity-60"
          >
            <Sparkle size={14} />
            {busy ? tx("Đang nâng cấp…") : canSwitch ? tx("Nâng cấp lên Pro (chế độ thử)") : tx("Nâng cấp lên Pro")}
          </button>
          {message && <p className="mt-2 text-[12px] font-semibold text-[var(--sp-pink-dark)]">{message}</p>}
        </div>
        )}
      </div>
    </div>
  );
}
