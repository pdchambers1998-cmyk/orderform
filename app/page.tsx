import Link from "next/link";
import { LoadBar, Stamp } from "@/components/Manifest";
import { MANIFEST } from "@/lib/themes";

/**
 * Landing page, set in the Manifest design system (DESIGN.md): warm cream
 * paper, dock-navy ink, Fraunces poster type, a dock-talk ticker, promise
 * blocks, and a sample manifest card built from the real signature pieces.
 */

const TICKER_LINES = [
  "What's in the crate",
  "How many",
  "When it ships",
  "Who signed for it",
  "No hype, just the manifest",
  "Free forever",
  "Buyers never need an account",
];

const PROMISES = [
  {
    title: "Priced in the open",
    body: "Every card shows the price, the sale, and what's left. The total on the card is the total on the dock. No surprises, no fine print.",
  },
  {
    title: "Counted twice",
    body: "Stock and minimums are tracked like freight: loaded, stamped, and signed for. When the minimum's met, the crate ships. You'll know the moment it is.",
  },
  {
    title: "Yours, not ours",
    body: "We never take a cut of your orders and we never process your payments. You post how to pay; buyers pay you. Simple as a handshake.",
  },
];

const FEATURES = [
  "Block-based builder: header, products, MOQ progress, address, payment blocks, custom fields",
  "Pricing engine: variants, bulk tiers, sales with countdowns, coupons, bundles, buy-X-get-Y promos",
  "Per-form theming: colors, fonts, backgrounds, header images, holiday presets, and the Manifest signature",
  "Orders dashboard with statuses and CSV export, email and Telegram pings, buyer confirmations",
  "Share forms with collaborators, duplicate forms, draft and publish states",
  "Full developer API with personal API keys, so your tools and AI agents can run your forms",
];

