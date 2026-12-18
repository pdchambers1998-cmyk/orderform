"use client";

import Link from "next/link";
import { useState } from "react";
import { inputCls, labelCls } from "@/components/builder-editors";
import { makeBlock, standardBlocks } from "@/lib/builder-model";
import type { Block, FormSettings } from "@/lib/types";

/**
 * The SETTINGS tab (reference §6 mapping): a left menu over the
 * booth's existing settings. Entries exist only where a real setting
 * backs them today; capabilities we do not have (invoice/packing-slip
 * profiles, published-version restore, password/invite-only access)
 * are listed in BUILDER-REBUILD-NOTES.md as gaps, not faked here.
 */
export interface SettingsCtx {
  isNew: boolean;
  isOwner: boolean;
  title: string;
  setTitle: (v: string) => void;
  slug: string;
  setSlug: (v: string) => void;
  setSlugTouched: (v: boolean) => void;
  description: string;
  setDescription: (v: string) => void;
  status: string;
  onSave: (newStatus?: "draft" | "published") => void;
  busy: boolean;
  settings: FormSettings;
  setSettings: (s: FormSettings) => void;
  blocks: Block[];
  setBlocks: (b: Block[]) => void;
  publicUrl: string | null;
  collaborators: { id: string; invited_email: string; user_id: string | null; role: string }[];
  inviteEmail: string;
  setInviteEmail: (v: string) => void;
  onInvite: () => void;
  onUninvite: (email: string) => void;
  onDuplicate: () => void;
  onDeleteBooth: () => void;
}

const MENU = [
  ["publishing", "Publishing"],
  ["notifications", "Notifications"],
  ["thankyou", "Thank You Page"],
  ["confirmation", "Confirmation Email"],
  ["proof", "Payment Proof"],
  ["edits", "Order Edits"],
  ["limits", "Limits"],
  ["security", "Security"],
  ["integrations", "Integrations"],
  ["tools", "Tools"],
] as const;

type MenuKey = (typeof MENU)[number][0];

