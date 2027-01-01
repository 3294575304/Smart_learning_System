"use client";

import { createContext, useContext, useRef, useState, useMemo } from "react";
import { requestAdminApi } from "@/components/admin/request-api";
import type { WorkbenchData } from "@/services/super-admin/workbench-types";
import type { SchoolAdminDirectoryQuery } from "@/services/super-admin/directory-schemas";
import {
  defaultAdminFilters,
  deriveSchools,
  workbenchPath,
  matchesSchool,
  slicePage,
  adminPath,
  firstLogin,
  type Scope,
  type Section,
  type Dialog,
  type Admin,
  type AccountPosition,
} from "./directory-model";

export interface Entry {
  create?: "school" | "admin";
  schoolId?: string;
}
export interface Issued {
  password: string;
  retained: boolean;
}
export const schoolPageSize = 5;
type Method = "POST" | "PATCH" | "DELETE";
export function useWorkbench(
  initial: WorkbenchData,
  query: SchoolAdminDirectoryQuery,
  entry: Entry,
) {
  const [data, setData] = useState(initial);
  const schools = useMemo(() => deriveSchools(data), [data]);
  const lookup = useMemo(
    () => new Map(schools.map((s) => [s.id, s])),
    [schools],
  );
  const [all, setAll] = useState(query.view === "ADMINS");
  const [adminFilters, setAdminFilters] = useState({
    ...defaultAdminFilters,
    keyword: all ? query.keyword : "",
    page: all ? query.page : 1,
  });
  const [target, setTarget] = useState(entry.schoolId ?? "");
  const [scope, setScope] = useState<Scope>("all");
  const [section, setSection] = useState<Section>("accounts");
  const [expanded, setExpanded] = useState(false);
  const [keyword, setKeyword] = useState(all ? "" : query.keyword);
  const [schoolPage, setSchoolPage] = useState(all ? 1 : query.page);
  const [accountPosition, setAccountPosition] = useState<AccountPosition>({
    page: 1,
  });
  const [dialog, setDialog] = useState<Dialog | null>(() =>
    entry.create === "school"
      ? { kind: "school" }
      : entry.create === "admin"
        ? { kind: "create", schoolId: entry.schoolId }
        : null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  const todo = schools.filter((s) => s.pending);
  const matches = schools.filter(
    (s) =>
      (scope === "all" || (scope === "paused" ? s.pausedAt : s.pending)) &&
      matchesSchool(s, keyword),
  );
  const directory = slicePage(matches, schoolPage, schoolPageSize);
  const selected =
    directory.items.find((s) => s.id === target) ?? directory.items[0];
  function select(id: string, reset = false, rows = schools) {
    if (id !== selected?.id || all) setAccountPosition({ page: 1 });
    setTarget(id);
    setExpanded(false);
    setSection("accounts");
    setAll(false);
    setMessage("");
    if (reset) {
      setScope("all");
      setKeyword("");
      setSchoolPage(
        Math.floor(
          Math.max(
            0,
            rows.findIndex((s) => s.id === id),
          ) / schoolPageSize,
        ) + 1,
      );
    }
  }
  function filter(next: Scope, text = keyword) {
    setAccountPosition({ page: 1 });
    setScope(next);
    setKeyword(text);
    setSchoolPage(1);
    setSection("accounts");
  }
  function open(next: Dialog | null) {
    setError("");
    setDialog(next);
  }
  function close() {
    if (!lock.current) open(null);
  }
  async function load() {
    const result = await requestAdminApi<WorkbenchData>(workbenchPath, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    setStale(!result.success);
    if (!result.success) {
      return null;
    }
    setData(result.data);
    return result.data;
  }
  async function refresh() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (await load()) setMessage("已刷新学校与管理员数据。");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  // A committed write and a subsequent failed read must never be reported as a failed write.
  async function mutate<T>(
    url: string,
    method: Method,
    body: unknown,
    onSuccess: (value: T, fresh: WorkbenchData | null) => void,
    reload = true,
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await requestAdminApi<T>(url, {
        method,
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!result.success) {
        setError(
          Object.values(result.fieldErrors ?? {}).flat()[0] || result.error,
        );
        return;
      }
      const updated = reload ? await load() : null;
      open(null);
      onSuccess(result.data, updated);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function focusSchool(
    id: string,
    updated: WorkbenchData | null,
    createdAdminId?: string,
  ) {
    select(id, true, updated ? deriveSchools(updated) : schools);
    if (createdAdminId) setAccountPosition({ adminId: createdAdminId });
  }
  function secret(a: Admin, reset = false) {
    const school = lookup.get(a.schoolId ?? "");
    return mutate<Issued>(
      adminPath(a),
      "PATCH",
      reset
        ? { action: "reset", updatedAt: a.updatedAt }
        : { action: "reveal" },
      (v) => {
        open({
          kind: "secret",
          ...v,
          adminId: a.id,
          name: a.displayName,
          email: a.email ?? "",
          schoolName: school?.name ?? "",
          title: reset
            ? "密码已重置"
            : firstLogin(a)
              ? "查看初始密码"
              : "查看临时密码",
          temporary: !firstLogin(a),
        });
      },
      reset,
    );
  }
  return {
    data,
    adminFilters,
    setAdminFilters,
    schools,
    lookup,
    all,
    setAll,
    selected,
    todo,
    scope,
    filter,
    section,
    setSection,
    expanded,
    setExpanded,
    keyword,
    directory,
    setSchoolPage(page: number) {
      setSchoolPage(page);
      setAccountPosition({ page: 1 });
    },
    accountPosition,
    setAccountPosition,
    select,
    dialog,
    open,
    close,
    busy,
    error,
    setError,
    stale,
    message,
    setMessage,
    refresh,
    mutate,
    focusSchool,
    secret,
  };
}
export const DirectoryContext = createContext<ReturnType<
  typeof useWorkbench
> | null>(null);
export function useDirectory() {
  const value = useContext(DirectoryContext);
  if (!value) throw new Error("缺少学校目录上下文");
  return value;
}
