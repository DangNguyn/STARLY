"use client";

import { useCallback, useEffect, useState } from "react";
import { IconCheck, IconX } from "@/components/icons";
import { tx } from "@/lib/i18n";
import {
  BILLING_DEMO,
  PRODUCTS,
  TRIAL_DAYS,
  createGuestOrder,
  fetchGuestOrder,
  simulateGuestPaid,
  type GuestOrder,
  TRIAL_LIMITS,
  formatVnd,
  peekPurchaseIntent,
  savePurchaseIntent,
  clearPurchaseIntent,
  type ProductCode,
  type PurchaseIntent,
} from "@/lib/billing";

/*
 * Khung mua gói / dùng thử phủ mờ lên màn đăng nhập.
 * Chưa đăng nhập nên chưa thanh toán ở đây: lưu lựa chọn (gói hoặc mã dùng thử) vào trình duyệt,
 * người dùng đăng nhập xong thì PlanWallet mở đúng gói đó để thanh toán / kích hoạt mã.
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

const CODE_PATTERN = /^SP-[A-Z0-9]{5}$/;

export default function PurchaseGate() {
  const [open, setOpen] = useState(true);
  const [pack, setPack] = useState<Pack>("course_3");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [chosen, setChosen] = useState<PurchaseIntent | null>(null);
  const [order, setOrder] = useState<GuestOrder | null>(null);
  const [payError, setPayError] = useState("");
  const [busy, setBusy] = useState(false);
  const paid = order?.status === "paid";

  // Tiền vào: lưu đơn để đăng nhập xong nhận (cộng lượt vào đúng tài khoản)
  const markPaid = useCallback(
    (current: GuestOrder) => {
      setOrder({ ...current, status: "paid" });
      const intent: PurchaseIntent = { kind: "claim", product: pack, code: current.code, token: current.claim_token };
      savePurchaseIntent(intent);
      setChosen(intent);
    },
    [pack],
  );

  // Hỏi trạng thái đơn vài giây một lần trong lúc chờ chuyển khoản
  useEffect(() => {
    if (!order || order.status !== "pending" || BILLING_DEMO) return;
    const timer = window.setInterval(async () => {
      const latest = await fetchGuestOrder(order.code, order.claim_token).catch(() => null);
      if (!latest) return;
      if (latest.status === "paid") {
        window.clearInterval(timer);
        markPaid(order);
      } else if (latest.status !== "pending") {
        window.clearInterval(timer);
        setOrder({ ...order, status: latest.status });
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [order, markPaid]);

  const startPay = async () => {
    setBusy(true);
    setPayError("");
    try {
      const created = await createGuestOrder(pack);
      // Chạy trên máy (BILLING_ALLOW_SIMULATE=true): bỏ qua QR, coi như đã nhận tiền. Trên hosting thì hiện QR.
      if (BILLING_DEMO || created.simulate) {
        await simulateGuestPaid(created.code, created.claim_token);
        markPaid(created);
      } else {
        setOrder(created);
      }
    } catch (error) {
      setPayError(error instanceof Error ? error.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  };

  // Đã chọn gói/mã trước đó (vd: tải lại trang) thì hiện dải nhắc thay vì mở lại khung
  useEffect(() => {
    const saved = peekPurchaseIntent();
    if (!saved) return;
    const timer = window.setTimeout(() => {
      setChosen(saved);
      setOpen(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const choose = (intent: PurchaseIntent) => {
    savePurchaseIntent(intent);
    setChosen(intent);
    setOpen(false);
  };

  const submitCode = () => {
    const value = code.trim().toUpperCase();
    if (!value) return setCodeError(tx("Nhập mã dùng thử trước."));
    if (!CODE_PATTERN.test(value)) return setCodeError(tx("Mã không đúng. Xem lại mã trong Gmail (dạng SP-XXXXX)."));
    choose({ kind: "trial", code: value });
  };

  const selected = PRODUCTS.find((item) => item.code === pack)!;
  const chosenPack = chosen && chosen.kind !== "trial" ? PRODUCTS.find((item) => item.code === chosen.product) : null;

  return (
    <>
      {chosen && !open && (
        <div role="status" className="fixed inset-x-3 top-3 z-[70] mx-auto flex max-w-[720px] flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-white px-4 py-2.5 text-[13.5px] shadow-[4px_4px_0_var(--sp-purple-deep)]">
          <span className="font-bold text-[var(--sp-purple-deep)]">
            {chosen.kind === "claim" && chosenPack
              ? tx("Đã thanh toán {0}.", [tx(chosenPack.name)])
              : chosenPack
              ? tx("Đã chọn {0} · {1}.", [tx(chosenPack.name), formatVnd(chosenPack.price)])
              : tx("Mã dùng thử {0} đã lưu.", [chosen.kind === "trial" ? chosen.code : ""])}
          </span>
          <span className="text-[var(--sp-muted)]">
            {chosen.kind === "claim"
              ? tx("Đăng nhập hoặc đăng ký để nhận lượt vào tài khoản.")
              : chosenPack
                ? tx("Đăng nhập hoặc đăng ký, rồi thanh toán ngay sau đó.")
                : tx("Mã sẽ được kích hoạt ngay khi bạn đăng nhập.")}
          </span>
          <span className={`ml-auto gap-3 ${chosen.kind === "claim" ? "hidden" : "flex"}`}>
            <button type="button" onClick={() => setOpen(true)} className="font-bold text-[var(--sp-peri-dark)]">
              {tx("Đổi lựa chọn")}
            </button>
            <button
              type="button"
              onClick={() => {
                clearPurchaseIntent();
                setChosen(null);
              }}
              className="font-bold text-[var(--sp-muted)]"
            >
              {tx("Bỏ")}
            </button>
          </span>
        </div>
      )}

      {!open && !chosen && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-[70] flex h-11 items-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-white px-4 text-[13.5px] font-bold text-[var(--sp-purple-deep)] shadow-[3px_3px_0_var(--sp-purple-deep)]"
        >
          {tx("Xem các gói")}
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-[70] overflow-y-auto bg-[rgba(51,9,74,0.42)] backdrop-blur-[7px]">
          <div role="dialog" aria-modal="true" aria-labelledby="gate-title" className="mx-auto flex min-h-full w-full max-w-[1180px] flex-col justify-center gap-4 px-4 py-8">
            <div className="text-center text-white">
              <h1 id="gate-title" className="font-[family-name:var(--font-sp-display)] text-[30px] leading-tight sm:text-[34px]">
                {tx("Chọn gói để bắt đầu ôn thi với StudyPilot")}
              </h1>
              <p className="mt-1.5 text-[15px] opacity-95">{tx("Mua theo môn, môn nào học môn đó. Có mã dùng thử thì nhập ở khung bên phải.")}</p>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
              <section className="flex flex-col gap-3.5 rounded-[24px] border-2 border-[var(--sp-purple-deep)] bg-white p-5 shadow-[6px_6px_0_var(--sp-purple-deep)] sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[14px] font-bold text-[var(--sp-peri)]">{tx("Mua theo môn")}</p>
                  <p className="text-[13px] text-[var(--sp-muted)]">{tx("Mua càng nhiều môn, giá mỗi môn càng rẻ")}</p>
                </div>

                <div role="radiogroup" aria-label={tx("Chọn gói")} className="grid gap-3 sm:grid-cols-3">
                  {PRODUCTS.map((item) => {
                    const on = item.code === pack;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={Boolean(order) && !on}
                        onClick={() => !order && setPack(item.code as Pack)}
                        className={`relative flex min-h-[118px] flex-col items-start gap-0.5 rounded-[18px] border-2 p-3.5 text-left transition disabled:opacity-45 ${
                          on
                            ? "border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] shadow-[4px_4px_0_var(--sp-pink)]"
                            : "border-[var(--sp-purple-deep)] bg-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                        }`}
                      >
                        {item.badge && (
                          <span className="absolute -top-3 right-3 rounded-[10px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-yellow)] px-2.5 py-0.5 text-[12px] font-bold text-[var(--sp-purple-deep)]">
                            {tx(item.badge)}
                          </span>
                        )}
                        <span className="text-[15px] font-bold text-[var(--sp-ink)]">{tx(item.name)}</span>
                        <span className={`font-[family-name:var(--font-sp-display)] text-[30px] leading-tight ${on ? "text-[var(--sp-pink)]" : "text-[var(--sp-purple)]"}`}>
                          {formatVnd(item.price)}
                        </span>
                        <span className="text-[12.5px] text-[var(--sp-muted)]">{tx("{0} mỗi môn", [formatVnd(item.perCourse)])}</span>
                        <span className="min-h-[18px] text-[12.5px] font-bold text-emerald-700">{item.save > 0 ? tx("Tiết kiệm {0}", [formatVnd(item.save)]) : ""}</span>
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

                {payError && (
                  <p role="alert" className="text-[13px] font-semibold text-[var(--sp-red-dark)]">
                    {payError}
                  </p>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={startPay}
                  className="mt-auto flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_var(--sp-purple-deep)]"
                >
                  {busy ? tx("Đang xử lý...") : tx("Mua {0} · {1}", [tx(selected.name).toLowerCase(), formatVnd(selected.price)])}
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
                        <p className="text-[13px] text-[var(--sp-muted)]">{tx("Đơn giữ trong 30 phút. Chuyển đúng số tiền và nội dung để kích hoạt tự động.")}</p>
                      </div>
                    </div>
                    <p className="flex items-center gap-2 text-[14px] font-semibold text-[var(--sp-pink-dark)]">
                      <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--sp-pink)]" />
                      {tx("Đang chờ ngân hàng xác nhận...")}
                    </p>
                    <div className="mt-auto flex flex-col gap-1">
                      {(BILLING_DEMO || order.simulate) && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await simulateGuestPaid(order.code, order.claim_token);
                              markPaid(order);
                            } catch (error) {
                              setPayError(error instanceof Error ? error.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
                            }
                          }}
                          className="flex h-11 w-full items-center justify-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-white text-[14px] font-bold text-[var(--sp-purple-deep)] shadow-[3px_3px_0_var(--sp-purple-deep)]"
                        >
                          {tx("Giả lập: ngân hàng báo đã nhận tiền")}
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
                    <button type="button" onClick={() => setOrder(null)} className="self-start py-1 text-[14px] font-semibold text-[var(--sp-purple)] underline">
                      {tx("Chọn gói khác")}
                    </button>
                  </div>
                )}

                {paid && (
                  <div className="flex flex-1 flex-col gap-3">
                    <div className="flex flex-col gap-2 rounded-[18px] border-2 border-emerald-700 bg-emerald-50 p-4">
                      <p className="text-[18px] font-bold text-emerald-900">{tx("Thanh toán thành công")}</p>
                      <p className="text-[14.5px] leading-relaxed text-emerald-900">
                        {tx("Đăng nhập hoặc đăng ký để nhận {0} lượt tạo môn của {1}. Lượt được cộng vào tài khoản bạn đăng nhập và dùng trong 6 tháng.", [
                          selected.credits,
                          tx(selected.name),
                        ])}
                      </p>
                      <p className="text-[12.5px] text-emerald-800">{tx("Mã đơn {0}. Hoá đơn gửi vào Gmail sau khi bạn đăng nhập.", [order?.code ?? ""])}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      className="mt-auto flex h-12 w-full items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-emerald-500 text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
                    >
                      {tx("Đăng nhập để nhận gói")}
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
                    {tx("Nhập mã dùng thử")}
                  </label>
                  <div className="flex gap-2.5">
                    <input
                      id="trial-code"
                      value={code}
                      onChange={(event) => {
                        setCode(event.target.value.toUpperCase());
                        setCodeError("");
                      }}
                      onKeyDown={(event) => event.key === "Enter" && submitCode()}
                      placeholder="VD: SP-7K2Q9"
                      autoComplete="off"
                      className="h-[46px] min-w-0 flex-1 rounded-xl border-2 border-[var(--sp-purple-deep)] px-3 text-[15px] font-semibold uppercase tracking-wider text-[var(--sp-purple-deep)] outline-none focus:shadow-[0_0_0_3px_#c9d3fb]"
                    />
                    <button
                      type="button"
                      onClick={submitCode}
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

            <p className="text-center text-[14.5px] text-white">
              {tx("Đã mua gói hoặc đã kích hoạt mã?")}{" "}
              <button type="button" onClick={() => setOpen(false)} className="px-0.5 py-1.5 font-bold underline">
                {tx("Đăng nhập")}
              </button>
            </p>
          </div>
        </div>
      )}
    </>
  );
}
