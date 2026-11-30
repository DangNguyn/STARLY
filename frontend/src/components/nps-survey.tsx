"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconX } from "@/components/icons";
import { tx } from "@/lib/i18n";
import { closeNps, dismissNps, npsGroup, openNps, refreshNps, shareUrl, submitNps, useNps } from "@/lib/nps";

/*
 * Popup khảo sát trải nghiệm + NPS.
 * Tự mở ở trang chủ khi máy chủ báo `due` (đã học xong buổi đầu = đã nộp quiz gốc, chưa gửi, chưa tới hẹn hỏi lại).
 * Bấm nền mờ không đóng; ✕ / "Để sau" / Esc = hẹn lại 3 ngày và hiện thông báo nhỏ có nút "Mở lại".
 * Mở lại bất cứ lúc nào từ menu tài khoản → "Góp ý cho StudyPilot".
 */

const FACES: [number, string, string][] = [
  [1, "😣", "Rất tệ"],
  [2, "😕", "Chưa tốt"],
  [3, "😐", "Bình thường"],
  [4, "🙂", "Tốt"],
  [5, "🤩", "Rất tốt"],
];

const FOLLOW = {
  detractor: {
    question: "Điều gì khiến bạn chưa hài lòng?",
    chips: ["Bài soạn chưa đúng tài liệu", "Câu hỏi khó hiểu", "Lịch học không hợp", "App chậm / lỗi", "Giá cao"],
  },
  passive: {
    question: "StudyPilot cần thêm gì để bạn muốn giới thiệu?",
    chips: ["Bài soạn chi tiết hơn", "Nhiều câu hỏi hơn", "Lịch linh hoạt hơn", "Giao diện dễ dùng hơn", "Giá mềm hơn"],
  },
  promoter: {
    question: "Bạn thích nhất điều gì?",
    chips: ["AI chia chương hay", "Lịch ôn tự động", "Câu hỏi sát đề", "Nhắc học qua Gmail", "Giao diện dễ thương"],
  },
} as const;

const SCORE_STYLE = {
  detractor: "bg-[var(--sp-pink)] text-white",
  passive: "bg-[var(--sp-yellow)] text-[var(--sp-purple-deep)]",
  promoter: "bg-emerald-500 text-white",
};

export default function NpsSurvey({ pathname }: { pathname: string }) {
  const { status, open } = useNps();
  const [toast, setToast] = useState(false);
  const autoShown = useRef(false);
  const toastTimer = useRef<number | undefined>(undefined);

  // Mỗi lần về trang chủ thì hỏi máy chủ; đủ điều kiện thì tự mở (một lần mỗi lần tải trang)
  useEffect(() => {
    let alive = true;
    refreshNps().then((latest) => {
      if (!alive || pathname !== "/" || autoShown.current || !latest?.due) return;
      autoShown.current = true;
      openNps();
    });
    return () => {
      alive = false;
    };
  }, [pathname]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const later = () => {
    void dismissNps();
    setToast(true);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(false), 6000);
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <>
      {open && status && (
        <SurveyModal
          key="nps"
          onLater={later}
          onDone={() => {
            closeNps();
          }}
        />
      )}
      {toast && !open && (
        <div
          role="status"
          className="sp-fade-in fixed bottom-5 left-1/2 z-[70] flex w-[min(540px,calc(100vw-24px))] -translate-x-1/2 items-center gap-3 rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] px-4 py-3 text-[13.5px] text-[var(--sp-text-2)] shadow-[4px_4px_0_var(--sp-purple-deep)]"
        >
          <span aria-hidden="true" className="text-[20px]">
            💬
          </span>
          <span className="min-w-0 flex-1">
            {tx("Đã ẩn khảo sát. Muốn góp ý lúc nào thì mở")} <b className="text-[var(--sp-ink)]">{tx("tên tài khoản → Góp ý cho StudyPilot")}</b>.
          </span>
          <button
            type="button"
            onClick={() => {
              setToast(false);
              openNps();
            }}
            className="shrink-0 py-1 text-[13px] font-bold text-[var(--sp-peri-dark)]"
          >
            {tx("Mở lại")}
          </button>
        </div>
      )}
    </>,
    document.body,
  );
}

