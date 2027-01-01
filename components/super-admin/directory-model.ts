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
  | { kind: "journey"; school: School }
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

export const adminStates = [
  "全部",
  "已启用",
  "待激活",
  "待改密",
  "已停用",
  "学校已暂停",
] as const;
export const adminPageSizes = [6, 12, 24] as const;
export type AdminFilters = {
  keyword: string;
  schoolId: string;
  status: (typeof adminStates)[number];
  page: number;
  size: (typeof adminPageSizes)[number];
};
export const defaultAdminFilters: AdminFilters = {
  keyword: "",
  schoolId: "",
  status: "全部",
  page: 1,
  size: 12,
};

export function adminDirectoryPage(
  admins: Admin[],
  schools: ReadonlyMap<string, School>,
  filters: AdminFilters,
) {
  const { schoolId, status, size } = filters;
  const keyword = filters.keyword.trim().toLowerCase();
  const counts = new Map<AdminFilters["status"], number>();
  const matches: Admin[] = [];
  // 本校名册按创建时间正序。跨校目录反向遍历，让新账号优先显示，不改变交接顺序。
  for (let i = admins.length - 1; i >= 0; i--) {
    const admin = admins[i];
    if (schoolId && admin.schoolId !== schoolId) continue;
    const school = schools.get(admin.schoolId ?? "");
    if (
      keyword &&
      ![admin.displayName, admin.email, school?.name].some((v) =>
        v?.toLowerCase().includes(keyword),
      )
    )
      continue;
    const label = adminState(admin, school);
    counts.set("全部", (counts.get("全部") ?? 0) + 1);
    counts.set(label, (counts.get(label) ?? 0) + 1);
    if (status === "全部" || status === label) matches.push(admin);
  }
  const result = slicePage(matches, filters.page, size);
  const firstPage = Math.max(
    1,
    Math.min(result.page - 1, result.totalPages - 2),
  );
  return {
    ...result,
    total: matches.length,
    states: adminStates.map((name) => ({ name, count: counts.get(name) ?? 0 })),
    pages: Array.from(
      { length: Math.min(result.totalPages, 3) },
      (_, i) => firstPage + i,
    ),
  };
}

export function resizeAdminPage(
  page: number,
  oldSize: number,
  newSize: number,
) {
  return Math.floor(((page - 1) * oldSize) / newSize) + 1;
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
export type AccountPosition = { page: number } | { adminId: string };
export function schoolAccounts(members: Admin[], position: AccountPosition) {
  const size = 4;
  const target =
    "adminId" in position
      ? members.findIndex((a) => a.id === position.adminId)
      : -1;
  const requested =
    "page" in position ? position.page : Math.floor(target / size) + 1;
  const page = slicePage(members, requested, size);
  const start = (page.page - 1) * size;
  return {
    ...page,
    total: members.length,
    first: members.length ? start + 1 : 0,
    last: start + page.items.length,
    reveal: target >= 0 ? target - start : -1,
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
