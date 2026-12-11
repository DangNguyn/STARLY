"use client";

import { applyLanguage, currentLang, currentLocale, tx } from "@/lib/i18n";
import { applyTheme, currentTheme } from "@/lib/theme";
import Link from "next/link";
import { useCurrentUserName } from "@/lib/current-user";
import UserAvatar from "@/components/user-avatar";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import PilotHouse, { OPEN_PILOT_HOUSE_EVENT } from "@/components/pilot-house";
import { StarlyHouseArt, StarlyPeek } from "@/components/starly-house";
import { StarlyLoaderFinisher } from "@/components/starly-runner";
import { useAuth } from "@/components/auth-provider";
import LoginSplash from "@/components/login-splash";
import BrandMark, { BrandLogo } from "@/components/brand-mark";
import { getAuthClient, isAuthPath, isAuthRedirectHeld } from "@/lib/auth";
import NotificationBell from "@/components/notification-settings";
import PlanWallet from "@/components/plan-wallet";
import SalePopup from "@/components/sale-popup";
import StarsWallet from "@/components/stars-wallet";
import SubjectDonePopup from "@/components/subject-done-popup";
import NpsSurvey from "@/components/nps-survey";
import { openNps, refreshNps, useNps } from "@/lib/nps";
import { STUDY_PACKS_ENABLED, usePackStore } from "@/lib/study-packs";
import { sidebarRow, sidebarIcon, sidebarBranch, sidebarLabel, sectionRow, sectionIcon, sectionIdle, sectionActive, sectionAccent } from "@/components/sidebar-styles";
import { CommunityFilters, FeedMenu, type FeedTab } from "@/components/community-filters";
import { COMMUNITY_ENABLED, useCommunity } from "@/lib/community";
import { COMMUNITY_FIRST, beginSignOut, consumeSignOut, homeAfterLogin, isPersonalPath, openPlans, usePersonalLocked } from "@/lib/access";
import { resetStars } from "@/lib/stars";
import PurchaseGate from "@/components/purchase-gate";
import { WALLET_EVENT, fetchWallet, type Wallet } from "@/lib/billing";
import { startClickTracking, track } from "@/lib/track";
import { captureSource, claimSource } from "@/lib/source";
import { capturePromo, captureShop } from "@/lib/promo";
import { API_URL } from "@/lib/api";
import type { ComponentType, SVGProps } from "react";
import {
  IconCalendar,
  IconChart,
  IconFile,
  IconHome,
  IconLayers,
  IconChevronDown,
  IconLogout,
  IconLock,
  IconBook,
  IconMoon,
  IconUser,
  IconPackage,
  IconUsers,
  IconPen,
  Sparkle,
} from "@/components/icons";

type NavItem = {
  name: string;
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
  /* Các đường dẫn con cũng tính là đang ở mục này */
  match?: string[];
  /* Nhóm trên thanh bên */
  group: "learn" | "practice" | "connect";
  /* Nhãn "Mới" cho tới khi người dùng bấm vào lần đầu */
  isNew?: boolean;
};

const NAV_GROUPS = [
  { key: "learn", label: tx("Học tập") },
  { key: "practice", label: tx("Luyện tập") },
  ...(COMMUNITY_ENABLED ? [{ key: "connect", label: tx("Kết nối") } as const] : []),
] as const;

const navigation: NavItem[] = [
  { name: tx("Tổng quan"), href: "/", icon: IconHome, group: "learn" },
  {
    name: tx("Kế hoạch ôn thi"),
    href: "/study-plans",
    icon: IconCalendar,
    match: ["/study-sessions", "/review-plans"],
    group: "learn",
  },
  // Gói ôn sẵn: bật mặc định, ẩn khi NEXT_PUBLIC_STUDY_PACKS=0
  ...(STUDY_PACKS_ENABLED
    ? [{ name: tx("Gói ôn sẵn"), href: "/study-packs", icon: IconPackage, group: "learn" as const, isNew: true }]
    : []),
  {
    name: tx("Tài liệu học tập"),
    href: "/materials",
    icon: IconFile,
    match: ["/study-materials"],
    group: "learn",
  },
  { name: "Flashcards", href: "/flashcards", icon: IconLayers, group: "learn" },
  {
    name: tx("Kiểm tra kiến thức"),
    href: "/quizzes",
    icon: IconPen,
    match: ["/quiz-results"],
    group: "practice",
  },
  { name: tx("Đánh giá năng lực"), href: "/weak-areas", icon: IconChart, group: "practice" },
  // Cộng đồng: bật mặc định, ẩn khi NEXT_PUBLIC_COMMUNITY=0
  ...(COMMUNITY_ENABLED
    ? [{ name: tx("Cộng đồng"), href: "/community", icon: IconUsers, group: "connect" as const, isNew: true }]
    : []),
];

