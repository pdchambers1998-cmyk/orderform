# OrderForm

A full-featured group-buy order form platform (reference-class feature set, original
design and branding; the name "OrderForm" is a placeholder you can rename).
Sellers build forms from ordered blocks, share a public link like
`/f/december-group-buy`, and buyers order with no account: product cards, variants,
bulk tiers, sales with countdowns, coupons and promotions, shipping options,
payment instructions, and payment-proof uploads. There is **no payment
processing** (sellers collect payment themselves, exactly like the reference product) and it is
**free forever**: no paid tier.

**Stack:** Next.js (App Router, TypeScript) on Vercel, Supabase (Postgres + Auth +
Storage), Tailwind CSS. Repo is GitHub-ready.

---

## Feature map

**Accounts and auth**
- Email + password signup with email verification (Supabase Auth), password
  recovery flow, account settings page (profile, change password).
- Passkey (WebAuthn) sign-in: register passkeys in Settings, sign in with
  Face ID / Touch ID / security key on the login page.
- API keys: generate/revoke in Settings. Keys look like `of_live_...`, only the
  SHA-256 hash is stored, and a key powers the developer API (including
  connected AI/agent access) with its owner's permissions.

**Form modes: group buy and storefront**
- Every form has a mode, picked in the builder (Form details): **Group buy**
  (the default, the original behavior) or **Storefront**. The mode is stored
  in the form's `settings` JSONB as `settings.mode`; absent means group buy.
- Group buy: `/f/<slug>` is one order sheet (quantity steppers, MOQ progress
  bar, place one order).
- Storefront: `/f/<slug>` renders a store with the same theme and branding:
  a product grid with photos, prices/sale prices, and stock badges; category
  filter chips (products get a free-text **Category** in the product editor;
  products sharing a name share a shelf) plus a search box; a product detail
  view (full description, variant picker, quantity, bulk-tier notes); and a
  cart drawer that persists while browsing (React state + `localStorage`
  keyed `orderform-cart:<slug>`). Stores are always open: the MOQ and the
  MOQ progress block do not apply. Checkout from the cart renders the form's
  other blocks (customer info, address, payment instructions, payment proof,
  coupon, custom questions) and submits through the **same** pipeline as
  group buy: the same `lib/pricing.ts` engine, `/api/coupon`,
  `/api/upload-proof`, and `/api/submit` (server re-prices authoritatively).
- Seller store index: `/store/<owner-id>` (the owner's Supabase user id;
  the builder shows the link on published storefronts) lists all of that
  seller's published storefront forms with covers and product counts.

**Forms**
- A form is an ordered list of **blocks** (drag to reorder in the builder):
  singleton blocks `form_header`, `products`, `moq_progress`, `customer_info`,
  `address`, `payment_instructions`, `payment_proof`, `coupon`, plus field
  blocks (short/long text, dropdown, checkboxes, radio, number, email, phone).
- Draft vs published states with publish/unpublish, custom slug, public URL
  `/f/<slug>`, duplicate form (deep copy), delete form.
- Sharing: invite collaborators by email; collaborators can edit the form and
  manage orders; the forms list shows order counts, status, and shared forms
  with their role.

**Products and pricing**
- Products: name, description, image upload (Supabase Storage), custom label,
  multiple variants/options each with its own price, bulk pricing tiers,
  sale pricing with compare-at price and an optional countdown end time,
  stock quantities.
- Pricing engine (one implementation, used live in the browser and again
  authoritatively on the server): line prices, promotions (percent off a
  product, buy-X-get-Y, bundle pricing, per-promo product exclusions),
  coupons (percent/fixed, min subtotal, max uses, expiry), shipping options,
  and a minimum order quantity (MOQ) with a buyer-facing progress bar.

**Order flow (public form)**
- Mobile-first themed page rendering the blocks in order: product cards with
  quantity steppers and variant pickers, live subtotal/discount/shipping/total,
  customer info, shipping address + shipping method, coupon entry with live
  validation, payment instructions, payment-proof upload (private bucket),
  honeypot + rate limiting, order confirmation screen, buyer confirmation
  email, and a Report-this-form link.

