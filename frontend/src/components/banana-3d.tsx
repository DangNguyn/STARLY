/*
 * Trái chuối vẽ kiểu khối 3D (đổ bóng, mặt sáng/tối, vệt bóng loáng, cuống hình trụ).
 * Dùng cho chuối rơi ở khung chào trang Tổng quan. id gradient theo `uid` để vẽ nhiều trái cùng lúc.
 */
export function Banana3D({ uid, className }: { uid: string; className?: string }) {
  const id = (name: string) => `bn3-${name}-${uid}`;
  return (
    <svg className={className} viewBox="0 0 72 64" aria-hidden="true">
      <defs>
        <linearGradient id={id("body")} x1="0.2" y1="0.1" x2="0.7" y2="1">
          <stop offset="0" stopColor="#fff6b8" />
          <stop offset="0.28" stopColor="#ffe45c" />
          <stop offset="0.62" stopColor="#f9c41a" />
          <stop offset="1" stopColor="#d98e00" />
        </linearGradient>
        <linearGradient id={id("belly")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c27a00" stopOpacity="0" />
          <stop offset="1" stopColor="#a35f00" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={id("stem")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#6f8f2a" />
          <stop offset="0.45" stopColor="#a7c24a" />
          <stop offset="1" stopColor="#4f6a1c" />
        </linearGradient>
        <radialGradient id={id("cap")} cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#8a6a3a" />
          <stop offset="1" stopColor="#4a3112" />
        </radialGradient>
        <filter id={id("soft")} x="-20%" y="-20%" width="140%" height="150%">
          <feGaussianBlur stdDeviation="0.6" />
        </filter>
      </defs>
      {/* thân chuối: hình lưỡi liềm */}
      <path
        d="M9 14 C4 32 13 52 34 58 C49 62 62 56 67 47 C68 44.5 65.5 43.5 63.5 45 C56 48 45 47.5 36 42.5 C25 36.5 19.5 26 19.5 14 C19.5 10 10.5 10 9 14 Z"
        fill={`url(#${id("body")})`}
        stroke="#9a5b00"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      {/* mặt dưới tối (khối tròn) */}
      <path d="M10 27 C13 44 24 55 38 57 C51 58 60 53 65 46 C57 52 45 54 33 50 C20 45 12 36 10 27 Z" fill={`url(#${id("belly")})`} />
      {/* gờ dọc thân */}
      <path d="M14.5 18 C15.5 32 23.5 44 37 50 C47 53.5 56 52 62 48" fill="none" stroke="#e0a100" strokeWidth="1" opacity="0.55" />
      {/* vệt bóng loáng */}
      <path d="M12 18 C11.5 30 17.5 41 29.5 48" fill="none" stroke="#fffbe0" strokeWidth="3.2" strokeLinecap="round" opacity="0.85" filter={`url(#${id("soft")})`} />
      <ellipse cx="13.6" cy="23" rx="1.5" ry="3.6" fill="#fff" opacity="0.9" transform="rotate(-12 16 22)" />
      {/* đốm chín */}
      <circle cx="40" cy="50" r="0.9" fill="#8a5200" opacity="0.6" />
      <circle cx="47" cy="51.5" r="0.7" fill="#8a5200" opacity="0.5" />
      <circle cx="28" cy="44" r="0.6" fill="#8a5200" opacity="0.45" />
      {/* cuống hình trụ */}
      <path d="M10.5 13.5 L10 5.2 C9.9 3.6 15 3.4 15.2 5 L17.5 13.4 Z" fill={`url(#${id("stem")})`} stroke="#3d5214" strokeWidth="1" strokeLinejoin="round" />
      <ellipse cx="12.6" cy="4.8" rx="2.7" ry="1.4" fill={`url(#${id("cap")})`} stroke="#3a250c" strokeWidth="0.8" />
      {/* núm đuôi */}
      <path d="M63.5 45.2 C65.5 43.8 67.8 44.3 67.6 46.2 C67.3 47.8 65.2 48 64 47.2 Z" fill="#5a3a12" />
    </svg>
  );
}