/* Bật Cộng đồng: các mục nằm ngoài nhóm "Ôn tập cá nhân" (Cộng đồng, rồi Gói ôn sẵn) */
const TOP_HREFS = ["/community", "/study-packs"];
const isTopItem = (item: NavItem) => TOP_HREFS.includes(item.href);
const topItems = () => TOP_HREFS.map((href) => navigation.find((item) => item.href === href)).filter((item): item is NavItem => Boolean(item));

function isActivePath(pathname: string, item: NavItem) {
  if (item.href === "/") {
    return pathname === "/";
  }

  const prefixes = [item.href, ...(item.match || [])];

  return prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function Logo({ compact = false }: { compact?: boolean }) {
  // Máy tính: logo đầy đủ (hình khỉ + chữ STARLY + khẩu hiệu); điện thoại: biểu tượng tròn
  return (
    <Link href={COMMUNITY_FIRST ? "/community" : "/"} aria-label="Starly" className="block">
      {compact ? <BrandMark size={42} logoAttr /> : <BrandLogo width={220} logoAttr className="mx-auto" />}
    </Link>
  );
}

/* true sau khi trang đã hydrate xong; trong lúc hydrate luôn là false (khớp với bản máy chủ) */
const noopSubscribe = () => () => {};
function useHydrated() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/* Màn hình chào nằm ngoài cùng để không bị dựng lại khi chuyển từ trang đăng nhập sang trang học */
export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppShellContent>{children}</AppShellContent>
      <LoginSplash />
    </>
  );
}

