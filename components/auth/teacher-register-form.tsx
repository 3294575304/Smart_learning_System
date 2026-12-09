"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  Building2,
  IdCard,
  KeyRound,
  LockKeyhole,
  LoaderCircle,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { AuthField, AuthSelectField } from "@/components/auth/auth-field";
import { requestApi } from "@/components/courses/request-api";
import {
  teacherRegisterSchema,
  type TeacherRegisterInput,
} from "@/services/auth/schemas";
import type { SchoolOption } from "@/services/schools/types";
import styles from "./login-space.module.css";

const fields = [
  "schoolId",
  "username",
  "displayName",
  "password",
  "confirmPassword",
] as const;

export function TeacherRegisterForm({ schools }: { schools: SchoolOption[] }) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<TeacherRegisterInput>({
    resolver: zodResolver(teacherRegisterSchema),
    defaultValues: {
      schoolId: "",
      username: "",
      displayName: "",
      password: "",
      confirmPassword: "",
    },
  });
  const onSubmit = handleSubmit(async (input) => {
    setServerError(null);
    const result = await requestApi<{ message: string }>(
      "/api/auth/register-teacher",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    if (!result.success) {
      setServerError(result.error);
      for (const field of fields) {
        const message = result.fieldErrors?.[field]?.[0];
        if (message) setError(field, { message });
      }
      return;
    }
    setSubmitted(true);
  });

  if (submitted)
    return (
      <div className="space-y-4" role="status">
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
          教师账号注册成功，请使用账号和设置的密码登录。
        </p>
        <Link className={`${styles.submit} ${styles.fullWidth}`} href="/login">
          前往登录
        </Link>
      </div>
    );

  return (
    <form
      data-validate-required=""
      className={`${styles.form} ${styles.registerForm}`}
      onSubmit={onSubmit}
      noValidate
      aria-busy={isSubmitting}
    >
      <AuthSelectField
        className={`${styles.field} ${styles.fullWidth}`}
        error={errors.schoolId?.message}
        icon={Building2}
        id="schoolId"
        label="学校"
        options={schools}
        registration={register("schoolId")}
      />
      <AuthField
        className={styles.field}
        autoComplete="username"
        error={errors.username?.message}
        icon={IdCard}
        id="username"
        label="账号"
        placeholder="请输入账号（全系统唯一）"
        registration={register("username")}
      />
      <AuthField
        className={styles.field}
        autoComplete="name"
        error={errors.displayName?.message}
        icon={UserRound}
        id="displayName"
        label="姓名"
        placeholder="请输入姓名"
        registration={register("displayName")}
      />
      <AuthField
        className={styles.field}
        autoComplete="new-password"
        error={errors.password?.message}
        icon={KeyRound}
        id="password"
        label="密码"
        placeholder="请设置密码"
        registration={register("password")}
        type="password"
      />
      <AuthField
        className={styles.field}
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        icon={LockKeyhole}
        id="confirmPassword"
        label="确认密码"
        placeholder="请再次输入密码"
        registration={register("confirmPassword")}
        type="password"
      />
      <p className={`${styles.registerHint} ${styles.fullWidth}`}>
        密码至少 8
        位，需包含大写字母、小写字母和数字。账号全系统唯一，注册成功后即可使用账号和密码登录。
      </p>
      {schools.length === 0 ? (
        <p
          className={`${styles.registerHint} ${styles.fullWidth}`}
          role="status"
        >
          当前没有可选学校，请联系管理员。
        </p>
      ) : null}
      {serverError ? (
        <p
          className={`${styles.fullWidth} bg-destructive/10 text-destructive rounded-md p-3 text-sm`}
          role="alert"
        >
          {serverError}
        </p>
      ) : null}
      <button
        className={`${styles.submit} ${styles.fullWidth}`}
        disabled={isSubmitting || schools.length === 0}
        type="submit"
      >
        {isSubmitting ? "正在注册…" : "注册教师账号"}
        {isSubmitting ? (
          <LoaderCircle
            aria-hidden="true"
            className="motion-safe:animate-spin"
            size={16}
          />
        ) : (
          <ArrowRight aria-hidden="true" size={16} />
        )}
      </button>
      <p className={`${styles.registration} ${styles.fullWidth}`}>
        已有账号？ <Link href="/login">返回登录</Link>
      </p>
    </form>
  );
}
