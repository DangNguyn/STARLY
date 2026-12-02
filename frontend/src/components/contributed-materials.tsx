"use client";

import { useEffect, useState } from "react";
import { tx } from "@/lib/i18n";
import { listContributions, withdrawContribution, type Contribution } from "@/lib/nps";

/*
 * Cài đặt → "Tài liệu đã đóng góp": các môn người dùng đã đồng ý góp cho cộng đồng STARLY (popup hoàn thành môn).
 * Rút lại thì máy chủ xoá nội dung đã lưu (backend/feedback.py withdraw_contribution). Chưa góp môn nào thì ẩn.
 */
export default function ContributedMaterials() {
  const [items, setItems] = useState<Contribution[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    listContributions().then((list) => alive && setItems(list));
    return () => {
      alive = false;
    };
  }, []);

  if (!items || items.length === 0) return null;

  const withdraw = async (item: Contribution) => {
    setBusy(item.exam_plan_id);
    setError("");
    try {
      await withdrawContribution(item.exam_plan_id);
      setItems((list) => (list || []).filter((row) => row.exam_plan_id !== item.exam_plan_id));
    } catch (err) {
      setError(err instanceof Error ? tx(err.message) : tx("Chưa rút lại được, vui lòng thử lại."));
    } finally {
      setBusy("");
    }
  };

  return (
    <section
      id="contributions"
      className="scroll-mt-24 rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] p-5 shadow-[5px_5px_0_var(--sp-pink-line)] sm:p-6"
    >
      <h2 className="text-[22px] font-extrabold leading-tight text-[var(--sp-purple)]">{tx("Tài liệu đã đóng góp")}</h2>
      <p className="mt-1 text-[13.5px] text-[var(--sp-muted)]">
        {tx("Cảm ơn bạn! Nhóm Starly dùng phần đã soạn của các môn này để làm gói ôn sẵn. Không có tên, Gmail hay điểm số của bạn.")}
      </p>
      <ul className="mt-4 flex flex-col gap-2.5">
        {items.map((item) => (
          <li key={item.exam_plan_id} className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-[var(--sp-line)] px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold text-[var(--sp-ink)]">{item.subject}</p>
              {item.stats && (
                <p className="text-[12.5px] text-[var(--sp-muted)]">
                  {tx("{0} chương · {1} bài · {2} flashcard", [item.stats.chapters ?? 0, item.stats.lessons ?? 0, item.stats.flashcards ?? 0])}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={busy === item.exam_plan_id}
              onClick={() => void withdraw(item)}
              className="h-10 rounded-xl border-2 border-[var(--sp-line)] px-3.5 text-[13px] font-bold text-[var(--sp-text-2)] hover:border-[var(--sp-pink)] disabled:opacity-50"
            >
              {busy === item.exam_plan_id ? tx("Đang rút lại…") : tx("Rút lại")}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-[13px] font-semibold text-[var(--sp-red-dark)]">
          {error}
        </p>
      )}
    </section>
  );
}
