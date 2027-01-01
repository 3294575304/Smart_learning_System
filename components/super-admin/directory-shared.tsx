"use client";

import { useState, useEffect, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  KeyRound,
  RotateCcw,
  ShieldCheck,
  School as SchoolIcon,
  UserRoundPlus,
} from "lucide-react";
import { requestAdminApi } from "@/components/admin/request-api";
import type { WorkbenchPage } from "@/services/super-admin/workbench-types";
import { useDirectory } from "./directory-context";
import {
  type Admin,
  type School,
  type RecordKind,
  schoolState,
  isEnabled,
  firstLogin,
  workbenchPath,
  dateTime,
} from "./directory-model";

export function Status({
  children,
  warning = false,
}: {
  children: ReactNode;
  warning?: boolean;
}) {
  return (
    <span className={warning ? "z-status z-pause" : "z-status"}>
      {children}
    </span>
  );
}
export function Intro({ school }: { school: School }) {
  const state = schoolState(school);
  return (
    <div className="ix-org">
      <strong>
        <SchoolIcon size={16} />
        {school.name}
      </strong>
      <Status warning={state !== "合作中"}>{state}</Status>
    </div>
  );
}
export function Pair({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="z-kv">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}
export function Pager({
  page,
  totalPages,
  go,
  label = "分页",
  showSingle = false,
}: {
  page: number;
  totalPages: number;
  go: (page: number) => void;
  label?: string;
  showSingle?: boolean;
}) {
  return showSingle || totalPages > 1 ? (
    <nav className="z-pager" aria-label={label}>
      <button
        className="z-link"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
      >
        <ChevronLeft />
        上一页
      </button>
      <span aria-live="polite" aria-atomic="true">
        {page} / {totalPages}
      </span>
      <button
        className="z-link"
        disabled={page >= totalPages}
        onClick={() => go(page + 1)}
      >
        下一页
        <ChevronRight />
      </button>
    </nav>
  ) : null;
}
export function PasswordControls({
  admin: a,
  display = "full",
}: {
  admin: Admin;
  display?: "full" | "status" | "reset";
}) {
  const { lookup, open, busy, secret } = useDirectory();
  const school = lookup.get(a.schoolId ?? "");
  if (!school || school.pausedAt || !isEnabled(a)) return null;
  const reveal = a.mustChangePassword && a.hasCredential;
  const label = firstLogin(a) ? "初始密码" : "临时密码";
  const state = a.mustChangePassword
    ? reveal
      ? firstLogin(a)
        ? "待首次改密"
        : "待修改临时密码"
      : label + "未留存"
    : "本人已改密";
  const badge = (
    <span className={a.mustChangePassword ? "pw-state pending" : "pw-state"}>
      {a.mustChangePassword ? <KeyRound /> : <ShieldCheck />}
      {state}
    </span>
  );
  const viewButton = reveal && (
    <button
      type="button"
      className="z-link"
      aria-label={
        display === "status" ? "查看" + a.displayName + "的" + label : undefined
      }
      disabled={busy}
      onClick={() => void secret(a)}
    >
      <Eye />
      查看{label}
    </button>
  );
  const resetButton = (
    <button
      type="button"
      className="z-link"
      aria-label={
        display === "reset" ? "重置" + a.displayName + "的密码" : undefined
      }
      disabled={busy}
      onClick={() => open({ kind: "reset", admin: a })}
    >
      {display === "full" && <RotateCcw />}
      重置密码
    </button>
  );
  if (display === "status") return viewButton || badge;
  if (display === "reset") return resetButton;
  return (
    <div className="pw-strip">
      {badge}
      <div className="pw-tools">
        {viewButton}
        {resetButton}
      </div>
    </div>
  );
}
export function EmptyAccounts({ school }: { school: School }) {
  const { open } = useDirectory();
  return (
    <section className="ix-empty ix-onboard">
      <span className="ix-emblem">
        <UserRoundPlus />
      </span>
      <h3>尚未添加管理员</h3>
      <p>为{school.name}添加首位管理员，开通校内账号管理权限。</p>
      <button
        className="z-primary"
        onClick={() => open({ kind: "create", schoolId: school.id })}
      >
        <UserRoundPlus />
        添加首位管理员
      </button>
    </section>
  );
}
export function Records({
  school,
  kind,
  inline = false,
}: {
  school?: School;
  kind: RecordKind;
  inline?: boolean;
}) {
  const { data, open } = useDirectory();
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    items?: WorkbenchPage;
    error?: string;
  }>();
  const params = new URLSearchParams({ kind, page: String(page) });
  if (school) params.set("schoolId", school.id);
  const url = workbenchPath + "?" + params;
  const key = url + "-" + retry + "-" + data.updatedAt;
  useEffect(() => {
    const controller = new AbortController();
    void requestAdminApi<WorkbenchPage>(url, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      cache: "no-store",
    }).then((res) => {
      if (!controller.signal.aborted)
        setResult(
          res.success ? { key, items: res.data } : { key, error: res.error },
        );
    });
    return () => controller.abort();
  }, [key, url]);
  if (result?.key !== key)
    return (
      <p className="sd-loading" role="status">
        正在加载…
      </p>
    );
  const rows = result.items;
  if (!rows)
    return (
      <div role="alert" className="sd-failure">
        {result.error}
        <button className="z-link" onClick={() => setRetry((n) => n + 1)}>
          重试
        </button>
      </div>
    );
  if (!rows.total)
    return (
      <div className="z-empty">
        暂无
        {kind === "history"
          ? "操作记录"
          : kind === "teachers"
            ? "教师账号"
            : "学生账号"}
      </div>
    );
  return (
    <div className="sd-history">
      {rows.items.map((row) => (
        <div className="z-event" key={row.id}>
          <div>
            <strong>{row.title}</strong>
            <div className="z-faint">{row.subtitle}</div>
          </div>
          {row.at && <time dateTime={row.at}>{dateTime(row.at)}</time>}
        </div>
      ))}
      {inline ? (
        <button
          className="z-link"
          onClick={() => open({ kind: "members", list: kind, school })}
        >
          查看全部 {rows.total} 条记录
        </button>
      ) : (
        <Pager {...rows} go={setPage} />
      )}
    </div>
  );
}
