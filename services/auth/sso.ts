import "server-only";

import { Role, UserStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { normalizeStudentNo } from "@/services/student-identities/normalization";

export type SSOProtocol = "oidc" | "cas";

export interface SSOConfig {
  enabled: boolean;
  ready: boolean;
  protocol: SSOProtocol;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  clientId: string;
  clientSecret: string;
  casValidateUrl: string;
  callbackUrl: string;
}

export interface SSOIdentity {
  externalId?: string;
  email?: string;
  username?: string;
  studentNo?: string;
}

export function getSSOConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SSOConfig {
  const enabled = env.SSO_ENABLED?.trim().toLowerCase() === "true";
  const protocol: SSOProtocol =
    env.SSO_PROTOCOL?.trim().toLowerCase() === "cas" ? "cas" : "oidc";
  const label = env.SSO_LABEL?.trim() || "学校统一身份认证登录";
  const authorizeUrl = env.SSO_AUTHORIZE_URL?.trim() || "";
  const tokenUrl = env.SSO_TOKEN_URL?.trim() || "";
  const userInfoUrl = env.SSO_USERINFO_URL?.trim() || "";
  const clientId = env.SSO_CLIENT_ID?.trim() || "";
  const clientSecret = env.SSO_CLIENT_SECRET?.trim() || "";
  const casValidateUrl = env.SSO_CAS_VALIDATE_URL?.trim() || "";
  const callbackUrl = env.SSO_CALLBACK_URL?.trim() || "";

  const ready =
    enabled &&
    Boolean(authorizeUrl) &&
    (protocol === "cas"
      ? Boolean(casValidateUrl)
      : Boolean(tokenUrl && userInfoUrl && clientId));

  return {
    enabled,
    ready,
    protocol,
    label,
    authorizeUrl,
    tokenUrl,
    userInfoUrl,
    clientId,
    clientSecret,
    casValidateUrl,
    callbackUrl,
  };
}

export function buildSSOAuthorizeUrl(
  config: SSOConfig,
  state: string,
  resolvedCallbackUrl: string,
): string {
  const url = new URL(config.authorizeUrl);
  if (config.protocol === "cas") {
    const serviceUrl = new URL(resolvedCallbackUrl);
    serviceUrl.searchParams.set("state", state);
    url.searchParams.set("service", serviceUrl.toString());
    return url.toString();
  }
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", resolvedCallbackUrl);
  url.searchParams.set("scope", "openid profile email");
  url.searchParams.set("state", state);
  return url.toString();
}

export function parseCASValidationXml(xml: string): SSOIdentity | null {
  if (!/<cas:authenticationSuccess\b/i.test(xml)) return null;
  const extract = (tag: string) => {
    const match = xml.match(
      new RegExp(`<cas:${tag}[^>]*>([^<]+)</cas:${tag}>`, "i"),
    );
    return match?.[1]?.trim() || undefined;
  };
  const user = extract("user");
  const email = extract("email") ?? extract("mail");
  const studentNo = extract("studentNo") ?? extract("uid") ?? user;
  if (!user && !email) return null;
  return {
    externalId: user,
    username: user,
    email,
    studentNo,
  };
}

export async function exchangeSSOCallback(
  config: SSOConfig,
  params: URLSearchParams,
  resolvedCallbackUrl: string,
): Promise<SSOIdentity | null> {
  if (config.protocol === "cas") {
    const ticket = params.get("ticket")?.trim();
    if (!ticket) return null;
    const serviceUrl = new URL(resolvedCallbackUrl);
    const state = params.get("state");
    if (state) serviceUrl.searchParams.set("state", state);
    const validateUrl = new URL(config.casValidateUrl);
    validateUrl.searchParams.set("service", serviceUrl.toString());
    validateUrl.searchParams.set("ticket", ticket);
    const res = await fetch(validateUrl.toString(), { cache: "no-store" });
    if (!res.ok) return null;
    return parseCASValidationXml(await res.text());
  }

  const code = params.get("code")?.trim();
  if (!code) return null;

  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: resolvedCallbackUrl,
    client_id: config.clientId,
  });
  if (config.clientSecret) {
    tokenBody.set("client_secret", config.clientSecret);
  }
  const tokenRes = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenBody.toString(),
    cache: "no-store",
  });
  if (!tokenRes.ok) return null;
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) return null;

  const userRes = await fetch(config.userInfoUrl, {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    cache: "no-store",
  });
  if (!userRes.ok) return null;
  const info = (await userRes.json()) as Record<string, unknown>;
  const asString = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim() : undefined;

  return {
    externalId: asString(info.sub),
    email: asString(info.email),
    username: asString(info.preferred_username) ?? asString(info.username),
    studentNo: asString(info.student_no) ?? asString(info.employee_number),
  };
}

export async function findSSOUser(identity: SSOIdentity) {
  const email = identity.email?.toLowerCase();
  const username = identity.username && normalizeStudentNo(identity.username);
  const studentNo =
    identity.studentNo && normalizeStudentNo(identity.studentNo);

  const orConditions = [
    ...(email ? [{ email }] : []),
    ...(username ? [{ username }] : []),
    ...(studentNo ? [{ profile: { is: { studentNo } } }] : []),
  ];
  if (!orConditions.length) return null;

  const matches = await prisma.user.findMany({
    where: {
      deletedAt: null,
      role: { in: [Role.TEACHER, Role.STUDENT] },
      OR: orConditions,
    },
    take: 2,
    select: {
      id: true,
      role: true,
      mustChangePassword: true,
      status: true,
      school: { select: { pausedAt: true } },
    },
  });
  const account = matches.length === 1 ? matches[0] : null;
  if (
    !account ||
    account.status !== UserStatus.ACTIVE ||
    !account.school ||
    account.school.pausedAt
  )
    return null;
  return {
    id: account.id,
    role: account.role,
    mustChangePassword: account.mustChangePassword,
  };
}
