import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { e2eDiagnosticsScript } from "@/lib/e2e-diagnostics";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Rebel Move", template: "%s | Rebel Move" },
  description:
    "Plan, coordinate, and follow your household move with Rebel Move.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {process.env.REBEL_E2E_DIAG === "1" && (
        <head>
          <script dangerouslySetInnerHTML={{ __html: e2eDiagnosticsScript }} />
        </head>
      )}
      <body className="min-h-full flex flex-col">
        {process.env.REBEL_E2E_DIAG === "1" && <pre id="__diag" hidden />}
        {children}
      </body>
    </html>
  );
}
