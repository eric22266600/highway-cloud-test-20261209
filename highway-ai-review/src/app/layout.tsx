import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "交通部高速公路局 · 廠商送審文件 AI 預審系統",
  description:
    "高速公路局廠商送審文件 AI 預審、文件審查與版本差異比對系統",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant">
      <body className="min-h-screen bg-surface text-on-surface font-sans antialiased selection:bg-primary/15">
        {children}
      </body>
    </html>
  );
}