function AppShellContent({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, configured } = useAuth();
  const userId = user?.id;
  const userName = useCurrentUserName();
  const onAuthPage = isAuthPath(pathname);
  const hydrated = useHydrated();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [walletUserId, setWalletUserId] = useState<string | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState("");

  const loadWallet = useCallback(async () => {
    if (!userId) return;
    setWalletLoading(true);
    setWalletError("");
    try {
      const current = await fetchWallet();
      if (!current) {
        throw new Error(tx("Máy chủ chưa có chức năng gói. Hãy cập nhật backend mới nhất và khởi động lại."));
      }
      setWallet(current);
      setWalletUserId(userId);
    } catch (error) {
      setWallet(null);
      setWalletUserId(userId);
      setWalletError(error instanceof Error ? error.message : tx("Không tải được thông tin gói."));
    } finally {
      setWalletLoading(false);
    }
  }, [userId]);

  // Đo lượt dùng: mỗi lần mở trang và bấm nút / liên kết (lib/track.ts), chỉ khi đã đăng nhập
  useEffect(() => {
    if (userId) startClickTracking();
  }, [userId]);
  useEffect(() => {
    if (userId && !onAuthPage) track("page_view");
  }, [userId, pathname, onAuthPage]);

  // Nguồn người dùng (?src=... / ?ref=...): nhớ ngay khi mở web, trước khi bị chuyển sang trang đăng nhập
  useEffect(() => {
    captureSource();
    capturePromo(); // ?ma=STARLY trên mã QR poster: nhớ mã để điền sẵn sau khi đăng nhập
    captureShop(); // ?goi=1 trong thư sale: đăng nhập xong mở bảng gói
  }, []);
  // Đăng nhập xong: tài khoản chưa có cài đặt thông báo thì máy chủ tự bật thư nhắc học về Gmail đăng nhập
  useEffect(() => {
    if (!userId) return;
    void fetch(`${API_URL}/api/notifications/default-on`, { method: "POST" }).catch(() => undefined);
  }, [userId]);
  // Đăng nhập xong: gửi nguồn về máy chủ; nếu được mở dùng thử từ link thì tải lại ví (ẩn bảng chọn gói)
  useEffect(() => {
    if (!userId) return;
    void claimSource(userId).then((trialOpened) => {
      if (trialOpened) void fetchWallet().catch(() => undefined);
    });
  }, [userId]);

  // Nơi khác vừa tải lại ví (vd nhập mã dùng thử ở bảng gói): cập nhật luôn, khỏi hiện lại màn chọn gói
  useEffect(() => {
    if (!userId) return;
    const onWallet = (event: Event) => {
      const next = (event as CustomEvent<Wallet>).detail;
      if (!next) return;
      setWallet(next);
      setWalletUserId(userId);
      setWalletError("");
      // Vừa nhập mã / mua gói: hỏi lại trạng thái khảo sát để mục "Góp ý cho Starly" hiện ngay
      void refreshNps();
    };
    window.addEventListener(WALLET_EVENT, onWallet);
    return () => window.removeEventListener(WALLET_EVENT, onWallet);
  }, [userId]);

  // Chưa đăng nhập thì đưa về trang đăng nhập; đã đăng nhập thì không ở lại trang đăng nhập
  useEffect(() => {
    if (!configured) return;
    if (loading) return;
    if (!user && !onAuthPage) {
      // Bấm Đăng xuất: về trang đăng nhập không kèm trang cũ (tài khoản mới vào Cộng đồng trước).
      // Hết phiên đăng nhập: nhớ trang đang mở để đăng nhập lại quay về đúng chỗ.
      router.replace(consumeSignOut() ? "/login" : `/login?next=${encodeURIComponent(pathname)}`);
    } else if (user && (pathname === "/login" || pathname === "/register") && !isAuthRedirectHeld()) {
      router.replace(homeAfterLogin(null));
    }
  }, [configured, loading, user, onAuthPage, pathname, router]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchWallet()
      .then((current) => {
        if (!active) return;
        if (!current) {
          throw new Error(tx("Máy chủ chưa có chức năng gói. Hãy cập nhật backend mới nhất và khởi động lại."));
        }
        setWallet(current);
        setWalletUserId(userId);
        setWalletError("");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setWallet(null);
        setWalletUserId(userId);
        setWalletError(error instanceof Error ? error.message : tx("Không tải được thông tin gói."));
      })
      .finally(() => {
        if (active) setWalletLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const onAccessRequired = () => void loadWallet();
    window.addEventListener("sp:access-required", onAccessRequired);
    return () => window.removeEventListener("sp:access-required", onAccessRequired);
  }, [loadWallet]);

  // Ngôn ngữ đã chọn trong Cài đặt đi theo tài khoản: đăng nhập ở máy khác cũng tự đổi
  const savedLanguage = user?.user_metadata?.sp_language;
  useEffect(() => {
    if ((savedLanguage === "en" || savedLanguage === "vi") && savedLanguage !== currentLang()) {
      applyLanguage(savedLanguage);
    }
  }, [savedLanguage]);

  // Chế độ tối cũng đi theo tài khoản
  const savedTheme = user?.user_metadata?.sp_theme;
  useEffect(() => {
    if ((savedTheme === "dark" || savedTheme === "light") && savedTheme !== currentTheme()) {
      applyTheme(savedTheme, false);
    }
  }, [savedTheme]);

  // Trong lúc React "hydrate" chỉ vẽ logo (không có chữ) để bản máy chủ và trình duyệt luôn giống nhau,
  // kể cả khi người dùng chọn tiếng Anh (máy chủ luôn vẽ tiếng Việt).
  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[var(--sp-muted)]">
        <Sparkle size={22} className="sp-twinkle mr-2 text-[var(--sp-pink)]" />
        Starly
      </div>
    );
  }

  if (!configured) {
    return <AuthConfigMissing />;
  }

  if (onAuthPage) {
    return (
      <div className="min-h-screen text-[var(--sp-ink)]">
        {children}
      </div>
    );
  }

  // Lúc React đang "hydrate" luôn vẽ màn hình chờ giống hệt bản máy chủ đã gửi,
  // tránh lỗi Hydration failed khi phiên đăng nhập được đọc xong trước lúc hydrate.
  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[var(--sp-muted)]">
        <Sparkle size={22} className="sp-twinkle mr-2 text-[var(--sp-pink)]" />
        {tx("Đang mở Starly...")}
      </div>
    );
  }

  if ((!COMMUNITY_FIRST || isPersonalPath(pathname)) && (walletLoading || walletUserId !== user.id)) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[var(--sp-muted)]">
        <Sparkle size={22} className="sp-twinkle mr-2 text-[var(--sp-pink)]" />
        {tx("Đang kiểm tra gói của bạn...")}
      </div>
    );
  }

  if ((!COMMUNITY_FIRST || isPersonalPath(pathname)) && (walletError)) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-lg rounded-[28px] border-2 border-[var(--sp-purple-deep)] bg-white p-8 shadow-[6px_6px_0_var(--sp-pink-line)]">
          <h1 className="text-[30px] leading-tight text-[var(--sp-purple)]">{tx("Chưa kiểm tra được quyền truy cập")}</h1>
          <p role="alert" className="mt-3 text-[15px] leading-7 text-[var(--sp-text-2)]">{walletError}</p>
          <button
            type="button"
            onClick={() => void loadWallet()}
            className="mt-5 h-11 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] px-5 font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
          >
            {tx("Thử lại")}
          </button>
        </div>
      </div>
    );
  }

  if ((!COMMUNITY_FIRST || isPersonalPath(pathname)) && (!wallet?.has_access)) {
    // Bật Cộng đồng: bảng gói có nút ✕ quay về Cộng đồng (chưa mua vẫn dùng Cộng đồng, Gói ôn sẵn được)
    return (
      <PurchaseGate
        onAccessGranted={loadWallet}
        onSignOut={() => void signOut()}
        onClose={COMMUNITY_FIRST ? () => router.push("/community") : undefined}
      />
    );
  }

  async function signOut() {
    beginSignOut();
    resetStars();
    await getAuthClient()?.auth.signOut();
    router.replace("/login");
  }

  return (
    <SignedInShell pathname={pathname} userName={userName} onSignOut={() => void signOut()}>
      {children}
    </SignedInShell>
  );
}

