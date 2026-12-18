import { NextResponse, type NextRequest } from "next/server";

/**
 * Dashboard return-path support (P1-12). The dashboard layout is a
 * server component and cannot see the request path; this proxy stamps
 * it on a header so the layout's signed-out redirect can send the
 * user to /login?next=<the page they wanted> - which is what makes
 * the confirmation email's "View My Purchases" / "Pay & Upload Proof"
 * / "Edit Your Order" links land back on the right purchase after
 * sign-in. (Next 16 renamed the middleware convention to proxy; see
 * node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md.)
 */
export function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
