import assert from "node:assert/strict";
import test from "node:test";

import {
  buildSSOAuthorizeUrl,
  getSSOConfig,
  parseCASValidationXml,
} from "@/services/auth/sso";
import { percentile } from "@/scripts/verify-load";

test("getSSOConfig 默认关闭，开启 OIDC 与 CAS 时正确构造授权地址", () => {
  const disabled = getSSOConfig({});
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.ready, false);

  const oidc = getSSOConfig({
    SSO_ENABLED: "true",
    SSO_PROTOCOL: "oidc",
    SSO_AUTHORIZE_URL: "https://idp.univ.edu.cn/oauth/authorize",
    SSO_TOKEN_URL: "https://idp.univ.edu.cn/oauth/token",
    SSO_USERINFO_URL: "https://idp.univ.edu.cn/oauth/userinfo",
    SSO_CLIENT_ID: "zhixue-client",
  });
  assert.equal(oidc.ready, true);
  const oidcUrl = new URL(
    buildSSOAuthorizeUrl(
      oidc,
      "state-123",
      "https://lms.univ.edu.cn/api/auth/sso/callback",
    ),
  );
  assert.equal(oidcUrl.searchParams.get("client_id"), "zhixue-client");
  assert.equal(oidcUrl.searchParams.get("state"), "state-123");

  const cas = getSSOConfig({
    SSO_ENABLED: "true",
    SSO_PROTOCOL: "cas",
    SSO_AUTHORIZE_URL: "https://cas.univ.edu.cn/login",
    SSO_CAS_VALIDATE_URL: "https://cas.univ.edu.cn/serviceValidate",
  });
  assert.equal(cas.ready, true);
  const casUrl = new URL(
    buildSSOAuthorizeUrl(
      cas,
      "state-456",
      "https://lms.univ.edu.cn/api/auth/sso/callback",
    ),
  );
  assert.match(casUrl.searchParams.get("service") ?? "", /state=state-456/);
});

test("parseCASValidationXml 正确解析成功与失败票据响应", () => {
  const ok = parseCASValidationXml(`
    <cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">
      <cas:authenticationSuccess>
        <cas:user>T2026001</cas:user>
        <cas:attributes>
          <cas:email>teacher@univ.edu.cn</cas:email>
        </cas:attributes>
      </cas:authenticationSuccess>
    </cas:serviceResponse>
  `);
  assert.equal(ok?.username, "T2026001");
  assert.equal(ok?.email, "teacher@univ.edu.cn");

  const fail = parseCASValidationXml(`
    <cas:serviceResponse><cas:authenticationFailure code="INVALID_TICKET"/></cas:serviceResponse>
  `);
  assert.equal(fail, null);
});

test("percentile 正确计算 P50 / P95 / P99 延迟", () => {
  const sample = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(sample, 50), 50);
  assert.equal(percentile(sample, 95), 95);
  assert.equal(percentile(sample, 99), 99);
});