function pageTitle(pathname: string) {
  if (pathname.startsWith("/settings")) return tx("Cài đặt");
  if (pathname.startsWith("/profile")) return tx("Trang cá nhân");
  return navigation.find((item) => isActivePath(pathname, item))?.name || tx("Không gian học tập của bạn");
}

function SideLink({ href, active, icon: Icon, badge, children }: { href: string; active: boolean; icon: NavItem["icon"]; badge?: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={sidebarRow(active)}
    >
      <span
        className={href === "/study-packs" ? `${sectionIcon} ${sectionAccent}` : sidebarIcon(active)}
      >
        <Icon size={17} />
      </span>
      {href === "/study-packs" ? <span className="font-extrabold">{children}</span> : children}
      {badge && (
        <span className="ml-auto rounded-full bg-[var(--sp-pink)] px-2 py-0.5 text-[10.5px] font-extrabold text-white">{badge}</span>
      )}
    </Link>
  );
}

/* Hình ngôi nhà Starly trên thẻ Nhà; thẻ đang mở thì Starly ló đầu ở góc dưới phải */
function HouseArt({ peek }: { peek?: { hovering: boolean; poke: number } }) {
  return (
    <span className="relative block h-[110px] overflow-hidden">
      <span className="sp-house-cloud" style={{ left: 118, top: 10, width: 42 }} />
      <span className="sp-house-cloud" style={{ left: 168, top: 24, width: 26 }} />
      <StarlyHouseArt className="sp-house-art" />
      {peek && <StarlyPeek hovering={peek.hovering} poke={peek.poke} />}
    </span>
  );
}

/* Thẻ "Nhà của Starly" cuối thanh bên: ngôi nhà Starly; rê chuột thì Starly ló đầu lên chào */
function HouseCard({ onOpen, locked = false }: { onOpen: () => void; locked?: boolean }) {
  // Chưa kích hoạt gói: thẻ xám, có ổ khoá; bấm vào thì ổ khoá lắc lư
  const [shake, setShake] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [poke, setPoke] = useState(0);
  if (locked) {
    return (
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setShake((n) => n + 1)}
          aria-label={tx("Nhà của Starly đang khoá. Kích hoạt gói để mở.")}
          className="relative block w-full cursor-not-allowed overflow-hidden rounded-[20px] border-2 border-[var(--sp-line)] text-left opacity-80 grayscale"
        >
          <HouseArt />
          <span className="flex items-center gap-2.5 border-t-2 border-[var(--sp-line)] bg-[var(--sp-surface-2)] py-2.5 pl-3.5 pr-3">
            <span className="min-w-0">
              <b className="block text-[14.5px] text-[var(--sp-muted)]">{tx("Nhà của Starly")}</b>
              <span className="block text-[12px] text-[var(--sp-soft)]">{tx("Kích hoạt gói để mở")}</span>
            </span>
          </span>
        </button>
        <span
          key={shake}
          aria-hidden="true"
          className={`pointer-events-none absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] text-[var(--sp-purple-deep)] shadow-[2px_2px_0_var(--sp-purple-deep)] ${shake ? "sp-lock-shake" : ""}`}
        >
          <IconLock size={19} />
        </span>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onTouchStart={() => setPoke((n) => n + 1)}
      aria-label={tx("Mở nhà của Starly")}
      className="sp-house-card relative block w-full shrink-0 overflow-hidden rounded-[20px] border-2 border-[var(--sp-purple-deep)] text-left shadow-[4px_4px_0_var(--sp-pink-line)] transition"
    >
      <HouseArt peek={{ hovering, poke }} />
      <span className="flex items-center gap-2.5 border-t-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] py-2.5 pl-3.5 pr-3">
        <span className="min-w-0">
          <b className="block text-[14.5px] text-[var(--sp-purple)]">{tx("Nhà của Starly")}</b>
          <span className="block text-[12px] text-[var(--sp-muted)]">{tx("Thay đồ, phụ kiện cho Starly")}</span>
        </span>
        <span className="ml-auto flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] font-extrabold text-[#3d3f8f]">
          →
        </span>
      </span>
    </button>
  );
}

