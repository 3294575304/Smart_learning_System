import "server-only";

const TRUTHY = new Set(["1", "true", "yes", "on"]);
const FALSY = new Set(["0", "false", "no", "off"]);

/**
 * 会话类 Cookie 是否带 `Secure` 标记。
 *
 * 默认跟随 NODE_ENV：生产环境开启，开发环境关闭。
 *
 * 注意：带 `Secure` 的 Cookie 只会在 HTTPS 页面被浏览器接受。如果站点
 * 以明文 HTTP 对外提供服务（例如直接访问 `http://<公网IP>:3000`），
 * 浏览器会静默丢弃该 Cookie，表现为「验证码正确仍提示验证码错误」以及
 * 「登录成功后立刻退回未登录状态」。
 *
 * 这种场景下必须显式声明 `COOKIE_SECURE=false`。一旦接入 HTTPS
 * （Nginx / SLB / 证书就绪），请务必改回 `true` 或直接删除该变量。
 */
export function isSecureCookieEnabled(): boolean {
  const raw = process.env.COOKIE_SECURE?.trim().toLowerCase();

  if (raw) {
    if (FALSY.has(raw)) return false;
    if (TRUTHY.has(raw)) return true;
  }

  return process.env.NODE_ENV === "production";
}
