"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { zodResolver } from "@hookform/resolvers/zod";
import { Role, UserStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { requestAdminApi } from "@/components/admin/request-api";
import { adminConfirm } from "@/components/ui/admin-dialog";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import {
  MANAGER_LABELS,
  ROLE_LABELS,
  USER_STATUS_LABELS,
} from "@/components/admin/user-labels";
import {
  updateAdminUserSchema,
  type UpdateAdminUserData,
  type UpdateAdminUserInput,
} from "@/services/admin/users/schemas";
import { ADMIN_MANAGED_ROLES } from "@/services/admin/users/schemas";
import type { AdminUserView } from "@/services/admin/users/types";

const formFields = [
  "displayName",
  "username",
  "email",
  "studentNo",
  "teacherNo",
  "collegeId",
  "role",
  "status",
] as const;

const inputClassName =
  "border-input focus:ring-ring mt-2 w-full rounded-md border px-3 py-2 outline-none focus:ring-2";

export function EditUserForm({
  user,
  returnHref = "/admin/users",
  currentAdminId,
  colleges = [],
}: {
  user: AdminUserView;
  returnHref?: string;
  currentAdminId: string;
  colleges?: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const isSelf = user.id === currentAdminId;
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<UpdateAdminUserInput, unknown, UpdateAdminUserData>({
    resolver: zodResolver(updateAdminUserSchema),
    defaultValues: {
      displayName: user.displayName ?? "",
      username:
        user.role === Role.TEACHER ? (user.username ?? undefined) : undefined,
      email: user.email ?? "",
      studentNo: user.summary.studentNo ?? "",
      teacherNo: user.summary.teacherNo ?? "",
      collegeId: user.collegeId ?? "",
      role: user.role,
      status: user.status,
    },
  });

  const role = watch("role");
  const isAdminAccount = role === Role.ADMIN;
  const roleChanged = role !== user.role;

  const onSubmit = handleSubmit(async (input) => {
    if (input.role !== Role.ADMIN && roleChanged) {
      const identifier =
        input.role === Role.STUDENT ? input.studentNo : input.teacherNo;
      if (!identifier?.trim()) {
        setError(input.role === Role.STUDENT ? "studentNo" : "teacherNo", {
          message: `变更角色后必须填写${input.role === Role.STUDENT ? "学号" : "工号"}`,
        });
        return;
      }
    }
    if (input.role === Role.ADMIN && !input.email?.trim()) {
      setError("email", { message: "管理员账号必须填写登录邮箱" });
      return;
    }
    if (
      user.status === UserStatus.ACTIVE &&
      input.status === UserStatus.INACTIVE &&
      !(await adminConfirm({
        title: "禁用用户账号",
        message: `确认禁用「${user.displayName ?? user.email ?? user.id}」吗？该用户的现有登录会话会立即失效。`,
        confirmLabel: "确认禁用",
        tone: "danger",
      }))
    ) {
      return;
    }
    if (
      input.username &&
      input.username !== user.username &&
      input.role === Role.TEACHER &&
      !(await adminConfirm({
        title: "修改登录账号",
        message: `确认将「${user.username}」改为「${input.username}」吗？该用户将退出所有设备。已绑定的工号和邮箱仍可登录。`,
        confirmLabel: "确认修改",
      }))
    )
      return;
    setServerError(null);
    const payload = {
      displayName: input.displayName,
      role: input.role,
      status: input.status,
      ...(input.role === Role.ADMIN ? { email: input.email } : {}),
      ...(input.role === Role.STUDENT ? { studentNo: input.studentNo } : {}),
      ...(input.role === Role.TEACHER
        ? {
            teacherNo: input.teacherNo,
            collegeId: input.collegeId || null,
            ...(input.username !== user.username
              ? { username: input.username }
              : {}),
          }
        : {}),
    };
    const result = await requestAdminApi<AdminUserView>(
      `/api/admin/users/${user.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    if (!result.success) {
      setServerError(result.error);
      for (const field of formFields) {
        const message = result.fieldErrors?.[field]?.[0];
        if (message) setError(field, { message });
      }
      return;
    }
    router.push(returnHref);
    router.refresh();
  });

  return (
    <form
      className="bg-card space-y-5 rounded-xl border p-5"
      noValidate
      onSubmit={onSubmit}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="姓名" message={errors.displayName?.message}>
          <input {...register("displayName")} className={inputClassName} />
        </Field>
        <Field
          label="基础角色"
          message={errors.role?.message}
          hint={
            user.managerRoles.length
              ? "当前授权：" +
                user.managerRoles
                  .map((role) => MANAGER_LABELS[role])
                  .join("、") +
                "。请在「角色与分级授权」中调整。"
              : undefined
          }
        >
          <select
            {...register("role")}
            className={`${inputClassName} bg-white disabled:bg-sky-100/70`}
            disabled={isSelf && user.role === Role.ADMIN}
          >
            {ADMIN_MANAGED_ROLES.map((managedRole) => (
              <option key={managedRole} value={managedRole}>
                {ROLE_LABELS[managedRole]}
              </option>
            ))}
          </select>
        </Field>
        {role === Role.TEACHER && user.username ? (
          <Field
            label="登录账号"
            message={errors.username?.message}
            hint={`登录入口 ${user.loginPath}，账号字母自动转为大写。`}
          >
            <input
              {...register("username")}
              autoComplete="off"
              className={inputClassName}
            />
          </Field>
        ) : null}
        {role === Role.STUDENT ? (
          <Field
            label="学号"
            message={errors.studentNo?.message}
            hint={
              user.role === Role.STUDENT && !user.summary.studentNo
                ? "当前账号还没有学号，补录后学生才能用学号登录。"
                : "学生用学号 + 密码登录，同时是名单与成绩的归属依据。"
            }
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
        ) : role === Role.TEACHER ? (
          <Field
            label="工号"
            message={errors.teacherNo?.message}
            hint={
              user.username
                ? "工号可作为另一个登录账号，未填写时可直接用登录账号登录。"
                : user.role === Role.TEACHER && !user.summary.teacherNo
                  ? "当前账号还没有工号，建议补录后教师才能用工号登录。"
                  : "教师用工号 + 密码登录。"
            }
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
        ) : (
          <Field label="登录邮箱" message={errors.email?.message}>
            <input
              {...register("email")}
              autoComplete="email"
              className={inputClassName}
              placeholder="name@example.com"
              type="email"
            />
          </Field>
        )}
        {role === Role.TEACHER && colleges.length > 0 ? (
          <Field
            label="所属学院（同步加入院级教师库并控制可选课程号）"
            message={errors.collegeId?.message}
          >
            <select
              {...register("collegeId")}
              className={`${inputClassName} bg-white`}
            >
              <option value="">暂未归属学院（仅可见全校公共课）</option>
              {colleges.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label="状态" message={errors.status?.message}>
          <select
            {...register("status")}
            className={`${inputClassName} bg-white disabled:bg-sky-100/70`}
            disabled={isSelf}
          >
            {Object.values(UserStatus).map((status) => (
              <option key={status} value={status}>
                {USER_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {!isSelf && !isAdminAccount ? (
        <p className="text-muted-foreground rounded-md bg-sky-50/70 p-3 text-sm leading-6">
          登录邮箱：{user.email ?? "未绑定"}
          。师生邮箱由本人登录后在「设置」中绑定或更换，管理员不能代设。
        </p>
      ) : null}
      {isSelf ? (
        <p className="text-muted-foreground rounded-md bg-sky-50/70 p-3 text-sm">
          为防止管理员锁定自己，当前账号不能被禁用，也不能降低管理员角色。
        </p>
      ) : null}
      <p className="text-muted-foreground text-sm">
        已有教师或学生业务数据的账号不能直接跨角色修改，以免历史数据失去正确归属。
      </p>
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
        {isSubmitting ? "正在保存…" : "保存修改"}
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
      <FieldRequirement optional />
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
