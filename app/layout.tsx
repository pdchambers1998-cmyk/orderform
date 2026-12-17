import type { Metadata } from "next";
import { Fraunces, Geist, Nunito } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Manifest design system fonts (see DESIGN.md). Loaded app-wide so public
// pages using the Manifest signature theme can reference them via CSS vars.
const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
});

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "OrderForm",
  description: "Simple group-buy order forms: product lists, live totals, instant order notifications.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${fraunces.variable} ${nunito.variable} h-full antialiased`}>
      <body className="min-h-full bg-neutral-50 font-sans text-neutral-900">{children}</body>
    </html>
  );
}
