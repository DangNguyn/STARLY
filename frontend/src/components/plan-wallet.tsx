"use client";

import StarlyModel from "@/components/starly-model";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clearPromo, fetchPromo, pendingPromo, promoUntilText, takeShop, type PromoStatus } from "@/lib/promo";
import { usePathname, useRouter } from "next/navigation";
import { COMMUNITY_FIRST, OPEN_PLANS_EVENT, beginSignOut, isPersonalPath, setPersonalLocked } from "@/lib/access";
import { IconCheck, IconChevronLeft, IconX } from "@/components/icons";
import PaymentThanks from "@/components/payment-thanks";
import { VoucherToggle, useVouchers } from "@/components/voucher-toggle";
import { getAuthClient } from "@/lib/auth";
import { SaleBanner, SaleCard } from "@/components/sale-ui";
import { tx } from "@/lib/i18n";
import {
  ADDON_MAX_PER_SUBJECT,
  ADDON_PRICE,
  CODE_LENGTH,
  PRODUCTS,
  onSaleEnd,
  priceOf,
  saleOn,
  TRIAL_DAYS,
  TRIAL_LIMITS,
  createOrder,
  fetchOrder,
  fetchWallet,
  formatDate,
  formatVnd,
  limitsWith,
  normalizeCode,
  redeemCode,
  simulatePaid,
  type CourseCode,
  type Order,
  type OrderRequest,
  type RedeemResult,
  type Wallet,
  WALLET_EVENT,
} from "@/lib/billing";

/*
 * Gói và mã kích hoạt (đặt trong thanh trên cùng, cạnh chuông thông báo).
 * - Tài khoản chưa kích hoạt gói / dùng thử (wallet.locked): cửa sổ gói phủ trang chủ, không đóng được, phải nhập mã.
 * - Mua gói môn: thanh toán xong máy chủ gửi mã 6 ký tự vào Gmail; nhập mã mới cộng lượt.
 * - Gói nạp: thanh toán xong áp dụng ngay cho môn đã chọn.
 * - Bản dùng thử chỉ hiện khi máy chủ báo trial_offer.active (trước TRIAL_OFFER_END, chưa dùng thử, chưa mua).
 */

function IconTicket({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9a2 2 0 0 0 2-2V6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v1a2 2 0 0 0 0 4v1a2 2 0 0 0 0 4v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1a2 2 0 0 0-2-2" />
      <path d="M10 9h4M10 13h4" />
    </svg>
  );
}

function percent(used: number, max: number) {
  if (max <= 0) return "0%";
  return `${Math.min(100, Math.round((used / max) * 100))}%`;
}

type Gain = { credits?: number; subjectId?: string } | null;
type ModalState = { view: "plans" | "redeem"; addonFor?: string } | null;

