"use client";

import { tx } from "@/lib/i18n";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { IconBulb, IconFile, IconX, Sparkle } from "@/components/icons";

/* Màu cho từng định dạng tài liệu */
const FILE_TYPES: Record<string, { label: string; bg: string; text: string }> = {
  pdf: { label: "PDF", bg: "bg-[var(--sp-pink)]", text: "text-white" },
  doc: { label: "DOC", bg: "bg-[var(--sp-peri)]", text: "text-white" },
  docx: { label: "DOCX", bg: "bg-[var(--sp-peri)]", text: "text-white" },
  ppt: { label: "PPT", bg: "bg-[var(--sp-yellow)]", text: "text-[var(--sp-purple-deep)]" },
  pptx: { label: "PPTX", bg: "bg-[var(--sp-yellow)]", text: "text-[var(--sp-purple-deep)]" },
};

function getType(name: string) {
  const extension = name.toLowerCase().split(".").pop() || "";
  return FILE_TYPES[extension] || { label: extension.toUpperCase() || "FILE", bg: "bg-[var(--sp-purple)]", text: "text-white" };
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const fileKey = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

/*
 * Tài liệu của một môn: một hoặc nhiều file (tối đa maxFiles), thứ tự trong danh sách = thứ tự học.
 * Chưa có file: khu kéo thả. Có file: danh sách (đổi thứ tự, bỏ file) + ô "Thêm file" + thanh tổng trang.
 */
export default function MaterialDropzone({
  files,
  inputKey,
  validate,
  onChange,
  onError,
  fileStatus,
  totalPages = null,
  maxTotalPages = 300,
  maxFiles = 5,
  maxMb = 50,
  maxFilePages = 100,
  showTips = true,
  compact = false,
}: {
  /* trạng thái riêng của từng file (đang nhận diện chương, số chương, lỗi…) */
  fileStatus?: (file: File) => ReactNode;
  /* tổng trang có chữ của các file đã nhận diện xong (null = chưa biết) */
  totalPages?: number | null;
  maxTotalPages?: number;
  maxFiles?: number;
  /* giới hạn mỗi file (bản dùng thử: 20 MB, 30 trang) */
  maxMb?: number;
  maxFilePages?: number;
  showTips?: boolean;
  /* khu tải lên một hàng, dùng trong biểu mẫu 2 cột */
  compact?: boolean;
  files: File[];
  inputKey: number;
  validate: (file: File) => string | null;
  onChange: (files: File[]) => void;
  onError: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");

  const accept = (picked: FileList | null | undefined) => {
    const incoming = Array.from(picked || []);
    if (inputRef.current) inputRef.current.value = "";
    if (incoming.length === 0) return;
    const keys = new Set(files.map(fileKey));
    const added: File[] = [];
    const problems: string[] = [];
    for (const next of incoming) {
      const validationError = validate(next);
      if (validationError) problems.push(`${next.name}: ${validationError}`);
      else if (keys.has(fileKey(next))) continue; // chọn lại đúng file đã có trong danh sách: bỏ qua, không báo lỗi
      else if (files.length + added.length >= maxFiles) problems.push(tx("Tối đa {0} file mỗi môn, đã bỏ {1}", [maxFiles, next.name]));
      else {
        keys.add(fileKey(next));
        added.push(next);
      }
    }
    const message = problems.join(" · ");
    setError(message);
    onError(message);
    if (added.length) onChange([...files, ...added]);
  };

  const move = (index: number, step: number) => {
    const next = [...files];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    onChange(next);
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    accept(event.dataTransfer.files);
  };

  const dragProps = {
    onDragOver: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      if (!isDragging) setIsDragging(true);
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node)) setIsDragging(false);
    },
    onDrop: handleDrop,
  };

  const overPages = totalPages !== null && totalPages > maxTotalPages;

  return (
    <div>
      <input
        key={inputKey}
        ref={inputRef}
        id="study-material"
        type="file"
        accept=".pdf,.doc,.docx,.ppt,.pptx"
        multiple={maxFiles > 1}
        className="sr-only"
        onChange={(event) => accept(event.target.files)}
      />

      {files.length > 0 ? (
        /* ---------- Danh sách file của môn ---------- */
        <div
          {...dragProps}
          className={`@container sp-task-expand rounded-[18px] border-2 p-4 transition ${
            isDragging ? "border-[var(--sp-peri)] bg-[var(--sp-lav)]" : "border-[var(--sp-purple)] bg-white shadow-[5px_5px_0_var(--sp-lav-line)]"
          }`}
        >
          <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-[15px] font-bold text-[var(--sp-ink)]">
              {tx("Tài liệu ôn tập · {0}/{1} file", [files.length, maxFiles])}
            </p>
            {totalPages !== null && (
              <div className="min-w-[180px] flex-1">
                <div className="h-2 overflow-hidden rounded-full bg-[var(--sp-surface-2)]">
                  <div
                    className={`h-full rounded-full transition-all ${overPages ? "bg-[var(--sp-pink)]" : "bg-[var(--sp-peri)]"}`}
                    style={{ width: `${Math.min(100, (totalPages / maxTotalPages) * 100)}%` }}
                  />
                </div>
                <p className={`mt-1 flex justify-between text-[12px] ${overPages ? "font-bold text-[var(--sp-pink-dark)]" : "text-[var(--sp-muted)]"}`}>
                  <span>{tx("{0} trang có chữ", [totalPages])}</span>
                  <span>{tx("tối đa {0} trang mỗi môn", [maxTotalPages])}</span>
                </p>
              </div>
            )}
          </div>

          {files.map((item, index) => {
            const type = getType(item.name);
            return (
              <div
                key={fileKey(item)}
                className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-t border-dashed border-[var(--sp-line)] py-3 @sm:grid-cols-[44px_minmax(0,1fr)_auto] @md:grid-cols-[26px_44px_minmax(0,1fr)_auto]"
              >
                <span className="hidden h-[26px] w-[26px] items-center justify-center rounded-full bg-[var(--sp-lav)] text-[12px] font-extrabold text-[var(--sp-peri-dark)] @md:flex">
                  {index + 1}
                </span>
                <span className="relative h-[52px] w-[44px] rounded-[10px] border-2 border-[var(--sp-line)] bg-[var(--sp-surface-2)]">
                  <span className={`absolute -bottom-1.5 -left-1.5 rounded-md px-1 py-px text-[10px] font-extrabold ${type.bg} ${type.text}`}>
                    {type.label}
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[14.5px] font-bold text-[var(--sp-ink)]" title={item.name}>
                    {item.name}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-[var(--sp-muted)]">
                    <span>{formatSize(item.size)}</span>
                    {fileStatus?.(item)}
                  </p>
                </div>
                <div className="col-start-2 flex gap-1 @sm:col-start-auto @md:gap-1.5">
                  {[
                    { label: "↑", aria: tx("Học trước"), disabled: index === 0, onClick: () => move(index, -1) },
                    { label: "↓", aria: tx("Học sau"), disabled: index === files.length - 1, onClick: () => move(index, 1) },
                  ].map((button) => (
                    <button
                      key={button.label}
                      type="button"
                      aria-label={button.aria}
                      disabled={button.disabled}
                      onClick={button.onClick}
                      className="h-8 w-8 rounded-xl border-2 border-[var(--sp-line)] bg-white text-[14px] font-bold text-[var(--sp-purple-deep)] disabled:opacity-30 @md:h-9 @md:w-9"
                    >
                      {button.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-label={tx("Xóa tài liệu")}
                    onClick={() => {
                      setError("");
                      onError("");
                      onChange(files.filter((_, position) => position !== index));
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-xl border-2 border-[var(--sp-pink-line)] bg-white text-[var(--sp-pink-dark)] hover:bg-[var(--sp-pink-bg)] @md:h-9 @md:w-9"
                  >
                    <IconX size={14} />
                  </button>
                </div>
              </div>
            );
          })}

          {files.length < maxFiles && (
            <label
              htmlFor="study-material"
              className="mt-1 grid cursor-pointer grid-cols-[44px_minmax(0,1fr)] items-center gap-3 rounded-2xl border-2 border-dashed border-[var(--sp-lav-line)] bg-[var(--sp-lav)] p-3 @md:grid-cols-[26px_44px_minmax(0,1fr)]"
            >
              <span className="hidden @md:block" />
              <span className="flex h-[44px] w-[44px] items-center justify-center rounded-xl border-2 border-[var(--sp-lav-line)] bg-white text-[22px] font-bold text-[var(--sp-peri-dark)]">
                +
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-bold text-[var(--sp-ink)]">
                  {tx("Thêm file")} <span className="font-semibold text-[var(--sp-muted)]">· {tx("chọn hoặc kéo thả nhiều file cùng lúc")}</span>
                </span>
                <span className="block text-[12px] text-[var(--sp-muted)]">{tx("PDF, DOCX, PPTX · tối đa {0} MB, {1} trang", [maxMb, maxFilePages])}</span>
              </span>
            </label>
          )}
        </div>
      ) : compact ? (
        /* ---------- Khu kéo thả gọn: một hàng ---------- */
        <label
          htmlFor="study-material"
          {...dragProps}
          className={`grid cursor-pointer grid-cols-[60px_minmax(0,1fr)_auto] items-center gap-4 rounded-[18px] border-2 border-dashed p-4 transition duration-200 ${
            isDragging
              ? "scale-[1.01] border-[var(--sp-peri)] bg-[var(--sp-lav)]"
              : error
                ? "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)]/50"
                : "border-[var(--sp-lav-line)] bg-[var(--sp-lav)] hover:border-[var(--sp-peri)]"
          }`}
        >
          <span
            className="relative flex h-[60px] w-[60px] items-center justify-center rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-white text-[var(--sp-peri-dark)] shadow-[3px_3px_0_var(--sp-pink-line)]"
            aria-hidden="true"
          >
            <IconFile size={26} />
            <Sparkle size={13} className="sp-twinkle absolute -right-2 -top-2 text-[var(--sp-yellow)]" />
          </span>
          <span className="min-w-0">
            <span className="block text-[14.5px] font-bold text-[var(--sp-ink)]">
              {isDragging ? tx("Thả tài liệu vào đây") : tx("Kéo thả hoặc bấm để chọn tài liệu")}
            </span>
            <span className="mt-0.5 block text-[12.5px] text-[var(--sp-muted)]">{tx("PDF, DOCX, PPTX · tối đa {0} MB, {1} trang", [maxMb, maxFilePages])}</span>
          </span>
          <span className="text-[13px] font-extrabold text-[var(--sp-peri-dark)]">{tx("Chọn tệp")}</span>
        </label>
      ) : (
        /* ---------- Khu kéo thả ---------- */
        <label
          htmlFor="study-material"
          {...dragProps}
          className={`group relative flex cursor-pointer flex-col items-center overflow-hidden rounded-[22px] border-2 border-dashed px-5 pb-7 pt-8 text-center transition duration-200 ${
            isDragging
              ? "scale-[1.01] border-[var(--sp-peri)] bg-[var(--sp-lav)]"
              : error
                ? "border-[var(--sp-pink-line)] bg-[var(--sp-pink-bg)]/50"
                : "border-[var(--sp-lav-line)] bg-[var(--sp-surface-2)] hover:border-[var(--sp-peri)] hover:bg-[var(--sp-lav)]"
          }`}
        >
          {/* Minh hoạ: chồng tài liệu */}
          <div className="relative mb-5 h-[92px] w-[150px]" aria-hidden="true">
            <DocCard className="left-2 top-3 -rotate-[14deg] transition duration-300 group-hover:-translate-x-2 group-hover:-rotate-[20deg]" type="pdf" />
            <DocCard className="right-2 top-3 rotate-[14deg] transition duration-300 group-hover:translate-x-2 group-hover:rotate-[20deg]" type="pptx" />
            <DocCard
              className={`left-1/2 top-0 z-10 -translate-x-1/2 transition duration-300 ${
                isDragging ? "-translate-y-3" : "group-hover:-translate-y-2"
              }`}
              type="docx"
              main
            />
            <Sparkle size={18} className="sp-twinkle absolute -right-3 -top-1 text-[var(--sp-yellow)]" />
            <Sparkle size={12} className="sp-twinkle absolute -left-2 bottom-2 text-[var(--sp-pink)]" />
          </div>

          <p className="text-[17px] font-bold text-[var(--sp-ink)]">
            {isDragging ? tx("Thả tài liệu vào đây") : tx("Kéo thả tài liệu vào đây")}
          </p>
          <p className="mt-1 text-sm text-[var(--sp-muted)]">

            {tx("hoặc")}{" "}
            <span className="font-bold text-[var(--sp-peri-dark)] underline decoration-2 underline-offset-4">

              {tx("chọn từ thiết bị")}
            </span>
          </p>

          <div className="mt-4 flex flex-wrap justify-center gap-1.5">
            {["pdf", "docx", "pptx"].map((type) => {
              const style = FILE_TYPES[type];
              return (
                <span
                  key={type}
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${style.bg} ${style.text}`}
                >
                  {style.label}
                </span>
              );
            })}
            <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-[var(--sp-muted)]">
              DOC · PPT
            </span>
            <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-[var(--sp-muted)]">

              {tx("Tối đa {0} MB, {1} trang", [maxMb, maxFilePages])}
            </span>
          </div>
        </label>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-[var(--sp-pink-dark)]">
          {error}
        </p>
      )}

      {/* Mẹo */}
      {showTips && (
      <div className="mt-3 flex gap-3 rounded-2xl border border-[var(--sp-line)] bg-white px-4 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--sp-amber-bg)] text-[var(--sp-amber-dark)]">
          <IconBulb size={17} />
        </span>
        <div className="text-[13px] leading-5 text-[var(--sp-text-2)]">
          <p className="font-bold text-[var(--sp-ink)]">{tx("Mẹo để AI chia bài chính xác hơn")}</p>
          <ul className="mt-1 grid gap-x-5 gap-y-0.5 sm:grid-cols-2">
            <li className="flex gap-1.5">
              <IconFile size={13} className="mt-1 shrink-0 text-[var(--sp-peri-dark)]" />

              {tx("Tài liệu có mục lục, tên chương rõ ràng")}
            </li>
            <li className="flex gap-1.5">
              <IconFile size={13} className="mt-1 shrink-0 text-[var(--sp-peri-dark)]" />

              {tx("PDF dạng chữ, không phải ảnh chụp/scan")}
            </li>
            <li className="flex gap-1.5">
              <IconFile size={13} className="mt-1 shrink-0 text-[var(--sp-peri-dark)]" />

              {tx("Đủ các chương sẽ thi (một hoặc nhiều file)")}
            </li>
            <li className="flex gap-1.5">
              <IconFile size={13} className="mt-1 shrink-0 text-[var(--sp-peri-dark)]" />

              {tx("Bỏ bớt trang bìa, đề bài không cần học")}
            </li>
          </ul>
        </div>
      </div>
      )}
    </div>
  );
}

function DocCard({
  type,
  className,
  main,
}: {
  type: keyof typeof FILE_TYPES;
  className: string;
  main?: boolean;
}) {
  const style = FILE_TYPES[type];
  return (
    <span
      className={`absolute block h-[78px] w-[62px] rounded-xl border-2 bg-white ${
        main ? "border-[var(--sp-purple)] shadow-[3px_3px_0_var(--sp-lav-line)]" : "border-[var(--sp-line)]"
      } ${className}`}
    >
      <span className="absolute left-2 right-3 top-3 h-1 rounded bg-[var(--sp-line)]" />
      <span className="absolute left-2 right-5 top-5.5 h-1 rounded bg-[var(--sp-line)]" />
      <span className="absolute left-2 right-4 top-8 h-1 rounded bg-[var(--sp-line)]" />
      <span
        className={`absolute bottom-2 left-2 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${style.bg} ${style.text}`}
      >
        {style.label}
      </span>
    </span>
  );
}
