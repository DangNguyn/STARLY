"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IconCheck, IconX } from "@/components/icons";
import PaymentThanks from "@/components/payment-thanks";
import { VoucherToggle, useVouchers } from "@/components/voucher-toggle";
import { SaleBanner, SaleCard } from "@/components/sale-ui";
import { tx } from "@/lib/i18n";
import {
  PRODUCTS,
  onSaleEnd,
  priceOf,
  saleOn,
  TRIAL_DAYS,
  claimOrder,
  clearPurchaseIntent,
  createOrder,
  fetchOrder,
  fetchWallet,
  peekPurchaseIntent,
  redeemCode,
  simulatePaid,
  TRIAL_LIMITS,
  formatVnd,
  type Order,
  type ProductCode,
  type PurchaseIntent,
  type RedeemResult,
} from "@/lib/billing";

/*
 * Màn chọn gói bắt buộc sau khi đăng nhập, cho tới khi tài khoản có quyền truy cập.
 */

type Pack = Exclude<ProductCode, "addon_100">;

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

const CODE_PATTERN = /^[A-Z0-9]{6}$/;

export default function PurchaseGate({
  onAccessGranted,
  onSignOut,
  onClose,
}: {
  onAccessGranted: () => void | Promise<void>;
  onSignOut: () => void;
  /* Có thì hiện nút ✕ để thoát (bật Cộng đồng: quay về Cộng đồng, không bắt buộc mua) */
  onClose?: () => void;
}) {
  // Nhập mã thành công: hiện thông báo trước, bấm nút mới vào học (06/12/2026)
  const [redeemOk, setRedeemOk] = useState<RedeemResult | null>(null);
  const [pack, setPack] = useState<Pack>("course_3");
  const [, redrawAtSaleEnd] = useState(0);
  useEffect(() => onSaleEnd(() => redrawAtSaleEnd((n) => n + 1)), []); // 0h 13/12: tự về giá thường
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [payError, setPayError] = useState("");
  const [busy, setBusy] = useState(false);
  const paid = order?.status === "paid";
  const intentHandled = useRef(false);
  const vouchers = useVouchers();
  const [voucherWanted, setVoucherWanted] = useState(false);
  const voucherOn = voucherWanted && vouchers.count > 0;

  // Popup "Starly cảm ơn bạn đã thanh toán!"; granted = gói đã mở sẵn (bấm nút là vào học)
  const [thanks, setThanks] = useState<{ granted: boolean } | null>(null);
  const markPaid = useCallback(async (current: Order) => {
    setOrder({ ...current, status: "paid" });
    try {
      const wallet = await fetchWallet();
      setThanks({ granted: Boolean(wallet?.has_access) });
      if (!wallet?.has_access) {
        setPayError(tx("Nhập mã kích hoạt đã gửi vào Gmail để mở gói."));
      }
    } catch (error) {
      setPayError(error instanceof Error ? error.message : tx("Không kiểm tra được trạng thái gói."));
    }
  }, []);

  // Hỏi trạng thái đơn vài giây một lần trong lúc chờ chuyển khoản
  useEffect(() => {
    if (!order || order.status !== "pending" || order.simulate) return;
    const timer = window.setInterval(async () => {
      try {
        const latest = await fetchOrder(order.code);
        if (latest.status === "paid") {
          window.clearInterval(timer);
          await markPaid(latest);
        } else if (latest.status !== "pending") {
          window.clearInterval(timer);
          setOrder(latest);
        }
      } catch (error) {
        window.clearInterval(timer);
        setPayError(error instanceof Error ? error.message : tx("Không kiểm tra được trạng thái thanh toán."));
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [order, markPaid]);

  // Chọn gói → bấm "Thanh toán" mới tạo đơn và hiện QR (demo duyệt 03/12/2026)
  const pay = async () => {
    setBusy(true);
    setPayError("");
    try {
      setOrder(await createOrder({ product: pack, use_voucher: voucherOn || undefined }));
    } catch (error) {
      setPayError(error instanceof Error ? error.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  };
  const currentPack = PRODUCTS.find((item) => item.code === pack);
  const amount = (currentPack ? priceOf(currentPack).price : 0) - (voucherOn ? vouchers.value : 0);

  // Hoàn tất các lựa chọn đã lưu ở phiên bản trước, gồm đơn đã thanh toán trước đăng nhập.
  useEffect(() => {
    const saved = peekPurchaseIntent();
    if (!saved || intentHandled.current) return;
    intentHandled.current = true;
    let active = true;
    const finishSavedIntent = async (intent: PurchaseIntent) => {
      setBusy(true);
      setPayError("");
      try {
        if (intent.kind === "pack") {
          setPack(intent.product);
          clearPurchaseIntent();
          return;
        }
        if (intent.kind === "claim") {
          await claimOrder(intent.code, intent.token);
        } else {
          await redeemCode(intent.code);
        }
        const wallet = await fetchWallet();
        if (!wallet?.has_access) throw new Error(tx("Chưa nhận được quyền truy cập sau khi xử lý lựa chọn đã lưu."));
        clearPurchaseIntent();
        await onAccessGranted();
      } catch (error) {
        if (active) setPayError(error instanceof Error ? error.message : tx("Không thể hoàn tất lựa chọn đã lưu."));
      } finally {
        if (active) setBusy(false);
      }
    };
    void finishSavedIntent(saved);
    return () => {
      active = false;
    };
  }, [onAccessGranted]);

  const submitCode = async () => {
    const value = code.trim().toUpperCase();
    if (!value) return setCodeError(tx("Nhập mã kích hoạt hoặc mã dùng thử trước."));
    if (!CODE_PATTERN.test(value)) return setCodeError(tx("Mã không đúng. Xem lại mã trong Gmail (dạng 6 ký tự)."));
    setBusy(true);
    setCodeError("");
    try {
      const result = await redeemCode(value);
      const wallet = await fetchWallet();
      if (!wallet?.has_access) throw new Error(tx("Mã đã nhận nhưng chưa mở được quyền truy cập. Hãy tải lại gói."));
      setCode("");
      setRedeemOk(result);
    } catch (error) {
      // Mã đã kích hoạt ở lần trước (vd lần trước bị kẹt ở màn này): tài khoản đã có quyền thì vào luôn
      const wallet = await fetchWallet().catch(() => null);
      if (wallet?.has_access) {
        await onAccessGranted();
        return;
      }
      setCodeError(error instanceof Error ? error.message : tx("Không kích hoạt được mã."));
    } finally {
      setBusy(false);
    }
  };

  const selected = PRODUCTS.find((item) => item.code === pack)!;

  return (
    <>
        {redeemOk && (
          <PaymentThanks
            badge={tx("Kích hoạt thành công")}
            heading={redeemOk.kind === "trial" ? [tx("Bản dùng thử"), tx("đã được mở!")] : [tx("Gói của bạn"), tx("đã được mở!")]}
            detail={
              redeemOk.kind === "trial"
                ? tx("Bạn có {0} lượt tạo môn, dùng trong {1} ngày. Tạo môn đầu tiên để AI soạn lộ trình cho bạn nhé.", [redeemOk.credits, TRIAL_DAYS])
                : tx("Đã cộng {0} lượt tạo môn, bạn đang có {1} lượt.", [redeemOk.added, redeemOk.credits])
            }
            cta={tx("Bắt đầu học")}
            onClose={() => {
              setRedeemOk(null);
              void onAccessGranted();
            }}
          />
        )}
        {thanks && (
          <PaymentThanks
            detail={
              thanks.granted
                ? tx("{0} đã được kích hoạt. Hoá đơn đã gửi vào Gmail của bạn.", [tx(selected.name)])
                : tx("Mã kích hoạt {0} đã được gửi vào Gmail của bạn, kèm hoá đơn.", [tx(selected.name)])
            }
            cta={thanks.granted ? tx("Bắt đầu học") : tx("Nhập mã để bắt đầu học")}
            onClose={() => {
              const granted = thanks.granted;
              setThanks(null);
              if (granted) void onAccessGranted();
            }}
          />
        )}
        <div className="fixed inset-0 z-[70] overflow-y-auto bg-[rgba(61,63,143,0.42)] backdrop-blur-[7px]">
          {onClose && (
            <button
              type="button"
              aria-label={tx("Đóng")}
              onClick={onClose}
              className="fixed right-4 top-4 z-[71] flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-white text-[22px] font-bold leading-none text-[var(--sp-purple-deep)] shadow-[3px_3px_0_var(--sp-purple-deep)] hover:bg-[var(--sp-lav)]"
            >
              ✕
            </button>
          )}
          <div role="dialog" aria-modal="true" aria-labelledby="gate-title" className="mx-auto flex min-h-full w-full max-w-[1180px] flex-col justify-center gap-4 px-4 py-8">
            <div className="text-center text-white">
              <h1 id="gate-title" className="font-[family-name:var(--font-sp-display)] text-[30px] leading-tight sm:text-[34px]">
                {tx("Chọn gói để bắt đầu ôn thi với STARLY")}
              </h1>
              <p className="mt-1.5 text-[15px] opacity-95">{tx("Tài khoản cần có gói đang hoạt động hoặc mã dùng thử để mở khóa các tính năng.")}</p>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
              <section className="flex flex-col gap-3.5 rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-white p-5 shadow-[6px_6px_0_var(--sp-purple-deep)] sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[14px] font-bold text-[var(--sp-peri)]">{tx("Mua theo môn")}</p>
                  <p className="text-[13px] text-[var(--sp-muted)]">{tx("Mua càng nhiều môn, giá mỗi môn càng rẻ")}</p>
                </div>

                {saleOn() && <SaleBanner />}

                <div role="radiogroup" aria-label={tx("Chọn gói")} className="grid gap-3 sm:grid-cols-3">
                  {PRODUCTS.map((item) => {
                    const priced = priceOf(item);
                    const on = item.code === pack;
                    if (priced.was !== null)
                      return (
                        <SaleCard
                          key={item.code}
                          item={item}
                          on={on}
                          disabled={paid && !on}
                          onPick={() => {
                            if (paid) return;
                            setPack(item.code as Pack);
                            if (order?.status === "pending") setOrder(null);
                          }}
                        />
                      );
                    return (
                      <button
                        key={item.code}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={paid && !on}
                        onClick={() => {
                          if (paid) return;
                          setPack(item.code as Pack);
                          if (order?.status === "pending") setOrder(null);
                        }}
                        className={`relative flex min-h-[118px] flex-col items-start gap-0.5 rounded-[18px] border-2 p-3.5 text-left transition disabled:opacity-45 ${
                          on
                            ? "border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] shadow-[4px_4px_0_var(--sp-pink)]"
                            : "border-[var(--sp-purple-deep)] bg-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                        }`}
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
                </div>

                {!order && (
                  <>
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

                <div className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-[#b9a9c9] px-3.5 py-2.5">
                  <span className="shrink-0 rounded-[10px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-amber-bg)] px-2.5 py-1 text-[13px] font-bold">+29.000đ</span>
                  <p className="text-[13px] leading-snug text-[#4a3b5e]">
                    <b>{tx("Gói nạp thêm cho 1 môn:")}</b> {tx("+100 trang, +2 file, +25 buổi. Tối đa 2 lần mỗi môn, mua trong web sau khi đăng nhập.")}
                  </p>
                </div>

                <VoucherToggle checked={voucherOn} onChange={setVoucherWanted} count={vouchers.count} value={vouchers.value} disabled={busy} />
                {payError && (
                  <p role="alert" className="text-[13px] font-semibold text-[var(--sp-red-dark)]">
                    {payError}
                  </p>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={pay}
                  className="mt-auto flex h-[52px] w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-[16px] font-extrabold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] transition hover:-translate-y-0.5 disabled:opacity-60"
                >
                  {busy ? tx("Đang tạo mã QR...") : tx("Thanh toán {0}", [formatVnd(amount)])}
                </button>
                  </>
                )}

                {order && order.status === "pending" && (
                  <div className="flex flex-1 flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-5 rounded-[18px] bg-[#f4f1fb] p-4">
                      {order.qr_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={order.qr_url} alt={tx("Mã QR chuyển khoản")} width={168} height={168} className="h-[168px] w-[168px] shrink-0 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white object-contain" />
                      ) : (
                        <div className="flex h-[168px] w-[168px] shrink-0 items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white text-[12px] font-semibold text-[var(--sp-muted)]">QR</div>
                      )}
                      <div className="min-w-0 text-[14.5px] leading-relaxed">
                        <p className="text-[17px] font-bold">{tx("Quét mã để chuyển khoản")}</p>
                        <p>
                          {tx("Gói:")} <b>{tx(selected.name)}</b>
                        </p>
                        <p>
                          {tx("Số tiền:")} <b>{formatVnd(order.amount)}</b>
                        </p>
                        <p>
                          {tx("Nội dung:")} <b>{order.code}</b>
                        </p>
                        <p className="text-[13px] text-[var(--sp-muted)]">                        {tx("Đơn giữ trong 30 phút. Chuyển đúng số tiền và nội dung để kích hoạt tự động.")}</p>
                      </div>
                    </div>
                    <p className="flex items-center gap-2 text-[14px] font-semibold text-[var(--sp-pink-dark)]">
                      <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--sp-pink)]" />
                      {tx("Đang chờ ngân hàng xác nhận...")}
                    </p>
                    <div className="mt-auto flex flex-col gap-1">
                      {order.simulate && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const activation = await simulatePaid(order.code);
        if (activation) await redeemCode(activation);
                              await markPaid({ ...order, status: "paid" });
                            } catch (error) {
                              setPayError(error instanceof Error ? error.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
                            }
                          }}
                          className="flex h-11 w-full items-center justify-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-white text-[14px] font-bold text-[var(--sp-purple-deep)] shadow-[3px_3px_0_var(--sp-purple-deep)]"
                        >
                          {tx("Chạy thử: ngân hàng báo đã nhận tiền")}
                        </button>
                      )}
                      {payError && (
                        <p role="alert" className="text-[13px] font-semibold text-[var(--sp-red-dark)]">
                          {payError}
                        </p>
                      )}
                      <button type="button" onClick={() => setOrder(null)} className="self-center py-2 text-[14px] font-semibold text-[var(--sp-purple)] underline">
                        {tx("Chọn gói khác")}
                      </button>
                    </div>
                  </div>
                )}

                {order && (order.status === "expired" || order.status === "review") && (
                  <div className="flex flex-1 flex-col gap-3">
                    <p role="alert" className="rounded-2xl bg-[var(--sp-amber-bg)] px-4 py-3 text-[14px] font-semibold text-[var(--sp-amber-dark)]">
                      {order.status === "expired"
                        ? tx("Đơn đã hết hạn. Nếu bạn đã chuyển khoản, hãy liên hệ hỗ trợ kèm mã đơn {0}.", [order.code])
                        : tx("Giao dịch cần kiểm tra thủ công (sai số tiền hoặc nội dung). Liên hệ hỗ trợ kèm mã đơn {0}.", [order.code])}
                    </p>
                    <button
                      type="button"
                      onClick={() => setOrder(null)}
                      className="self-start py-1 text-[14px] font-semibold text-[var(--sp-purple)] underline"
                    >
                      {tx("Chọn gói khác")}
                    </button>
                  </div>
                )}

                {paid && (
                  <div className="flex flex-1 flex-col gap-3">
                    <div className="flex flex-col gap-2 rounded-[18px] border-2 border-emerald-700 bg-emerald-50 p-4">
                      <p className="text-[18px] font-bold text-emerald-900">{tx("Thanh toán thành công")}</p>
                      <p className="text-[14.5px] leading-relaxed text-emerald-900">
                        {tx("Nhập mã kích hoạt trong Gmail để mở gói.")}
                      </p>
                      <p className="text-[12.5px] text-emerald-800">{tx("Mã đơn {0}. Hoá đơn đã gửi vào Gmail.", [order?.code ?? ""])}</p>
                    </div>
                    <button
                      type="button"
                      disabled
                      className="mt-auto flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-emerald-500 text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                    >
                      {tx("Chờ kích hoạt gói")}
                    </button>
                  </div>
                )}
              </section>

              <section className="flex flex-col gap-3 rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-white p-5 shadow-[6px_6px_0_var(--sp-purple-deep)] sm:p-6">
                <div className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/pilot-wave.png" alt="" width={56} height={58} className="h-auto w-14 shrink-0" />
                  <div>
                    <p className="text-[14px] font-bold text-emerald-700">{tx("Bản dùng thử")}</p>
                    <p className="font-[family-name:var(--font-sp-display)] text-[28px] leading-tight text-[var(--sp-purple)]">{tx("Miễn phí {0} ngày", [TRIAL_DAYS])}</p>
                  </div>
                </div>
                <p className="text-[13px] leading-snug text-[var(--sp-muted)]">{tx("Học thử trọn một vòng: bài học, câu hỏi, kiểm tra, làm lại và bài tổng hợp.")}</p>

                <div>
                  {TRIAL_ROWS.map(([label, value, ok]) => (
                    <div key={label} className="grid min-h-[33px] grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-2 border-b border-dashed border-[#e4dde9] text-[13.5px]">
                      <span className={`flex h-[18px] w-[18px] items-center justify-center rounded-full ${ok ? "bg-emerald-500 text-white" : "bg-[#e4dde9] text-[var(--sp-muted)]"}`}>
                        {ok ? <IconCheck size={12} /> : <IconX size={11} />}
                      </span>
                      <span className={ok ? "" : "text-[var(--sp-muted)] line-through"}>{tx(label)}</span>
                      <span className={`text-right font-bold ${ok ? "text-emerald-700" : "text-[var(--sp-muted)]"}`}>{tx(value)}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-auto flex flex-col gap-2">
                  <label htmlFor="trial-code" className="text-[14px] font-semibold">
                    {tx("Nhập mã kích hoạt (trong Gmail) hoặc mã dùng thử")}
                  </label>
                  <div className="flex gap-2.5">
                    <input
                      id="trial-code"
                      value={code}
                      onChange={(event) => {
                        setCode(event.target.value.toUpperCase());
                        setCodeError("");
                      }}
                      onKeyDown={(event) => event.key === "Enter" && void submitCode()}
                      placeholder="VD: THU7NG"
                      autoComplete="off"
                      className="h-[46px] min-w-0 flex-1 rounded-xl border-2 border-[var(--sp-purple-deep)] px-3 text-[15px] font-semibold uppercase tracking-wider text-[var(--sp-purple-deep)] outline-none focus:shadow-[0_0_0_3px_#c9d3fb]"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void submitCode()}
                      className="flex h-[46px] items-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] px-4 text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                    >
                      {tx("Kích hoạt")}
                    </button>
                  </div>
                  {codeError && (
                    <p role="alert" className="text-[13px] font-semibold text-[var(--sp-red-dark)]">
                      {codeError}
                    </p>
                  )}
                  <p className="text-[12.5px] text-[var(--sp-muted)]">{tx("Mỗi tài khoản dùng thử 1 lần. Muốn học tiếp thì mua gói môn.")}</p>
                </div>
              </section>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-4 text-center text-[14.5px] text-white">
              <span>
                {tx("Đã có gói hoặc đã kích hoạt mã?")}{" "}
                <button type="button" onClick={() => void onAccessGranted()} className="px-0.5 py-1.5 font-bold underline">
                  {tx("Tải lại quyền truy cập")}
                </button>
              </span>
              <button type="button" onClick={onSignOut} className="px-0.5 py-1.5 font-bold underline">
                {tx("Đăng xuất")}
              </button>
            </div>
          </div>
        </div>
    </>
  );
}
