"use client";

/*
 * Đổi lịch học / ngày thi trên trang kế hoạch môn (07/12/2026, demo đã duyệt).
 * Ba việc (chỉ đổi ngày, giữ giờ học cũ): đổi ngày từng buổi · chọn lại ngày học (giống bảng chọn ngày lúc tạo môn) · đổi ngày thi.
 * Gửi một lần lên POST /api/exam-plans/{id}/reschedule (backend/reschedule.py), máy chủ kiểm tra lại mọi quy tắc.
 * Buổi đã học xong giữ nguyên. Đổi ngày thi sớm hơn mà còn buổi rơi vào sau ngày thi thì phải chọn lại ngày học,
 * rồi lưu cả hai cùng lúc. Trang chủ, lịch tháng, "Còn … ngày", thư nhắc học đều đọc ngày mới.
 */

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { IconCalendar, IconFlag, IconPen, IconX } from "@/components/icons";
import { API_URL } from "@/lib/api";
import { tx } from "@/lib/i18n";

export type EditableSession = { id: string; topic_id: string; scheduled_start: string; status: string };
export type RescheduleResult = { exam_date: string; sessions: { id: string; scheduled_start: string }[] };

const MAX_PER_DAY = 4;
const WEEK = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

/* Ngày theo giờ máy người dùng (Starly dùng ở Việt Nam) dạng YYYY-MM-DD */
function keyOf(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
function fromKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(key: string, days: number) {
  const value = fromKey(key);
  value.setDate(value.getDate() + days);
  return keyOf(value);
}
function diffDays(from: string, to: string) {
  return Math.round((fromKey(to).getTime() - fromKey(from).getTime()) / 86400000);
}
function weekday(key: string) {
  return WEEK[(fromKey(key).getDay() + 6) % 7];
}
function label(key: string) {
  const value = fromKey(key);
  return `${weekday(key)} ${value.getDate()}/${value.getMonth() + 1}`;
}
function timeOf(iso: string) {
  const value = new Date(iso);
  return `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
}

type Mode = "one" | "days" | "exam";

export default function ScheduleEditor({
  planId,
  examDate,
  sessions,
  topicName,
  onSaved,
}: {
  planId: string;
  examDate: string;
  sessions: EditableSession[];
  topicName: (topicId: string) => string;
  onSaved: (result: RescheduleResult) => void;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const todayKey = keyOf(new Date());
  const examKey = examDate.slice(0, 10);

  const ordered = useMemo(
    () => [...sessions].sort((a, b) => a.scheduled_start.localeCompare(b.scheduled_start)),
    [sessions]
  );
  const named = useMemo(
    () => ordered.map((session, index) => ({ ...session, order: index + 1, title: topicName(session.topic_id), day: keyOf(new Date(session.scheduled_start)) })),
    [ordered, topicName]
  );
  const pending = named.filter((session) => session.status !== "completed");
  if (named.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="sp-btn sp-btn-secondary px-3.5 py-2 text-[13px]" onClick={() => setMode("exam")}>
          <IconFlag size={15} /> {tx("Đổi ngày thi")}
        </button>
        {pending.length > 0 && (
          <>
            <button type="button" className="sp-btn sp-btn-secondary px-3.5 py-2 text-[13px]" onClick={() => setMode("days")}>
              <IconCalendar size={15} /> {tx("Chọn lại ngày học")}
            </button>
            <button type="button" className="sp-btn sp-btn-secondary px-3.5 py-2 text-[13px]" onClick={() => setMode("one")}>
              <IconPen size={15} /> {tx("Đổi ngày từng buổi")}
            </button>
          </>
        )}
      </div>
      {mode && (
        <EditorModal
          key={mode}
          startMode={mode}
          planId={planId}
          todayKey={todayKey}
          examKey={examKey}
          sessions={named}
          onClose={() => setMode(null)}
          onSaved={(result) => {
            setMode(null);
            onSaved(result);
          }}
        />
      )}
    </>
  );
}

type Named = EditableSession & { order: number; title: string; day: string };

function EditorModal({
  startMode,
  planId,
  todayKey,
  examKey,
  sessions,
  onClose,
  onSaved,
}: {
  startMode: Mode;
  planId: string;
  todayKey: string;
  examKey: string;
  sessions: Named[];
  onClose: () => void;
  onSaved: (result: RescheduleResult) => void;
}) {
  const [mode, setMode] = useState<Mode>(startMode);
  const [newExam, setNewExam] = useState(examKey);
  const [pendingExam, setPendingExam] = useState<string | null>(null); // đổi ngày thi, đang chọn lại ngày học
  const [oneId, setOneId] = useState<string | null>(null);
  const [oneDay, setOneDay] = useState("");
  const [oneTime, setOneTime] = useState("19:00");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const exam = pendingExam || examKey;
  const pending = sessions.filter((session) => session.status !== "completed");
  const lastDone = sessions.filter((session) => session.status === "completed").reduce((max, s) => (s.day > max ? s.day : max), "");
  const firstFree = lastDone && lastDone > todayKey ? lastDone : todayKey;

  useEffect(() => {
    if (mode === "days") setChosen(new Set(pending.map((s) => s.day).filter((day) => day >= todayKey && day < exam)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, exam]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const countOn = (day: string, skipId?: string) => sessions.filter((s) => s.day === day && s.id !== skipId).length;
  const doneCountOn = (day: string) => sessions.filter((s) => s.day === day && s.status === "completed").length;

  /* Chọn lại ngày học: xếp các buổi chưa học theo thứ tự vào các ngày đã chọn */
  const days = [...chosen].filter((day) => day >= todayKey && day < exam).sort();
  const need = Math.ceil(pending.length / MAX_PER_DAY);
  const plan = days.length
    ? pending.map((session, index) => ({ session, day: days[Math.min(days.length - 1, Math.floor((index * days.length) / pending.length))] }))
    : [];
  const overfull = plan.some(({ day }) => plan.filter((p) => p.day === day).length + doneCountOn(day) > MAX_PER_DAY);
  const emptyDays = days.filter((day) => !plan.some((p) => p.day === day));

  const quickPick = (count: number) => {
    const span = diffDays(todayKey, exam); // các ngày từ hôm nay đến trước ngày thi
    const picks = new Set<string>();
    for (let index = 0; index < count && index < span; index += 1) {
      const offset = count === 1 ? 0 : Math.round((index * (span - 1)) / (count - 1));
      picks.add(addDays(todayKey, offset));
    }
    setChosen(picks);
  };

  const lateForExam = pending.filter((session) => session.day >= newExam);

  const submit = async (body: object) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/exam-plans/${planId}/reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result?.detail || tx("Chưa lưu được lịch mới, thử lại nhé."));
      onSaved(result.data as RescheduleResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("Chưa lưu được lịch mới, thử lại nhé."));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (mode === "exam") {
      if (newExam === examKey) return;
      if (lateForExam.length) {
        setPendingExam(newExam); // còn buổi sau ngày thi mới: chọn lại ngày học rồi lưu cả hai
        setMode("days");
        return;
      }
      void submit({ exam_date: newExam });
    } else if (mode === "days") {
      void submit({
        ...(pendingExam ? { exam_date: pendingExam } : {}),
        sessions: plan.map(({ session, day }) => ({ id: session.id, date: day })),
      });
    } else if (oneId) {
      void submit({ sessions: [{ id: oneId, date: oneDay }] }); // giữ nguyên giờ học cũ
    }
  };

  /* ----- nội dung từng chế độ ----- */
  let title = tx("Đổi ngày thi");
  let subtitle = tx("Chọn nhầm ngày thi? Đổi lại ở đây, lịch học sẽ theo ngày mới.");
  let note: { tone: "info" | "err"; text: string } | null = null;
  let ready = false;
  let saveLabel = tx("Lưu lịch mới");

  if (mode === "exam") {
    ready = newExam !== examKey;
    if (!ready) note = { tone: "info", text: tx("Chọn ngày thi mới trên lịch.") };
    else if (lateForExam.length) {
      note = { tone: "err", text: tx("Ngày thi mới {0}. Có {1} buổi đang xếp vào hoặc sau ngày này, bấm tiếp để chọn lại ngày học.", [label(newExam), lateForExam.length]) };
      saveLabel = tx("Tiếp: chọn lại ngày học");
    } else {
      note = { tone: "info", text: tx("Ngày thi mới {0}. Lịch học hiện tại vẫn kịp nên giữ nguyên.", [label(newExam)]) };
      saveLabel = tx("Lưu ngày thi");
    }
  } else if (mode === "days") {
    title = tx("Chọn lại ngày học");
    subtitle = pendingExam
      ? tx("Ngày thi mới {0}. Chọn ngày học trước ngày thi, lưu xong cả hai cùng đổi.", [label(pendingExam)])
      : tx("Các buổi chưa học xếp lại theo thứ tự vào ngày bạn chọn. Buổi đã học giữ nguyên.");
    if (days.length < need) note = { tone: "err", text: tx("Cần chọn ít nhất {0} ngày cho {1} buổi (mỗi ngày tối đa {2} buổi).", [need, pending.length, MAX_PER_DAY]) };
    else if (overfull) note = { tone: "err", text: tx("Có ngày vượt quá {0} buổi. Chọn thêm ngày học nhé.", [MAX_PER_DAY]) };
    else {
      ready = true;
      note = {
        tone: "info",
        text:
          (emptyDays.length ? tx("Chỉ còn {0} buổi chưa học nên {1} sẽ để trống. ", [pending.length, emptyDays.map(label).join(", ")]) : "") +
          tx("{0} ngày học: {1}. Thư nhắc học tự đổi theo lịch mới.", [days.length, days.map(label).join(", ")]),
      };
    }
    if (pendingExam) saveLabel = tx("Lưu ngày thi và lịch học");
  } else {
    title = oneId ? tx("Đổi ngày buổi {0}", [sessions.find((s) => s.id === oneId)?.order ?? ""]) : tx("Đổi ngày từng buổi");
    subtitle = oneId ? sessions.find((s) => s.id === oneId)?.title || "" : tx("Chọn buổi muốn đổi. Buổi đã học không đổi được.");
    if (oneId) {
      ready = Boolean(oneDay);
      note = { tone: "info", text: tx("Buổi này sẽ học vào {0}, giữ giờ cũ {1}. Thư nhắc học tự đổi theo. Dấu • là số buổi đã có trong ngày.", [label(oneDay), oneTime]) };
    }
  }

  const calendarDays = (from: string, to: string) => {
    const list: string[] = [];
    for (let key = from; key <= to; key = addDays(key, 1)) list.push(key);
    return list;
  };

  const Calendar = ({ from, to, isOn, isOff, onPick, tag, dots }: {
    from: string; to: string; isOn: (k: string) => boolean; isOff: (k: string) => boolean; onPick: (k: string) => void;
    tag: (k: string) => string; dots?: (k: string) => number;
  }) => {
    const keys = calendarDays(from, to);
    const lead = (fromKey(from).getDay() + 6) % 7;
    return (
      <div className="grid grid-cols-7 gap-1.5">
        {WEEK.map((w) => (
          <span key={w} className="text-center text-[11.5px] font-bold text-[var(--sp-soft)]">{tx(w)}</span>
        ))}
        {Array.from({ length: lead }).map((_, i) => <span key={`e${i}`} />)}
        {keys.map((k) => {
          const on = isOn(k), off = isOff(k), isExam = k === exam && mode !== "exam", n = dots ? dots(k) : 0;
          return (
            <button
              key={k}
              type="button"
              disabled={off || isExam}
              onClick={() => onPick(k)}
              className={`relative rounded-xl border-[1.5px] px-0 pb-1 pt-1.5 text-center text-[15px] font-bold transition ${
                isExam
                  ? "border-[var(--sp-pink)] bg-[var(--sp-pink-bg)] text-[var(--sp-pink-dark)]"
                  : on
                    ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white shadow-[2px_2px_0_var(--sp-pink)]"
                    : off
                      ? "cursor-not-allowed border-[var(--sp-line)] bg-[var(--sp-surface-2)] text-[var(--sp-soft)] opacity-50"
                      : "border-[var(--sp-line)] bg-[var(--sp-surface)] text-[var(--sp-ink)] hover:border-[var(--sp-peri)]"
              }`}
            >
              {fromKey(k).getDate()}
              <small className={`block text-[10.5px] font-semibold ${on ? "text-[#dfe2ff]" : "text-[var(--sp-muted)]"}`}>
                {isExam ? tx("Thi") : tag(k)}
              </small>
              {n > 0 && !isExam && <span className="absolute right-1.5 top-0.5 text-[9px] tracking-[-1px] text-[var(--sp-peri)]">{"•".repeat(n)}</span>}
            </button>
          );
        })}
      </div>
    );
  };

  const smallTag = (k: string) => (k === todayKey ? tx("Hôm nay") : fromKey(k).getDate() === 1 ? tx("Th{0}", [fromKey(k).getMonth() + 1]) : "");

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-[rgba(47,42,74,0.45)] p-3 backdrop-blur-[6px]"
      onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="sched-title" className="sp-fade-in relative max-h-[94vh] w-full max-w-[560px] overflow-y-auto rounded-[26px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] shadow-[8px_8px_0_var(--sp-purple-deep)]">
        <div className="rounded-t-[24px] border-b-[1.5px] border-[var(--sp-lav-line)] bg-[var(--sp-lav)] px-5 pb-4 pt-5 pr-14">
          <h2 id="sched-title" className="font-[family-name:var(--font-sp-display)] text-[25px] leading-tight text-[var(--sp-purple-deep)]">{title}</h2>
          <p className="mt-0.5 text-[13.5px] text-[var(--sp-text-2)]">{subtitle}</p>
          <button type="button" aria-label={tx("Đóng")} onClick={onClose} disabled={busy} className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] text-[var(--sp-text-2)]">
            <IconX size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-4 px-5 pb-5 pt-[18px]">
          {mode === "exam" && (
            <section>
              <p className="mb-2.5 text-[14px] font-bold text-[var(--sp-ink)]">{tx("Chọn ngày thi mới")}</p>
              <Calendar
                from={todayKey}
                to={addDays(todayKey, Math.max(34, diffDays(todayKey, examKey) + 7))}
                isOn={(k) => k === newExam}
                isOff={(k) => k <= firstFree}
                onPick={setNewExam}
                tag={(k) => (k === examKey ? tx("Thi cũ") : smallTag(k))}
              />
            </section>
          )}

          {mode === "days" && (
            <>
              <section>
                <p className="mb-2 text-[14px] font-bold text-[var(--sp-ink)]">{tx("Số ngày học")}</p>
                <div className="grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => quickPick(count)}
                      disabled={count > diffDays(todayKey, exam)}
                      className={`whitespace-nowrap rounded-xl border-2 px-0 py-1.5 text-[12.5px] font-bold disabled:opacity-40 ${
                        days.length === count ? "border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-white" : "border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] text-[var(--sp-purple-deep)]"
                      }`}
                    >
                      {tx("{0} ngày", [count])}
                    </button>
                  ))}
                </div>
              </section>
              <section>
                <p className="mb-2 text-[14px] font-bold text-[var(--sp-ink)]">
                  {tx("Chọn ngày học")} <span className="font-semibold text-[var(--sp-muted)]">{tx("(bấm để chọn / bỏ)")}</span>
                </p>
                <Calendar
                  from={todayKey}
                  to={exam}
                  isOn={(k) => chosen.has(k)}
                  isOff={() => false}
                  onPick={(k) => setChosen((prev) => { const next = new Set(prev); if (next.has(k)) next.delete(k); else next.add(k); return next; })}
                  tag={smallTag}
                  dots={doneCountOn}
                />
              </section>
              {plan.length > 0 && !overfull && days.length >= need && (
                <ul className="flex flex-col gap-1.5">
                  {plan.map(({ session, day }) => (
                    <li key={session.id} className="flex items-center justify-between gap-3 rounded-xl border-[1.5px] border-[var(--sp-line)] px-3 py-1.5 text-[13px]">
                      <span className="min-w-0 truncate">{tx("Buổi {0}", [session.order])} · {session.title}</span>
                      <b className="shrink-0 text-[var(--sp-purple-deep)]">{label(day)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {mode === "one" && !oneId && (
            <ul className="flex flex-col gap-2">
              {sessions.map((session) => (
                <li key={session.id} className={`flex items-center gap-3 rounded-2xl border-[1.5px] border-[var(--sp-line)] px-3 py-2.5 ${session.status === "completed" ? "bg-[var(--sp-surface-2)]" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-bold text-[var(--sp-ink)]">{tx("Buổi {0}", [session.order])} · {session.title}</p>
                    <p className="text-[12.5px] text-[var(--sp-muted)]">{label(session.day)} · {timeOf(session.scheduled_start)}</p>
                  </div>
                  {session.status === "completed" ? (
                    <span className="sp-chip bg-emerald-50 text-emerald-800">{tx("✓ Đã học")}</span>
                  ) : (
                    <button
                      type="button"
                      className="sp-btn sp-btn-secondary shrink-0 px-3 py-1.5 text-[12.5px]"
                      onClick={() => { setOneId(session.id); setOneDay(session.day >= todayKey && session.day < exam ? session.day : todayKey); setOneTime(timeOf(session.scheduled_start)); }}
                    >
                      <IconPen size={13} /> {tx("Đổi ngày")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {mode === "one" && oneId && (
            <>
              <section>
                <p className="mb-2.5 text-[14px] font-bold text-[var(--sp-ink)]">{tx("Chọn ngày mới")}</p>
                <Calendar
                  from={todayKey}
                  to={exam}
                  isOn={(k) => k === oneDay}
                  isOff={(k) => countOn(k, oneId) >= MAX_PER_DAY}
                  onPick={setOneDay}
                  tag={smallTag}
                  dots={(k) => countOn(k, oneId)}
                />
              </section>
            </>
          )}

          {note && (
            <p className={`rounded-[14px] px-3 py-2.5 text-[13px] leading-relaxed ${note.tone === "err" ? "bg-[var(--sp-red-bg)] text-[var(--sp-red-dark)]" : "bg-[var(--sp-lav)] text-[var(--sp-purple-deep)]"}`}>
              {note.text}
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-[14px] bg-[var(--sp-red-bg)] px-3 py-2.5 text-[13px] font-semibold text-[var(--sp-red-dark)]">{error}</p>
          )}

          {!(mode === "one" && !oneId) && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => (mode === "one" && oneId ? setOneId(null) : mode === "days" && pendingExam ? (setPendingExam(null), setMode("exam")) : onClose())}
                className="h-12 px-4 text-[13.5px] font-bold text-[var(--sp-muted)]"
                disabled={busy}
              >
                {(mode === "one" && oneId) || (mode === "days" && pendingExam) ? tx("Quay lại") : tx("Huỷ")}
              </button>
              <button
                type="button"
                disabled={!ready || busy}
                onClick={save}
                className="flex h-12 flex-1 items-center justify-center rounded-2xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-pink)] text-[15px] font-bold text-white shadow-[3px_3px_0_var(--sp-purple-deep)] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                {busy ? tx("Đang lưu...") : saveLabel}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
