"use client";

import { Copy, KeyRound, Eye } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

import { requestAdminApi } from "@/components/admin/request-api";

interface Credential {
  account: string;
  loginPath: string;
  tempPassword: string;
}

export function ResetUserPassword({
  canView,
  userId,
  displayName,
  account,
  updatedAt,
}: {
  canView: boolean;
  userId: string;
  displayName: string;
  account: string;
  updatedAt: string;
}) {
  const [view, setView] = useState(false);
  const [manual, setManual] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const router = useRouter();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [credential, setCredential] = useState<Credential | null>(null);
  const [copied, setCopied] = useState(false);

  async function reset(readOnly = false) {
    if (!readOnly && manual && (!password || password !== confirm)) {
      setError("请填写新密码，并确保两次输入一致。");
      return;
    }
    if (busy || credential) return;
    setError("");
    setBusy(true);
    const result = await requestAdminApi<Credential>(
      `/api/admin/users/${userId}/${readOnly ? "initial-password" : "reset-password"}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          readOnly
            ? {}
            : { updatedAt, ...(manual ? { newPassword: password } : {}) },
        ),
      },
    );
    setBusy(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setPassword("");
    setConfirm("");
    setCredential(result.data);
  }

  async function copy(data: Credential) {
    try {
      await navigator.clipboard.writeText(
        `登录入口：${window.location.origin}${data.loginPath}\n登录账号：${data.account}\n临时密码：${data.tempPassword}\n登录后请立即修改密码。`,
      );
      setCopied(true);
      setError("");
    } catch {
      setError("浏览器未允许复制，请选中上面的账号和临时密码手动复制。");
    }
  }

  return (
    <>
      {canView && (
        <button
          type="button"
          aria-label={`查看初始密码 · ${displayName}`}
          className="inline-flex items-center gap-1 rounded-md border px-2 py-2 text-sky-800 hover:bg-sky-50 focus-visible:ring-2"
          onClick={() => {
            setView(true);
            dialog.current?.showModal();
            void reset(true);
          }}
        >
          <Eye aria-hidden="true" className="size-4" />
          初始密码
        </button>
      )}
      <button
        aria-label={`重置密码 · ${displayName}`}
        className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-white px-2.5 py-2 text-xs font-medium text-sky-800 hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-blue-500 sm:text-sm"
        onClick={() => dialog.current?.showModal()}
        type="button"
      >
        <KeyRound aria-hidden="true" className="size-4" />
        重置密码
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(28rem,92vw)] max-w-none space-y-4 overscroll-contain rounded-xl bg-white p-5 text-left text-sm leading-6 text-slate-800 shadow-xl backdrop:bg-slate-950/40"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          setView(false);
          setManual(false);
          setPassword("");
          setConfirm("");
          setCredential(null);
          setError("");
          setCopied(false);
          if (credential || error) router.refresh();
        }}
      >
        <h2 id={titleId} className="text-lg font-semibold" aria-live="polite">
          {view ? "查看初始密码" : credential ? "密码已重置" : "重置登录密码"}
        </h2>
        <p className="break-all">
          {displayName} · {credential?.account ?? account}
        </p>
        {credential ? (
          <>
            <dl className="grid gap-2 rounded-lg bg-sky-50 p-3">
              <div>
                <dt className="inline">登录入口　</dt>
                <dd className="inline font-mono select-all">
                  {credential.loginPath}
                </dd>
              </div>
              <div>
                <dt className="inline">临时密码　</dt>
                <dd className="inline font-mono text-base font-semibold break-all text-sky-900 select-all">
                  {credential.tempPassword}
                </dd>
              </div>
            </dl>
            <p>请单独交给本人。本人修改密码后，名录将不再提供初始密码。</p>
          </>
        ) : view ? (
          busy ? (
            <p role="status">正在读取…</p>
          ) : null
        ) : (
          <>
            <p>
              确认后原密码立即失效，用户将退出所有设备，下次登录须修改密码。
            </p>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={manual}
                disabled={busy}
                onChange={(e) => {
                  setManual(e.target.checked);
                  setError("");
                }}
              />
              手动设置新密码
            </label>
            {manual ? (
              <div className="grid gap-2">
                <label>
                  新密码（至少 8 位，含大小写字母和数字）
                  <input
                    className="block w-full rounded-md border p-2"
                    type="password"
                    autoComplete="new-password"
                    disabled={busy}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <label>
                  确认新密码
                  <input
                    className="block w-full rounded-md border p-2"
                    type="password"
                    autoComplete="new-password"
                    disabled={busy}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                  />
                </label>
              </div>
            ) : (
              <p>系统将自动生成临时密码。</p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="rounded-md border px-4 py-2 hover:bg-slate-50 disabled:opacity-60"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            {credential ? "关闭" : "取消"}
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-700 px-4 py-2 text-white hover:bg-sky-800 disabled:opacity-60"
            disabled={busy}
            onClick={() => (credential ? copy(credential) : reset(view))}
          >
            {credential && <Copy aria-hidden="true" className="size-4" />}
            <span aria-live="polite">
              {credential
                ? copied
                  ? "已复制"
                  : "复制登录信息"
                : view
                  ? busy
                    ? "读取中…"
                    : "重试"
                  : busy
                    ? "正在重置…"
                    : "确认重置"}
            </span>
          </button>
        </div>
      </dialog>
    </>
  );
}
