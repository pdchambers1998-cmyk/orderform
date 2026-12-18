"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/purchases";
import SetupNotice from "@/components/SetupNotice";

/**
 * Where to land after sign-in: the ?next= the dashboard redirect (or
 * a confirmation-email link via the dashboard) carried in, validated
 * by safeNextPath so it can only ever be a same-site path. Read from
 * the URL at submit time - no search-params hook, no Suspense
 * boundary needed on this page.
 */
function nextTarget(): string {
  if (typeof window === "undefined") return "/dashboard";
  return safeNextPath(new URLSearchParams(window.location.search).get("next"));
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The sign-up link carries the same ?next=, so a guest buyer who
  // follows an email link and creates an account lands on the
  // purchase afterwards too. Set after mount (the server render has
  // no URL), which also keeps hydration identical.
  const [signupHref, setSignupHref] = useState("/signup");
  useEffect(() => {
    const next = nextTarget();
    if (next !== "/dashboard") {
      setSignupHref(`/signup?next=${encodeURIComponent(next)}`);
    }
  }, []);

  if (!isSupabaseConfigured()) {
    return (
      <main className="px-4">
        <SetupNotice />
      </main>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = getBrowserSupabase();
    const { error } = await supabase!.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    router.push(nextTarget());
    router.refresh();
  }

  async function signInWithPasskey() {
    setError(null);
    setBusy(true);
    try {
      const { startAuthentication } = await import("@simplewebauthn/browser");
      const optRes = await fetch("/api/passkeys/auth/options", { method: "POST" });
      if (!optRes.ok) throw new Error("Passkey sign-in is not available.");
      const options = await optRes.json();
      const response = await startAuthentication({ optionsJSON: options });
      const verifyRes = await fetch("/api/passkeys/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response }),
      });
      const data = (await verifyRes.json()) as { token_hash?: string; error?: string };
      if (!verifyRes.ok || !data.token_hash) {
        throw new Error(data.error ?? "Passkey sign-in failed.");
      }
      const supabase = getBrowserSupabase();
      const { error } = await supabase!.auth.verifyOtp({
        token_hash: data.token_hash,
        type: "magiclink",
      });
      if (error) throw new Error(error.message);
      router.push(nextTarget());
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Passkey sign-in failed.");
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-4">
      <h1 className="text-2xl font-bold">Sign in</h1>
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <label className="block">
          <span className="text-sm font-medium">Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium">Password</span>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2"
          />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-emerald-600 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
      <button
        onClick={signInWithPasskey}
        disabled={busy}
        className="mt-3 w-full rounded-xl border border-neutral-300 bg-white py-2.5 font-semibold hover:bg-neutral-100 disabled:opacity-50"
      >
        Sign in with a passkey
      </button>
      <p className="mt-4 text-sm text-neutral-600">
        <Link href="/forgot-password" className="font-medium text-emerald-700 underline">
          Forgot your password?
        </Link>
      </p>
      <p className="mt-2 text-sm text-neutral-600">
        No account?{" "}
        <Link href={signupHref} className="font-medium text-emerald-700 underline">
          Sign up
        </Link>
      </p>
    </main>
  );
}
