import type { Metadata } from "next";
import {
  Abril_Fatface,
  Bebas_Neue,
  Caveat,
  Crimson_Pro,
  DM_Sans,
  Dancing_Script,
  EB_Garamond,
  Fira_Code,
  Fraunces,
  Geist,
  Inter,
  JetBrains_Mono,
  Lato,
  Lora,
  Merriweather,
  Montserrat,
  Nunito,
  Open_Sans,
  Oswald,
  Pacifico,
  Playfair_Display,
  Poppins,
  PT_Serif,
  Quicksand,
  Raleway,
  Roboto,
  Rubik,
  Sacramento,
  Source_Sans_3,
} from "next/font/google";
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

// STYLE panel fonts (P1-9, lib/block-style.ts): the audit §3 inventory,
// served the same way as the Manifest fonts above (next/font/google,
// self-hosted, referenced by CSS variable). Each loads 400 + 700 and true
// italics where the family has them; the four single-weight
// display/handwriting faces load 400 only. Georgia is web-safe and needs
// no entry here. Nunito is already loaded above as --font-nunito.
// (next/font requires one top-level const per loader call.)
const styleInter = Inter({ variable: "--font-style-inter", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleRoboto = Roboto({ variable: "--font-style-roboto", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleOpenSans = Open_Sans({ variable: "--font-style-open-sans", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleLato = Lato({ variable: "--font-style-lato", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const stylePoppins = Poppins({ variable: "--font-style-poppins", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleMontserrat = Montserrat({ variable: "--font-style-montserrat", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleRaleway = Raleway({ variable: "--font-style-raleway", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleSourceSans3 = Source_Sans_3({ variable: "--font-style-source-sans-3", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleDmSans = DM_Sans({ variable: "--font-style-dm-sans", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleQuicksand = Quicksand({ variable: "--font-style-quicksand", subsets: ["latin"], weight: ["400", "700"] });
const styleRubik = Rubik({ variable: "--font-style-rubik", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const stylePlayfairDisplay = Playfair_Display({ variable: "--font-style-playfair-display", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleMerriweather = Merriweather({ variable: "--font-style-merriweather", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleLora = Lora({ variable: "--font-style-lora", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const stylePtSerif = PT_Serif({ variable: "--font-style-pt-serif", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleCrimsonPro = Crimson_Pro({ variable: "--font-style-crimson-pro", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleEbGaramond = EB_Garamond({ variable: "--font-style-eb-garamond", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleBebasNeue = Bebas_Neue({ variable: "--font-style-bebas-neue", subsets: ["latin"], weight: ["400"] });
const styleOswald = Oswald({ variable: "--font-style-oswald", subsets: ["latin"], weight: ["400", "700"] });
const styleAbrilFatface = Abril_Fatface({ variable: "--font-style-abril-fatface", subsets: ["latin"], weight: ["400"] });
const stylePacifico = Pacifico({ variable: "--font-style-pacifico", subsets: ["latin"], weight: ["400"] });
const styleDancingScript = Dancing_Script({ variable: "--font-style-dancing-script", subsets: ["latin"], weight: ["400", "700"] });
const styleCaveat = Caveat({ variable: "--font-style-caveat", subsets: ["latin"], weight: ["400", "700"] });
const styleSacramento = Sacramento({ variable: "--font-style-sacramento", subsets: ["latin"], weight: ["400"] });
const styleJetBrainsMono = JetBrains_Mono({ variable: "--font-style-jetbrains-mono", subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"] });
const styleFiraCode = Fira_Code({ variable: "--font-style-fira-code", subsets: ["latin"], weight: ["400", "700"] });

const styleFontClasses = [
  styleInter, styleRoboto, styleOpenSans, styleLato, stylePoppins,
  styleMontserrat, styleRaleway, styleSourceSans3, styleDmSans,
  styleQuicksand, styleRubik, stylePlayfairDisplay, styleMerriweather,
  styleLora, stylePtSerif, styleCrimsonPro, styleEbGaramond,
  styleBebasNeue, styleOswald, styleAbrilFatface, stylePacifico,
  styleDancingScript, styleCaveat, styleSacramento, styleJetBrainsMono,
  styleFiraCode,
].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  title: "OrderForm",
  description: "Simple group-buy order forms: product lists, live totals, instant order notifications.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${fraunces.variable} ${nunito.variable} ${styleFontClasses} h-full antialiased`}>
      <body className="min-h-full bg-neutral-50 font-sans text-neutral-900">{children}</body>
    </html>
  );
}