export default function HomePage() {
  const ticker = [...TICKER_LINES, ...TICKER_LINES];
  return (
    <main
      className="font-body min-h-screen"
      style={{ backgroundColor: MANIFEST.paper, color: MANIFEST.ink }}
    >
      {/* Ticker */}
      <div
        className="overflow-hidden py-2.5"
        style={{ backgroundColor: MANIFEST.ink, color: MANIFEST.paper }}
        aria-hidden="true"
      >
        <div className="mf-marquee-track">
          {[0, 1].map((half) => (
            <span key={half} className="flex shrink-0 items-center">
              {ticker.map((line, i) => (
                <span
                  key={`${half}-${i}`}
                  className="flex items-center text-[13px] font-extrabold uppercase tracking-[0.18em]"
                >
                  <span className="px-4">{line}</span>
                  <span style={{ color: MANIFEST.gold }}>•</span>
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      <div className="mx-auto w-full max-w-4xl px-4 pb-20 pt-14 sm:pt-20">
        {/* Poster headline */}
        <p className="text-center text-[13px] font-extrabold uppercase tracking-[0.22em]" style={{ color: MANIFEST.gold }}>
          OrderForm · The Manifest System
        </p>
        <h1 className="font-display mt-4 text-center text-5xl font-black leading-[1.05] sm:text-6xl">
          Run your group buy
          <br />
          like <span style={{ color: MANIFEST.safety }}>freight.</span>
        </h1>
        <div aria-hidden="true" className="mx-auto mt-6 h-[3px] w-28 rounded-full" style={{ backgroundColor: MANIFEST.gold }} />
        <p className="mx-auto mt-6 max-w-xl text-center text-lg font-medium leading-relaxed" style={{ opacity: 0.85 }}>
          Every group buy runs on a manifest: what's in the crate, how many, when it ships, who
          signed for it. OrderForm prints that manifest like a poster and organizes it like a
          card binder. Buyers never need an account, and it is free forever: no paid tier, no
          payment processing, just orders.
        </p>
        <div className="mt-9 flex flex-wrap justify-center gap-4">
          <Link
            href="/signup"
            className="mf-btn px-6 py-3 font-extrabold text-white"
            style={{ backgroundColor: MANIFEST.safety }}
          >
            Create a form
          </Link>
          <Link
            href="/login"
            className="mf-btn px-6 py-3 font-extrabold"
            style={{ backgroundColor: MANIFEST.paper, color: MANIFEST.ink }}
          >
            Sign in
          </Link>
        </div>

        {/* Sample manifest card + promises */}
        <div className="mt-16 grid items-start gap-6 md:grid-cols-5">
          <div className="md:col-span-2">
            <p className="mb-3 text-[12px] font-extrabold uppercase tracking-[0.18em]" style={{ opacity: 0.6 }}>
              Off a real form, it looks like this
            </p>
            <article
              className="relative overflow-hidden"
              style={{
                backgroundColor: MANIFEST.paper,
                border: `2px solid ${MANIFEST.ink}`,
                borderRadius: 12,
                boxShadow: `4px 4px 0 ${MANIFEST.ink}`,
              }}
            >
              <div className="pointer-events-none absolute right-2.5 top-2.5 z-10">
                <Stamp color={MANIFEST.gold}>Sale</Stamp>
              </div>
              <div
                className="flex aspect-[4/3] w-full items-center justify-center text-6xl"
                style={{ backgroundColor: MANIFEST.sky }}
              >
                📦
              </div>
              <div className="p-4">
                <h3 className="font-display text-lg font-bold leading-snug">River Roast, 10-kit crate</h3>
                <p className="mt-0.5 text-sm font-medium" style={{ opacity: 0.7 }}>
                  Small-batch, stamped and counted.
                </p>
                <div className="mf-tear mt-3 pt-3">
                  <p className="font-extrabold" style={{ color: MANIFEST.safety }}>
                    $140.00{" "}
                    <span className="ml-1 font-medium line-through" style={{ color: MANIFEST.ink, opacity: 0.45 }}>
                      $175.00
                    </span>
                  </p>
                  <div className="mt-2">
                    <LoadBar value={7} max={25} label="Left 7" />
                  </div>
                  <span
                    className="mf-btn mt-3.5 block py-2 text-center text-sm font-extrabold text-white"
                    style={{ backgroundColor: MANIFEST.safety }}
                  >
                    Add to cart
                  </span>
                </div>
              </div>
            </article>
          </div>

          <div className="space-y-4 md:col-span-3">
            {PROMISES.map((p, i) => (
              <section
                key={p.title}
                className="p-5"
                style={{
                  backgroundColor: MANIFEST.paper,
                  border: `2px solid ${MANIFEST.ink}`,
                  borderRadius: 12,
                  boxShadow: `4px 4px 0 ${MANIFEST.ink}`,
                }}
              >
                <h2 className="font-display text-xl font-bold">
                  <span className="mr-2" style={{ color: MANIFEST.gold }}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {p.title}
                </h2>
                <p className="mt-1.5 font-medium leading-relaxed" style={{ opacity: 0.85 }}>
                  {p.body}
                </p>
              </section>
            ))}
          </div>
        </div>

        {/* The fine manifest print: features */}
        <h2 className="font-display mt-16 text-center text-2xl font-bold">Everything on the bill of lading</h2>
        <ul className="mt-6 grid gap-3 text-left text-sm font-medium sm:grid-cols-2">
          {FEATURES.map((f) => (
            <li
              key={f}
              className="p-4"
              style={{
                backgroundColor: MANIFEST.paper,
                border: `2px solid ${MANIFEST.ink}`,
                borderRadius: 12,
                boxShadow: `4px 4px 0 ${MANIFEST.ink}`,
              }}
            >
              {f}
            </li>
          ))}
        </ul>

        <p className="mt-12 text-center text-sm font-semibold" style={{ opacity: 0.7 }}>
          <a href="/support" className="underline">Support</a> ·{" "}
          <a href="/developers" className="underline">API docs</a>
        </p>
      </div>
    </main>
  );
}
