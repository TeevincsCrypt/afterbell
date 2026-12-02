import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-face", display: "swap" });

export const metadata: Metadata = {
  title: { default: "AfterBell — Autonomous Stock Treasury Protocol", template: "%s · AfterBell" },
  description: "Create AI treasury agents that research tokenized stocks, propose portfolios and rebalance under smart-contract-enforced rules on Base. The stock market closes. Intelligence doesn't.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#e9f0fb", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body className="min-h-screen">
        {/* Liquid Glass light field: the moving color that every glass surface refracts. */}
        <div className="ab-lightfield" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </div>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
