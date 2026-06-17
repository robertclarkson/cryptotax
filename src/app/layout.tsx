import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Crypto Tax NZ",
    template: "%s - Crypto Tax NZ",
  },
  description: "Weighted average cost crypto tax calculator for NZ",
};

const navLinks = [
  { href: "/", label: "Holdings" },
  { href: "/transactions", label: "Transactions" },
  { href: "/import", label: "Import" },
  { href: "/report/summary", label: "Summary" },
  { href: "/report", label: "Tax Report" },
  { href: "/prices", label: "Prices" },
];

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col overflow-x-clip bg-zinc-950 text-zinc-100">
        <header className="border-b border-zinc-800 bg-zinc-900 text-zinc-100 print:hidden">
          <nav className="mx-auto max-w-5xl px-4 py-3 flex items-center gap-6">
            <span className="font-semibold tracking-tight">Crypto Tax NZ</span>
            {navLinks.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="text-sm text-zinc-400 hover:text-white"
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-5xl px-4 py-8 flex-1">{children}</main>
      </body>
    </html>
  );
}
