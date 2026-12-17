import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col items-center justify-center px-4 py-16 text-center">
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
        Order<span className="text-emerald-600">Form</span>
      </h1>
      <p className="mt-4 max-w-xl text-lg text-neutral-600">
        Group-buy order forms in minutes: product cards with photos, variants, bulk tiers and
        sale pricing, live totals with coupons and promotions, shipping options, payment
        instructions and proof uploads. Buyers never need an account, and it is free forever:
        no paid tier, no payment processing, just orders.
      </p>
      <div className="mt-8 flex gap-3">
        <Link
          href="/signup"
          className="rounded-xl bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700"
        >
          Create a form
        </Link>
        <Link
          href="/login"
          className="rounded-xl border border-neutral-300 bg-white px-5 py-3 font-semibold hover:bg-neutral-100"
        >
          Sign in
        </Link>
      </div>
      <ul className="mt-12 grid max-w-xl gap-3 text-left text-sm text-neutral-600 sm:grid-cols-2">
        <li className="rounded-xl bg-white p-4 shadow-sm">Block-based builder: header, products, MOQ progress, address, payment blocks, custom fields</li>
        <li className="rounded-xl bg-white p-4 shadow-sm">Pricing engine: variants, bulk tiers, sales with countdowns, coupons, bundles, buy-X-get-Y promos</li>
        <li className="rounded-xl bg-white p-4 shadow-sm">Per-form theming: colors, fonts, backgrounds, header images, holiday presets</li>
        <li className="rounded-xl bg-white p-4 shadow-sm">Orders dashboard with statuses and CSV export, email and Telegram pings, buyer confirmations</li>
        <li className="rounded-xl bg-white p-4 shadow-sm">Share forms with collaborators, duplicate forms, draft and publish states</li>
        <li className="rounded-xl bg-white p-4 shadow-sm">Full developer API with personal API keys, so your tools and AI agents can run your forms</li>
      </ul>
      <p className="mt-10 text-sm text-neutral-500">
        <a href="/support" className="underline">Support</a> ·{" "}
        <a href="/developers" className="underline">API docs</a>
      </p>
    </main>
  );
}
