import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { roleHomePath } from "@/services/auth/authorization";
import { createSession } from "@/services/auth/session";
import {
  exchangeSSOCallback,
  findSSOUser,
  getSSOConfig,
} from "@/services/auth/sso";

const SSO_STATE_COOKIE = "zhixue_sso_state";

function redirectWithError(request: Request, code: string) {
  const response = NextResponse.redirect(
    new URL(`/login?ssoError=${encodeURIComponent(code)}`, request.url),
  );
  response.cookies.delete(SSO_STATE_COOKIE);
  return response;
}

export async function GET(request: Request) {
  const config = getSSOConfig();
  if (!config.ready) {
    return redirectWithError(request, "disabled");
  }

  const url = new URL(request.url);
  const cookieStore = await cookies();
  const expectedState = cookieStore.get(SSO_STATE_COOKIE)?.value;
  const receivedState = url.searchParams.get("state");

  if (!expectedState || !receivedState || expectedState !== receivedState) {
    return redirectWithError(request, "invalid_state");
  }

  const callbackUrl =
    config.callbackUrl || new URL("/api/auth/sso/callback", request.url).toString();

  try {
    const identity = await exchangeSSOCallback(
      config,
      url.searchParams,
      callbackUrl,
    );
    if (!identity) {
      return redirectWithError(request, "exchange_failed");
    }
    const user = await findSSOUser(identity);
    if (!user) {
      return redirectWithError(request, "account_not_found");
    }
    await createSession(user.id);
    const destination = user.mustChangePassword
      ? "/change-initial-password"
      : roleHomePath(user.role);
    const response = NextResponse.redirect(new URL(destination, request.url));
    response.cookies.delete(SSO_STATE_COOKIE);
    return response;
  } catch {
    return redirectWithError(request, "provider_error");
  }
}
