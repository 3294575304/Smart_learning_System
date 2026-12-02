/**
 * 登录页返回契约。
 *
 * `app/actions/auth.ts` 是 "use server" 模块，只能导出异步函数，
 * 因此这里的类型必须独立成模块，不能就地定义并导出。
 */

/** 登录页只读展示所需的学校标识；由服务端按账号解析，不接受客户端传入。 */
export interface ResolvedSchool {
  id: string;
  name: string;
}

export type LoginFailureCode =
  | "INVALID_INPUT"
  | "CAPTCHA_INVALID"
  | "CREDENTIALS_INVALID"
  | "SCHOOL_UNBOUND"
  | "SESSION_FAILED";

export interface LoginSuccessResult {
  success: true;
  data: { redirectTo: string };
}

export interface LoginFailureResult {
  success: false;
  error: string;
  status: number;
  /** 稳定的失败类别，供客户端与测试判别；不参与文案拼接。 */
  code?: LoginFailureCode;
  fieldErrors?: Record<string, string[]>;
  /**
   * 仅当本次真的按账号查过库时才出现：
   * - 对象：唯一命中，回传学校用于只读回填；
   * - null：已查库但无法唯一识别（不存在 / 歧义 / 未绑定学校）；
   * - 键缺失：本次未查库（字段校验、验证码失败、会话写入失败），前端保留上一轮结果。
   */
  resolvedSchool?: ResolvedSchool | null;
}

export type LoginActionResult = LoginSuccessResult | LoginFailureResult;
