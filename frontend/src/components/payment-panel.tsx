"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { tx } from "@/lib/i18n";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export type PaymentOrder = {
  code: string;
  amount: number;
  status: "pending" | "paid";
  bank_name: string;
  account_number: string;
  account_holder: string;
  qr_url: string;
};

export default function PaymentPanel({
  order,
  onCancel,
  onPaid,
}: {
  order: PaymentOrder;
  onCancel: () => void;
  onPaid: () => void;
}) {
  const [copied, setCopied] = useState(false);

  // Chờ SePay báo tiền vào: hỏi lại trạng thái đơn vài giây một lần
  useEffect(() => {
    if (order.status === "paid") return;
    const timer = window.setInterval(async () => {
      const response = await fetch(`${API_URL}/api/payments/${order.code}`).catch(() => null);
      const latest = response?.ok ? ((await response.json()) as PaymentOrder) : null;
      if (latest?.status === "paid") {
        window.clearInterval(timer);
        onPaid();
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [order, onPaid]);

  const rows: [string, ReactNode][] = [
    [tx("Ngân hàng"), order.bank_name],
    [tx("Số tài khoản"), order.account_number],
    ...(order.account_holder ? [[tx("Chủ tài khoản"), order.account_holder] as [string, ReactNode]] : []),
    [tx("Số tiền"), `${order.amount.toLocaleString("vi-VN")}đ`],
    [
      tx("Nội dung"),
      <button
        key="code"
        type="button"
        onClick={() => void navigator.clipboard.writeText(order.code).then(() => setCopied(true))}
        className="font-extrabold tracking-wide text-[var(--sp-purple-deep)] underline decoration-dotted underline-offset-4"
        title={tx("Bấm để sao chép")}
      >
        {order.code}
        {copied ? ` · ${tx("đã chép")}` : ""}
      </button>,
    ],
  ];
  return (
    <div className="w-full max-w-[360px] rounded-[22px] border-2 border-[var(--sp-purple-deep)] bg-white px-6 py-5 text-center shadow-[5px_5px_0_var(--sp-pink)]">
      <p className="text-[18px] font-extrabold text-[var(--sp-ink)]">{tx("Quét mã để nâng cấp Pro")}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- ảnh QR từ dịch vụ ngoài, không cần tối ưu */}
      <img src={order.qr_url} alt={tx("Mã QR chuyển khoản")} width={200} height={200} className="mx-auto mt-3 h-[200px] w-[200px] rounded-xl border-2 border-[var(--sp-line,#e5e5e5)] object-contain" />
      <dl className="mt-3 grid grid-cols-[110px_1fr] gap-y-1.5 text-left text-[13px]">
        {rows.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-[var(--sp-text-2)]">{label}</dt>
            <dd className="font-semibold text-[var(--sp-ink)]">{value}</dd>
          </Fragment>
        ))}
      </dl>
      <p className="mt-3 text-[12px] leading-5 text-[var(--sp-text-2)]">
        {tx("Giữ nguyên nội dung chuyển khoản. Trang sẽ tự mở mindmap khi nhận được tiền.")}
      </p>
      <p className="mt-1 text-[12px] font-semibold text-[var(--sp-pink-dark)]">{tx("Đang chờ thanh toán…")}</p>
      <button type="button" onClick={onCancel} className="sp-btn sp-btn-secondary mt-3 w-full justify-center py-2 text-sm">
        {tx("Để sau")}
      </button>
    </div>
  );
}
