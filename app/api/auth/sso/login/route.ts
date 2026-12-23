import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { isSecureCookieEnabled } from "@/lib/cookie-security";
import { buildSSOAuthorizeUrl, getSSOConfig } from "@/services/auth/sso";

const SSO_STATE_COOKIE = "zhixue_sso_state";

export async function GET(request: Request) {
  const config = getSSOConfig();
  if (!config.ready) {
    return NextResponse.redirect(new URL("/login?ssoError=disabled", request.url));
  }

  const state = randomBytes(24).toString("base64url");
  const callbackUrl =
    config.callbackUrl || new URL("/api/auth/sso/callback", request.url).toString();
  const targetUrl = buildSSOAuthorizeUrl(config, state, callbackUrl);

  const response = NextResponse.redirect(targetUrl);
  response.cookies.set(SSO_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureCookieEnabled(),
    path: "/api/auth/sso",
    maxAge: 600,
  });
  return response;
}
