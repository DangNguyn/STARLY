import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Ẩn nút tròn chữ "N" của Next.js khi chạy dev (lỗi biên dịch vẫn hiện bình thường)
  devIndicators: false,
  // Starly 3D (~10 MB): cho trình duyệt giữ lâu, lần sau vào là có ngay. Đổi file .glb thì tăng ?v= ở chỗ gọi.
  async headers() {
    return [
      { source: "/mascot/:file*.glb", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] },
      { source: "/mascot/model-viewer.min.js", headers: [{ key: "Cache-Control", value: "public, max-age=604800" }] },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  // Web cần đăng nhập nên mọi trang vẽ ở trình duyệt sau khi biết người dùng là ai.
  // Chỉ kiểm tra "instant navigation" ở trang nào tự khai báo `instant`, để hết cảnh báo ở mọi trang.
  experimental: {
    instantInsights: {
      validationLevel: "manual-warning",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
