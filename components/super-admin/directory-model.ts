import { provinceName } from "@/services/schools/provinces";
import type {
  WorkbenchAdmin,
  WorkbenchData,
  WorkbenchSchool,
} from "@/services/super-admin/workbench-types";

export type Admin = WorkbenchAdmin;
export type School = WorkbenchSchool & {
  members: Admin[];
  enabled: Admin[];
  ready: Admin[];
  pending: boolean;
  reason: string;
};
export type Section = "accounts" | "teaching" | "history";
export type Scope = "all" | "pending" | "paused";
export type RecordKind = "teachers" | "students" | "history";
export type Dialog =
  | { kind: "school"; school?: School }
  | { kind: "created"; schoolId: string; name: string }
  | {
      kind: "more" | "details" | "pause" | "resume" | "terminate";
      school: School;
    }
  | { kind: "members"; list: RecordKind; school?: School; from?: Admin }
  | { kind: "create"; schoolId?: string; from?: Admin }
  | {
      kind:
        | "profile"
        | "account"
        | "enable"
        | "disable"
        | "delete"
        | "handover"
        | "reset";
      admin: Admin;
    }
  | {
      kind: "secret";
      password: string;
      retained: boolean;
      adminId: string;
      email: string;
      name: string;
      schoolName: string;
      title: string;
      temporary: boolean;
    }
  | { kind: "completed"; schoolId: string; from: string; to: string };

export const isEnabled = (admin: Admin) => admin.status === "ACTIVE";
export const isReady = (admin: Admin) =>
  isEnabled(admin) && !admin.mustChangePassword;
export const firstLogin = (admin: Admin) =>
  admin.mustChangePassword && !admin.passwordChangedAt;
export function adminState(a: Admin, s?: School) {
  return s?.pausedAt
    ? "学校已暂停"
    : !isEnabled(a)
      ? "已停用"
      : firstLogin(a)
        ? "待激活"
        : a.mustChangePassword
          ? "待改密"
          : "已启用";
}
export function schoolState(s: School) {
  return s.pausedAt
    ? "已暂停"
    : s.ready.length
      ? "合作中"
      : s.enabled.length
        ? firstLogin(s.enabled[0])
          ? "待激活"
          : "待改密"
        : "待配管理员";
}
export function deriveSchools(data: WorkbenchData): School[] {
  const groups = new Map<string, Admin[]>();
  for (const a of data.admins) {
    if (!a.schoolId) continue;
    const users = groups.get(a.schoolId) ?? [];
    users.push(a);
    groups.set(a.schoolId, users);
  }
  return data.schools.map((s) => {
    const members = groups.get(s.id) ?? [];
    const enabled = members.filter(isEnabled);
    const ready = enabled.filter(isReady);
    const reason = s.pausedAt
      ? "已暂停合作"
      : ready.some((a) => a.handoverFromId)
        ? "待确认交接"
        : enabled.some(firstLogin)
          ? "待激活"
          : enabled.some((a) => a.mustChangePassword)
            ? "待改密"
            : !ready.length
              ? "待配管理员"
              : "合作中";
    return {
      ...s,
      members,
      enabled,
      ready,
      reason,
      pending: !s.pausedAt && reason !== "合作中",
    };
  });
}
export function canRemove(a: Admin, s?: School) {
  if (!s || !isEnabled(a) || firstLogin(a)) return true;
  return s.ready.some((m) => m.id !== a.id);
}
export function matchesSchool(s: School, keyword: string) {
  const text = keyword.trim().toLowerCase();
  return (
    !text ||
    [
      s.name,
      provinceName(s.provinceCode),
      ...s.members.flatMap((a) => [a.displayName, a.email ?? ""]),
    ].some((v) => v.toLowerCase().includes(text))
  );
}
export function slicePage<T>(list: T[], page: number, size: number) {
  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(Math.max(1, page), totalPages);
  return {
    items: list.slice((current - 1) * size, current * size),
    totalPages,
    page: current,
  };
}
export function chinaDate(iso: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
    new Date(iso),
  );
}
export function chinaTime(iso: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}
export const dateTime = (iso: string | null) =>
  iso ? chinaDate(iso) + " " + chinaTime(iso).slice(0, 5) : "尚未登录";
export const schoolPath = (school: School) =>
  "/api/super-admin/schools/" + encodeURIComponent(school.id);
export const adminPath = (admin: Admin) =>
  "/api/super-admin/admins/" + encodeURIComponent(admin.id);
export const workbenchPath = "/api/super-admin/workbench";
