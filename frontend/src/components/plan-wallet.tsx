"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconCheck, IconX } from "@/components/icons";
import { tx } from "@/lib/i18n";
import {
  ADDON_MAX_PER_SUBJECT,
  ADDON_PRICE,
  ADDON_STEP,
  BILLING_DEMO,
  PRODUCTS,
  TRIAL_DAYS,
  createOrder,
  claimOrder,
  clearPurchaseIntent,
  peekPurchaseIntent,
  redeemTrial,
  simulatePaid,
  fetchOrder,
  fetchWallet,
  formatDate,
  formatVnd,
  limitsWith,
  type Order,
  type OrderRequest,
  type ProductCode,
  type Wallet,
} from "@/lib/billing";

/*
 * Nút "Còn N lượt môn" trên thanh trên cùng (cạnh chuông thông báo):
 * - Bấm mở khung: số lượt, hạn dùng, hạn mức từng môn, nút Nạp thêm cho từng môn, nút Mua thêm gói.
 * - Cửa sổ Mua gói: 3 gói môn + thẻ gói nạp 29.000đ (bấm thẻ là chọn), đơn hàng, QR, kết quả trước → sau.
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

type Gain = { credits?: number; subjectId?: string; trial?: boolean } | null;

export default function PlanWallet() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [problem, setProblem] = useState("");
  const [open, setOpen] = useState(false);
  const [shop, setShop] = useState<{ addonFor?: string; product?: Exclude<ProductCode, "addon_100"> } | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const intentHandled = useRef(false);
  const [gain, setGain] = useState<Gain>(null);
  const ref = useRef<HTMLDivElement>(null);

  const reload = useCallback(
    () =>
      fetchWallet()
        .then((data) => {
          setWallet(data);
          setProblem(data ? "" : tx("Máy chủ chưa có chức năng gói. Hãy cập nhật backend mới nhất và khởi động lại."));
        })
        .catch((error: Error) => setProblem(error.message || tx("Không tải được thông tin gói."))),
    [],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  // Gói / mã dùng thử đã chọn ở màn đăng nhập: làm tiếp sau khi đăng nhập (chờ màn chào chạy xong)
  // Không huỷ hẹn giờ khi ví tải lại (đổi wallet) hoặc React chạy effect 2 lần: trước đây làm mất đơn đã trả.
  // Chỉ xoá lựa chọn đã lưu sau khi xử lý xong.
  const ready = wallet !== null;
  useEffect(() => {
    if (!ready || intentHandled.current) return;
    const intent = peekPurchaseIntent();
    if (!intent) return;
    intentHandled.current = true;
    window.setTimeout(async () => {
      if (intent.kind === "pack") {
        clearPurchaseIntent();
        setShop({ product: intent.product });
        return;
      }
      if (intent.kind === "claim") {
        const product = PRODUCTS.find((item) => item.code === intent.product);
        try {
          const { added } = await claimOrder(intent.code, intent.token);
          clearPurchaseIntent();
          await reload();
          setGain({ credits: added || product?.credits || 0 });
          setNotice({
            tone: "ok",
            text: tx("Đã nhận {0}: cộng {1} lượt tạo môn vào tài khoản. Hoá đơn đã gửi vào Gmail.", [tx(product?.name ?? ""), added || product?.credits || 0]),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          // Đơn của người khác / không tồn tại thì bỏ; còn lại (ngân hàng chưa báo kịp, mất mạng) giữ để lần sau nhận tiếp
          if (message.includes("tài khoản khác") || message.includes("Không tìm thấy")) clearPurchaseIntent();
          setNotice({ tone: "error", text: message || tx("Chưa nhận được gói đã mua. Liên hệ hỗ trợ kèm mã đơn {0}.", [intent.code]) });
        }
        setOpen(true);
        return;
      }
      clearPurchaseIntent();
      try {
        await redeemTrial(intent.code);
        await reload();
        setGain({ trial: true });
        setNotice({ tone: "ok", text: tx("Đã kích hoạt bản dùng thử {0} ngày. Bạn có 1 lượt tạo môn.", [TRIAL_DAYS]) });
      } catch (error) {
        setNotice({ tone: "error", text: error instanceof Error ? error.message : tx("Không kích hoạt được mã dùng thử.") });
      }
      setOpen(true);
    }, 2800);
  }, [ready, reload]);

  const close = useCallback(() => {
    setOpen(false);
    setNotice(null);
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
  const empty = wallet.credits <= 0;

  return (
    <div ref={ref} className="relative">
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
        <span className="hidden sm:inline">{tx("Còn {0} lượt môn", [wallet.credits])}</span>
        <span className="sm:hidden">{wallet.credits}</span>
        {empty && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[var(--sp-pink)]" />}
      </button>

      {open && (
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
              {wallet.trial ? (
                <p className="mt-1 text-[12.5px] text-[var(--sp-muted)]">
                  <span className="mr-1.5 rounded-full bg-[var(--sp-amber-bg)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--sp-amber-dark)]">{tx("Bản dùng thử")}</span>
                  {wallet.expires_at ? tx("đến {0}", [formatDate(wallet.expires_at)]) : ""}
                </p>
              ) : (
                wallet.expires_at && (
                  <p className="mt-1 text-[12.5px] text-[var(--sp-muted)]">
                    {tx("Dùng đến {0} · đã mua {1} gói", [formatDate(wallet.expires_at), wallet.purchases])}
                  </p>
                )
              )}
            </div>
            <button
              type="button"
              aria-label={tx("Đóng")}
              onClick={close}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--sp-line)] text-[var(--sp-text-2)]"
            >
              <IconX size={16} />
            </button>
          </div>

          {notice && (
            <p
              role={notice.tone === "error" ? "alert" : "status"}
              className={`mt-3 rounded-xl px-3 py-2 text-[13px] font-semibold ${
                notice.tone === "error" ? "bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]" : "bg-emerald-50 text-emerald-800"
              }`}
            >
              {notice.text}
            </p>
          )}
          {wallet.trial && (
            <p className="mt-3 rounded-xl border border-[var(--sp-amber-line)] bg-[var(--sp-amber-bg)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--sp-amber-dark)]">
              {tx("Dùng thử: 1 môn, 1 file tối đa {0} MB và {1} trang, tối đa {2} buổi. Chưa có flashcard và mindmap.", [
                wallet.trial_limits?.file_mb ?? 20,
                wallet.trial_limits?.pages ?? 30,
                wallet.trial_limits?.sessions ?? 5,
              ])}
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
                      <button
                        type="button"
                        disabled={full}
                        onClick={() => {
                          close();
                          setShop({ addonFor: subject.exam_plan_id });
                        }}
                        className="shrink-0 py-1 text-[13px] font-bold text-[var(--sp-peri-dark)] disabled:cursor-not-allowed disabled:text-[var(--sp-soft)]"
                      >
                        {full ? tx("Đã nạp tối đa") : tx("Nạp thêm")}
                      </button>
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
              setShop({});
            }}
            className="sp-btn-primary mt-4 flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
          >
            {tx("Mua thêm gói")}
          </button>
        </div>
      )}

      {/* Cửa sổ mua gói gắn thẳng vào <body>: thanh trên cùng có backdrop-blur nên "fixed" bên trong nó bị cắt */}
      {shop &&
        createPortal(
        <PurchaseModal
          wallet={wallet}
          addonFor={shop.addonFor}
          initialProduct={shop.product}
          onClose={() => setShop(null)}
          onPaid={(next, nextGain) => {
            setWallet(next);
            setGain(nextGain);
          }}
          onDone={() => {
            setShop(null);
            setOpen(true);
          }}
        />,
          document.body,
        )}
    </div>
  );
}

