const ENDPOINTS: { method: string; path: string; desc: string }[] = [
  { method: "GET", path: "/api/v1/me", desc: "Who the API key belongs to." },
  { method: "GET", path: "/api/v1/forms", desc: "List your forms plus forms shared with you (each with role and order_count). Filters: ?status=draft|published. Pagination: ?page=&per_page= (max 100)." },
  { method: "POST", path: "/api/v1/forms", desc: "Create a form in ONE composite call: title, slug, description, blocks, theme, settings, products[], shipping_options[], coupons[], promotions[]. Created as a draft unless status is \"published\"." },
  { method: "GET", path: "/api/v1/forms/:id", desc: "Full form: blocks, theme, settings, products, shipping options, coupons, promotions, collaborators, and your role." },
  { method: "PATCH", path: "/api/v1/forms/:id", desc: "Update title, slug, description, status, blocks, theme, or settings." },
  { method: "DELETE", path: "/api/v1/forms/:id", desc: "Delete a form (owner only). Deletes its products and orders too." },
  { method: "POST", path: "/api/v1/forms/:id/publish", desc: "Publish the form (status becomes published, public link goes live)." },
  { method: "POST", path: "/api/v1/forms/:id/unpublish", desc: "Move the form back to draft." },
  { method: "POST", path: "/api/v1/forms/:id/duplicate", desc: "Deep-copy the form (products, shipping, coupons, promotions) as a new draft. Optional body: slug, title." },
  { method: "GET", path: "/api/v1/forms/:id/blocks", desc: "Read the ordered block (component) list." },
  { method: "PUT", path: "/api/v1/forms/:id/blocks", desc: "Replace the ordered block list. Body: { blocks: [...] }." },
  { method: "GET", path: "/api/v1/forms/:id/products", desc: "List products (paginated)." },
  { method: "POST", path: "/api/v1/forms/:id/products", desc: "Add a product: name, price_cents, variants[], pricing_tiers[], sale_price_cents, sale_ends_at, compare_at_cents, label, stock_quantity, image_url." },
  { method: "PATCH", path: "/api/v1/forms/:id/products/:pid", desc: "Update any product field." },
  { method: "DELETE", path: "/api/v1/forms/:id/products/:pid", desc: "Remove a product." },
  { method: "GET", path: "/api/v1/forms/:id/shipping", desc: "List shipping options." },
  { method: "POST", path: "/api/v1/forms/:id/shipping", desc: "Add a shipping option: name, price_cents, description." },
  { method: "PATCH", path: "/api/v1/forms/:id/shipping/:sid", desc: "Update a shipping option." },
  { method: "DELETE", path: "/api/v1/forms/:id/shipping/:sid", desc: "Remove a shipping option." },
  { method: "GET", path: "/api/v1/forms/:id/coupons", desc: "List coupons." },
  { method: "POST", path: "/api/v1/forms/:id/coupons", desc: "Add a coupon: code, kind (percent|fixed), value, min_subtotal_cents, max_uses, expires_at." },
  { method: "PATCH", path: "/api/v1/forms/:id/coupons/:cid", desc: "Update a coupon." },
  { method: "DELETE", path: "/api/v1/forms/:id/coupons/:cid", desc: "Remove a coupon." },
  { method: "GET", path: "/api/v1/forms/:id/promotions", desc: "List promotions." },
  { method: "POST", path: "/api/v1/forms/:id/promotions", desc: "Add a promotion: kind (product_percent|bundle|buy_x_get_y), config, excluded_product_ids." },
  { method: "PATCH", path: "/api/v1/forms/:id/promotions/:prid", desc: "Update a promotion." },
  { method: "DELETE", path: "/api/v1/forms/:id/promotions/:prid", desc: "Remove a promotion." },
  { method: "GET", path: "/api/v1/forms/:id/orders", desc: "List orders with line items (paginated). Filter: ?status=new|on_hold|paid|ordered_from_vendor|in_production|packing|partially_shipped|ready_for_pickup|shipped|direct_vendor_shipped|done|return_received|return_refunded|cancelled." },
  { method: "GET", path: "/api/v1/forms/:id/orders/:oid", desc: "One order with line items, address, totals, and proof path." },
  { method: "PATCH", path: "/api/v1/forms/:id/orders/:oid", desc: "Update an order's status." },
  { method: "GET", path: "/api/v1/forms/:id/collaborators", desc: "List collaborators." },
  { method: "POST", path: "/api/v1/forms/:id/collaborators", desc: "Share the form by email (owner only). Body: { email }." },
  { method: "DELETE", path: "/api/v1/forms/:id/collaborators?email=", desc: "Remove a collaborator (owner only)." },
];

