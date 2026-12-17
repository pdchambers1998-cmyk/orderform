import { NextResponse } from "next/server";
import { verifyRegistrationResponse, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { rpInfo, takeChallenge, toBase64Url } from "@/lib/passkey";

// POST /api/passkeys/register/verify { response, label? }
export async function POST(req: Request) {
  const supabase = await getServerSupabase();
  if (!supabase) return NextResponse.json({ error: "Not configured." }, { status: 503 });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const admin = getAdminSupabase();
  if (!admin) return NextResponse.json({ error: "Server not configured." }, { status: 503 });

  const challenge = await takeChallenge("register");
  if (!challenge) return NextResponse.json({ error: "Challenge expired. Try again." }, { status: 400 });

  const body = (await req.json().catch(() => ({}))) as {
    response?: RegistrationResponseJSON;
    label?: string;
  };
  if (!body.response) return NextResponse.json({ error: "Missing response." }, { status: 400 });

  const { rpID, origin } = rpInfo(req);
  try {
    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
    });
    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json({ error: "Passkey verification failed." }, { status: 400 });
    }
    const cred = verification.registrationInfo.credential;
    const { error } = await admin.from("passkey_credentials").insert({
      user_id: user.id,
      credential_id: cred.id,
      public_key: toBase64Url(cred.publicKey),
      counter: cred.counter,
      transports: cred.transports?.join(",") ?? null,
      device_label: body.label?.slice(0, 80) ?? "Passkey",
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("passkey register verify failed", err);
    return NextResponse.json({ error: "Passkey verification failed." }, { status: 400 });
  }
}
