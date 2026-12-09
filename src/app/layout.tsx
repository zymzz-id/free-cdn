import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Free & Open CDN — Free CDN & Cloud Asset Platform",
  description:
    "Production-grade free CDN & cloud asset platform: upload, optimize, and serve assets globally via Cloudflare R2.",
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
      "http://localhost:3000",
  ),
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetBrainsMono.variable} dark`}>
      <body className="min-h-screen bg-[#09090b] text-zinc-50 antialiased">
        {children}
        <Toaster richColors position="top-right" theme="dark" />
      </body>
    </html>
  );
}
