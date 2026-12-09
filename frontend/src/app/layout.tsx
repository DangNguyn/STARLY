
import type { Metadata } from "next";
import {
  Baloo_2,
  Be_Vietnam_Pro,
  Geist_Mono,
  Playfair_Display,
} from "next/font/google";
import "./globals.css";
import AppShell from "@/components/app-shell";
import { AuthProvider } from "@/components/auth-provider";
import { Suspense } from "react";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

// Chữ tiêu đề lớn: tròn, mập, hợp chữ STARLY của logo (thay Anton 2/12/2026)
const anton = Baloo_2({
  variable: "--font-sp-display",
  subsets: ["latin", "vietnamese"],
  weight: ["700", "800"],
});

// Chữ nội dung: thiết kế riêng cho tiếng Việt, dễ đọc
const beVietnamPro = Be_Vietnam_Pro({
  variable: "--font-sp-body",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800"],
});

// Chữ nghiêng trang trí (ngày tháng, lời chào)
const playfair = Playfair_Display({
  variable: "--font-sp-accent",
  subsets: ["latin", "vietnamese"],
  weight: ["600", "700"],
  style: ["italic"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Starly | Đồng hành học tập cùng AI",
  description: "Lập kế hoạch, học tập và đánh giá năng lực cùng Starly.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={`${anton.variable} ${beVietnamPro.variable} ${playfair.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* Bật chế độ tối trước khi trang hiện ra */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Tải sẵn Starly 3D ngay khi mở web (trùng địa chỉ với STARLY_SOURCE trong starly-model.tsx) */}
        <link rel="preload" href="/mascot/starly-wardrobe.glb?v=4" as="fetch" type="model/gltf-binary" crossOrigin="anonymous" />
        <link rel="modulepreload" href="/mascot/model-viewer.min.js" />
      </head>
      <body className="min-h-full">
        <AuthProvider>
          <Suspense fallback={<div className="min-h-screen bg-[var(--sp-paper)]" />}>
            <AppShell>{children}</AppShell>
          </Suspense>
        </AuthProvider>
      </body>
    </html>
  );
}