type Choice = { kind: "pack"; code: Exclude<ProductCode, "addon_100"> } | { kind: "addon" };
type ResultRow = { label: string; before: string; after: string };

function PurchaseModal({
  wallet,
  addonFor,
  initialProduct,
  onClose,
  onPaid,
  onDone,
}: {
  wallet: Wallet;
  addonFor?: string;
  initialProduct?: Exclude<ProductCode, "addon_100">;
  onClose: () => void;
  onPaid: (wallet: Wallet, gain: Gain) => void;
  onDone: () => void;
}) {
  const firstOpen = wallet.subjects.find((item) => item.addons < ADDON_MAX_PER_SUBJECT);
  const [choice, setChoice] = useState<Choice>(addonFor ? { kind: "addon" } : { kind: "pack", code: initialProduct ?? "course_3" });
  const [target, setTarget] = useState<string>(addonFor || firstOpen?.exam_plan_id || "");
  const [quantity, setQuantity] = useState(1);
  const [order, setOrder] = useState<Order | null>(null);
  const [result, setResult] = useState<{ text: string; rows: ResultRow[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const snapshot = useRef<Wallet>(wallet);

  const subject = wallet.subjects.find((item) => item.exam_plan_id === target);
  const room = subject ? ADDON_MAX_PER_SUBJECT - subject.addons : 0;
  const qty = Math.max(1, Math.min(quantity, Math.max(room, 1)));
  const pack = choice.kind === "pack" ? PRODUCTS.find((item) => item.code === choice.code)! : null;

  const request: OrderRequest | null =
    choice.kind === "pack" ? { product: choice.code } : subject && room > 0 ? { product: "addon_100", exam_plan_id: subject.exam_plan_id, quantity: qty } : null;
  const amount = pack ? pack.price : ADDON_PRICE * qty;
  const itemLabel = pack ? tx(pack.name) : tx("{0} gói nạp · {1}", [qty, subject?.name ?? ""]);
  const gets = pack
    ? tx("+{0} lượt tạo môn, dùng trong 6 tháng", [pack.credits])
    : tx("+{0} trang, +{1} file, +{2} buổi cho môn {3}", [ADDON_STEP.pages * qty, ADDON_STEP.files * qty, ADDON_STEP.sessions * qty, subject?.name ?? ""]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const finish = useCallback(async () => {
    const before = snapshot.current;
    const next = await fetchWallet();
    if (!next) return;
    if (choice.kind === "pack") {
      const added = next.credits - before.credits;
      setResult({
        text: tx("Đã cộng {0} lượt tạo môn và gia hạn tất cả lượt còn lại thêm 6 tháng kể từ hôm nay.", [added]),
        rows: [
          { label: tx("Lượt tạo môn"), before: String(before.credits), after: String(next.credits) },
          { label: tx("Hạn dùng"), before: formatDate(before.expires_at) || "—", after: formatDate(next.expires_at) },
        ],
      });
      onPaid(next, { credits: added });
    } else {
      const old = before.subjects.find((item) => item.exam_plan_id === target);
      const now = next.subjects.find((item) => item.exam_plan_id === target);
      const b = old?.limit ?? limitsWith(0);
      const a = now?.limit ?? b;
      setResult({
        text: tx("Đã nâng hạn mức cho môn {0}. Áp dụng ngay, không cần tạo lại môn.", [now?.name ?? ""]),
        rows: [
          { label: tx("Trang"), before: String(b.pages), after: String(a.pages) },
          { label: tx("File"), before: String(b.files), after: String(a.files) },
          { label: tx("Buổi học"), before: String(b.sessions), after: String(a.sessions) },
        ],
      });
      onPaid(next, { subjectId: target });
    }
    setOrder((current) => (current ? { ...current, status: "paid" } : current));
  }, [choice.kind, onPaid, target]);

  // Hỏi trạng thái đơn vài giây một lần; máy chủ cấp quyền khi webhook báo tiền vào
  useEffect(() => {
    if (!order || order.status !== "pending" || BILLING_DEMO) return;
    const timer = window.setInterval(async () => {
      const latest = await fetchOrder(order.code).catch(() => null);
      if (!latest) return;
      if (latest.status === "paid") {
        window.clearInterval(timer);
        await finish();
      } else if (latest.status !== "pending") {
        window.clearInterval(timer);
        setOrder(latest);
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [order, finish]);

  const pay = async () => {
    if (!request) return;
    setBusy(true);
    setError("");
    snapshot.current = wallet;
    try {
      const created = await createOrder(request);
      // Chạy trên máy (BILLING_ALLOW_SIMULATE=true): bỏ qua QR, coi như đã nhận tiền. Trên hosting thì hiện QR.
      if (BILLING_DEMO || created.simulate) {
        await simulatePaid(created.code);
        setOrder(created);
        await finish();
      } else {
        setOrder(created);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  };

  const locked = Boolean(order);
  const pick = (next: Choice) => !locked && setChoice(next);

  const selectedCard = "border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] shadow-[4px_4px_0_var(--sp-pink)]";
  const idleCard = "border-[#e4dde9] bg-white hover:border-[#b9a9c9]";

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(36,18,58,0.45)] p-3" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="purchase-title"
        className="flex max-h-[92vh] w-full max-w-[1000px] flex-col overflow-hidden rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-white shadow-[8px_8px_0_var(--sp-purple-deep)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--sp-line)] px-6 py-4">
          <h2 id="purchase-title" className="font-[family-name:var(--font-sp-display)] text-[26px] text-[var(--sp-purple-deep)]">
            {tx("Mua gói")}
          </h2>
          <button type="button" aria-label={tx("Đóng")} onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--sp-line)] text-[var(--sp-text-2)]">
            <IconX size={16} />
          </button>
        </div>

        <div className="grid gap-5 overflow-y-auto px-6 py-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex flex-col gap-4">
            <div role="radiogroup" aria-label={tx("Chọn gói")} className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {PRODUCTS.map((item) => {
                const on = choice.kind === "pack" && choice.code === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={locked && !on}
                    onClick={() => pick({ kind: "pack", code: item.code as Exclude<ProductCode, "addon_100"> })}
                    className={`relative flex min-h-[150px] flex-col items-start gap-1 rounded-[18px] border-2 px-4 py-3.5 text-left transition disabled:opacity-50 ${on ? selectedCard : idleCard}`}
                  >
                    <Tick on={on} />
                    {item.badge && (
                      <span className="absolute -top-3 left-3.5 rounded-[10px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--sp-purple-deep)]">
                        {tx(item.badge)}
                      </span>
                    )}
                    <span className="mt-1 text-[14.5px] font-bold text-[var(--sp-ink)]">{tx(item.name)}</span>
                    <span className={`font-[family-name:var(--font-sp-display)] text-[28px] leading-tight ${on ? "text-[var(--sp-pink)]" : "text-[var(--sp-purple)]"}`}>{formatVnd(item.price)}</span>
                    <span className="text-[12.5px] text-[var(--sp-muted)]">{tx("{0} mỗi môn", [formatVnd(item.perCourse)])}</span>
                    {item.save > 0 && <span className="mt-auto text-[12px] font-bold text-emerald-700">{tx("Tiết kiệm {0}", [formatVnd(item.save)])}</span>}
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={choice.kind === "addon"}
                disabled={(locked && choice.kind !== "addon") || !firstOpen}
                onClick={() => {
                  pick({ kind: "addon" });
                  if (!subject || room <= 0) setTarget(firstOpen?.exam_plan_id || "");
                }}
                className={`relative flex min-h-[150px] flex-col items-start gap-1 rounded-[18px] border-2 px-4 py-3.5 text-left transition disabled:opacity-50 ${
                  choice.kind === "addon" ? selectedCard : `${idleCard} border-dashed`
                }`}
              >
                <Tick on={choice.kind === "addon"} />
                <span className="mt-1 pr-6 text-[14.5px] font-bold text-[var(--sp-ink)]">{tx("Nạp thêm cho 1 môn")}</span>
                <span className={`font-[family-name:var(--font-sp-display)] text-[28px] leading-tight ${choice.kind === "addon" ? "text-[var(--sp-pink)]" : "text-[var(--sp-purple)]"}`}>
                  {formatVnd(ADDON_PRICE)}
                </span>
                <span className="text-[12.5px] leading-snug text-[var(--sp-muted)]">{tx("+100 trang, +2 file, +25 buổi cho môn bạn chọn")}</span>
                <span className="mt-auto text-[12px] font-bold text-emerald-700">
                  {firstOpen ? tx("Tối đa 2 gói mỗi môn") : tx("Chưa có môn để nạp")}
                </span>
              </button>
            </div>

            {choice.kind === "addon" ? (
              <section className="rounded-[20px] border border-[var(--sp-line)] bg-[var(--sp-paper)] px-4 py-4" aria-labelledby="addon-for">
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
                        disabled={full || locked}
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
                      disabled={count > room || locked}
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
              <section className="rounded-[20px] border border-[var(--sp-line)] bg-[var(--sp-paper)] px-4 py-4" aria-labelledby="feat-title">
                <h3 id="feat-title" className="text-[14.5px] font-bold text-[var(--sp-ink)]">
                  {tx("Mỗi môn bạn mua đều có đủ")}
                </h3>
                <ul className="mt-2.5 grid gap-x-5 gap-y-2 sm:grid-cols-2">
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
              </section>
            )}
          </div>

          <aside className="flex flex-col gap-2.5 rounded-[20px] border-2 border-[var(--sp-purple-deep)] p-4">
            <p className="text-[15px] font-bold text-[var(--sp-ink)]">{tx("Đơn hàng")}</p>
            <div className="flex justify-between gap-3 text-[13.5px]">
              <span>{itemLabel}</span>
              <b className="whitespace-nowrap">{formatVnd(amount)}</b>
            </div>
            <p className="text-[12.5px] text-[var(--sp-muted)]">{gets}</p>
            <div className="h-px bg-[var(--sp-line)]" />
            <div className="flex justify-between text-[17px] font-bold">
              <span>{tx("Tổng")}</span>
              <span className="text-[var(--sp-pink)]">{formatVnd(amount)}</span>
            </div>

            {error && <p role="alert" className="text-[13px] font-semibold text-[var(--sp-red-dark)]">{error}</p>}

            {!order && (
              <button
                type="button"
                disabled={!request || busy}
                onClick={pay}
                className="mt-auto flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                {busy ? tx("Đang xử lý...") : tx("Thanh toán {0}", [formatVnd(amount)])}
              </button>
            )}

            {order && order.status === "pending" && (
              <div className="mt-1 flex flex-col gap-2.5">
                <div className="flex items-center gap-3">
                  {order.qr_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={order.qr_url} alt={tx("Mã QR chuyển khoản")} width={96} height={96} className="h-24 w-24 shrink-0 rounded-[10px] border-2 border-[var(--sp-purple-deep)] object-contain" />
                  ) : (
                    <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-[10px] border-2 border-[var(--sp-purple-deep)] text-[11px] font-semibold text-[var(--sp-muted)]">QR</div>
                  )}
                  <div className="text-[12.5px] leading-relaxed">
                    <p>
                      {tx("Nội dung:")} <b>{order.code}</b>
                    </p>
                    <p className="font-semibold text-[var(--sp-pink-dark)]">{tx("Đang chờ ngân hàng xác nhận...")}</p>
                  </div>
                </div>
                <p className="text-[12px] leading-snug text-[var(--sp-muted)]">{tx("Chuyển đúng số tiền và nội dung. Quyền được cấp tự động khi tiền vào.")}</p>
                {(BILLING_DEMO || order.simulate) && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await simulatePaid(order.code);
                        await finish();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
                      }
                    }}
                    className="flex h-10 w-full items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white text-[13px] font-bold text-[var(--sp-purple-deep)]"
                  >
                    {tx("Giả lập: đã nhận tiền")}
                  </button>
                )}
                <button type="button" onClick={() => setOrder(null)} className="self-center py-1 text-[13px] font-bold text-[var(--sp-peri-dark)]">
                  {tx("Huỷ đơn")}
                </button>
              </div>
            )}

            {order && (order.status === "expired" || order.status === "review") && (
              <p role="alert" className="rounded-xl bg-[var(--sp-amber-bg)] px-3 py-2 text-[13px] font-semibold text-[var(--sp-amber-dark)]">
                {order.status === "expired"
                  ? tx("Đơn đã hết hạn. Nếu bạn đã chuyển khoản, hãy liên hệ hỗ trợ kèm mã đơn.")
                  : tx("Giao dịch cần kiểm tra thủ công (sai số tiền hoặc nội dung). Nhóm sẽ xử lý và báo qua email.")}
              </p>
            )}

            {result && (
              <>
                <div className="flex flex-col gap-2 rounded-[14px] border-[1.5px] border-emerald-700 bg-emerald-50 px-3.5 py-3">
                  <p className="font-bold text-emerald-900">{tx("Thanh toán thành công")}</p>
                  <p className="text-[12.5px] leading-snug text-emerald-900">{result.text}</p>
                  {result.rows.map((row) => (
                    <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-[10px] bg-white px-2.5 py-1.5 text-[13px]">
                      <span className="text-[var(--sp-text-2)]">{row.label}</span>
                      <span className="whitespace-nowrap font-bold">
                        <span className="text-[var(--sp-soft)] line-through">{row.before}</span> → <span className="text-emerald-700">{row.after}</span>
                      </span>
                    </div>
                  ))}
                  <p className="text-[12px] text-emerald-900">{tx("Hoá đơn đã được gửi vào Gmail của bạn.")}</p>
                </div>
                <button
                  type="button"
                  onClick={onDone}
                  className="mt-auto flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-emerald-500 text-[14.5px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                >
                  {tx("Xem gói của bạn")}
                </button>
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute right-3 top-3 h-[22px] w-[22px] rounded-full border-2 ${
        on ? "border-[var(--sp-pink)] bg-[var(--sp-pink)] shadow-[inset_0_0_0_4px_white]" : "border-[#d9d0e3] bg-white"
      }`}
    />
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
  ["Dùng trong 6 tháng", "kể từ khi mua"],
];
