import { cookies } from "next/headers";

/** Shared helpers for the WebAuthn (passkey) routes. */

export function rpInfo(req: Request): { rpID: string; origin: string; rpName: string } {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) {
    const url = new URL(configured);
    return { rpID: url.hostname, origin: url.origin, rpName: "BoothForm" };
  }
  const host = req.headers.get("host") ?? "localhost";
  const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return { rpID: host.split(":")[0], origin: `${proto}://${host}`, rpName: "BoothForm" };
}

const CHALLENGE_COOKIE = "of_passkey_challenge";

export async function setChallenge(challenge: string, kind: "register" | "auth") {
  const store = await cookies();
  store.set(CHALLENGE_COOKIE, JSON.stringify({ challenge, kind }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 300,
    path: "/",
  });
}

export async function takeChallenge(
  kind: "register" | "auth",
): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(CHALLENGE_COOKIE)?.value;
  store.delete(CHALLENGE_COOKIE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { challenge: string; kind: string };
    return parsed.kind === kind ? parsed.challenge : null;
  } catch {
    return null;
  }
}

export function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(Buffer.from(value, "base64url"));
}
