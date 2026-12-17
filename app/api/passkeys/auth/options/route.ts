import { NextResponse } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { rpInfo, setChallenge } from "@/lib/passkey";
import { isSupabaseConfigured } from "@/lib/supabase/client";

// POST /api/passkeys/auth/options - discoverable-credential sign-in.
export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }
  const { rpID } = rpInfo(req);
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "preferred",
  });
  await setChallenge(options.challenge, "auth");
  return NextResponse.json(options);
}