**Notifications**
- Instant seller email on each new order (Resend), buyer confirmation email
  when the buyer orders with an email address, and Telegram pings: the seller
  connects their own chat ID in Settings; the bot token is a server env var.

**Theming**
- Per-form branding: preset themes (including holiday presets), accent color,
  font choice, header image, page background (solid, gradient, dot pattern,
  texture), block border style and corner radius, optional "Powered by" badge.

**Orders dashboard**
- Per-form order list with line items, totals breakdown, status management
  (new / paid / shipped / done / cancelled), an order detail page (address,
  answers, payment proof via signed URL), and CSV export.

**Developer API (`/api/v1`)**
- Bearer API-key auth. 33 method-endpoints: forms list (paginated, status
  filter, includes shared forms with role and order counts), **composite
  one-call form creation** (blocks + products + shipping + coupons +
  promotions + theme + settings, created as draft), full form read, update,
  publish/unpublish, duplicate, blocks read/replace, product/shipping/coupon/
  promotion CRUD, orders list/read/status update, collaborators, and `/me`.
- In-app docs at `/developers`. Support page at `/support`.

---

## Architecture

```
app/
  page.tsx                          Landing
  login/ signup/                    Auth (email/password + passkey sign-in)
  forgot-password/ reset-password/  Password recovery
  dashboard/                        Auth-guarded organizer area
    page.tsx                        Forms list (own + shared, counts, status)
    forms/new, forms/[id]           The block-based builder
    forms/[id]/submissions          Orders list + CSV export
    forms/[id]/submissions/[oid]    Order detail (proof via signed URL)
    settings/                       Profile, Telegram, API keys, passkeys
  f/[slug]/page.tsx                 Public themed order form
  support/ developers/              Help page and API docs
  api/
    submit/                         Public order endpoint (server-side pricing)
    coupon/                         Live coupon validation for buyers
    upload-proof/                   Payment-proof upload (private bucket)
    report/                         Report-this-form
    share/                          Session-auth collaborator management
    passkeys/                       WebAuthn register + sign-in routes
    v1/                             Developer API (API-key bearer auth)
components/
  FormBuilder.tsx                   Builder shell: save/publish/duplicate/share
  builder-editors.tsx               Blocks, products, shipping, coupons,
                                    promotions, and theme editors
  PublicOrderForm.tsx               Buyer-facing themed form
  SubmissionsTable.tsx              Orders list
  SettingsClient.tsx                Settings interactions
lib/
  pricing.ts                        THE pricing engine (client preview + server)
  themes.ts                         Presets, fonts, background CSS
  api-auth.ts                       API key generation/verification, form access
  api-crud.ts                       Shared CRUD for API child collections
  notify.ts                         Resend email + Telegram notifications
  passkey.ts                        WebAuthn helpers
  supabase/                         Browser/server/service-role clients
  types.ts                          Domain types (blocks, theme, pricing)
supabase/
  schema.sql                        All tables, buckets, and RLS policies
```

**Data model:** `profiles`, `api_keys`, `passkey_credentials`, `forms` (blocks,
theme, and settings as JSONB), `form_collaborators`, `products` (variants and
pricing tiers as JSONB), `shipping_options`, `coupons`, `promotions`,
`submissions`, `submission_items`, `form_reports`; storage buckets
`product-images` (public) and `payment-proofs` (private).

**Security:** RLS everywhere. Organizers and collaborators only touch forms
they can access (`can_access_form()` in the schema). The public can only read
published forms and their public children, and insert orders/reports. The
order endpoint never trusts browser prices: it reloads products and reruns
the pricing engine server-side, validates the coupon, MOQ, address, proof
requirement, and stock (exact stock and coupon checks use the service role;
without it they degrade gracefully and the order still goes through).
Payment proofs are private and only viewable through short-lived signed URLs.

**Graceful unconfigured mode:** with no Supabase env vars, pages render a
"Supabase is not configured yet" notice instead of crashing, so the app
builds and boots anywhere before setup.

---

## Local development

### 1. Create the Supabase project

