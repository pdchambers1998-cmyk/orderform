"use client";

import { useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { PaymentMethodsEditor } from "@/components/builder-editors";
import {
  EMPTY_SAVED_ADDRESS,
  type SavedBuyerInfo,
} from "@/lib/saved-info";
import type { PaymentMethod } from "@/lib/types";

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface PasskeyRow {
  id: string;
  device_label: string | null;
  created_at: string;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function SettingsClient({
  userId,
  email,
  initialDisplayName,
  initialTelegram,
  initialSavedPayments,
  initialSavedInfo,
  initialKeys,
  initialPasskeys,
}: {
  userId: string;
  email: string;
  initialDisplayName: string;
  initialTelegram: string;
  initialSavedPayments: PaymentMethod[];
  initialSavedInfo: SavedBuyerInfo;
  initialKeys: ApiKeyRow[];
  initialPasskeys: PasskeyRow[];
}) {
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [telegram, setTelegram] = useState(initialTelegram);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  // Saved checkout info (P1-12): pre-fills checkout on every form for
  // this account. Edited only here; checkout edits never write back.
  const [savedInfo, setSavedInfo] = useState<SavedBuyerInfo>(initialSavedInfo);
  const [savedInfoMsg, setSavedInfoMsg] = useState<string | null>(null);
  const [savedPayments, setSavedPayments] = useState<PaymentMethod[]>(initialSavedPayments);
  const [savedPaymentsMsg, setSavedPaymentsMsg] = useState<string | null>(null);
  const [keys, setKeys] = useState(initialKeys);
  const [newKeyName, setNewKeyName] = useState("My API key");
  const [keyMsg, setKeyMsg] = useState<string | null>(null);
  // The just-created key's one-time reveal, tied to its row id so any
  // action on that key (revoke, delete) can clear it (F9).
  const [freshKey, setFreshKey] = useState<{ id: string; key: string } | null>(null);
  const [passkeys, setPasskeys] = useState(initialPasskeys);
  const [passkeyMsg, setPasskeyMsg] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);

  const inputCls = "mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm";
  const sectionCls = "rounded-xl bg-white p-5 shadow-sm";
  const h2Cls = "font-semibold";

  async function saveProfile() {
    const supabase = getBrowserSupabase();
    const { error } = await supabase!
      .from("profiles")
      .update({ display_name: displayName || null, telegram_chat_id: telegram || null })
      .eq("id", userId);
    setProfileMsg(error ? error.message : "Saved.");
  }

  async function saveSavedInfo() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const address = savedInfo.address ?? { ...EMPTY_SAVED_ADDRESS };
    const allBlank = Object.values(address).every((v) => !v.trim());
    const record: SavedBuyerInfo = {
      full_name: savedInfo.full_name.trim(),
      email: savedInfo.email.trim(),
      phone: savedInfo.phone.trim(),
      address: allBlank ? null : address,
    };
    const { error } = await supabase
      .from("profiles")
      .update({ saved_buyer_info: record })
      .eq("id", userId);
    // Before the buyer-accounts migration runs this update errors with
    // the missing column; the message says so instead of failing mute.
    setSavedInfoMsg(error ? error.message : "Saved.");
    if (!error) setSavedInfo(record);
  }

  async function saveSavedPayments() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { error } = await supabase
      .from("profiles")
      .update({ saved_payment_methods: savedPayments })
      .eq("id", userId);
    setSavedPaymentsMsg(error ? error.message : "Saved.");
  }

  async function createKey() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setKeyMsg(null);
    const random = Array.from(crypto.getRandomValues(new Uint8Array(20)))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const key = `of_live_${random}`;
    const hash = await sha256Hex(key);
    const { data, error } = await supabase
      .from("api_keys")
      .insert({
        user_id: userId,
        name: newKeyName || "API key",
        key_prefix: key.slice(0, 12),
        key_hash: hash,
      })
      .select("id, name, key_prefix, last_used_at, revoked_at, created_at")
      .single();
    if (error) {
      setFreshKey(null);
      setKeyMsg(`Could not create the key: ${error.message}`);
      return;
    }
    setKeys((k) => [data as ApiKeyRow, ...k]);
    setFreshKey({ id: (data as ApiKeyRow).id, key });
  }

  async function revokeKey(id: string) {
    const supabase = getBrowserSupabase();
    await supabase!
      .from("api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id);
    setKeys((k) =>
      k.map((x) => (x.id === id ? { ...x, revoked_at: new Date().toISOString() } : x)),
    );
    // F9: the full key must not stay on screen once it is revoked
    // (or once anything else happens to it).
    setFreshKey((f) => (f && f.id === id ? null : f));
  }

  async function deleteKey(id: string) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { error } = await supabase.from("api_keys").delete().eq("id", id);
    if (error) {
      setKeyMsg(`Could not delete the key: ${error.message}`);
      return;
    }
    setKeys((k) => k.filter((x) => x.id !== id));
    setFreshKey((f) => (f && f.id === id ? null : f));
  }

  async function addPasskey() {
    setPasskeyMsg(null);
    try {
      const { startRegistration } = await import("@simplewebauthn/browser");
      const optRes = await fetch("/api/passkeys/register/options", { method: "POST" });
      if (!optRes.ok) throw new Error("Could not start passkey setup.");
      const options = await optRes.json();
      const response = await startRegistration({ optionsJSON: options });
      const verifyRes = await fetch("/api/passkeys/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          response,
          label: window.navigator.platform || "Passkey",
        }),
      });
      const data = (await verifyRes.json()) as { error?: string };
      if (!verifyRes.ok) throw new Error(data.error ?? "Passkey setup failed.");
      setPasskeyMsg("Passkey added. Reload to see it in the list.");
    } catch (err) {
      setPasskeyMsg(err instanceof Error ? err.message : "Passkey setup failed.");
    }
  }

  async function deletePasskey(id: string) {
    const supabase = getBrowserSupabase();
    await supabase!.from("passkey_credentials").delete().eq("id", id);
    setPasskeys((p) => p.filter((x) => x.id !== id));
  }

  async function changePassword() {
    const supabase = getBrowserSupabase();
    const { error } = await supabase!.auth.updateUser({ password: newPassword });
    setPasswordMsg(error ? error.message : "Password updated.");
    if (!error) setNewPassword("");
  }

  return (
    <div className="space-y-6">
      <section className={sectionCls}>
        <h2 className={h2Cls}>Profile</h2>
        <p className="mt-1 text-sm text-neutral-500">{email}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Display name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputCls} />
          </label>
          <label className="block text-sm font-medium">
            Telegram chat ID (order pings go here)
            <input
              value={telegram}
              onChange={(e) => setTelegram(e.target.value)}
              className={inputCls}
              placeholder="e.g. 123456789"
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-neutral-500">
          To connect Telegram: create a bot with @BotFather, set TELEGRAM_BOT_TOKEN on the
          server, message your bot once, then paste your chat ID from the bot&apos;s
          getUpdates page.
        </p>
        <button onClick={saveProfile} className="mt-3 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700">
          Save profile
        </button>
        {profileMsg && <span className="ml-3 text-sm text-neutral-600">{profileMsg}</span>}
      </section>

      <section className={sectionCls}>
        <h2 className={h2Cls}>Saved information</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Your checkout details, saved once. When you are signed in, every
          form fills these in for you; you can always change them on the
          order itself, and ordering never overwrites what is saved here.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Full name
            <input
              value={savedInfo.full_name}
              onChange={(e) => setSavedInfo((s) => ({ ...s, full_name: e.target.value }))}
              className={inputCls}
              autoComplete="name"
            />
          </label>
          <label className="block text-sm font-medium">
            Email
            <input
              type="email"
              value={savedInfo.email}
              onChange={(e) => setSavedInfo((s) => ({ ...s, email: e.target.value }))}
              className={inputCls}
              autoComplete="email"
            />
            <span className="mt-1 block text-xs font-normal text-neutral-500">
              Shown exactly as saved. Leave it blank and checkout pre-fills your
              account email ({email}) instead.
            </span>
          </label>
          <label className="block text-sm font-medium">
            Phone
            <input
              value={savedInfo.phone}
              onChange={(e) => setSavedInfo((s) => ({ ...s, phone: e.target.value }))}
              className={inputCls}
              autoComplete="tel"
            />
          </label>
        </div>
        <p className="mt-4 text-sm font-semibold">Default shipping address</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["name", "Name on the parcel"],
              ["line1", "Street address"],
              ["line2", "Apt / suite (optional)"],
              ["city", "City"],
              ["state", "State / region"],
              ["postal", "ZIP / postal code"],
              ["country", "Country"],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className={`block text-sm font-medium ${key === "line1" || key === "line2" ? "sm:col-span-2" : ""}`}
            >
              {label}
              <input
                value={savedInfo.address?.[key] ?? ""}
                onChange={(e) =>
                  setSavedInfo((s) => ({
                    ...s,
                    address: {
                      ...(s.address ?? EMPTY_SAVED_ADDRESS),
                      [key]: e.target.value,
                    },
                  }))
                }
                className={inputCls}
              />
            </label>
          ))}
        </div>
        <button onClick={saveSavedInfo} className="mt-3 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700">
          Save information
        </button>
        {savedInfoMsg && <span className="ml-3 text-sm text-neutral-600">{savedInfoMsg}</span>}
      </section>

      <section className={sectionCls}>
        <h2 className={h2Cls}>Saved payments</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Payment methods you reuse across forms. Add them once here (or from any
          form&apos;s payment block), then pull them into a form from its
          &quot;Add from saved payments&quot; picker.
        </p>
        <div className="mt-4">
          <PaymentMethodsEditor
            methods={savedPayments}
            onChange={(m) => {
              setSavedPayments(m);
              setSavedPaymentsMsg(null);
            }}
            userId={userId}
            onError={setSavedPaymentsMsg}
            title="Saved payment methods"
            intro="Every method type is available here, Cash included. Changes are kept when you click Save payments."
          />
        </div>
        <button onClick={saveSavedPayments} className="mt-3 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700">
          Save payments
        </button>
        {savedPaymentsMsg && <span className="ml-3 text-sm text-neutral-600">{savedPaymentsMsg}</span>}
      </section>

      <section className={sectionCls}>
        <h2 className={h2Cls}>API keys</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Use a key as a Bearer token against /api/v1 to let your own tools and AI agents
          manage your forms and orders. See the <a className="underline" href="/developers">API docs</a>.
          Treat keys like passwords: anyone with a key acts as you.
        </p>
        <div className="mt-4 flex gap-2">
          <input
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
            placeholder="Key name"
          />
          <button onClick={createKey} className="shrink-0 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
            Generate key
          </button>
        </div>
        {keyMsg && <p className="mt-2 text-sm text-red-600">{keyMsg}</p>}
        {freshKey && (
          <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm">
            <p className="font-medium">Copy this key now. It will not be shown again:</p>
            <code className="mt-1 block break-all font-mono text-xs">{freshKey.key}</code>
          </div>
        )}
        <ul className="mt-4 divide-y divide-neutral-100">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>
                <span className="font-medium">{k.name}</span>{" "}
                <code className="font-mono text-xs text-neutral-500">{k.key_prefix}...</code>{" "}
                <span className="text-neutral-500">
                  created {new Date(k.created_at).toLocaleDateString()}
                  {k.last_used_at ? `, last used ${new Date(k.last_used_at).toLocaleDateString()}` : ", never used"}
                </span>
              </span>
              {k.revoked_at ? (
                <span className="flex items-center gap-3">
                  <span className="text-red-600">Revoked</span>
                  <button onClick={() => deleteKey(k.id)} className="font-medium text-red-600 underline">
                    Delete
                  </button>
                </span>
              ) : (
                <button onClick={() => revokeKey(k.id)} className="font-medium text-red-600">
                  Revoke
                </button>
              )}
            </li>
          ))}
          {keys.length === 0 && <li className="py-2 text-sm text-neutral-500">No API keys yet.</li>}
        </ul>
      </section>

      <section className={sectionCls}>
        <h2 className={h2Cls}>Passkeys</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Sign in with Face ID, Touch ID, or a security key instead of a password.
        </p>
        <button onClick={addPasskey} className="mt-3 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700">
          Add a passkey
        </button>
        {passkeyMsg && <p className="mt-2 text-sm text-neutral-600">{passkeyMsg}</p>}
        <ul className="mt-3 divide-y divide-neutral-100">
          {passkeys.map((p) => (
            <li key={p.id} className="flex items-center justify-between py-2 text-sm">
              <span>
                {p.device_label ?? "Passkey"}{" "}
                <span className="text-neutral-500">
                  added {new Date(p.created_at).toLocaleDateString()}
                </span>
              </span>
              <button onClick={() => deletePasskey(p.id)} className="font-medium text-red-600">
                Remove
              </button>
            </li>
          ))}
          {passkeys.length === 0 && <li className="py-2 text-sm text-neutral-500">No passkeys yet.</li>}
        </ul>
      </section>

      <section className={sectionCls}>
        <h2 className={h2Cls}>Password</h2>
        <div className="mt-3 flex gap-2">
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
            placeholder="New password"
            minLength={6}
          />
          <button
            onClick={changePassword}
            disabled={newPassword.length < 6}
            className="shrink-0 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            Change password
          </button>
        </div>
        {passwordMsg && <p className="mt-2 text-sm text-neutral-600">{passwordMsg}</p>}
      </section>
    </div>
  );
}
