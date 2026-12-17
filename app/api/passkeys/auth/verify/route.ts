import { NextResponse } from "next/server";
import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { fromBase64Url, rpInfo, takeChallenge } from "@/lib/passkey";

// POST /api/passkeys/auth/verify { response }
// On success, returns a Supabase magic-link token hash the browser exchanges
// for a real session (supabase.auth.verifyOtp). This is how a passkey maps
// onto a Supabase Auth session without a password.
export async function POST(req: Request) {
  const admin = getAdminSupabase();
  if (!admin) return NextResponse.json({ error: "Server not configured." }, { status: 503 });
  const challenge = await takeChallenge("auth");
  if (!challenge) return NextResponse.json({ error: "Challenge expired. Try again." }, { status: 400 });

  const body = (await req.json().catch(() => ({}))) as {
    response?: AuthenticationResponseJSON;
  };
  if (!body.response) return NextResponse.json({ error: "Missing response." }, { status: 400 });

  const { data: cred } = await admin
    .from("passkey_credentials")
    .select("*")
    .eq("credential_id", body.response.id)
    .single();
  if (!cred) return NextResponse.json({ error: "Unknown passkey." }, { status: 400 });

  const { rpID, origin } = rpInfo(req);
  try {
    const verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: cred.credential_id as string,
        publicKey: fromBase64Url(cred.public_key as string),
        counter: Number(cred.counter ?? 0),
        transports: cred.transports
          ? (String(cred.transports).split(",") as AuthenticatorTransport[])
          : undefined,
      },
    });
    if (!verification.verified) {
      return NextResponse.json({ error: "Passkey verification failed." }, { status: 400 });
    }
    await admin
      .from("passkey_credentials")
      .update({ counter: verification.authenticationInfo.newCounter })
      .eq("id", cred.id);

    const { data: profile } = await admin
      .from("profiles")
      .select("email")
      .eq("id", cred.user_id)
      .single();
    if (!profile?.email) {
      return NextResponse.json({ error: "Account email not found." }, { status: 400 });
    }
    const { data: link, error } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: profile.email as string,
    });
    if (error || !link?.properties?.hashed_token) {
      return NextResponse.json({ error: "Could not start a session." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, token_hash: link.properties.hashed_token });
  } catch (err) {
    console.error("passkey auth verify failed", err);
    return NextResponse.json({ error: "Passkey verification failed." }, { status: 400 });
  }
}