/* "Ôn tập cá nhân": gom các mục học tập thành một nhóm thu gọn được.
   Chưa kích hoạt gói thì bấm vào mở bảng gói (có ✕ để đóng). */
const PERSONAL_OPEN_KEY = "sp-personal-open";

function PersonalSection({ pathname, seenByHref }: { pathname: string; seenByHref: Record<string, boolean> }) {
  const locked = usePersonalLocked();
  const onPersonal = isPersonalPath(pathname);
  const [pref, setPref] = useState<boolean | null>(() => {
    try {
      const saved = window.localStorage.getItem(PERSONAL_OPEN_KEY);
      return saved === null ? null : saved === "1";
    } catch {
      return null;
    }
  });
  const open = !locked && (pref ?? true);
  const items = navigation.filter((item) => !isTopItem(item) && item.group !== "connect");

  function toggle() {
    if (locked) return openPlans();
    const next = !open;
    setPref(next);
    try {
      window.localStorage.setItem(PERSONAL_OPEN_KEY, next ? "1" : "0");
    } catch {
      // không lưu được thì thôi
    }
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={`${sectionRow} ${
          locked
            ? "border-dashed border-[var(--sp-line)] text-[var(--sp-muted)] hover:border-[var(--sp-pink-line)] hover:bg-[var(--sp-pink-bg)]"
            : onPersonal && !open
              ? sectionActive
              : sectionIdle
        }`}
      >
        <span className={`${sectionIcon} ${locked ? "border-[var(--sp-line)] bg-[var(--sp-surface-2)]" : sectionAccent}`}>
          <IconBook size={17} />
        </span>
        <span className="flex-1">{tx("Ôn tập cá nhân")}</span>
        {locked ? (
          <IconLock size={16} />
        ) : (
          <IconChevronDown size={16} className={`text-[var(--sp-muted)] transition ${open ? "rotate-180" : ""}`} />
        )}
      </button>
      {locked && (
        <p className="mt-1.5 px-3 text-[12px] leading-snug text-[var(--sp-muted)]">{tx("Mua gói hoặc dùng thử để mở kế hoạch, tài liệu, flashcard và bài kiểm tra.")}</p>
      )}
      {open && (
        <div className={sidebarBranch}>
          {NAV_GROUPS.filter((g) => g.key !== "connect").map((group) => (
            <div key={group.key}>
              <p className={sidebarLabel}>{group.label}</p>
              <nav className="flex flex-col gap-1" aria-label={group.label}>
                {items
                  .filter((item) => item.group === group.key)
                  .map((item) => (
                    <SideLink
                      key={item.href}
                      href={item.href}
                      active={isActivePath(pathname, item)}
                      icon={item.icon}
                      badge={item.isNew && !seenByHref[item.href] ? tx("Mới") : undefined}
                    >
                      {item.name}
                    </SideLink>
                  ))}
              </nav>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMenu({ userName, onOpenHouse, onSignOut }: { userName: string; onOpenHouse: () => void; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(() => currentTheme() === "dark");
  const rootRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggleDark() {
    const next = dark ? "light" : "dark";
    setDark(!dark);
    applyTheme(next);
    // Lưu theo tài khoản như ở trang Cài đặt
    void getAuthClient()?.auth.updateUser({ data: { sp_theme: next } });
  }

  const itemClass =
    "flex h-[42px] w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[14px] font-semibold text-[var(--sp-text-2)] hover:bg-[var(--sp-lav)]";
  // Khảo sát NPS: hiện mục góp ý khi đã học xong buổi đầu (hoặc đã gửi), chấm hồng khi chưa gửi
  const nps = useNps().status;
  const npsPending = Boolean(nps?.eligible && !nps.submitted);
  // Chưa kích hoạt gói: Nhà của Starly và góp ý bị khoá (xám, không bấm được)
  const locked = usePersonalLocked();
  const lockedClass = `${itemClass} cursor-not-allowed !text-[var(--sp-soft)] opacity-70 hover:!bg-transparent`;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-[46px] items-center gap-2.5 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] py-0 pl-[5px] pr-3 shadow-[3px_3px_0_var(--sp-purple-deep)]"
      >
        <span className="relative">
          <UserAvatar size={34} />
          {npsPending && (
            <span aria-hidden="true" className="absolute -right-1 -top-1 h-[11px] w-[11px] rounded-full border-2 border-[var(--sp-surface)] bg-[var(--sp-pink)]" />
          )}
        </span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-[11px] font-semibold text-[var(--sp-soft)]">{tx("Xin chào")}</span>
          <b className="block max-w-[180px] truncate text-[13.5px] text-[var(--sp-ink)]">{userName}</b>
        </span>
        <IconChevronDown size={15} className={`text-[var(--sp-muted)] transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+10px)] z-30 w-[270px] rounded-[18px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-2 shadow-[4px_4px_0_var(--sp-purple-deep)]"
        >
          {COMMUNITY_ENABLED && (
            <button
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); router.push("/profile/me"); }}
              className="mb-1.5 flex w-full items-center gap-2.5 rounded-xl bg-[var(--sp-lav)] p-2.5 text-left hover:brightness-[0.98]"
            >
              <UserAvatar size={40} className="border-2 border-[var(--sp-purple-deep)]" />
              <span className="min-w-0 leading-tight">
                <b className="block truncate text-[14px] text-[var(--sp-ink)]">{userName}</b>
                <span className="text-[12px] font-bold text-[var(--sp-peri-dark)]">{tx("Xem trang cá nhân của bạn →")}</span>
              </span>
            </button>
          )}
          <button type="button" role="menuitem" className={itemClass} onClick={() => { setOpen(false); router.push("/settings"); }}>
            <IconUser size={17} /> {tx("Tài khoản & cài đặt")}
          </button>
          {locked ? (
            <>
              <div role="menuitem" aria-disabled="true" title={tx("Kích hoạt gói để mở")} className={lockedClass}>
                <span className="w-[17px] text-center grayscale">🏠</span> {tx("Nhà của Starly")}
                <IconLock size={14} className="ml-auto" />
              </div>
              <div role="menuitem" aria-disabled="true" title={tx("Kích hoạt gói để mở")} className={lockedClass}>
                <span className="w-[17px] text-center grayscale">💬</span> {tx("Đánh giá Starly")}
                <IconLock size={14} className="ml-auto" />
              </div>
            </>
          ) : (
          <button type="button" role="menuitem" className={itemClass} onClick={() => { setOpen(false); onOpenHouse(); }}>
            <span className="w-[17px] text-center">🏠</span> {tx("Nhà của Starly")}
          </button>
          )}
          {!locked && npsPending && (
            <button type="button" role="menuitem" className={`${itemClass} !text-[var(--sp-purple-deep)]`} onClick={() => { setOpen(false); openNps(); }}>
              <span className="w-[17px] text-center">💬</span> {tx("Góp ý cho Starly")}
              <span className="ml-auto whitespace-nowrap rounded-full bg-[var(--sp-pink-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--sp-pink-dark)]">{tx("30 giây")}</span>
            </button>
          )}
          {!locked && nps?.submitted && (
            <div role="menuitem" aria-disabled="true" className={`${itemClass} cursor-default !text-[var(--sp-muted)] hover:!bg-transparent`}>
              <span className="w-[17px] text-center">💬</span> {tx("Đã gửi đánh giá")}
              <span className="ml-auto rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">✓</span>
            </div>
          )}
          <button type="button" role="menuitemcheckbox" aria-checked={dark} className={itemClass} onClick={toggleDark}>
            <IconMoon size={17} /> {tx("Chế độ tối")}
            <span className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold ${dark ? "bg-[var(--sp-peri)] text-white" : "bg-[var(--sp-surface-2)] text-[var(--sp-muted)]"}`}>
              {dark ? tx("Bật") : tx("Tắt")}
            </span>
          </button>
          <hr className="mx-1 my-1.5 border-[var(--sp-line)]" />
          <button type="button" role="menuitem" className={`${itemClass} !text-[var(--sp-pink-dark)]`} onClick={onSignOut}>
            <IconLogout size={17} /> {tx("Đăng xuất")}
          </button>
        </div>
      )}
    </div>
  );
}

function SignedInShell({
  pathname,
  userName,
  onSignOut,
  children,
}: {
  pathname: string;
  userName: string;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const [houseOpen, setHouseOpen] = useState(false);
  const closeHouse = useCallback(() => setHouseOpen(false), []);
  const packsSeen = usePackStore().seen;
  const personalLocked = usePersonalLocked();
  const { seen: communitySeen, subjects: communitySubjects } = useCommunity();
  const [tab, setTab] = useState<FeedTab>("all");
  const [subject, setSubject] = useState("");
  const [expanded, setExpanded] = useState(false);
  const communityPage = pathname === "/community";
  const showFilters = COMMUNITY_ENABLED && communityPage && expanded;
  const subjects = communitySubjects;
  function communityTrigger(mobile: boolean) {
    const style = mobile
      ? `flex shrink-0 items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-semibold ${communityPage ? "border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-white" : "border-[var(--sp-line)] bg-[var(--sp-surface)]"}`
      : `${sectionRow} ${communityPage && !expanded ? sectionActive : sectionIdle}`;
    const content = <>
      <span className={mobile ? "" : `${sectionIcon} ${sectionAccent}`}><IconUsers size={mobile ? 15 : 17} /></span>
      <span className="flex-1">{tx("Cộng đồng")}</span>
      <IconChevronDown size={mobile ? 14 : 16} className={`transition ${mobile ? "" : "text-[var(--sp-muted)]"} ${showFilters ? "rotate-180" : ""}`} />
    </>;
    if (!communityPage) return <Link key="community" href="/community" className={style} onClick={() => setExpanded(true)}>{content}{!communitySeen && <small>{tx("Mới")}</small>}</Link>;
    return <button key="community" type="button" className={style} aria-expanded={expanded} aria-controls={mobile ? "mobile-feed-menu" : "side-feed-menu"} onClick={() => setExpanded(!expanded)}>{content}</button>;
  }
  const seenByHref: Record<string, boolean> = { "/study-packs": packsSeen, "/community": communitySeen };
  const openHouse = useCallback(() => setHouseOpen(true), []);

  useEffect(() => {
    window.addEventListener(OPEN_PILOT_HOUSE_EVENT, openHouse);
    return () => window.removeEventListener(OPEN_PILOT_HOUSE_EVENT, openHouse);
  }, [openHouse]);

  const today = new Date().toLocaleDateString(currentLocale(), { weekday: "long", day: "numeric", month: "numeric" });

  return (
    <CommunityFilters.Provider value={{ tab, subject, setTab, setSubject }}>
    <div className="min-h-screen text-[var(--sp-ink)]">
      <NpsSurvey pathname={pathname} />
      <SubjectDonePopup />
      <StarlyLoaderFinisher />

      {/* Sidebar (máy tính) */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[272px] flex-col overflow-y-auto border-r border-[var(--sp-line)] bg-[var(--sp-sidebar)] px-[18px] pb-[18px] pt-[26px] lg:flex">
        <div className="-mt-2 mb-4 px-1">
          <Logo />
        </div>

        {COMMUNITY_FIRST ? (
          <>
            <nav className="flex flex-col gap-1" aria-label={tx("Cộng đồng")}>
              {topItems().map((item) => item.href === "/community" ? (
                <div key={item.href} className="grid">{communityTrigger(false)}<div id="side-feed-menu">{showFilters && <FeedMenu subjects={subjects} />}</div></div>
              ) : (
                  <SideLink
                    key={item.href}
                    href={item.href}
                    active={isActivePath(pathname, item)}
                    icon={item.icon}
                    badge={item.isNew && !seenByHref[item.href] ? tx("Mới") : undefined}
                  >
                    {item.name}
                  </SideLink>
                ))}
            </nav>
            <PersonalSection pathname={pathname} seenByHref={seenByHref} />
          </>
        ) : (
          NAV_GROUPS.map((group) => (
          <div key={group.key}>
            <p className="mb-1.5 mt-3.5 px-3 text-[10.5px] font-extrabold uppercase tracking-[0.2em] text-[var(--sp-soft)]">{group.label}</p>
            <nav className="flex flex-col gap-1" aria-label={group.label}>
              {navigation
                .filter((item) => item.group === group.key)
                .map((item) => item.href === "/community" ? (
                <div key={item.href} className="grid">{communityTrigger(false)}<div id="side-feed-menu">{showFilters && <FeedMenu subjects={subjects} />}</div></div>
              ) : (
                  <SideLink
                    key={item.href}
                    href={item.href}
                    active={isActivePath(pathname, item)}
                    icon={item.icon}
                    badge={item.isNew && !seenByHref[item.href] ? tx("Mới") : undefined}
                  >
                    {item.name}
                  </SideLink>
                ))}
            </nav>
          </div>
          ))
        )}

        <div className="min-h-6 flex-1" />

        {/* Cài đặt mở từ menu tài khoản ở góc trên */}
        <HouseCard onOpen={openHouse} locked={personalLocked} />
      </aside>

      <div className="min-h-screen lg:ml-[272px]">
        {/* Header */}
        <header className="sticky top-0 z-10 flex min-h-[76px] items-center justify-between gap-4 border-b border-[var(--sp-line)] bg-[var(--sp-paper)]/90 px-5 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <div className="lg:hidden">
              <Logo compact />
            </div>
            <div className="hidden min-w-0 sm:block">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--sp-soft)]">Starly</p>
              <p className="truncate text-[15px] font-bold text-[var(--sp-ink)]">
                {pageTitle(pathname)}
                <span className="ml-1.5 text-[13px] font-semibold text-[var(--sp-muted)]">· {today}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <StarsWallet />
            <PlanWallet />
            <SalePopup />
            <NotificationBell />
            <UserMenu userName={userName} onOpenHouse={openHouse} onSignOut={onSignOut} />
          </div>
        </header>

        {/* Thanh điều hướng (điện thoại, máy tính bảng) */}
        <nav
          className="flex gap-2 overflow-x-auto border-b border-[var(--sp-line)] bg-[var(--sp-sidebar)] px-4 py-3 lg:hidden"
          aria-label={tx("Điều hướng chính")}
        >
          {COMMUNITY_FIRST && personalLocked && (
            <>
              {topItems().map((item) => item.href === "/community" ? communityTrigger(true) : (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex shrink-0 items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-semibold ${
                      isActivePath(pathname, item)
                        ? "border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-white shadow-[2px_2px_0_var(--sp-purple-deep)]"
                        : "border-[var(--sp-line)] bg-white text-[var(--sp-text-2)]"
                    }`}
                  >
                    <span className={item.href === "/study-packs" ? "rounded-md bg-[var(--sp-yellow)] p-1 text-[#3d3f8f]" : undefined}><item.icon size={15} /></span>
                    <span className={item.href === "/study-packs" ? "font-extrabold" : undefined}>{item.name}</span>
                  </Link>
                ))}
              <button
                type="button"
                onClick={openPlans}
                className="flex shrink-0 items-center gap-1.5 rounded-xl border-2 border-[var(--sp-line)] bg-white px-3 py-2 text-xs font-semibold text-[var(--sp-muted)]"
              >
                <IconLock size={14} /> {tx("Ôn tập cá nhân")}
              </button>
            </>
          )}
          {!(COMMUNITY_FIRST && personalLocked) && [
            ...(COMMUNITY_FIRST ? topItems() : []),
            ...navigation.filter((item) => !(COMMUNITY_FIRST && isTopItem(item))),
          ].map((item) => {
            if (item.href === "/community") return communityTrigger(true);
            const isActive = isActivePath(pathname, item);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`flex shrink-0 items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-semibold ${
                  isActive
                    ? "border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-white shadow-[2px_2px_0_var(--sp-purple-deep)]"
                    : "border-[var(--sp-line)] bg-white text-[var(--sp-text-2)]"
                }`}
              >
                <span className={item.href === "/study-packs" ? "rounded-md bg-[var(--sp-yellow)] p-1 text-[#3d3f8f]" : undefined}><Icon size={15} /></span>
                <span className={item.href === "/study-packs" ? "font-extrabold" : undefined}>{item.name}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={personalLocked ? undefined : openHouse}
            disabled={personalLocked}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border-2 border-[var(--sp-line)] bg-white px-3 py-2 text-xs font-semibold text-[var(--sp-text-2)] disabled:cursor-not-allowed disabled:opacity-50 disabled:grayscale"
          >
            🏠 {tx("Nhà của Starly")} {personalLocked && <IconLock size={13} />}
          </button>
        </nav>

        <div id="mobile-feed-menu" className="px-4 lg:hidden">{showFilters && <FeedMenu subjects={subjects} />}</div>

        {/* Chừa chỗ cho dải đường bay ở chân màn hình */}
        <main className={`mx-auto ${communityPage ? "w-full" : "max-w-[1480px]"} p-4 sm:p-6 lg:p-8`}>
          {children}
        </main>
      </div>

      <PilotHouse open={houseOpen} onClose={closeHouse} />
    </div>
    </CommunityFilters.Provider>
  );
}

/* Chưa có cấu hình Supabase: báo rõ cách sửa thay vì chạy chế độ demo */
function AuthConfigMissing() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-lg rounded-[28px] border-2 border-[var(--sp-purple-deep)] bg-white p-8 shadow-[6px_6px_0_var(--sp-pink-line)]">
        <h1 className="text-[34px] leading-tight text-[var(--sp-purple)]">{tx("Chưa kết nối Supabase")}</h1>
        <p className="mt-3 text-[15px] leading-7 text-[var(--sp-text-2)]">

          {tx("Thêm 2 dòng sau vào file")} <code className="rounded bg-[var(--sp-surface-2)] px-1.5">frontend/.env.local</code>  {tx("rồi chạy lại")} <code className="rounded bg-[var(--sp-surface-2)] px-1.5">npm run dev</code>:
        </p>
        <pre className="mt-4 overflow-x-auto rounded-2xl bg-[var(--sp-surface-2)] p-4 text-[13px] text-[var(--sp-ink)]">
{`NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`}
        </pre>
        <p className="mt-3 text-[13px] text-[var(--sp-muted)]">

          {tx("Lấy ở Supabase → Project Settings → API. Chỉ dùng khóa publishable (hoặc anon), không dùng khóa service role.")}
        </p>
      </div>
    </div>
  );
}

