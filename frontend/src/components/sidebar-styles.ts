/* Mục đang chọn: nền tím xanh, chữ tối (05/12/2026: chữ trắng khó đọc). Tên dài thì xuống dòng trong khung */
export function sidebarRow(active: boolean) {
  return `group flex min-h-[46px] items-center gap-3 rounded-2xl border-2 px-2.5 py-1.5 text-[14.5px] font-semibold leading-snug transition ${
        active
          ? "border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-[#1d1838] shadow-[3px_3px_0_var(--sp-purple-deep)]"
          : "border-transparent text-[var(--sp-text-2)] hover:border-[var(--sp-line)] hover:bg-[var(--sp-surface)]"
      }`;
}

export function sidebarIcon(active: boolean) {
  return `flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition ${
          active
            ? "bg-white/45 text-[#1d1838]"
            : "border border-[var(--sp-line)] bg-[var(--sp-surface)] text-[var(--sp-muted)] group-hover:text-[var(--sp-peri-dark)]"
        }`;
}

export const sidebarBranch = "ml-3 mt-1 border-l-2 border-[var(--sp-line)] pl-1.5";
export const sidebarLabel = "mb-1 mt-2.5 px-2 text-[10px] font-extrabold uppercase tracking-[0.2em] text-[var(--sp-soft)]";
export const sectionRow = "flex h-[48px] w-full items-center gap-3 rounded-2xl border-2 px-2.5 text-left text-[15px] font-extrabold transition";
export const sectionIcon = "flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border";
export const sectionIdle = "border-transparent text-[var(--sp-ink)] hover:border-[var(--sp-line)] hover:bg-[var(--sp-surface)]";
export const sectionActive = "border-[var(--sp-purple-deep)] bg-[var(--sp-lav)] text-[var(--sp-purple-deep)]";
export const sectionAccent = "border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] text-[#3d3f8f]";
