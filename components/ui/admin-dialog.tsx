"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { AdminModal } from "./admin-modal";

export interface AdminConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  focusCancel?: boolean;
  tone?: "primary" | "warning" | "danger";
}

export interface AdminPromptOptions {
  title: string;
  message?: string;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: "text" | "textarea" | "date";
  confirmLabel?: string;
  cancelLabel?: string;
  required?: boolean;
}

type DialogRequest =
  | {
      kind: "confirm";
      options: AdminConfirmOptions;
      resolve: (value: boolean) => void;
    }
  | {
      kind: "prompt";
      options: AdminPromptOptions;
      resolve: (value: string | null) => void;
    };

type Listener = (req: DialogRequest) => void;
const listeners = new Set<Listener>();

function dispatchDialog(req: DialogRequest): boolean {
  const first = listeners.values().next().value;
  if (!first) return false;
  first(req);
  return true;
}

/** 统一管理端确认弹窗（替代浏览器原生 window.confirm） */
export function adminConfirm(
  options: AdminConfirmOptions | string,
): Promise<boolean> {
  const normalized: AdminConfirmOptions =
    typeof options === "string"
      ? { title: "请确认操作", message: options }
      : options;
  return new Promise<boolean>((resolve) => {
    const handled = dispatchDialog({
      kind: "confirm",
      options: normalized,
      resolve,
    });
    if (!handled) {
      resolve(false);
    }
  });
}

/** 统一管理端输入弹窗（替代浏览器原生 window.prompt） */
export function adminPrompt(
  options: AdminPromptOptions | string,
): Promise<string | null> {
  const normalized: AdminPromptOptions =
    typeof options === "string"
      ? { title: options, label: options, required: true }
      : options;
  return new Promise<string | null>((resolve) => {
    const handled = dispatchDialog({
      kind: "prompt",
      options: normalized,
      resolve,
    });
    if (!handled) {
      resolve(null);
    }
  });
}

/** 挂载于 DashboardShell 的全局统一弹窗宿主 */
export function AdminDialogHost() {
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  const [inputVal, setInputVal] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const onRequest: Listener = (req) => {
      setQueue((prev) => [...prev, req]);
    };
    listeners.add(onRequest);
    return () => {
      listeners.delete(onRequest);
    };
  }, []);

  const current = queue[0] ?? null;

  useEffect(() => {
    if (current?.kind === "prompt") {
      setInputVal(current.options.defaultValue ?? "");
      setError("");
    } else {
      setError("");
    }
  }, [current]);

  function finish(result: boolean | string | null) {
    if (!current) return;
    setQueue((prev) => prev.slice(1));
    if (current.kind === "confirm") {
      current.resolve(Boolean(result));
    } else {
      current.resolve(typeof result === "string" ? result : null);
    }
  }

  if (!current) return null;

  if (current.kind === "confirm") {
    const tone = current.options.tone ?? "primary";
    const badgeNode =
      tone === "danger" ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
          <AlertTriangle className="size-3" />
          高风险操作确认
        </span>
      ) : tone === "warning" ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
          <AlertTriangle className="size-3" />
          变更提示
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
          <CheckCircle2 className="size-3" />
          操作确认
        </span>
      );

    const confirmBtnClass =
      tone === "danger"
        ? "inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-700"
        : tone === "warning"
          ? "inline-flex items-center justify-center rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-700"
          : "inline-flex items-center justify-center rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-800";

    return (
      <AdminModal
        open
        onClose={() => finish(false)}
        size="md"
        badge={badgeNode}
        title={current.options.title}
        footer={
          <>
            <button
              type="button"
              autoFocus={current.options.focusCancel}
              onClick={() => finish(false)}
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              {current.options.cancelLabel ?? "取消"}
            </button>
            <button
              type="button"
              onClick={() => finish(true)}
              className={confirmBtnClass}
            >
              {current.options.confirmLabel ?? "确认"}
            </button>
          </>
        }
      >
        <div className="space-y-2 text-xs leading-6 whitespace-pre-line text-slate-600">
          {current.options.message}
        </div>
      </AdminModal>
    );
  }

  const opts = current.options;
  const isRequired = opts.required !== false;

  function submitPrompt() {
    const trimmed = inputVal.trim();
    if (isRequired && !trimmed) {
      setError("请填写必填内容后再提交。");
      return;
    }
    finish(trimmed);
  }

  return (
    <AdminModal
      open
      onClose={() => finish(null)}
      size="md"
      badge={
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
          <Info className="size-3" />
          填写说明
        </span>
      }
      title={opts.title}
      description={opts.message}
      footer={
        <>
          <button
            type="button"
            onClick={() => finish(null)}
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            {opts.cancelLabel ?? "取消"}
          </button>
          <button
            type="button"
            onClick={submitPrompt}
            className="inline-flex items-center justify-center rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-800"
          >
            {opts.confirmLabel ?? "确认提交"}
          </button>
        </>
      }
    >
      <div className="space-y-2.5">
        {opts.label && (
          <label className="block text-xs font-semibold text-slate-700">
            {opts.label}
            {isRequired ? <span className="ml-1 text-rose-500">*</span> : null}
          </label>
        )}
        {opts.inputType === "textarea" ? (
          <textarea
            rows={3}
            autoFocus
            value={inputVal}
            onChange={(e) => {
              setInputVal(e.target.value);
              if (error) setError("");
            }}
            placeholder={opts.placeholder}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
          />
        ) : (
          <input
            type={opts.inputType === "date" ? "date" : "text"}
            autoFocus
            value={inputVal}
            onChange={(e) => {
              setInputVal(e.target.value);
              if (error) setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitPrompt();
              }
            }}
            placeholder={opts.placeholder}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
          />
        )}
        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
      </div>
    </AdminModal>
  );
}
