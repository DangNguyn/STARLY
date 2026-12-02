"use client";

import { createContext, useContext, useId, useState } from "react";
import { tx } from "@/lib/i18n";

import { IconBook, IconChevronDown, IconFile, IconFlag, IconLayers, IconList, IconPen, IconUsers } from "@/components/icons";
import { sectionRow, sidebarBranch, sidebarIcon, sidebarRow } from "@/components/sidebar-styles";

const tabIcons = { follow: IconUsers, lesson: IconFile, review: IconPen, saved: IconFlag };
const tabs = {
  all: "Dành cho bạn", follow: "Đang theo dõi", lesson: "Bài ôn",
  review: "Đánh giá", saved: "Đã lưu",
};
export type FeedTab = keyof typeof tabs;
type Filters = {
  tab: FeedTab;
  subject: string;
  setTab: (tab: FeedTab) => void;
  setSubject: (subject: string) => void;
};
export const CommunityFilters = createContext<Filters | null>(null);
export function useCommunityFilters() {
  const value = useContext(CommunityFilters);
  if (!value) throw new Error("Missing community filter provider");
  return value;
}

export function FeedMenu({ subjects }: { subjects: string[] }) {
  const { tab, subject, setTab, setSubject } = useCommunityFilters();
  return (
    <div className={`${sidebarBranch} space-y-1`}>
      <FeedGroup
        title={tabs.all}
        icon={IconList}
        selected={tab === "all"}
        reset={() => setTab("all")}
      >
        {(["follow", "lesson", "review", "saved"] as const).map(id => (
          <FilterOption key={id} label={tabs[id]} icon={tabIcons[id]} selected={id === tab} onClick={() => setTab(id)} />
        ))}
      </FeedGroup>
      <FeedGroup
        title="Tất cả môn"
        icon={IconLayers}
        selected={subject === ""}
        reset={() => setSubject("")}
      >
        {subjects.map(name => (
          <FilterOption key={name} label={name} icon={IconBook} selected={name === subject} onClick={() => setSubject(name)} />
        ))}
      </FeedGroup>
    </div>
  );
}

type FilterIcon = typeof IconList;

function FeedGroup({ title, icon: Icon, selected, reset, children }: {
  title: string;
  icon: FilterIcon;
  selected: boolean;
  reset: () => void;
  children: React.ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0">
      <button type="button" aria-expanded={open} aria-controls={id}
        className={`${sectionRow} border-transparent text-[var(--sp-ink)] hover:bg-[var(--sp-surface)]`}
        onClick={() => setOpen(!open)}>
        <span className={sidebarIcon(false)}><Icon size={17} /></span>
        <span className="flex-1">{tx(title)}</span>
        <IconChevronDown aria-hidden="true" size={16} className={`shrink-0 transition ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={id} hidden={!open}>
        <div className={`${sidebarBranch} grid gap-1`}>
          {!selected && <FilterOption label={title} icon={Icon} selected={false} onClick={reset} />}
          {children}
        </div>
      </div>
    </div>
  );
}

function FilterOption({ label, icon: Icon, selected, onClick }: {
  label: string;
  icon: FilterIcon;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={`${sidebarRow(selected)} text-left`}>
      <span className={sidebarIcon(selected)}><Icon size={17} /></span>
      {tx(label)}
    </button>
  );
}