const METHOD_COLORS: Record<string, string> = {
  GET: "bg-sky-100 text-sky-800",
  POST: "bg-emerald-100 text-emerald-800",
  PATCH: "bg-amber-100 text-amber-800",
  PUT: "bg-amber-100 text-amber-800",
  DELETE: "bg-red-100 text-red-800",
};

export default function DevelopersPage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-12">
      <h1 className="text-3xl font-bold">Developer API</h1>
      <p className="mt-3 text-neutral-600">
        OrderForm has a full REST API so your scripts, tools, and AI agents can create forms,
        manage products, and work orders on your behalf. It is free, like everything here.
      </p>

      <section className="mt-8 rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Authentication</h2>
        <p className="mt-2 text-sm leading-6 text-neutral-700">
          Generate a key under <span className="font-medium">Dashboard → Settings → API keys</span>.
          Keys look like <code className="font-mono">of_live_...</code> and are shown once. Send
          the key as a Bearer token:
        </p>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-neutral-900 p-4 text-xs text-neutral-100">
{`curl https://your-instance.example/api/v1/forms \\
  -H "Authorization: Bearer of_live_your_key_here"`}
        </pre>
        <p className="mt-2 text-sm text-neutral-700">
          A key acts with its owner&apos;s access: their own forms plus forms shared with them
          as a collaborator. Revoke a key any time in Settings; revocation is immediate.
        </p>
      </section>

      <section className="mt-8 rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Create a complete form in one call</h2>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-neutral-900 p-4 text-xs text-neutral-100">
{`curl -X POST https://your-instance.example/api/v1/forms \\
  -H "Authorization: Bearer of_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "December group buy",
    "slug": "december-group-buy",
    "blocks": [
      { "id": "h1", "type": "form_header", "heading": "December group buy" },
      { "id": "p1", "type": "products" },
      { "id": "c1", "type": "customer_info" },
      { "id": "pay", "type": "payment_instructions", "text": "Venmo @you within 24h" }
    ],
    "settings": { "moq": 10, "currency": "USD", "seller_email_notify": true },
    "products": [
      { "name": "KLOW 80 kit", "price_cents": 12000,
        "variants": [{ "id": "v1", "name": "Standard", "price_cents": 12000 }] }
    ],
    "shipping_options": [{ "name": "Tracked shipping", "price_cents": 1000 }],
    "coupons": [{ "code": "GROUP10", "kind": "percent", "value": 10 }]
  }'

# then publish it:
curl -X POST https://your-instance.example/api/v1/forms/<id>/publish \\
  -H "Authorization: Bearer of_live_..."`}
        </pre>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold">Endpoints</h2>
        <ul className="mt-4 space-y-2">
          {ENDPOINTS.map((e) => (
            <li key={`${e.method} ${e.path}`} className="rounded-xl bg-white p-4 shadow-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-0.5 text-xs font-bold ${METHOD_COLORS[e.method]}`}>
                  {e.method}
                </span>
                <code className="font-mono text-sm">{e.path}</code>
              </p>
              <p className="mt-1 text-sm text-neutral-600">{e.desc}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-neutral-500">
          All responses are JSON. Errors look like {"{ \"error\": \"message\" }"} with a matching
          HTTP status. Money is always integer cents. List endpoints return
          {" { data, page, per_page, total }"}.
        </p>
      </section>
    </main>
  );
}
