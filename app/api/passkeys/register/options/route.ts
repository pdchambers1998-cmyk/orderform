import { NextResponse } from "next/server";
import { generateRegistrationOptions } from "@simplewebauthn/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { rpInfo, setChallenge } from "@/lib/passkey";

// POST /api/passkeys/register/options - signed-in organizers only.
export async function POST(req: Request) {
  const supabase = await getServerSupabase();
  if (!supabase) return NextResponse.json({ error: "Not configured." }, { status: 503 });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const admin = getAdminSupabase();
  const { data: existing } = admin
    ? await admin.from("passkey_credentials").select("credential_id, transports").eq("user_id", user.id)
    : { data: [] };

  const { rpID, rpName } = rpInfo(req);
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userID: new TextEncoder().encode(user.id),
    userName: user.email ?? user.id,
    attestationType: "none",
    excludeCredentials: (existing ?? []).map((c) => ({
      id: c.credential_id as string,
      transports: c.transports
        ? (String(c.transports).split(",") as AuthenticatorTransport[])
        : undefined,
    })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
  });
  await setChallenge(options.challenge, "register");
  return NextResponse.json(options);
}
