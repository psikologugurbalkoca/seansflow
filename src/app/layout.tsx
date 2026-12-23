import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SeansFlow — Psikolojik Danışmanlık Seans ve Randevu Yönetimi",
  description:
    "Çakışma korumalı psikolojik danışmanlık randevu, seans takibi ve klinik analitik platformu.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr">
      <body className="min-h-screen antialiased bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}