export default function BuilderSettings({ ctx }: { ctx: SettingsCtx }) {
  const [menu, setMenu] = useState<MenuKey>("publishing");
  const [dangerConfirm, setDangerConfirm] = useState(false);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [discardConfirm, setDiscardConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const { settings, setSettings } = ctx;
  const proofBlock = ctx.blocks.find((b) => b.type === "payment_proof");
  // Launch-test fix #17: the booth has ONE description. The public
  // header renders the Form Header section's subheading (falling back
  // to the form description only when there is no header text), so the
  // Publishing field below edits that same subheading whenever a
  // header section exists - the two editors can no longer disagree.
  const headerBlock = ctx.blocks.find((b) => b.type === "form_header");
  const descriptionValue = headerBlock
    ? (headerBlock.subheading ?? "")
    : ctx.description;
  const setDescriptionValue = (v: string) => {
    if (headerBlock) {
      ctx.setBlocks(
        ctx.blocks.map((b) => (b.id === headerBlock.id ? { ...b, subheading: v } : b)),
      );
    } else {
      ctx.setDescription(v);
    }
  };

  const toggle = (
    label: string,
    hint: string | undefined,
    checked: boolean,
    onChange: (v: boolean) => void,
  ) => (
    <label className="flex items-start gap-2 text-sm font-medium">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0"
      />
      <span>
        {label}
        {hint && <span className="mt-0.5 block text-xs font-normal text-neutral-500">{hint}</span>}
      </span>
    </label>
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <div className="rounded-xl bg-white p-3 shadow-sm">
        {MENU.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMenu(key)}
            className={`block w-full rounded-lg px-3 py-2 text-left text-sm font-medium ${
              menu === key ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-xl bg-white p-5 shadow-sm">
        {menu === "publishing" && (
          <div className="space-y-5">
            <div>
              <p className="font-semibold">Publishing</p>
              <p className="mt-1 text-sm text-neutral-500">
                Status:{" "}
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ctx.status === "published" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                  {ctx.status === "published" ? "Published" : "Draft"}
                </span>
              </p>
              {!ctx.isNew && (
                <div className="mt-3">
                  {ctx.status === "draft" ? (
                    <button onClick={() => ctx.onSave("published")} disabled={ctx.busy} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                      Save and publish
                    </button>
                  ) : (
                    <button onClick={() => ctx.onSave("draft")} disabled={ctx.busy} className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50">
                      Unpublish (back to draft)
                    </button>
                  )}
                  <p className="mt-2 text-xs text-neutral-500">
                    One model, everywhere: a draft goes live with Save and publish above.
                    Once a booth is published, every Save changes updates the live form
                    immediately - there is no second publish step after that.
                  </p>
                </div>
              )}
              {ctx.isNew && (
                <p className="mt-2 text-sm text-neutral-500">
                  This booth is created as a draft on its first save; publish it here
                  afterwards.
                </p>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelCls}>
                Booth title
                <input
                  value={ctx.title}
                  onChange={(e) => {
                    ctx.setTitle(e.target.value);
                  }}
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Custom slug
                <input
                  value={ctx.slug}
                  onChange={(e) => {
                    ctx.setSlug(e.target.value);
                    ctx.setSlugTouched(true);
                  }}
                  className={inputCls}
                  placeholder="december-group-buy"
                />
              </label>
            </div>
            <label className={labelCls}>
              Description (shown under the header)
              <textarea
                value={descriptionValue}
                onChange={(e) => setDescriptionValue(e.target.value)}
                rows={2}
                className={inputCls}
              />
              {headerBlock && (
                <span className="mt-1 block text-xs font-normal text-neutral-500">
                  This is the same text as the Form Header section&apos;s subheading;
                  editing it here edits it there.
                </span>
              )}
            </label>
            {ctx.publicUrl && (
              <div>
                <p className={labelCls}>Share link</p>
                <div className="mt-1 flex gap-2">
                  <input readOnly value={ctx.publicUrl} className={`${inputCls} mt-0`} />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `${window.location.origin}${ctx.publicUrl}`,
                      );
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1600);
                    }}
                    className="shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-50"
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <a href={ctx.publicUrl} target="_blank" rel="noreferrer" className="shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-50">
                    Open
                  </a>
                </div>
              </div>
            )}
            {!ctx.isNew && (
              <div className="border-t border-neutral-100 pt-4">
                {discardConfirm ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <p className="text-sm text-amber-900">
                      Discard every change since the last save? The builder reloads the
                      last saved version.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
                      >
                        Discard changes
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscardConfirm(false)}
                        className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-100"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDiscardConfirm(true)}
                    className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50"
                  >
                    Discard unsaved changes
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {menu === "notifications" && (
          <div className="space-y-4">
            <p className="font-semibold">Notifications</p>
            {toggle(
              "Email me on every new order",
              "Telegram pings still apply if you connected Telegram in account settings.",
              settings.seller_email_notify,
              (v) => setSettings({ ...settings, seller_email_notify: v }),
            )}
          </div>
        )}

        {menu === "thankyou" && (
          <div className="space-y-4">
            <p className="font-semibold">Thank You Page</p>
            <label className={labelCls}>
              Thank-you heading
              <input
                value={settings.thank_you_heading ?? ""}
                onChange={(e) => setSettings({ ...settings, thank_you_heading: e.target.value })}
                className={inputCls}
                placeholder="Order placed"
              />
              <span className="mt-1 block text-xs font-normal text-neutral-500">
                The heading at the top of the buyer&apos;s success screen. Blank keeps
                &quot;Order placed&quot;.
              </span>
            </label>
            <label className={labelCls}>
              Order success message
              <input
                value={settings.success_message ?? ""}
                onChange={(e) => setSettings({ ...settings, success_message: e.target.value })}
                className={inputCls}
                placeholder="Thanks! The organizer will reach out about payment."
              />
            </label>
          </div>
        )}

        {menu === "confirmation" && (
          <div className="space-y-4">
            <p className="font-semibold">Confirmation Email</p>
            {toggle(
              "Send buyers a confirmation email",
              "Sent when the buyer's contact is an email address. Includes the order number, totals, and their self-service links.",
              settings.buyer_confirmation_email !== false,
              (v) => setSettings({ ...settings, buyer_confirmation_email: v }),
            )}
          </div>
        )}

        {menu === "proof" && (
          <div className="space-y-4">
            <p className="font-semibold">Payment Proof</p>
            {proofBlock ? (
              toggle(
                "Auto-mark order Paid when you verify payment proof",
                "The same toggle as the Payment Proof block's panel: the order page gets a one-click Verify proof & mark Paid action.",
                Boolean(proofBlock.auto_mark_paid),
                (v) =>
                  ctx.setBlocks(
                    ctx.blocks.map((b) =>
                      b.id === proofBlock.id ? { ...b, auto_mark_paid: v } : b,
                    ),
                  ),
              )
            ) : (
              <div>
                <p className="text-sm text-neutral-500">
                  This booth has no Payment Proof section yet.
                </p>
                <button
                  type="button"
                  onClick={() => ctx.setBlocks([...ctx.blocks, makeBlock("payment_proof")])}
                  className="mt-2 rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50"
                >
                  Add Payment Proof section
                </button>
              </div>
            )}
          </div>
        )}

        {menu === "edits" && (
          <div className="space-y-4">
            <p className="font-semibold">Order Edits</p>
            {toggle(
              "Allow buyers to edit their orders",
              "Buyers can edit from My Purchases only while an order is still Received; the seller can always edit.",
              settings.buyer_edits !== false,
              (v) => setSettings({ ...settings, buyer_edits: v }),
            )}
          </div>
        )}

        {menu === "limits" && (
          <div className="space-y-4">
            <p className="font-semibold">Limits</p>
            <label className={`${labelCls} max-w-xs`}>
              Minimum order quantity (MOQ, 0 = none)
              <input
                type="number"
                min="0"
                value={settings.moq}
                onChange={(e) => setSettings({ ...settings, moq: Number(e.target.value) })}
                className={inputCls}
              />
              <span className="mt-1 block text-xs font-normal text-neutral-500">
                Applies in both layouts. The MOQ Progress block shows buyers the load bar
                toward it.
              </span>
            </label>
            <p className="text-sm text-neutral-500">
              Currency: USD. Prices across BoothForm are USD today, so there is no currency
              switcher to set here.
            </p>
          </div>
        )}

        {menu === "security" && (
          <div className="space-y-4">
            <p className="font-semibold">Security</p>
            {toggle(
              "Two-step form (cover step)",
              "List-layout forms open on a cover screen before the order form. The order endpoint itself is protected by a honeypot and rate limits.",
              Boolean(settings.cover_step),
              (v) => setSettings({ ...settings, cover_step: v }),
            )}
            <p className="text-sm text-neutral-500">
              Password-protected or invite-only booth access is not supported yet, so there
              is no access control to configure here.
            </p>
          </div>
        )}

        {menu === "integrations" && (
          <div className="space-y-4">
            <p className="font-semibold">Integrations</p>
            <p className="text-sm text-neutral-500">
              API keys for the BoothForm API and your saved payment methods live in account
              settings and apply across all your booths.
            </p>
            <Link
              href="/dashboard/settings"
              className="inline-block rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50"
            >
              Open account settings
            </Link>
            {!ctx.isNew && ctx.isOwner && (
              <div className="border-t border-neutral-100 pt-4">
                <p className="font-semibold">Share with collaborators</p>
                <p className="mt-1 text-sm text-neutral-500">
                  Collaborators can edit this form and manage its orders. You stay the
                  owner.
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    value={ctx.inviteEmail}
                    onChange={(e) => ctx.setInviteEmail(e.target.value)}
                    className={inputCls}
                    placeholder="teammate@email.com"
                    type="email"
                  />
                  <button
                    type="button"
                    onClick={ctx.onInvite}
                    className="shrink-0 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700"
                  >
                    Invite
                  </button>
                </div>
                <ul className="mt-3 divide-y divide-neutral-100">
                  {ctx.collaborators.map((c) => (
                    <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                      <span>
                        {c.invited_email}{" "}
                        <span className="text-neutral-500">
                          ({c.role}
                          {c.user_id ? ", account linked" : ", invite pending signup"})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => ctx.onUninvite(c.invited_email)}
                        className="font-medium text-red-600"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                  {ctx.collaborators.length === 0 && (
                    <li className="py-2 text-sm text-neutral-500">Not shared with anyone.</li>
                  )}
                </ul>
              </div>
            )}
          </div>
        )}

        {menu === "tools" && (
          <div className="space-y-6">
            <div>
              <p className="font-semibold">Tools</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {!ctx.isNew && (
                  <button
                    type="button"
                    onClick={ctx.onDuplicate}
                    disabled={ctx.busy}
                    className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50 disabled:opacity-50"
                  >
                    Duplicate form (clone)
                  </button>
                )}
                {resetConfirm ? (
                  <span className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5">
                    <span className="text-sm text-amber-900">Replace all blocks with the Standard template?</span>
                    <button
                      type="button"
                      onClick={() => {
                        ctx.setBlocks(standardBlocks());
                        setResetConfirm(false);
                      }}
                      className="rounded-md bg-amber-600 px-3 py-1 text-sm font-semibold text-white hover:bg-amber-700"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setResetConfirm(false)}
                      className="rounded-md border border-neutral-300 bg-white px-3 py-1 text-sm font-medium hover:bg-neutral-100"
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setResetConfirm(true)}
                    className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50"
                  >
                    Reset to Standard default
                  </button>
                )}
              </div>
              <p className="mt-2 text-xs text-neutral-500">
                Reset replaces the canvas blocks only (products, coupons, and settings are
                untouched) and is undoable with Undo until you save. Form-level import /
                export is not available; design import / export lives in Appearance &gt;
                Saved designs.
              </p>
            </div>
            {!ctx.isNew && ctx.isOwner && (
              <div className="rounded-xl border border-red-200 p-4">
                <p className="font-semibold text-red-700">Delete Form</p>
                <p className="mt-1 text-sm text-neutral-600">
                  Deleting this booth permanently deletes its products, orders, coupons,
                  and settings. This cannot be undone.
                </p>
                {dangerConfirm ? (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
                    <p className="text-sm text-red-900">
                      Delete <strong>{ctx.title || "this booth"}</strong>? This cannot be
                      undone.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={ctx.onDeleteBooth}
                        disabled={ctx.busy}
                        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {ctx.busy ? "Deleting…" : "Delete permanently"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDangerConfirm(false)}
                        disabled={ctx.busy}
                        className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDangerConfirm(true)}
                    className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"
                  >
                    Delete this booth
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
