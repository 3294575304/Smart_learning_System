"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  Building2,
  IdCard,
  KeyRound,
  LoaderCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useForm } from "react-hook-form";

import { loginAction, resolveLoginSchoolAction } from "@/app/actions/auth";
import { AuthField } from "@/components/auth/auth-field";
import {
  AuthReadonlyField,
  type SchoolFieldResolution,
} from "@/components/auth/auth-readonly-field";
import { loginSchema, type LoginInput } from "@/services/auth/schemas";
import styles from "./login-space.module.css";
import { LoginCaptcha } from "./login-captcha";

/**
 * 服务端按账号解析出的学校。null 表示"已查过库但没识别到"，
 * 未识别与提交前的待识别状态需要分开表达，所以不放进表单字段。
 */
type SchoolRecognition =
  { state: "resolved"; name: string } | { state: "unresolved" };

export function LoginForm({
  allowRegistration,
}: {
  allowRegistration: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [captchaRevision, setCaptchaRevision] = useState(0);
  const [captchaReady, setCaptchaReady] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [recognition, setRecognition] = useState<SchoolRecognition | null>(
    null,
  );
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    clearErrors,
    watch,
    formState: { errors },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
      captchaId: "",
      captchaAnswer: "",
    },
  });

  const onChallengeChange = useCallback(
    (id: string) => {
      setValue("captchaId", id);
      setValue("captchaAnswer", "");
      clearErrors(["captchaId", "captchaAnswer"]);
      setCaptchaReady(Boolean(id));
    },
    [setValue, clearErrors],
  );

  const emailRegistration = register("email");
  const identifier = watch("email");

  useEffect(() => {
    const value = identifier?.trim() ?? "";
    setRecognition(null);
    if (value.length < 2 || value.length > 254) return;

    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      try {
        const school = await resolveLoginSchoolAction(value);
        if (!cancelled) {
          setRecognition(
            school
              ? { state: "resolved", name: school.name }
              : { state: "unresolved" },
          );
        }
      } catch {
        if (!cancelled) setRecognition({ state: "unresolved" });
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [identifier]);

  const onSubmit = handleSubmit((input) => {
    setServerError(null);
    startTransition(async () => {
      try {
        const result = await loginAction(input);

        if (!result.success) {
          setServerError(result.error);
          setCaptchaRevision((revision) => revision + 1);
          // 只有真的按账号查过库才更新识别结果；验证码错误等未查库的情况保留上一轮结论。
          if (result.resolvedSchool !== undefined) {
            setRecognition(
              result.resolvedSchool
                ? { state: "resolved", name: result.resolvedSchool.name }
                : { state: "unresolved" },
            );
          }
          for (const [field, messages] of Object.entries(
            result.fieldErrors ?? {},
          )) {
            const message = messages[0];
            if (
              message &&
              (field === "email" ||
                field === "password" ||
                field === "captchaId" ||
                field === "captchaAnswer")
            ) {
              setError(field, { message });
            }
          }
          return;
        }

        if (result.data.redirectTo.startsWith("/teacher")) {
          try {
            window.sessionStorage.setItem(
              "sl_teacher_login_entrance_pending",
              "1",
            );
          } catch {
            // Ignore storage access errors.
          }
        } else if (result.data.redirectTo.startsWith("/student")) {
          try {
            window.sessionStorage.setItem(
              "sl_student_login_entrance_pending",
              "1",
            );
          } catch {
            // Ignore storage access errors.
          }
        }

        router.push(result.data.redirectTo);
        router.refresh();
      } catch {
        setServerError("登录暂时失败，请稍后重试");
        setCaptchaRevision((revision) => revision + 1);
      }
    });
  });

  const schoolResolution: SchoolFieldResolution = recognition ?? {
    state: "pending",
  };

  return (
    <form
      data-validate-required=""
      className={styles.form}
      onSubmit={onSubmit}
      noValidate
      aria-busy={isPending}
    >
      <AuthReadonlyField
        className={styles.field}
        icon={Building2}
        id="school"
        label="学校"
        resolution={schoolResolution}
      />
      <AuthField
        className={styles.field}
        autoComplete="username"
        error={errors.email?.message}
        icon={IdCard}
        id="email"
        label="登录账号"
        placeholder="请输入账号、学号/工号或邮箱"
        registration={{
          ...emailRegistration,
          onChange: emailRegistration.onChange,
        }}
      />
      <AuthField
        className={styles.field}
        autoComplete="current-password"
        error={errors.password?.message}
        icon={KeyRound}
        id="password"
        label="密码"
        placeholder="请输入密码"
        registration={register("password")}
        type="password"
      />
      <input type="hidden" {...register("captchaId")} />
      <LoginCaptcha
        registration={register("captchaAnswer")}
        onChallengeChange={onChallengeChange}
        resetKey={captchaRevision}
        error={errors.captchaAnswer?.message ?? errors.captchaId?.message}
        disabled={isPending}
      />
      {serverError ? (
        <p
          className="bg-destructive/10 text-destructive rounded-md p-3 text-sm"
          role="alert"
        >
          {serverError}
        </p>
      ) : null}
      <button
        className={styles.submit}
        disabled={isPending || !captchaReady}
        type="submit"
      >
        {isPending ? "正在登录…" : "登录"}
        {isPending ? (
          <LoaderCircle
            aria-hidden="true"
            className="motion-safe:animate-spin"
            size={16}
          />
        ) : (
          <ArrowRight aria-hidden="true" size={16} />
        )}
      </button>
      {allowRegistration ? (
        <p className={styles.registration}>
          还没有账号？ <Link href="/register">学生注册</Link>{" "}
          <Link href="/register-teacher">教师注册</Link>
        </p>
      ) : null}
    </form>
  );
}