function SurveyModal({ onLater, onDone }: { onLater: () => void; onDone: () => void }) {
  const [csat, setCsat] = useState(0);
  const [score, setScore] = useState(-1);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const [shake, setShake] = useState(0);
  const [hint, setHint] = useState(false);
  const [copied, setCopied] = useState(false);
  const group = score >= 0 ? npsGroup(score) : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (sent === null) onLater();
      else onDone();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sent, onLater, onDone]);

  const pickScore = (value: number) => {
    if (group !== npsGroup(value)) setTags([]); // đổi nhóm thì đổi câu hỏi phụ
    setScore(value);
  };

  const send = async () => {
    if (!csat || score < 0) return;
    setBusy(true);
    setError("");
    try {
      await submitNps({ csat, score, tags, comment: comment.trim() });
      setSent(score);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("Có lỗi xảy ra, vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  };

  const nudge = () => {
    // Lỡ bấm ra ngoài: không đóng, chỉ nhắc cách đóng
    setShake((value) => value + 1);
    setHint(true);
    window.setTimeout(() => setHint(false), 1800);
  };

  const sentGroup = sent === null ? null : npsGroup(sent);
  const link = shareUrl();

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-[rgba(36,18,58,0.45)] p-3 backdrop-blur-[6px]"
      onMouseDown={(event) => event.target === event.currentTarget && (sent === null ? nudge() : onDone())}
    >
      <div
        key={shake}
        role="dialog"
        aria-modal="true"
        aria-labelledby="nps-title"
        className={`relative max-h-[94vh] w-full max-w-[600px] overflow-y-auto rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] shadow-[8px_8px_0_var(--sp-purple-deep)] ${shake ? "sp-shake" : "sp-fade-in"}`}
      >
        {hint && (
          <span className="absolute left-1/2 top-3 z-10 -translate-x-1/2 whitespace-nowrap rounded-[10px] bg-[var(--sp-purple-deep)] px-2.5 py-1 text-[12px] font-semibold text-white">
            {tx("Bấm ✕ hoặc \"Để sau\" để đóng")}
          </span>
        )}
        <button
          type="button"
          aria-label={sent === null ? tx("Để sau") : tx("Đóng")}
          onClick={sent === null ? onLater : onDone}
          className="absolute right-3.5 top-3.5 z-10 flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] text-[var(--sp-text-2)]"
        >
          <IconX size={16} />
        </button>

        {sent === null ? (
          <>
            <div className="flex items-center gap-3.5 rounded-t-[24px] border-b-[1.5px] border-[var(--sp-lav-line)] bg-[var(--sp-lav)] px-5 pb-3.5 pt-5 pr-14">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/pilot-wave.png" alt="" width={74} height={76} className="h-auto w-[74px] shrink-0" />
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[12px] font-bold text-emerald-800">
                  ✓ {tx("Xong buổi học đầu tiên")}
                </span>
                <h2 id="nps-title" className="mt-1.5 font-[family-name:var(--font-sp-display)] text-[25px] leading-tight text-[var(--sp-purple-deep)]">
                  {tx("Bạn thấy StudyPilot thế nào?")}
                </h2>
                <p className="text-[13.5px] text-[var(--sp-text-2)]">{tx("2 câu hỏi nhanh, chưa tới 30 giây. Góp ý của bạn giúp app tốt hơn.")}</p>
              </div>
            </div>

            <div className="flex flex-col gap-[18px] px-5 pb-5 pt-[18px]">
              <section>
                <p id="nps-q1" className="mb-2.5 text-[15px] font-bold text-[var(--sp-ink)]">
                  {tx("1. Buổi học đầu tiên của bạn thế nào?")}
                </p>
                <div role="radiogroup" aria-labelledby="nps-q1" className="grid grid-cols-5 gap-2">
                  {FACES.map(([value, emoji, label]) => {
                    const on = csat === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setCsat(value)}
                        className={`flex flex-col items-center gap-1 rounded-[14px] border-2 px-1 py-2.5 text-[12px] font-semibold transition ${
                          on
                            ? "border-[var(--sp-purple-deep)] bg-[var(--sp-lav)] text-[var(--sp-purple-deep)] shadow-[3px_3px_0_var(--sp-purple-deep)]"
                            : "border-[var(--sp-line)] text-[var(--sp-text-2)] hover:border-[var(--sp-peri)]"
                        }`}
                      >
                        <span aria-hidden="true" className={`text-[26px] leading-none transition ${on ? "scale-110" : "grayscale-[60%]"}`}>
                          {emoji}
                        </span>
                        {tx(label)}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <p id="nps-q2" className="text-[15px] font-bold text-[var(--sp-ink)]">
                  {tx("2. Bạn có sẵn lòng giới thiệu StudyPilot cho bạn bè không?")}
                </p>
                <p className="mb-2.5 text-[12.5px] text-[var(--sp-muted)]">{tx("0 là chắc chắn không, 10 là chắc chắn có")}</p>
                <div role="radiogroup" aria-labelledby="nps-q2" className="grid grid-cols-6 gap-1.5 sm:grid-cols-11">
                  {Array.from({ length: 11 }, (_, value) => {
                    const on = score === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={String(value)}
                        onClick={() => pickScore(value)}
                        className={`h-11 rounded-xl border-2 text-[15px] font-bold transition ${
                          on
                            ? `border-[var(--sp-purple-deep)] shadow-[2px_2px_0_var(--sp-purple-deep)] ${SCORE_STYLE[npsGroup(value)]}`
                            : "border-[var(--sp-line)] text-[var(--sp-text-2)] hover:border-[var(--sp-peri)] hover:text-[var(--sp-peri-dark)]"
                        }`}
                      >
                        {value}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 flex justify-between text-[12px] text-[var(--sp-muted)]">
                  <span>{tx("Không sẵn lòng")}</span>
                  <span>{tx("Rất sẵn lòng")}</span>
                </div>
              </section>

              {group && (
                <section className="sp-fade-in rounded-[18px] bg-[var(--sp-surface-2)] p-3.5">
                  <p className="mb-2 text-[15px] font-bold text-[var(--sp-ink)]">{tx(FOLLOW[group].question)}</p>
                  <div className="mb-2.5 flex flex-wrap gap-[7px]">
                    {FOLLOW[group].chips.map((chip) => {
                      const on = tags.includes(chip);
                      return (
                        <button
                          key={chip}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setTags((list) => (on ? list.filter((item) => item !== chip) : [...list, chip]))}
                          className={`min-h-[34px] rounded-full border-[1.5px] px-3 text-[12.5px] font-semibold ${
                            on
                              ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white"
                              : "border-[#d9d0e3] bg-[var(--sp-surface)] text-[var(--sp-purple-deep)]"
                          }`}
                        >
                          {tx(chip)}
                        </button>
                      );
                    })}
                  </div>
                  <textarea
                    value={comment}
                    onChange={(event) => setComment(event.target.value.slice(0, 1000))}
                    aria-label={tx("Góp ý thêm")}
                    placeholder={tx("Viết thêm nếu bạn muốn (không bắt buộc)")}
                    className="min-h-[74px] w-full resize-y rounded-xl border-[1.5px] border-[#d9d0e3] bg-[var(--sp-surface)] px-3 py-2.5 text-[14px] text-[var(--sp-ink)] outline-none focus:border-[var(--sp-peri)] focus:shadow-[0_0_0_3px_#c9d3fb]"
                  />
                </section>
              )}

              {error && (
                <p role="alert" className="text-[13px] font-semibold text-[var(--sp-red-dark)]">
                  {error}
                </p>
              )}

              <div className="flex items-center gap-2.5">
                <button type="button" onClick={onLater} className="h-12 px-4 text-[13.5px] font-bold text-[var(--sp-muted)]">
                  {tx("Để sau")}
                </button>
                <button
                  type="button"
                  disabled={!csat || score < 0 || busy}
                  onClick={send}
                  className="flex h-12 flex-1 items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                >
                  {busy ? tx("Đang gửi...") : tx("Gửi đánh giá")}
                </button>
              </div>
              <p className="-mt-1.5 text-center text-[12px] text-[var(--sp-muted)]">{tx("Chọn đủ 2 câu để gửi. Câu trả lời chỉ dùng để cải thiện StudyPilot.")}</p>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 px-6 pb-6 pt-7 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/pilot-wave.png" alt="" width={120} height={124} className="h-auto w-[120px]" />
            <h2 id="nps-title" className="mt-1 font-[family-name:var(--font-sp-display)] text-[30px] text-[var(--sp-purple-deep)]">
              {tx("Cảm ơn bạn!")}
            </h2>
            <p className="max-w-[420px] text-[14.5px] leading-relaxed text-[var(--sp-text-2)]">
              {sentGroup === "promoter"
                  ? tx("Rất vui vì bạn thích StudyPilot. Nếu có bạn bè đang ôn thi, rủ họ học cùng nhé!")
                  : sentGroup === "passive"
                    ? tx("Góp ý của bạn đã được ghi lại. Mình sẽ cải thiện để buổi học sau tốt hơn.")
                    : tx("Xin lỗi vì buổi học chưa như mong đợi. Mình sẽ đọc kỹ góp ý của bạn và sửa sớm.")}
            </p>
            {sentGroup === "promoter" && link && (
              <div className="mt-1.5 w-full max-w-[420px] rounded-2xl border-2 border-dashed border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] px-3.5 py-3 text-left">
                <b className="text-[14px] text-[var(--sp-pink-dark)]">{tx("Rủ bạn cùng học")}</b>
                <p className="text-[13px] text-[var(--sp-text-2)]">{tx("Gửi link này cho bạn bè đang ôn thi.")}</p>
                <div className="mt-2 flex gap-2">
                  <input
                    readOnly
                    value={link}
                    aria-label={tx("Link StudyPilot")}
                    onFocus={(event) => event.target.select()}
                    className="h-10 min-w-0 flex-1 rounded-[10px] border-[1.5px] border-[var(--sp-pink-dark)] bg-[var(--sp-surface)] px-2.5 text-[13px] font-semibold text-[var(--sp-purple-deep)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(link).then(() => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1500);
                      });
                    }}
                    className="h-10 shrink-0 rounded-[10px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] px-3.5 text-[13px] font-bold text-white"
                  >
                    {copied ? tx("Đã chép ✓") : tx("Sao chép")}
                  </button>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={onDone}
              className="mt-2 flex h-12 w-full max-w-[420px] items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)]"
            >
              {tx("Xong")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
