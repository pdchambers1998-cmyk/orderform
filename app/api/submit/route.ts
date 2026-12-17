import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import { getAdminSupabase } from "@/lib/supabase/server";
import { notifyNewSubmission } from "@/lib/notify";
import { isRateLimited } from "@/lib/rate-limit";
import { priceOrder, type CartItemInput } from "@/lib/pricing";
import { formatStockError, toStockItems, type StockAdjustResult } from "@/lib/stock";
import { formatMoney, generateOrderNumber, methodConfirmation, type Coupon, type EzForm, type PaymentMethod, type Product, type Promotion, type ShippingOption, type Submission } from "@/lib/types";

interface SubmitBody {
  slug?: string;
  buyer_name?: string;
  buyer_first_name?: string;
  buyer_last_name?: string;
  buyer_username?: string;
  buyer_contact?: string;
  buyer_notes?: string | null;
  address?: Record<string, string> | null;
  answers?: Record<string, string | string[]>;
  items?: CartItemInput[];
  shipping_option_id?: string | null;
  coupon_code?: string | null;
  payment_proof_url?: string | null;
  payment_method_id?: string | null;
  payment_verification?: string | null;
  website?: string; // honeypot
}

function anonClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
}

export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Server is not configured yet." }, { status: 503 });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many orders in a row. Wait a minute and try again." },
      { status: 429 },
    );
  }

  let body: SubmitBody;
  try {
    body = (await req.json()) as SubmitBody;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // Honeypot: real buyers never fill the hidden "website" field.
  if (body.website) return NextResponse.json({ ok: true });

  const slug = body.slug ?? "";
  const buyerName = (body.buyer_name ?? "").trim();
  const buyerContact = (body.buyer_contact ?? "").trim();
  if (!slug || !buyerName || !buyerContact) {
    return NextResponse.json({ error: "Name, contact, and form are required." }, { status: 400 });
  }
  // Parity customer info: clients that send the split fields must fill them.
  const buyerFirstName = (body.buyer_first_name ?? "").trim();
  const buyerLastName = (body.buyer_last_name ?? "").trim();
  const buyerUsername = (body.buyer_username ?? "").trim().replace(/^@+/, "");
  if (body.buyer_first_name !== undefined || body.buyer_username !== undefined) {
    if (!buyerFirstName) {
      return NextResponse.json({ error: "First name is required." }, { status: 400 });
    }
    if (!buyerLastName) {
      return NextResponse.json({ error: "Last name is required." }, { status: 400 });
    }
    if (!buyerUsername) {
      return NextResponse.json({ error: "Username is required." }, { status: 400 });
    }
  }
  const items = (body.items ?? []).filter(
    (i) => i && typeof i.product_id === "string" && Number(i.quantity) > 0,
  );
  if (items.length === 0) {
    return NextResponse.json({ error: "Your order is empty." }, { status: 400 });
  }

  const reader = anonClient();
  const { data: form } = await reader
    .from("forms")
    .select("*")
    .eq("slug", slug)
    .eq("status", "published")
    .single();
  if (!form) {
    return NextResponse.json({ error: "This form is not open or does not exist." }, { status: 404 });
  }
  const typedForm = form as EzForm;
  const blockTypes = new Set(typedForm.blocks.map((b) => b.type));

  // Validate required field blocks and the address block.
  const answers = body.answers ?? {};
  for (const block of typedForm.blocks) {
    // Consent blocks: the client sends "yes" only when the box is checked.
    if (block.type === "confirmation") {
      if (answers[block.id] !== "yes") {
        return NextResponse.json(
          { error: `Please confirm: ${block.label?.trim() || "the required confirmation"}` },
          { status: 400 },
        );
      }
      continue;
    }
    if (!block.required) continue;
    if (block.type === "customer_info" || block.type === "products") continue;
    // Payment blocks are validated by the dedicated logic below (the proof
    // URL and method choice travel outside `answers`), so the generic
    // answers check must not reject them first.
    if (block.type === "payment_proof" || block.type === "payment_instructions") continue;
    const v = answers[block.id];
    if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) {
      return NextResponse.json(
        { error: `"${block.label ?? block.type}" is required.` },
        { status: 400 },
      );
    }
  }
  if (blockTypes.has("address")) {
    const addr = body.address ?? {};
    for (const key of ["name", "line1", "city", "postal", "country"]) {
      if (!String(addr[key] ?? "").trim()) {
        return NextResponse.json(
          { error: "Please complete the shipping address." },
          { status: 400 },
        );
      }
    }
  }
  // Structured payment methods (item 1): when the payment block defines
  // methods, the buyer must pick a valid one, and the confirmation follows
  // the method (methodConfirmation): "hash" methods require their TXID
  // verification value and make the proof upload optional; "screenshot"
  // methods require the payment proof upload and make the verification
  // value optional. With no structured methods, the proof block's own
  // required flag rules, exactly as before.
  const proofBlock = typedForm.blocks.find((b) => b.type === "payment_proof");
  const paymentBlock = typedForm.blocks.find((b) => b.type === "payment_instructions");
  const paymentMethods: PaymentMethod[] = paymentBlock?.methods ?? [];
  let chosenMethod: PaymentMethod | null = null;
  const paymentVerification = (body.payment_verification ?? "").trim();
  if (paymentMethods.length > 0) {
    chosenMethod =
      paymentMethods.find((m) => m.id === body.payment_method_id) ?? null;
    if (!chosenMethod) {
      return NextResponse.json(
        { error: "Please choose a payment method." },
        { status: 400 },
      );
    }
    if (methodConfirmation(chosenMethod) === "hash") {
      if (chosenMethod.verification_label?.trim() && !paymentVerification) {
        return NextResponse.json(
          { error: `${chosenMethod.verification_label.trim()} is required.` },
          { status: 400 },
        );
      }
    } else if (!body.payment_proof_url) {
      return NextResponse.json(
        { error: "Please upload your payment proof." },
        { status: 400 },
      );
    }
  } else if (proofBlock?.required && !body.payment_proof_url) {
    return NextResponse.json(
      { error: "Please upload your payment proof." },
      { status: 400 },
    );
  }

  // Load everything the pricing engine needs. Coupons and exact stock counts
  // need the service role (RLS hides them from anon); without it, coupon and
  // stock enforcement degrade gracefully and the order still goes through.
  const admin = getAdminSupabase();
  const dataClient = admin ?? reader;
  const [productsRes, shippingRes, promosRes] = await Promise.all([
    reader.from("products").select("*").eq("form_id", typedForm.id).eq("is_active", true),
    reader.from("shipping_options").select("*").eq("form_id", typedForm.id).eq("is_active", true),
    reader.from("promotions").select("*").eq("form_id", typedForm.id).eq("is_active", true),
  ]);
  const products = (productsRes.data ?? []) as Product[];
  const shippingOptions = (shippingRes.data ?? []) as ShippingOption[];
  const promotions = (promosRes.data ?? []) as Promotion[];

  const shippingOption = body.shipping_option_id
    ? (shippingOptions.find((s) => s.id === body.shipping_option_id) ?? null)
    : null;
  if (body.shipping_option_id && !shippingOption) {
    return NextResponse.json({ error: "That shipping option is no longer available." }, { status: 400 });
  }
  if (shippingOptions.length > 0 && !shippingOption) {
    return NextResponse.json({ error: "Please choose a shipping option." }, { status: 400 });
  }

  let coupon: Coupon | null = null;
  if (body.coupon_code && admin) {
    const { data } = await admin
      .from("coupons")
      .select("*")
      .eq("form_id", typedForm.id)
      .eq("code", body.coupon_code.trim().toUpperCase())
      .maybeSingle();
    coupon = (data as Coupon) ?? null;
    if (!coupon) {
      return NextResponse.json({ error: "That coupon code is not valid." }, { status: 400 });
    }
  }

  const priced = priceOrder({
    products,
    items,
    shippingOption,
    coupon,
    promotions,
    sale: typedForm.settings?.sale ?? null,
  });
  if (priced.coupon_error) {
    return NextResponse.json({ error: priced.coupon_error }, { status: 400 });
  }
  if (priced.lines.length === 0) {
    return NextResponse.json({ error: "Your order is empty." }, { status: 400 });
  }

  // MOQ from form settings. Storefront mode has no minimum: stores stay open.
  const moq = typedForm.settings?.mode === "storefront" ? 0 : (typedForm.settings?.moq ?? 0);
  if (moq > 0 && priced.total_quantity < moq) {
    return NextResponse.json(
      { error: `This form needs a minimum order of ${moq} items. You have ${priced.total_quantity}.` },
      { status: 400 },
    );
  }

  // Per-variant stock pre-check. Variant stock lives in the product row's
  // variants JSON (already loaded above), so this needs no service role.
  // This is a friendly early error only: stock_quantity is now the
  // REMAINING count, and the authoritative, race-safe enforcement is the
  // guarded decrement in set_order_stock_state after the insert.
  for (const item of items) {
    if (!item.variant_id) continue;
    const product = products.find((p) => p.id === item.product_id);
    const variant = product?.variants.find((v) => v.id === item.variant_id);
    if (!product || !variant || variant.stock_quantity == null) continue;
    const requestedForVariant = items
      .filter((i) => i.product_id === item.product_id && i.variant_id === item.variant_id)
      .reduce((s, i) => s + i.quantity, 0);
    if (requestedForVariant > variant.stock_quantity) {
      return NextResponse.json(
        { error: `Only ${variant.stock_quantity} × ${product.name} (${variant.name}) available.` },
        { status: 400 },
      );
    }
  }

  // Product stock pre-check against the remaining counts on the loaded
  // product rows (stock is decremented per order now, so no order-history
  // sum is needed). Early error only; set_order_stock_state is the
  // race-safe enforcement after the insert.
  {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const requested = new Map<string, number>();
    for (const line of priced.lines)
      requested.set(line.product_id, (requested.get(line.product_id) ?? 0) + line.quantity);
    for (const [pid, qty] of requested) {
      const product = productMap.get(pid);
      if (product?.stock_quantity != null && qty > product.stock_quantity) {
        return NextResponse.json(
          { error: `${product.name} does not have that many left.` },
          { status: 400 },
        );
      }
    }
  }

  const writer = admin ?? reader;
  const baseRow = {
    form_id: typedForm.id,
    buyer_name: buyerName.slice(0, 200),
    buyer_first_name: buyerFirstName ? buyerFirstName.slice(0, 100) : null,
    buyer_last_name: buyerLastName ? buyerLastName.slice(0, 100) : null,
    buyer_username: buyerUsername ? buyerUsername.slice(0, 100) : null,
    buyer_contact: buyerContact.slice(0, 200),
    buyer_notes: body.buyer_notes?.slice(0, 2000) ?? null,
    address: body.address ?? null,
    answers,
    shipping_option_id: shippingOption?.id ?? null,
    shipping_name: shippingOption?.name ?? null,
    payment_proof_url: body.payment_proof_url ?? null,
    payment_method: chosenMethod ? chosenMethod.label.slice(0, 200) : null,
    payment_verification: paymentVerification
      ? paymentVerification.slice(0, 500)
      : null,
    coupon_code: priced.coupon ? priced.coupon.code : null,
    subtotal_cents: priced.subtotal_cents,
    discount_cents: priced.discount_cents,
    sale_name: priced.sale_name,
    sale_discount_cents: priced.sale_discount_cents,
    shipping_cents: priced.shipping_cents,
    total_cents: priced.total_cents,
    promo_summary: [...priced.promo_summary, ...priced.sale_summary].length
      ? [...priced.promo_summary, ...priced.sale_summary].join("; ")
      : null,
    status: "new",
  };
  // Order numbers are unique per form; retry a few times on the rare
  // collision (Postgres unique violation 23505). If the sale-breakdown
  // migration has not run yet, the sale columns do not exist: strip them
  // and retry so orders keep flowing (the totals are unaffected; only
  // the sale's own breakdown line is lost until the migration runs).
  let submission: Submission | null = null;
  let insertError: unknown = null;
  let includeSale = true;
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = { ...baseRow, order_number: generateOrderNumber() };
    if (!includeSale) {
      delete (row as Record<string, unknown>).sale_name;
      delete (row as Record<string, unknown>).sale_discount_cents;
    }
    const res = await writer.from("submissions").insert(row).select("*").single();
    if (!res.error && res.data) {
      submission = res.data as Submission;
      insertError = null;
      break;
    }
    insertError = res.error;
    const code = (res.error as { code?: string } | null)?.code;
    if (includeSale && (code === "42703" || code === "PGRST204")) {
      includeSale = false;
      continue;
    }
    if (code !== "23505") break;
  }
  if (insertError || !submission) {
    console.error("submit: insert failed", insertError);
    return NextResponse.json({ error: "Could not place the order. Try again." }, { status: 500 });
  }
  const typedSubmission = submission;

  const { error: itemsError } = await writer.from("submission_items").insert(
    priced.lines.map((l) => ({ ...l, submission_id: typedSubmission.id })),
  );
  if (itemsError) console.error("submit: items insert failed", itemsError);

  // Decrement tracked stock now that the order exists (P0-3). The
  // set_order_stock_state RPC applies the guarded product/variant
  // decrements and flips submissions.stock_applied in one transaction.
  // If it reports insufficient stock (a race the pre-checks missed), the
  // just-created order is deleted and the order fails with the
  // availability error rather than overselling. The RPC is executable by
  // the service role only, so without an admin client stock stays
  // validation-only, as it was before this feature.
  if (admin) {
    const { data: stockData, error: stockError } = await admin.rpc(
      "set_order_stock_state",
      {
        p_submission_id: typedSubmission.id,
        p_items: toStockItems(priced.lines),
        p_applied: true,
      },
    );
    const stockResult = stockData as StockAdjustResult | null;
    if (!stockError && stockResult && !stockResult.ok && stockResult.failure) {
      await admin.from("submissions").delete().eq("id", typedSubmission.id);
      return NextResponse.json(
        { error: formatStockError(stockResult.failure) },
        { status: 400 },
      );
    }
    if (stockError || !stockResult?.ok) {
      // Infrastructure failure (e.g. the stock migration has not run yet):
      // keep the order and log. stock_applied stays false, so a later
      // cancel will not restore stock that was never taken.
      console.error("submit: stock decrement failed", stockError ?? stockResult);
    }
  }

  if (priced.coupon && admin) {
    await admin
      .from("coupons")
      .update({ uses: priced.coupon.uses + 1 })
      .eq("id", priced.coupon.id);
  }

  // Seller profile for notification routing (email + own Telegram chat).
  let sellerEmail: string | null = null;
  let sellerTelegram: string | null = null;
  if (admin) {
    const { data: profile } = await admin
      .from("profiles")
      .select("email, telegram_chat_id")
      .eq("id", typedForm.owner_id)
      .single();
    sellerEmail = (profile?.email as string) ?? null;
    sellerTelegram = (profile?.telegram_chat_id as string) ?? null;
  }

  if (typedForm.settings?.seller_email_notify !== false || sellerTelegram) {
    await notifyNewSubmission({
      formTitle: typedForm.title,
      formSlug: typedForm.slug,
      submission: typedSubmission,
      itemLines: priced.lines.map(
        (l) =>
          `${l.quantity} x ${l.product_name}${l.variant_name ? ` (${l.variant_name})` : ""}: ${formatMoney(l.line_total_cents)}`,
      ),
      paymentMethod: chosenMethod,
      sellerEmail,
      sellerTelegramChatId: sellerTelegram,
    });
  }

  return NextResponse.json({
    ok: true,
    order_id: typedSubmission.id,
    order_number: typedSubmission.order_number ?? null,
    total_cents: priced.total_cents,
  });
}