export default function PlanWallet() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [problem, setProblem] = useState("");
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);
  const [gain, setGain] = useState<Gain>(null);
  const [promo, setPromo] = useState<PromoStatus | null>(null);
  const [promoNote, setPromoNote] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const reload = useCallback(
    () =>
      fetchWallet()
        .then((data) => {
          setWallet(data);
          setProblem(data ? "" : tx("Máy chủ chưa có chức năng gói. Hãy cập nhật backend mới nhất và khởi động lại."));
          return data;
        })
        .catch((error: Error) => {
          setProblem(error.message || tx("Không tải được thông tin gói."));
          return null;
        }),
    [],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  // Khung chính (màn nhập mã) vừa tải lại ví: nút Gói cập nhật theo
  useEffect(() => {
    const onWallet = (event: Event) => {
      const next = (event as CustomEvent<Wallet>).detail;
      if (next) setWallet(next);
    };
    window.addEventListener(WALLET_EVENT, onWallet);
    return () => window.removeEventListener(WALLET_EVENT, onWallet);
  }, []);

  const pathname = usePathname();
  const router = useRouter();

  // Báo cho thanh bên / menu biết tài khoản chưa kích hoạt (để khoá Ôn tập cá nhân, Nhà của Starly)
  useEffect(() => {
    setPersonalLocked(wallet ? Boolean(wallet.locked) : null);
  }, [wallet]);

  // Mở web bằng mã QR có mã dùng thử chung (?ma=STARLY): tài khoản chưa kích hoạt thì về trang chủ,
  // mở thẳng màn nhập mã với mã điền sẵn và số lượt còn lại. Đã kích hoạt rồi thì bỏ mã đã nhớ.
  const promoChecked = useRef(false);
  useEffect(() => {
    if (!wallet || promoChecked.current) return;
    const code = pendingPromo();
    if (!code) return;
    promoChecked.current = true;
    if (!wallet.locked) {
      // Đã có gói (dùng thử hoặc đã mua): học bình thường, không nhập mã chung nữa; báo một dòng rồi tự tắt
      clearPromo();
      setPromoNote(
        wallet.trial
          ? tx("Bạn đã kích hoạt gói dùng thử rồi. Cứ vào học bình thường nhé.")
          : tx("Bạn đã có gói học rồi nên không cần nhập mã dùng thử. Cứ vào học bình thường nhé.")
      );
      window.setTimeout(() => setPromoNote(null), 7000);
      return;
    }
    void fetchPromo(code).then((status) => {
      if (!status) {
        clearPromo();
        return;
      }
      setPromo(status);
      setModal({ view: "redeem" });
      if (pathname !== "/") router.replace("/");
    });
  }, [wallet, pathname, router]);

  // Bấm "Mua gói" trong thư (?goi=1): ví tải xong (đã đăng nhập) thì mở bảng gói, trừ khi đang mở màn nhập mã chung
  useEffect(() => {
    if (!wallet || pendingPromo()) return;
    if (takeShop()) setModal({ view: "plans" });
  }, [wallet]);

  // Nút "Ôn tập cá nhân" khi chưa kích hoạt: mở bảng gói
  useEffect(() => {
    const onOpen = () => setModal({ view: "plans" });
    window.addEventListener(OPEN_PLANS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PLANS_EVENT, onOpen);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setGain(null); // nhãn "+N lượt" chỉ hiện một lần
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  // Chưa tải được ví: vẫn hiện nút để biết lý do (backend cũ, chưa chạy SQL, backend tắt)
  if (!wallet) {
    return (
      <div ref={ref} className="relative">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => (open ? close() : (setOpen(true), reload()))}
          className="flex h-10 items-center gap-2 rounded-xl border border-[var(--sp-line)] bg-white px-3 text-[13.5px] font-bold text-[var(--sp-text-2)]"
        >
          <IconTicket />
          <span className="hidden sm:inline">{tx("Gói")}</span>
        </button>
        {open && (
          <div role="dialog" aria-label={tx("Gói và hạn mức")} className="fixed inset-x-3 top-20 z-50 rounded-[22px] border-2 border-[var(--sp-purple)] bg-white p-5 shadow-[6px_6px_0_var(--sp-lav-line)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[360px]">
            <p className="text-[14px] font-bold text-[var(--sp-ink)]">{tx("Chưa tải được thông tin gói")}</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--sp-muted)]">{problem || tx("Đang tải...")}</p>
            <button type="button" onClick={reload} className="mt-3 text-[13px] font-bold text-[var(--sp-peri-dark)]">
              {tx("Thử lại")}
            </button>
          </div>
        )}
      </div>
    );
  }

  const locked = Boolean(wallet.locked);
  // Bật Cộng đồng: chưa kích hoạt chỉ bị chặn ở các trang Ôn tập cá nhân, và bảng gói đóng được (✕).
  // Tắt Cộng đồng: như cũ, bảng gói bắt buộc ở mọi trang.
  const blockedHere = locked && (!COMMUNITY_FIRST || isPersonalPath(pathname));
  const closable = !locked || COMMUNITY_FIRST;
  const showModal = blockedHere || modal !== null;
  const empty = wallet.credits <= 0;
  const planModal = showModal
    ? createPortal(
        // Gắn thẳng vào <body>: thanh trên cùng có backdrop-blur nên "fixed" bên trong nó bị cắt
        <PlanModal
          key={promo ? "plan-modal-promo" : "plan-modal"}
          wallet={wallet}
          locked={locked}
          closable={closable}
          initialView={modal?.view ?? "plans"}
          addonFor={modal?.addonFor}
          promo={promo}
          onClose={() => {
            if (!closable) return;
            setModal(null);
            // Đóng khi đang ở trang Ôn tập cá nhân mà chưa kích hoạt: về Cộng đồng
            if (locked && isPersonalPath(pathname)) router.push("/community");
          }}
          onWallet={(next, nextGain) => {
            // Giữ cửa sổ mở để xem kết quả kể cả khi vừa mở khoá trang chủ
            setModal((current) => current ?? { view: "redeem" });
            setWallet(next);
            setGain(nextGain);
          }}
          onDone={() => {
            setModal(null);
            setOpen(true);
            if (promo) {
              clearPromo();
              setPromo(null);
            }
          }}
        />,
        document.body,
      )
    : null;

  // Chưa kích hoạt: không có nút gói trên thanh, chỉ có cửa sổ gói bắt buộc.
  // Cửa sổ gói luôn nằm cùng một chỗ trong cây để khi vừa mở khoá vẫn giữ màn "Đã kích hoạt".
  return (
    <div ref={ref} className="relative">
      {promoNote &&
        createPortal(
          <div role="status" className="fixed inset-x-3 bottom-5 z-[90] mx-auto flex max-w-md items-start gap-3 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-white px-4 py-3 text-[14.5px] font-semibold text-[var(--sp-ink)] shadow-[4px_4px_0_var(--sp-purple-deep)]">
            <span className="flex-1">{promoNote}</span>
            <button type="button" onClick={() => setPromoNote(null)} aria-label={tx("Đóng")} className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--sp-muted)] hover:bg-[var(--sp-lav-bg)]">
              ✕
            </button>
          </div>,
          document.body
        )}
      {locked && COMMUNITY_FIRST && (
        <button
          type="button"
          onClick={() => setModal({ view: "plans" })}
          className="flex h-10 items-center gap-2 rounded-xl border border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)] px-3 text-[13.5px] font-bold text-[var(--sp-pink-dark)]"
        >
          <IconTicket />
          <span className="hidden sm:inline">{tx("Kích hoạt gói")}</span>
        </button>
      )}
      {!locked && (
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => (open ? close() : (setOpen(true), reload()))}
        className={`relative flex h-10 items-center gap-2 rounded-xl border px-3 text-[13.5px] font-bold transition ${
          open
            ? "border-2 border-[var(--sp-purple)] bg-[var(--sp-lav)] text-[var(--sp-purple)]"
            : empty
              ? "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]"
              : "border-[var(--sp-line)] bg-white text-[var(--sp-text-2)] hover:text-[var(--sp-peri-dark)]"
        }`}
      >
        <IconTicket />
        <span className="hidden sm:inline">
          {wallet.trial ? tx("Dùng thử · còn {0} lượt", [wallet.credits]) : tx("Còn {0} lượt môn", [wallet.credits])}
        </span>
        <span className="sm:hidden">{wallet.credits}</span>
        {empty && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[var(--sp-pink)]" />}
      </button>
      )}

      {!locked && open && (
        <div
          role="dialog"
          aria-label={tx("Gói và hạn mức")}
          className="sp-task-expand fixed inset-x-3 top-20 z-50 max-h-[80vh] overflow-y-auto rounded-[22px] border-2 border-[var(--sp-purple)] bg-white p-5 shadow-[6px_6px_0_var(--sp-lav-line)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[400px]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-bold text-[var(--sp-muted)]">{tx("Gói của bạn")}</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-2">
                <span className="font-[family-name:var(--font-sp-display)] text-[38px] leading-none text-[var(--sp-pink)]">{wallet.credits}</span>
                <span className="text-[14px] font-semibold text-[var(--sp-ink)]">{tx("lượt tạo môn còn lại")}</span>
                {gain?.credits ? (
                  <span className="rounded-full border-[1.5px] border-emerald-700 bg-emerald-50 px-2 py-0.5 text-[12px] font-bold text-emerald-800">
                    {tx("+{0} lượt", [gain.credits])}
                  </span>
                ) : null}
              </p>
              {wallet.expires_at && (
                <p className="mt-1 text-[12.5px] text-[var(--sp-muted)]">
                  {wallet.trial ? (
                    <span className="mr-1.5 rounded-full bg-[var(--sp-amber-bg)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--sp-amber-dark)]">{tx("Bản dùng thử")}</span>
                  ) : null}
                  {tx("Dùng đến {0}", [formatDate(wallet.expires_at)])}
                </p>
              )}
            </div>
            <button type="button" aria-label={tx("Đóng")} onClick={close} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--sp-line)] text-[var(--sp-text-2)]">
              <IconX size={16} />
            </button>
          </div>

          {wallet.trial && (
            <p className="mt-3 rounded-xl border border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--sp-amber-dark)]">
              {tx("Dùng thử: 1 môn, 1 file tối đa {0} MB và {1} trang, tối đa {2} buổi. Chưa có flashcard và mindmap.", [TRIAL_LIMITS.file_mb, TRIAL_LIMITS.pages, TRIAL_LIMITS.sessions])}
            </p>
          )}

          <p className="mt-4 text-[13.5px] font-bold text-[var(--sp-ink)]">{tx("Hạn mức từng môn")}</p>
          {wallet.subjects.length === 0 ? (
            <p className="mt-2 text-[13px] text-[var(--sp-muted)]">{tx("Bạn chưa tạo môn nào.")}</p>
          ) : (
            <div className="mt-2 flex flex-col gap-2.5">
              {wallet.subjects.map((subject) => {
                const full = subject.addons >= ADDON_MAX_PER_SUBJECT;
                const fresh = gain?.subjectId === subject.exam_plan_id;
                const rows: [string, number, number][] = [
                  [tx("Trang"), subject.used.pages, subject.limit.pages],
                  [tx("File"), subject.used.files, subject.limit.files],
                  [tx("Buổi"), subject.used.sessions, subject.limit.sessions],
                ];
                return (
                  <div key={subject.exam_plan_id} className="rounded-[14px] border border-[var(--sp-line)] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="min-w-0 truncate text-[14px] font-bold text-[var(--sp-ink)]">
                        {subject.name}
                        {subject.addons > 0 && (
                          <span className="ml-1.5 text-[12px] font-bold text-emerald-700">
                            {tx("+{0} gói nạp", [subject.addons])}
                            {fresh ? ` · ${tx("vừa nạp")}` : ""}
                          </span>
                        )}
                      </p>
                      {!wallet.trial && (
                        <button
                          type="button"
                          disabled={full}
                          onClick={() => {
                            close();
                            setModal({ view: "plans", addonFor: subject.exam_plan_id });
                          }}
                          className="shrink-0 py-1 text-[13px] font-bold text-[var(--sp-peri-dark)] disabled:cursor-not-allowed disabled:text-[var(--sp-soft)]"
                        >
                          {full ? tx("Đã nạp tối đa") : tx("Nạp thêm")}
                        </button>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-col gap-1">
                      {rows.map(([label, used, max]) => (
                        <div key={label} className="grid grid-cols-[52px_minmax(0,1fr)_64px] items-center gap-2 text-[12.5px]">
                          <span className="text-[var(--sp-muted)]">{label}</span>
                          <span className="h-2 overflow-hidden rounded-full bg-[#eee8f2]">
                            <span className="block h-full rounded-full bg-emerald-500" style={{ width: percent(used, max) }} />
                          </span>
                          <span className="text-right font-bold text-[var(--sp-ink)]">
                            {used} / {max}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              close();
              setModal({ view: "plans" });
            }}
            className="mt-4 flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
          >
            {tx("Mua thêm gói")}
          </button>
        </div>
      )}

      {planModal}
    </div>
  );
}

type Choice = { kind: "pack"; code: CourseCode } | { kind: "addon" };
type ResultRow = { label: string; before: string; after: string };

function PlanModal({
  wallet,
  locked,
  closable = !locked,
  initialView,
  addonFor,
  promo,
  onClose,
  onWallet,
  onDone,
}: {
  wallet: Wallet;
  locked: boolean;
  /* Có nút ✕ / bấm ra ngoài để đóng (mặc định: chỉ khi đã kích hoạt) */
  closable?: boolean;
  initialView: "plans" | "redeem";
  addonFor?: string;
  /* Mã dùng thử chung từ mã QR (điền sẵn + "Còn N/100 lượt") */
  promo?: PromoStatus | null;
  onClose: () => void;
  onWallet: (wallet: Wallet, gain: Gain) => void;
  onDone: () => void;
}) {
  const [view, setView] = useState<"plans" | "redeem">(initialView);
  const [, redrawAtSaleEnd] = useState(0);
  useEffect(() => onSaleEnd(() => redrawAtSaleEnd((n) => n + 1)), []); // 0h 13/12: tự về bảng tím, giá thường
  const saleTheme = view === "plans" && saleOn(); // 12.12: cả bảng gói đỏ vàng như poster
  const firstOpen = wallet.subjects.find((item) => item.addons < ADDON_MAX_PER_SUBJECT);
  // Thẻ gói nạp luôn hiện khi đã vào trang chủ; chỉ chọn được khi có môn còn chỗ nạp
  const showAddon = !locked;
  const canAddon = showAddon && !wallet.trial && Boolean(firstOpen);
  const addonBlocked = wallet.trial
    ? tx("Bản dùng thử chưa nạp thêm được. Mua gói môn trước.")
    : wallet.subjects.length === 0
      ? tx("Tạo môn trước, rồi nạp thêm cho môn đó.")
      : tx("Các môn đều đã nạp tối đa 2 gói.");
  const [choice, setChoice] = useState<Choice>(addonFor && canAddon ? { kind: "addon" } : { kind: "pack", code: "course_3" });
  const [target, setTarget] = useState<string>(addonFor || firstOpen?.exam_plan_id || "");
  const [quantity, setQuantity] = useState(1);
  const [order, setOrder] = useState<Order | null>(null);
  const [paidCourse, setPaidCourse] = useState<{ code: string | null } | null>(null);
  const [addonRows, setAddonRows] = useState<ResultRow[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(""); // mã chung in trên poster: người dùng tự gõ, không điền sẵn
  const [codeError, setCodeError] = useState("");
  const [promoLive, setPromoLive] = useState<PromoStatus | null>(promo ?? null);
  const [redeemed, setRedeemed] = useState<RedeemResult | null>(null);
  const [leaving, setLeaving] = useState(false);
  const router = useRouter();
  const snapshot = useRef<Wallet>(wallet);

  const trialOffer = wallet.trial_offer?.active ? wallet.trial_offer : null;
  const subject = wallet.subjects.find((item) => item.exam_plan_id === target);
  const room = subject ? ADDON_MAX_PER_SUBJECT - subject.addons : 0;
  const qty = Math.max(1, Math.min(quantity, Math.max(room, 1)));
  const pack = choice.kind === "pack" ? PRODUCTS.find((item) => item.code === choice.code)! : null;
  const vouchers = useVouchers();
  const [voucherWanted, setVoucherWanted] = useState(false);
  const voucherOn = Boolean(pack) && voucherWanted && vouchers.count > 0;
  const request: OrderRequest | null =
    choice.kind === "pack" ? { product: choice.code, use_voucher: voucherOn || undefined } : subject && room > 0 ? { product: "addon_100", exam_plan_id: subject.exam_plan_id, quantity: qty } : null;
  const amount = pack ? priceOf(pack).price - (voucherOn ? vouchers.value : 0) : ADDON_PRICE * qty;
  // Đã trả xong thì khoá lựa chọn
  const locking = Boolean(paidCourse) || Boolean(addonRows);
  // Chọn gói → bấm "Thanh toán" mới tạo đơn và hiện QR (demo duyệt 03/12/2026). Đổi gói/môn/số gói/phiếu giảm thì bỏ QR cũ.
  const requestKey = request ? JSON.stringify(request) : "";
  // Popup "Starly cảm ơn bạn đã thanh toán!"
  const [thanks, setThanks] = useState<{ detail: string; cta: string } | null>(null);

  useEffect(() => {
    if (!closable) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [closable, onClose]);

  const afterPaid = useCallback(
    async (activationCode: string | null) => {
      if (choice.kind === "pack") {
        setOrder(null);
        setPaidCourse({ code: activationCode });
        setThanks({
          detail: activationCode
            ? tx("Mã kích hoạt {0} đã sẵn sàng, Starly cũng gửi kèm hoá đơn vào Gmail của bạn.", [pack ? tx(pack.name) : ""])
            : tx("Mã kích hoạt {0} đã được gửi vào Gmail của bạn, kèm hoá đơn.", [pack ? tx(pack.name) : ""]),
          cta: tx("Nhập mã để bắt đầu học"),
        });
        const next = await fetchWallet();
        if (next) onWallet(next, null);
        return;
      }
      const before = snapshot.current;
      const next = await fetchWallet();
      if (!next) return;
      const old = before.subjects.find((item) => item.exam_plan_id === target);
      const now = next.subjects.find((item) => item.exam_plan_id === target);
      const b = old?.limit ?? limitsWith(0);
      const a = now?.limit ?? b;
      setOrder(null);
      setAddonRows([
        { label: tx("Trang"), before: String(b.pages), after: String(a.pages) },
        { label: tx("File"), before: String(b.files), after: String(a.files) },
        { label: tx("Buổi học"), before: String(b.sessions), after: String(a.sessions) },
      ]);
      onWallet(next, { subjectId: target });
      setThanks({
        detail: tx("Môn {0} đã được cộng thêm {1} trang, {2} file và {3} buổi học.", [now?.name ?? subject?.name ?? "", a.pages - b.pages, a.files - b.files, a.sessions - b.sessions]),
        cta: tx("Về môn học"),
      });
    },
    [choice.kind, onWallet, target, pack, subject?.name],
  );

  // Đang chờ chuyển khoản thật (QR): hỏi trạng thái đơn vài giây một lần
  useEffect(() => {
    if (!order || order.status !== "pending" || order.simulate) return;
    const timer = window.setInterval(async () => {
      const latest = await fetchOrder(order.code).catch(() => null);
      if (!latest) return;
      if (latest.status === "paid") {
        window.clearInterval(timer);
        await afterPaid(null);
      } else if (latest.status !== "pending") {
        window.clearInterval(timer);
        setOrder(latest);
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [order, afterPaid]);

  useEffect(() => {
    setOrder((current) => (current && current.status === "pending" ? null : current));
  }, [requestKey]);

  const pay = async () => {
    if (!request || locking) return;
    setBusy(true);
    setError("");
    snapshot.current = wallet;
    try {
      setOrder(await createOrder(request));
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  };

  // Chỉ khi BILLING_ALLOW_SIMULATE=true (chạy thử trên máy): nút thay cho tin báo của ngân hàng
  const simulate = async () => {
    if (!order) return;
    try {
      const activationCode = await simulatePaid(order.code);
      await afterPaid(activationCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
    }
  };

  const redeem = async () => {
    const value = normalizeCode(code);
    if (value.length !== CODE_LENGTH) {
      setCodeError(tx("Mã gồm {0} ký tự, xem lại trong Gmail.", [CODE_LENGTH]));
      return;
    }
    setBusy(true);
    setCodeError("");
    try {
      const result = await redeemCode(value);
      setRedeemed(result);
      const next = await fetchWallet();
      if (next) onWallet(next, { credits: result.added });
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
      if (promoLive && value === promoLive.code) void fetchPromo(value).then((status) => status && setPromoLive(status));
    } finally {
      setBusy(false);
    }
  };

  const openRedeem = () => {
    setView("redeem");
    setCode("");
    setCodeError("");
    setRedeemed(null);
  };

  const selectedCard = "border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] shadow-[4px_4px_0_var(--sp-pink)]";
  const idleCard = "border-[var(--sp-purple-deep)] bg-white shadow-[3px_3px_0_var(--sp-purple-deep)]";
  const title = view === "redeem" ? tx("Nhập mã kích hoạt") : tx("Chọn gói học");
  const subtitle =
    view === "redeem" && promoLive && promoUntilText(promoLive)
      ? tx("Chào mừng bạn đến Starly! Nhập mã dùng thử in trên poster để dùng thử miễn phí đến hết ngày {0}.", [promoUntilText(promoLive)])
      : view === "redeem" && promoLive
      ? tx("Chào mừng bạn đến Starly! Nhập mã dùng thử in trên poster để nhận {0} ngày dùng thử miễn phí.", [promoLive.trial_days])
      : view === "redeem"
      ? tx("Mã gói đã mua hoặc mã dùng thử, {0} ký tự. Mỗi mã dùng một lần cho đúng tài khoản nhận mã.", [CODE_LENGTH])
      : tx("Mua theo môn. Thanh toán xong bạn nhận mã kích hoạt qua Gmail.");
  const unusedCodes = (wallet.codes ?? []).filter((item) => !item.used);

  const redeemStrip = (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border-2 border-[var(--sp-purple-deep)] px-4 py-3 shadow-[3px_3px_0_var(--sp-purple-deep)]">
      <div>
        <p className="text-[15px] font-bold text-[var(--sp-ink)]">{tx("Đã có mã kích hoạt?")}</p>
        <p className="text-[13px] text-[var(--sp-muted)]">{tx("Mã {0} ký tự gửi trong Gmail sau khi bạn mua gói.", [CODE_LENGTH])}</p>
      </div>
      <button type="button" onClick={openRedeem} className="flex h-11 shrink-0 items-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] px-4 text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]">
        {tx("Nhập mã kích hoạt")}
        {unusedCodes.length > 0 && <span className="ml-2 rounded-full bg-white px-1.5 text-[11px] text-[var(--sp-peri-dark)]">{unusedCodes.length}</span>}
      </button>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(47,42,74,0.45)] p-3 backdrop-blur-[6px]"
      onMouseDown={(event) => closable && event.target === event.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-title"
        className={`flex max-h-[94vh] w-full max-w-[1080px] flex-col overflow-hidden rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-white shadow-[8px_8px_0_var(--sp-purple-deep)] ${saleTheme ? "sale-theme" : ""}`}
      >
        <div className={`relative flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sp-line)] px-6 py-4 ${saleTheme ? "sale-head" : ""}`}>
          {saleTheme && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/mail/kiki-noel.png" alt="" aria-hidden="true" className="sale-kiki pointer-events-none absolute bottom-0 right-5 h-[92px] w-auto sm:right-[84px] sm:h-[100px]" />
          )}
          <div className="flex items-center gap-3.5">
            {locked && !closable && view === "plans" && (
              <button
                type="button"
                disabled={leaving}
                onClick={async () => {
                  // Đăng xuất rồi về trang đăng nhập (đổi tài khoản khác)
                  setLeaving(true);
                  beginSignOut();
                  await getAuthClient()?.auth.signOut().catch(() => undefined);
                  router.replace("/login");
                }}
                aria-label={tx("Quay lại trang đăng nhập")}
                className="flex h-11 items-center gap-1 rounded-xl border border-[var(--sp-line)] pl-2 pr-3.5 text-[13.5px] font-bold text-[var(--sp-text-2)] disabled:opacity-50"
              >
                <IconChevronLeft size={18} />
                {leaving ? tx("Đang thoát...") : tx("Đăng nhập")}
              </button>
            )}
            {view === "redeem" && !redeemed && (
              <button
                type="button"
                onClick={() => setView("plans")}
                aria-label={tx("Quay lại chọn gói")}
                className="flex h-11 items-center gap-1 rounded-xl border border-[var(--sp-line)] pl-2 pr-3.5 text-[13.5px] font-bold text-[var(--sp-text-2)]"
              >
                <IconChevronLeft size={18} />
                {tx("Quay lại")}
              </button>
            )}
            <div>
              <h2 id="plan-title" className="font-[family-name:var(--font-sp-display)] text-[26px] text-[var(--sp-purple-deep)]">
                {title}
              </h2>
              <p className="text-[13.5px] text-[var(--sp-muted)]">{subtitle}</p>
            </div>
          </div>
          {locked && closable ? (
            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full bg-[var(--sp-pink-bg)] px-3 py-1.5 text-[12.5px] font-bold text-[var(--sp-pink-dark)] sm:inline-flex">
                🔒 {tx("Kích hoạt để mở Ôn tập cá nhân")}
              </span>
              <button type="button" aria-label={tx("Đóng")} onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--sp-line)] text-[var(--sp-text-2)]">
                <IconX size={16} />
              </button>
            </div>
          ) : locked ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sp-pink-bg)] px-3 py-1.5 text-[12.5px] font-bold text-[var(--sp-pink-dark)]">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="4" y="11" width="16" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
              {tx("Kích hoạt mã để vào trang chủ")}
            </span>
          ) : (
            <button type="button" aria-label={tx("Đóng")} onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--sp-line)] text-[var(--sp-text-2)]">
              <IconX size={16} />
            </button>
          )}
        </div>

        {view === "plans" ? (
          <div className={`grid gap-5 overflow-y-auto px-6 py-5 ${trialOffer ? "lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]" : ""}`}>
            <section className="flex flex-col gap-3.5">
              {saleOn() && <SaleBanner />}
              <div role="radiogroup" aria-label={tx("Chọn gói")} className={`grid grid-cols-1 gap-3 ${showAddon ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"}`}>
                {PRODUCTS.map((item) => {
                  const priced = priceOf(item);
                  const on = choice.kind === "pack" && choice.code === item.code;
                  if (priced.was !== null)
                    return (
                      <SaleCard
                        key={item.code}
                        item={item}
                        on={on}
                        disabled={locking && !on}
                        onPick={() => !locking && setChoice({ kind: "pack", code: item.code })}
                      />
                    );
                  return (
                    <button
                      key={item.code}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={locking && !on}
                      onClick={() => !locking && setChoice({ kind: "pack", code: item.code })}
                      className={`relative flex min-h-[118px] flex-col items-start gap-0.5 rounded-[18px] border-2 p-3.5 text-left transition disabled:opacity-45 ${on ? selectedCard : idleCard}`}
                    >
                      {item.badge && (
                        <span className="absolute -top-3 right-3 rounded-[10px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] px-2.5 py-0.5 text-[12px] font-bold text-[var(--sp-purple-deep)]">
                          {priced.was !== null ? `${tx(item.badge)} · −50%` : tx(item.badge)}
                        </span>
                      )}
                      <span className="text-[15px] font-bold text-[var(--sp-ink)]">{tx(item.name)}</span>
                      {item.badge === undefined && priced.was !== null && (
                        <span className="absolute -top-3 right-3 rounded-[10px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] px-2.5 py-0.5 text-[12px] font-bold text-white">12.12 −50%</span>
                      )}
                      {priced.was !== null && <span className="text-[13px] font-semibold text-[var(--sp-muted)] line-through">{formatVnd(priced.was)}</span>}
                      <span className={`font-[family-name:var(--font-sp-display)] text-[30px] leading-tight ${on || priced.was !== null ? "text-[var(--sp-pink)]" : "text-[var(--sp-purple)]"}`}>{formatVnd(priced.price)}</span>
                      <span className="text-[12.5px] text-[var(--sp-muted)]">{tx("{0} mỗi môn", [formatVnd(priced.perCourse)])}</span>
                      <span className="min-h-[18px] text-[12.5px] font-bold text-emerald-700">{priced.was !== null ? tx("Siêu sale 12.12: giảm {0}", [formatVnd(priced.was - priced.price)]) : item.save > 0 ? tx("Tiết kiệm {0}", [formatVnd(item.save)]) : ""}</span>
                    </button>
                  );
                })}
                {showAddon && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={choice.kind === "addon"}
                    aria-disabled={!canAddon}
                    disabled={(locking && choice.kind !== "addon") || !canAddon}
                    title={canAddon ? undefined : addonBlocked}
                    onClick={() => {
                      if (locking || !canAddon) return;
                      setChoice({ kind: "addon" });
                      if (!subject || room <= 0) setTarget(firstOpen?.exam_plan_id || "");
                    }}
                    className={`relative flex min-h-[118px] flex-col items-start gap-0.5 rounded-[18px] border-2 p-3.5 text-left transition disabled:cursor-not-allowed ${
                      choice.kind === "addon" ? selectedCard : "border-dashed border-[#b9a9c9] bg-white"
                    } ${canAddon ? "disabled:opacity-45" : "bg-[#faf8fc]"}`}
                  >
                    <span className="text-[15px] font-bold text-[var(--sp-ink)]">{tx("Nạp thêm cho 1 môn")}</span>
                    <span className={`font-[family-name:var(--font-sp-display)] text-[30px] leading-tight ${choice.kind === "addon" ? "text-[var(--sp-pink)]" : canAddon ? "text-[var(--sp-purple)]" : "text-[var(--sp-soft)]"}`}>{formatVnd(ADDON_PRICE)}</span>
                    <span className="text-[12.5px] leading-snug text-[var(--sp-muted)]">{tx("+100 trang, +2 file, +25 buổi cho môn bạn chọn")}</span>
                    {!canAddon && <span className="mt-1 text-[12px] font-bold leading-snug text-[var(--sp-pink-dark)]">{addonBlocked}</span>}
                  </button>
                )}
              </div>

              {choice.kind === "addon" ? (
                <section className="rounded-[18px] bg-[#f4f1fb] px-4 py-3.5" aria-labelledby="addon-for">
                  <h3 id="addon-for" className="text-[14.5px] font-bold text-[var(--sp-ink)]">
                    {tx("Nạp cho môn nào?")}
                  </h3>
                  <div role="radiogroup" aria-labelledby="addon-for" className="mt-2 flex flex-wrap gap-2">
                    {wallet.subjects.map((item) => {
                      const full = item.addons >= ADDON_MAX_PER_SUBJECT;
                      const on = item.exam_plan_id === target;
                      return (
                        <button
                          key={item.exam_plan_id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          disabled={full || locking}
                          onClick={() => {
                            setTarget(item.exam_plan_id);
                            setQuantity(1);
                          }}
                          className={`min-h-[38px] rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${
                            on ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white" : "border-[#d9d0e3] bg-white text-[var(--sp-purple-deep)]"
                          }`}
                        >
                          {item.name}
                          {full ? ` · ${tx("đủ 2 gói")}` : ""}
                        </button>
                      );
                    })}
                  </div>
                  <h3 className="mt-3 text-[14.5px] font-bold text-[var(--sp-ink)]">{tx("Số gói")}</h3>
                  <div role="radiogroup" aria-label={tx("Số gói nạp")} className="mt-2 flex gap-2">
                    {[1, 2].map((count) => (
                      <button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={count === qty}
                        disabled={count > room || locking}
                        onClick={() => setQuantity(count)}
                        className={`min-h-[38px] rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${
                          count === qty ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white" : "border-[#d9d0e3] bg-white text-[var(--sp-purple-deep)]"
                        }`}
                      >
                        {tx("{0} gói · {1}", [count, formatVnd(ADDON_PRICE * count)])}
                      </button>
                    ))}
                  </div>
                  {subject && room > 0 && (
                    <p className="mt-3 text-[13px] font-semibold text-emerald-800">
                      {tx("Môn {0}: {1} → {2} trang · {3} → {4} file · {5} → {6} buổi", [
                        subject.name,
                        subject.limit.pages,
                        limitsWith(subject.addons + qty).pages,
                        subject.limit.files,
                        limitsWith(subject.addons + qty).files,
                        subject.limit.sessions,
                        limitsWith(subject.addons + qty).sessions,
                      ])}
                    </p>
                  )}
                </section>
              ) : (
                !paidCourse && (
                  <div className="rounded-[18px] bg-[#f4f1fb] px-4 py-3.5">
                    <p className="mb-2.5 text-[14.5px] font-bold text-[var(--sp-ink)]">{tx("Mỗi môn bạn mua đều có đủ")}</p>
                    <ul className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
                      {FEATURES.map(([strong, rest]) => (
                        <li key={strong} className="grid grid-cols-[18px_minmax(0,1fr)] items-start gap-2 text-[13.5px] leading-snug text-[var(--sp-purple-deep)]">
                          <span className="mt-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-emerald-500 text-white">
                            <IconCheck size={12} />
                          </span>
                          <span>
                            <b>{tx(strong)}</b> {tx(rest)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              )}

              {thanks && <PaymentThanks detail={thanks.detail} cta={thanks.cta} onClose={() => setThanks(null)} />}

              {error && (
                <p role="alert" className="text-[13px] font-semibold text-[var(--sp-red-dark)]">
                  {error}
                </p>
              )}

              {!paidCourse && !addonRows && (
                <>
                  {choice.kind === "pack" && (
                    <div className="flex items-center gap-3 rounded-2xl bg-[var(--sp-lav)] px-3.5 py-3">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--sp-peri-dark)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path d="m3 7 9 6 9-6" />
                      </svg>
                      <p className="text-[13.5px] leading-snug text-[var(--sp-purple-deep)]">
                        {tx("Thanh toán xong, Starly gửi mã kích hoạt {0} ký tự vào Gmail của bạn. Mã không hết hạn, nhập lúc bạn muốn bắt đầu học; gói dùng 6 tháng tính từ lúc kích hoạt.", [CODE_LENGTH])}
                      </p>
                    </div>
                  )}
                  {pack && <VoucherToggle checked={voucherOn} onChange={setVoucherWanted} count={vouchers.count} value={vouchers.value} disabled={busy || Boolean(order)} />}
                  {!order && (
                    <div className="flex flex-wrap items-center gap-3 rounded-[20px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-paper)] px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] text-[var(--sp-muted)]">{tx("Bạn đang chọn")}</p>
                        <p className="text-[18px] font-extrabold text-[var(--sp-purple-deep)]">
                          {pack ? tx(pack.name) : tx("Nạp thêm cho môn {0}", [subject?.name ?? ""])} · {formatVnd(amount)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy || !request}
                        onClick={pay}
                        className="h-[52px] rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] px-7 text-[16px] font-extrabold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] transition hover:-translate-y-0.5 disabled:opacity-50"
                      >
                        {busy ? tx("Đang tạo mã QR...") : tx("Thanh toán {0}", [formatVnd(amount)])}
                      </button>
                    </div>
                  )}
                </>
              )}

              {order && order.status === "pending" && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-5 rounded-[18px] bg-[#f4f1fb] p-4">
                    {order.qr_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={order.qr_url} alt={tx("Mã QR chuyển khoản")} width={160} height={160} className="h-40 w-40 shrink-0 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white object-contain" />
                    ) : (
                      <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white text-[12px] font-semibold text-[var(--sp-muted)]">QR</div>
                    )}
                    <div className="min-w-0 text-[14.5px] leading-relaxed">
                      <p className="text-[17px] font-bold">{tx("Quét mã để chuyển khoản")}</p>
                      <p>
                        {tx("Gói:")} <b>{pack ? tx(pack.name) : tx("Nạp thêm cho môn {0}", [subject?.name ?? ""])}</b>
                      </p>
                      <p>
                        {tx("Số tiền:")} <b>{formatVnd(order.amount)}</b>
                      </p>
                      <p>
                        {tx("Nội dung:")} <b>{order.code}</b>
                      </p>
                      <p className="text-[13px] text-[var(--sp-muted)]">{tx("Đơn giữ trong 30 phút. Chuyển đúng số tiền và nội dung để xử lý tự động.")}</p>
                    </div>
                  </div>
                  <p className="flex items-center gap-2 text-[14px] font-semibold text-[var(--sp-pink-dark)]">
                    <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--sp-pink)]" />
                    {tx("Đang chờ ngân hàng xác nhận...")}
                  </p>
                  {order.simulate && (
                    <button
                      type="button"
                      onClick={simulate}
                      className="flex h-11 w-full items-center justify-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-white text-[14px] font-bold text-[var(--sp-purple-deep)] shadow-[3px_3px_0_var(--sp-purple-deep)]"
                    >
                      {tx("Chạy thử: ngân hàng báo đã nhận tiền")}
                    </button>
                  )}
                  <button type="button" onClick={() => setOrder(null)} className="self-center py-1 text-[13.5px] font-bold text-[var(--sp-peri-dark)]">
                    {tx("Chọn gói khác")}
                  </button>
                </div>
              )}

              {order && (order.status === "expired" || order.status === "review") && (
                <div className="flex flex-col gap-2">
                  <p role="alert" className="rounded-2xl bg-[var(--sp-amber-bg)] px-4 py-3 text-[14px] font-semibold text-[var(--sp-amber-dark)]">
                    {order.status === "expired"
                      ? tx("Đơn đã hết hạn. Nếu bạn đã chuyển khoản, hãy liên hệ hỗ trợ kèm mã đơn {0}.", [order.code])
                      : tx("Giao dịch cần kiểm tra thủ công (sai số tiền hoặc nội dung). Liên hệ hỗ trợ kèm mã đơn {0}.", [order.code])}
                  </p>
                  <button
                    type="button"
                    onClick={() => setOrder(null)}
                    className="self-start py-1 text-[13.5px] font-bold text-[var(--sp-peri-dark)]"
                  >
                    {tx("Chọn gói khác")}
                  </button>
                </div>
              )}

              {paidCourse && pack && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5 rounded-[18px] border-2 border-emerald-700 bg-emerald-50 p-4">
                    <p className="text-[18px] font-bold text-emerald-900">{tx("Thanh toán thành công")}</p>
                    <p className="text-[14.5px] leading-relaxed text-emerald-900">
                      {tx("Mã kích hoạt {0} đã được gửi vào Gmail của bạn. Mã chỉ dùng cho tài khoản này và không hết hạn, nhập lúc nào bạn muốn bắt đầu học.", [tx(pack.name)])}
                    </p>
                    {paidCourse.code && (
                      <p className="mt-1 text-[13px] text-emerald-900">
                        {tx("Chạy thử trên máy, mã là:")}{" "}
                        <b className="rounded-md bg-white px-2 py-0.5 font-mono text-[15px] tracking-[3px]">{paidCourse.code}</b>
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      openRedeem();
                      if (paidCourse.code) setCode(paidCourse.code);
                    }}
                    className="flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                  >
                    {locked ? tx("Nhập mã để vào học") : tx("Nhập mã ngay")}
                  </button>
                  {closable && (
                    <button type="button" onClick={onClose} className="self-center py-1 text-[13.5px] font-bold text-[var(--sp-muted)]">
                      {tx("Để sau")}
                    </button>
                  )}
                </div>
              )}

              {addonRows && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-2 rounded-[18px] border-2 border-emerald-700 bg-emerald-50 p-4">
                    <p className="text-[18px] font-bold text-emerald-900">{tx("Thanh toán thành công")}</p>
                    <p className="text-[13.5px] text-emerald-900">{tx("Đã nâng hạn mức cho môn {0}. Áp dụng ngay, không cần tạo lại môn.", [subject?.name ?? ""])}</p>
                    {addonRows.map((row) => (
                      <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-[10px] bg-white px-2.5 py-1.5 text-[13px]">
                        <span className="text-[var(--sp-text-2)]">{row.label}</span>
                        <span className="whitespace-nowrap font-bold">
                          <span className="text-[var(--sp-soft)] line-through">{row.before}</span> → <span className="text-emerald-700">{row.after}</span>
                        </span>
                      </div>
                    ))}
                    <p className="text-[12px] text-emerald-900">{tx("Hoá đơn đã được gửi vào Gmail của bạn.")}</p>
                  </div>
                  <button type="button" onClick={onDone} className="flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-emerald-500 text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]">
                    {tx("Xem gói của bạn")}
                  </button>
                </div>
              )}

              {!trialOffer && redeemStrip}
            </section>

            {trialOffer && (
              <section className="flex flex-col gap-3">
                <div className="flex flex-col gap-2.5 rounded-[20px] border-2 border-[var(--sp-purple-deep)] p-4 shadow-[4px_4px_0_var(--sp-purple-deep)]">
                  <p className="text-[15px] font-bold text-[var(--sp-ink)]">{tx("Đã có mã?")}</p>
                  <p className="text-[13px] text-[var(--sp-muted)]">{tx("Mã gói đã mua hoặc mã dùng thử, {0} ký tự.", [CODE_LENGTH])}</p>
                  <button type="button" onClick={openRedeem} className="flex h-11 items-center justify-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]">
                    {tx("Nhập mã kích hoạt")}
                    {unusedCodes.length > 0 && <span className="ml-2 rounded-full bg-white px-1.5 text-[11px] text-[var(--sp-peri-dark)]">{unusedCodes.length}</span>}
                  </button>
                </div>
                <div className="rounded-[20px] border border-[var(--sp-line)] bg-[var(--sp-paper)] p-4">
                  <div className="mb-1.5 flex items-center gap-2.5">
                    <div className="h-[46px] w-[44px] shrink-0"><StarlyModel clip="Wave" /></div>
                    <div>
                      <p className="text-[13px] font-bold text-emerald-700">{tx("Bản dùng thử")}</p>
                      <p className="font-[family-name:var(--font-sp-display)] text-[22px] leading-tight text-[var(--sp-purple)]">{tx("Miễn phí {0} ngày", [TRIAL_DAYS])}</p>
                    </div>
                  </div>
                  {TRIAL_ROWS.map(([label, value, ok]) => (
                    <div key={label} className="grid min-h-[30px] grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-2 border-b border-dashed border-[#e4dde9] text-[13px]">
                      <span className={`flex h-4 w-4 items-center justify-center rounded-full ${ok ? "bg-emerald-500 text-white" : "bg-[#e4dde9] text-[var(--sp-muted)]"}`}>
                        {ok ? <IconCheck size={11} /> : <IconX size={10} />}
                      </span>
                      <span className={ok ? "" : "text-[var(--sp-muted)] line-through"}>{tx(label)}</span>
                      <span className={`text-right font-bold ${ok ? "text-emerald-700" : "text-[var(--sp-muted)]"}`}>{tx(value)}</span>
                    </div>
                  ))}
                  <p className="mt-2 text-[12px] text-[var(--sp-muted)]">{tx("Có mã dùng thử thì nhập ở ô \"Nhập mã kích hoạt\". Mỗi tài khoản dùng thử 1 lần.")}</p>
                  {trialOffer.ends_at && (
                    <p className="mt-1.5 rounded-[10px] bg-[var(--sp-amber-bg)] px-2.5 py-1.5 text-[12.5px] font-bold text-[var(--sp-amber-dark)]">
                      {tx("Nhận và nhập mã dùng thử đến hết {0}", [formatDate(trialOffer.ends_at)])}
                    </p>
                  )}
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className={`grid gap-6 overflow-y-auto px-6 py-6 ${promoLive ? "mx-auto w-full max-w-[560px]" : "lg:grid-cols-[minmax(0,1fr)_340px]"}`}>
            <section className="flex flex-col gap-3.5">
              {!redeemed ? (
                <>
                  {promoLive && (
                    <div className="rounded-[18px] border-2 border-dashed border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] px-4 py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className="text-[14px] font-bold text-[var(--sp-amber-dark)]">
                          {tx("Mã dùng thử chung trên poster")}
                        </p>
                        <p className={`text-[13.5px] font-extrabold ${promoLive.open ? "text-emerald-700" : "text-[var(--sp-red-dark)]"}`}>
                          {promoLive.open ? tx("Còn {0}/{1} lượt", [promoLive.left, promoLive.max]) : tx("Đã hết lượt")}
                        </p>
                      </div>
                      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white" aria-hidden="true">
                        <div
                          className={`h-full rounded-full ${promoLive.open ? "bg-[var(--sp-pink)]" : "bg-[var(--sp-red)]"}`}
                          style={{ width: `${Math.round(((promoLive.max - promoLive.left) / Math.max(promoLive.max, 1)) * 100)}%` }}
                        />
                      </div>
                      <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--sp-amber-dark)]">
                        {promoLive.open && promoUntilText(promoLive)
                          ? tx("Chỉ {0} tài khoản đầu tiên được dùng, mỗi tài khoản 1 lần, dùng thử đến hết ngày {1}.", [promoLive.max, promoUntilText(promoLive)])
                          : promoLive.open
                          ? tx("Chỉ {0} tài khoản đầu tiên được dùng, mỗi tài khoản 1 lần, {1} ngày dùng thử.", [promoLive.max, promoLive.trial_days])
                          : tx("Mã này đã đủ người dùng. Bạn vẫn có thể chọn gói môn để học.")}
                      </p>
                    </div>
                  )}
                  <label htmlFor="activation-code" className="text-[15px] font-bold text-[var(--sp-ink)]">
                    {tx("Mã kích hoạt ({0} ký tự)", [CODE_LENGTH])}
                  </label>
                  <input
                    id="activation-code"
                    value={code}
                    onChange={(event) => {
                      setCode(normalizeCode(event.target.value));
                      setCodeError("");
                    }}
                    onKeyDown={(event) => event.key === "Enter" && redeem()}
                    maxLength={CODE_LENGTH}
                    placeholder="······"
                    autoComplete="off"
                    autoFocus
                    className="h-14 w-full rounded-[14px] border-2 border-[var(--sp-purple-deep)] text-center font-[family-name:var(--font-sp-display)] text-[28px] uppercase tracking-[12px] text-[var(--sp-purple-deep)] outline-none focus:shadow-[0_0_0_3px_#c9d3fb]"
                  />
                  {codeError && (
                    <p role="alert" className="text-[13.5px] font-semibold text-[var(--sp-red-dark)]">
                      {codeError}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={redeem}
                    className="flex h-12 items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] disabled:opacity-50"
                  >
                    {busy ? tx("Đang xử lý...") : tx("Kích hoạt")}
                  </button>
                  {!promoLive && (
                    <p className="text-[12.5px] leading-relaxed text-[var(--sp-muted)]">{tx("Không thấy thư? Xem thêm mục Quảng cáo hoặc Spam trong Gmail. Mã chỉ dùng được cho tài khoản đã mua.")}</p>
                  )}
                </>
              ) : (
                <>
                  <div className="flex items-center gap-4 rounded-[20px] border-2 border-emerald-700 bg-emerald-50 p-5">
                    <div className="h-[90px] w-[88px] shrink-0"><StarlyModel clip="Proud" /></div>
                    <div>
                      <p className="font-[family-name:var(--font-sp-display)] text-[24px] text-emerald-900">
                        {redeemed.kind === "trial" && redeemed.promo ? tx("Kích hoạt gói dùng thử thành công!") : redeemed.kind === "trial" ? tx("Đã kích hoạt dùng thử {0} ngày", [TRIAL_DAYS]) : tx("Đã kích hoạt {0}", [tx(redeemed.name ?? "")])}
                      </p>
                      <p className="mt-1 text-[14.5px] leading-relaxed text-emerald-900">
                        {tx("Cộng {0} lượt tạo môn, bạn đang có {1} lượt. Dùng đến {2}.", [redeemed.added, redeemed.credits, formatDate(redeemed.expires_at)])}
                      </p>
                    </div>
                  </div>
                  {redeemed.promo && (
                    <p className="rounded-2xl border-2 border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)] px-4 py-3 text-[14px] font-bold text-[var(--sp-pink-dark)]">
                      {tx("Bạn là người thứ {0}/{1} nhận mã {2}.", [redeemed.promo.rank, redeemed.promo.max, redeemed.promo.code])}
                    </p>
                  )}
                  {redeemed.kind === "trial" && (
                    <p className="rounded-2xl border-[1.5px] border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] px-4 py-3 text-[13.5px] leading-relaxed text-[var(--sp-amber-dark)]">
                      {redeemed.promo
                        ? tx("Bản dùng thử: 1 môn, 1 file ≤ {0} MB, ≤ {1} trang, tối đa {2} buổi. Có AI soạn bài, quiz, làm lại, nhắc học. Không có flashcard và mindmap. Dùng thử đến hết {3}, sau đó mua gói môn để học tiếp.", [
                            TRIAL_LIMITS.file_mb,
                            TRIAL_LIMITS.pages,
                            TRIAL_LIMITS.sessions,
                            formatDate(redeemed.expires_at),
                          ])
                        : tx("Bản dùng thử: 1 môn, 1 file ≤ {0} MB, ≤ {1} trang, tối đa {2} buổi. Có AI soạn bài, quiz, làm lại, nhắc học. Không có flashcard và mindmap. Hết {3} ngày thì mua gói môn để học tiếp.", [
                        TRIAL_LIMITS.file_mb,
                        TRIAL_LIMITS.pages,
                        TRIAL_LIMITS.sessions,
                        TRIAL_DAYS,
                      ])}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={onDone}
                    className="flex h-12 items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                  >
                    {tx("Vào trang chủ")}
                  </button>
                </>
              )}
            </section>
{!promoLive && (
            <aside className="flex flex-col gap-2.5 rounded-[20px] border border-[var(--sp-line)] bg-[var(--sp-paper)] p-4">
              <p className="text-[14.5px] font-bold text-[var(--sp-ink)]">{tx("Mã của bạn")}</p>
              {(wallet.codes ?? []).length === 0 ? (
                <p className="text-[13px] text-[var(--sp-muted)]">{tx("Chưa có mã nào. Mua gói để nhận mã qua Gmail.")}</p>
              ) : (
                (wallet.codes ?? []).map((item, index) => (
                  <div key={`${item.masked}-${index}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-[var(--sp-line)] bg-white px-3 py-2 text-[13px]">
                    <span>
                      <b>{tx(item.name)}</b>
                      <br />
                      <span className="text-[var(--sp-muted)]">
                        {item.created_at ? tx("Mua {0}", [formatDate(item.created_at)]) : ""} · {tx("mã {0}", [item.masked])}
                      </span>
                    </span>
                    <span className={`font-bold ${item.used ? "text-[var(--sp-muted)]" : "text-emerald-700"}`}>{item.used ? tx("Đã kích hoạt") : tx("Chưa dùng")}</span>
                  </div>
                ))
              )}
              <p className="text-[12px] leading-snug text-[var(--sp-muted)]">{tx("Mã đầy đủ nằm trong Gmail, ở đây chỉ hiện 2 ký tự cuối để tránh lộ mã.")}</p>
            </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const FEATURES: [string, string][] = [
  ["300 trang", "hoặc slide có chữ"],
  ["Tối đa 5 file,", "100 trang và 50 MB mỗi file"],
  ["50 buổi học,", "tối đa 60 phút mỗi buổi"],
  ["AI chia chương", "và soạn bài theo lịch thi"],
  ["Câu hỏi, bài kiểm tra,", "làm lại phần sai"],
  ["Bài tổng hợp", "cuối môn và ôn câu sai"],
  ["Flashcard", "cho môn đã mua"],
  ["1 mindmap tổng quát", "của cả môn"],
  ["Lộ trình học", "và nhắc học qua Gmail"],
  ["Dùng 6 tháng", "tính từ lúc kích hoạt"],
];

const TRIAL_ROWS: [string, string, boolean][] = [
  ["Số môn", "1 môn", true],
  ["Tài liệu", `1 file, ≤ ${TRIAL_LIMITS.file_mb} MB`, true],
  ["Độ dài tài liệu", `≤ ${TRIAL_LIMITS.pages} trang`, true],
  ["Buổi học", `Tối đa ${TRIAL_LIMITS.sessions} buổi`, true],
  ["AI soạn bài, quiz, làm lại", "Có", true],
  ["Nhắc học qua Gmail", "Có", true],
  ["Flashcard", "Không có", false],
  ["Mindmap", "Không có", false],
];
