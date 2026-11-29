import Image from "next/image";

/* Bông tuyết trắng, viền tím đậm để nổi trên nền xanh */
function Snowflake({ size = 14, className = "" }: { size?: number; className?: string }) {
  const arms = [0, 60, 120];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className={className}>
      {[
        { stroke: "var(--sp-purple-deep)", width: 4.2 },
        { stroke: "#ffffff", width: 2 },
      ].map((layer) => (
        <g key={layer.stroke} stroke={layer.stroke} strokeWidth={layer.width} strokeLinecap="round" fill="none">
          {arms.map((angle) => (
            <g key={angle} transform={`rotate(${angle} 12 12)`}>
              <path d="M12 2.5v19" />
              <path d="M9.2 4.6 12 7.2l2.8-2.6M9.2 19.4 12 16.8l2.8 2.6" />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}

/* Logo StudyPilot: Pilot (linh vật) trong ô xanh, bông tuyết góc phải */
export default function BrandMark({ size = 44, logoAttr = false }: { size?: number; logoAttr?: boolean }) {
  return (
    <span
      {...(logoAttr ? { "data-sp-logo": "" } : {})}
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-[14px] border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-peri)] shadow-[2px_2px_0_var(--sp-purple-deep)]"
      style={{ width: size, height: size }}
    >
      <Image
        src="/brand/pilot-noel.png"
        alt=""
        width={size}
        height={size}
        priority
        className="mt-[6%] h-full w-[96%] object-contain"
      />
      <Snowflake size={Math.round(size * 0.34)} className="absolute right-[6%] top-[6%]" />
    </span>
  );
}
