"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { zodResolver } from "@hookform/resolvers/zod";
import { Role } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";

import { requestAdminApi } from "@/components/admin/request-api";
import { ROLE_LABELS } from "@/components/admin/user-labels";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import {
  createAdminUserSchema,
  type CreateAdminUserData,
  type CreateAdminUserInput,
} from "@/services/admin/users/schemas";
import { ADMIN_MANAGED_ROLES } from "@/services/admin/users/schemas";
import type { AdminUserView } from "@/services/admin/users/types";

const formFields = [
  "displayName",
  "email",
  "studentNo",
  "teacherNo",
  "password",
  "role",
] as const;

const inputClassName =
  "border-input focus:ring-ring mt-2 w-full rounded-md border px-3 py-2 outline-none focus:ring-2";

export function CreateUserForm({ returnHref = "/admin/users" }: { returnHref?: string }) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreateAdminUserInput, unknown, CreateAdminUserData>({
    resolver: zodResolver(createAdminUserSchema),
    defaultValues: {
      displayName: "",
      email: "",
      studentNo: "",
      teacherNo: "",
      password: "",
      role: Role.STUDENT,
    },
  });

  const role = watch("role");
  const isAdminAccount = role === Role.ADMIN;

  // 切换角色时清空另外两种登录标识，避免隐藏字段残留值触发校验错误。
  useEffect(() => {
    setValue("email", "");
    setValue("studentNo", "");
    setValue("teacherNo", "");
  }, [role, setValue]);

  const onSubmit = handleSubmit(async (input) => {
    setServerError(null);
    const payload =
      input.role === Role.ADMIN
        ? {
            displayName: input.displayName,
            role: input.role,
            email: input.email,
            password: input.password,
          }
        : input.role === Role.STUDENT
          ? {
              displayName: input.displayName,
              role: input.role,
              studentNo: input.studentNo,
              password: input.password,
            }
          : {
              displayName: input.displayName,
              role: input.role,
              teacherNo: input.teacherNo,
              password: input.password,
            };
    const result = await requestAdminApi<AdminUserView>("/api/admin/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!result.success) {
      setServerError(result.error);
      for (const field of formFields) {
        const message = result.fieldErrors?.[field]?.[0];
        if (message) setError(field, { message });
      }
      return;
    }
    window.alert(
      input.role === Role.ADMIN
        ? "管理员账号创建成功。请通过安全渠道提供登录邮箱和初始密码。"
        : `账号创建成功。请通过安全渠道向本人提供${input.role === Role.STUDENT ? "学号" : "工号"}和初始密码，邮箱由本人登录后绑定。`,
    );
    router.push(returnHref);
    router.refresh();
  });

  return (
    <form
      data-validate-required=""
      className="bg-card space-y-5 rounded-xl border p-5"
      noValidate
      onSubmit={onSubmit}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="姓名" message={errors.displayName?.message}>
          <input
            {...register("displayName")}
            className={inputClassName}
            onKeyDown={(event) =>
              completePlaceholderExampleOnTab(event, (example) =>
                setValue("displayName", example, {
                  shouldDirty: true,
                  shouldValidate: true,
                }),
              )
            }
            placeholder="例如：张老师"
          />
        </Field>
        <Field label="角色" message={errors.role?.message}>
          <select
            {...register("role")}
            className={`${inputClassName} bg-white`}
          >
            {ADMIN_MANAGED_ROLES.map((managedRole) => (
              <option key={managedRole} value={managedRole}>
                {ROLE_LABELS[managedRole]}
              </option>
            ))}
          </select>
        </Field>
        {isAdminAccount ? (
          <Field label="登录邮箱" message={errors.email?.message}>
            <input
              {...register("email")}
              autoComplete="email"
              className={inputClassName}
              placeholder="name@example.com"
              type="email"
            />
          </Field>
        ) : role === Role.STUDENT ? (
          <Field
            label="学号"
            message={errors.studentNo?.message}
            hint="学生用学号 + 初始密码登录，是名单、成绩与作业的归属依据。"
          >
            <input
              {...register("studentNo")}
              autoComplete="off"
              className={inputClassName}
              onKeyDown={(event) =>
                completePlaceholderExampleOnTab(event, (example) =>
                  setValue("studentNo", example, {
                    shouldDirty: true,
                    shouldValidate: true,
                  }),
                )
              }
              placeholder="例如：20260001"
            />
          </Field>
        ) : (
          <Field
            label="工号"
            message={errors.teacherNo?.message}
            hint="教师用工号 + 初始密码登录。"
          >
            <input
              {...register("teacherNo")}
              autoComplete="off"
              className={inputClassName}
              onKeyDown={(event) =>
                completePlaceholderExampleOnTab(event, (example) =>
                  setValue("teacherNo", example, {
                    shouldDirty: true,
                    shouldValidate: true,
                  }),
                )
              }
              placeholder="例如：T2026001"
            />
          </Field>
        )}
        <Field label="初始密码" message={errors.password?.message}>
          <input
            {...register("password")}
            autoComplete="new-password"
            className={inputClassName}
            type="password"
          />
        </Field>
      </div>
      <div className="text-muted-foreground rounded-md bg-sky-50/70 p-3 text-sm leading-6">
        <p>
          管理员账号用登录邮箱进入后台；师生账号用学号/工号登录，登录邮箱由本人进入「设置」后自行绑定。
        </p>
        <p className="mt-1">
          师生首次登录后须修改密码。修改前可在全校师生名录查看初始密码。校级管理员的密码请在创建时妥善交付。
        </p>
      </div>
      {serverError ? (
        <p
          className="bg-destructive/10 text-destructive rounded-md p-3 text-sm"
          role="alert"
        >
          {serverError}
        </p>
      ) : null}
      <button
        className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "正在创建…" : "创建用户"}
      </button>
    </form>
  );
}

function Field({
  children,
  label,
  message,
  hint,
}: {
  children: React.ReactNode;
  label: string;
  message?: string;
  hint?: string;
}) {
  return (
    <label className="text-sm font-medium">
      {label}
      <FieldRequirement />
      {children}
      {message ? (
        <span className="text-destructive mt-1 block">{message}</span>
      ) : hint ? (
        <span className="text-muted-foreground mt-1 block text-xs leading-5 font-normal">
          {hint}
        </span>
      ) : null}
    </label>
  );
}
