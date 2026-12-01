import Image from "next/image";

/* Biểu tượng tròn Starly (khỉ đội sao) — dùng khi chỗ hẹp: điện thoại, màn chờ */
export default function BrandMark({ size = 44, logoAttr = false }: { size?: number; logoAttr?: boolean }) {
  return (
    <span
      {...(logoAttr ? { "data-sp-logo": "" } : {})}
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full"
      style={{ width: size, height: size }}
    >
      <Image src="/brand/starly-icon.png" alt="" width={size} height={size} priority className="h-full w-full object-contain" />
    </span>
  );
}

/* Logo đầy đủ Starly (khỉ + chữ STARLY + "Học đúng cách hơn mỗi ngày") cho góc trên bên trái */
export function BrandLogo({ width = 216, logoAttr = false, className = "" }: { width?: number; logoAttr?: boolean; className?: string }) {
  return (
    <span {...(logoAttr ? { "data-sp-logo": "" } : {})} className={`block ${className}`} style={{ width }}>
      <Image
        src="/brand/starly-logo.png"
        alt="Starly – Học đúng cách hơn mỗi ngày"
        width={440}
        height={341}
        priority
        className="h-auto w-full transition-transform duration-300 hover:-rotate-2 hover:scale-[1.03]"
      />
    </span>
  );
}