1. Go to [supabase.com](https://supabase.com) and create a free project.
2. **SQL Editor**: paste the entire contents of `supabase/schema.sql` and run
   it. This creates all tables, both storage buckets, the signup trigger, the
   `can_access_form()` helper, every RLS policy, and the table GRANTs the
   anon/authenticated/service_role roles need (RLS alone is not enough: the
   roles need base privileges to reach the tables at all).
   **Upgrading an existing project** (created before storefront mode): run
   `supabase/migration-2026-12-17-storefront.sql` once in the SQL Editor
   instead. It adds `products.category`, re-applies the GRANT block, and is
   idempotent. The form mode itself lives in the `settings` JSONB, so it
   needs no SQL.
3. **Project Settings -> API**: note the Project URL, the anon public key, and
   the service_role key.
4. **Authentication -> Providers -> Email**: leave email confirmation on for
   the verification flow (the signup page handles both settings). For password
   recovery emails to land on `/reset-password`, also add your site URL under
   **Authentication -> URL Configuration** once deployed.

### 2. Configure env vars

```bash
cp .env.example .env.local
```

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase Project Settings -> API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase Project Settings -> API |
| `SUPABASE_SERVICE_ROLE_KEY` | strongly recommended | Server-only. Powers validated order submission, exact stock/coupon checks, proof uploads and signed URLs, the API, and passkey session minting |
| `NEXT_PUBLIC_APP_URL` | for passkeys in production | Public origin of the app, e.g. https://forms.example.com |
| `RESEND_API_KEY` | no | Enables seller + buyer emails |
| `NOTIFY_EMAIL_TO` | no | Fallback seller inbox |
| `NOTIFY_EMAIL_FROM` | no | Verified sender; defaults to Resend's test sender |
| `TELEGRAM_BOT_TOKEN` | no | @BotFather token; sellers add their chat ID in Settings |
| `TELEGRAM_CHAT_ID` | no | Global fallback chat for order pings |

### 3. Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000, sign up, create a form, publish it, then open its
public link in a private window to test the buyer flow end to end. Generate an
API key in Settings and try the composite create call from `/developers`.

### 4. Verify the production build

```bash
npm run build
npm run start
```

---

## Deploy to Vercel

1. Push the repo to GitHub first (next section), or run `vercel` from this folder.
2. Vercel dashboard: **Add New -> Project**, import this repo. Framework preset:
   Next.js (auto-detected). No build settings need changing.
3. **Settings -> Environment Variables**: add every variable from the table
   above for Production (at minimum the three Supabase keys and
   `NEXT_PUBLIC_APP_URL` set to the deployed origin, which passkeys require).
4. Deploy. Form links are then `https://<your-domain>/f/<slug>`.
5. In Supabase **Authentication -> URL Configuration**, set the Site URL to
   your deployed origin so verification and recovery emails link correctly.
6. If you use Resend, verify your sending domain there and set
   `NOTIFY_EMAIL_FROM` to an address on it.

## Push to GitHub

```bash
cd boothform
git init            # already initialized in this repo
git add .
git commit -m "OrderForm full build"
gh repo create boothform --private --source=. --push
# or create the repo on github.com and:
# git remote add origin git@github.com:<you>/boothform.git
# git push -u origin main
```

`.env.local` is gitignored; only `.env.example` (no real values) is committed.

---

## Honest limitations of this build

- Passkey sign-in mints a Supabase session through a magic-link token hash
  after WebAuthn verification. It works with the service role configured; test
  it on your real domain, since WebAuthn requires HTTPS (or localhost) and a
  stable RP ID (set `NEXT_PUBLIC_APP_URL` before registering passkeys).
- The public rate limiter is in-memory per server instance (a blunt
  instrument on serverless). Swap in Upstash Redis for a hard global limit;
  see `lib/rate-limit.ts`.
- Collaborator invites link to accounts by email: an invite sent before the
  collaborator signs up links automatically the first time they open their
  dashboard.
- Promotion targeting in the builder references saved products, so add
  products and save once before targeting them in a promotion.
- Buyer "available stock" display shows the configured stock quantity; exact
  remaining counts are enforced at order time on the server.
