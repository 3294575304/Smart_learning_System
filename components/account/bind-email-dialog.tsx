"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { zodResolver } from "@hookform/resolvers/zod";
import { Mail, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";

import { requestApi } from "@/components/courses/request-api";
import {
  bindLoginEmailSchema,
  type BindLoginEmailData,
  type BindLoginEmailInput,
} from "@/services/account/schemas";

const secondaryButton =
  "inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-sky-800 hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none";

export function BindEmailButton({
  email,
  className = secondaryButton,
}: {
  email: string | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={() => setOpen(true)} type="button">
        <Mail aria-hidden="true" className="size-4" />
        {email ? "更换登录邮箱" : "绑定登录邮箱"}
      </button>
      <BindEmailDialog
        email={email}
        onClose={() => setOpen(false)}
        open={open}
      />
    </>
  );
}

function BindEmailDialog({
  email,
  open,
  onClose,
}: {
  email: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const onCloseRef = useRef(onClose);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [savedEmail, setSavedEmail] = useState<string | null>(null);
  onCloseRef.current = onClose;
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<BindLoginEmailInput, unknown, BindLoginEmailData>({
    resolver: zodResolver(bindLoginEmailSchema),
    defaultValues: { email: "", currentPassword: "" },
  });

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          ':is(button, input, [tabindex]):not([disabled]):not([tabindex="-1"])',
        ) ?? [],
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  function close() {
    reset();
    setServerError(null);
    setSavedEmail(null);
    onClose();
  }

  const onSubmit = handleSubmit(async (input) => {
    setServerError(null);
    const result = await requestApi<{ email: string; changed: boolean }>(
      "/api/account/email",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    if (!result.success) {
      setServerError(result.error);
      const message = result.fieldErrors?.email?.[0];
      if (message) setError("email", { message });
      const passwordMessage = result.fieldErrors?.currentPassword?.[0];
      if (passwordMessage)
        setError("currentPassword", { message: passwordMessage });
      return;
    }
    setSavedEmail(result.data.email);
    router.refresh();
  });

  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      aria-labelledby="bind-email-title"
      aria-modal="true"
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto p-4"
      role="dialog"
    >
      <button
        aria-label="关闭绑定邮箱窗口"
        data-dialog-backdrop=""
        className="fixed inset-0 bg-sky-950/30 backdrop-blur-[1px]"
        onClick={close}
        tabIndex={-1}
        type="button"
      />
      <section
        data-dialog-panel="center"
        className="relative my-auto w-full max-w-md rounded-2xl border border-sky-100 bg-white p-5 shadow-2xl sm:p-6"
      >
        <div
          data-dialog-header=""
          className="flex items-start justify-between gap-4"
        >
          <div>
            <h2
              className="text-lg font-semibold text-slate-950"
              id="bind-email-title"
            >
              {email ? "更换登录邮箱" : "绑定登录邮箱"}
            </h2>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              {email
                ? `当前绑定 ${email}，更换后请使用新邮箱登录。`
                : "绑定后可使用邮箱或学号/工号登录，也用于接收账号相关通知。"}
            </p>
          </div>
          <button
            aria-label="关闭"
            className="shrink-0 rounded-lg p-2 text-slate-500 transition hover:bg-sky-50 hover:text-slate-900"
            onClick={close}
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {savedEmail ? (
          <div className="mt-5 space-y-4">
            <p
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800"
              role="status"
            >
              登录邮箱已更新为 {savedEmail}。
            </p>
            <div data-dialog-actions="" className="flex justify-end">
              <button
                className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-800"
                onClick={close}
                type="button"
              >
                完成
              </button>
            </div>
          </div>
        ) : (
          <form
            data-validate-required=""
            className="mt-5 space-y-4"
            noValidate
            onSubmit={onSubmit}
          >
            <div>
              <label
                className="text-sm font-medium text-slate-800"
                htmlFor="bind-email-address"
              >
                <span>
                  登录邮箱
                  <FieldRequirement />
                </span>
              </label>
              <input
                {...register("email")}
                autoComplete="email"
                autoFocus
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm transition outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                id="bind-email-address"
                placeholder="name@example.com"
                type="email"
              />
              {errors.email?.message ? (
                <p className="mt-1 text-sm text-rose-700">
                  {errors.email.message}
                </p>
              ) : null}
            </div>
            <div>
              <label
                className="text-sm font-medium text-slate-800"
                htmlFor="bind-email-password"
              >
                <span>
                  当前密码
                  <FieldRequirement />
                </span>
              </label>
              <input
                {...register("currentPassword")}
                autoComplete="current-password"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm transition outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                id="bind-email-password"
                type="password"
              />
              <p className="mt-1 text-xs leading-5 text-slate-500">
                用于确认是本人操作。
              </p>
              {errors.currentPassword?.message ? (
                <p className="mt-1 text-sm text-rose-700">
                  {errors.currentPassword.message}
                </p>
              ) : null}
            </div>

            {serverError ? (
              <p
                className="rounded-lg bg-rose-50 px-3 py-2.5 text-sm text-rose-800"
                role="alert"
              >
                {serverError}
              </p>
            ) : null}

            <div data-dialog-actions="" className="flex justify-end gap-2 pt-1">
              <button
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                disabled={isSubmitting}
                onClick={close}
                type="button"
              >
                取消
              </button>
              <button
                className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-800 disabled:opacity-60"
                disabled={isSubmitting}
                type="submit"
              >
                {isSubmitting ? "正在保存…" : "保存邮箱"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
