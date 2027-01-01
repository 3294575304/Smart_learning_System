import assert from "node:assert/strict";
import test from "node:test";
import {
  NAVIGATION,
  getDashboardPageTitle,
  isNavigationItemActive,
} from "@/components/dashboard/navigation";
import { buildBreadcrumbs } from "@/components/dashboard/breadcrumbs";
import {
  directoryHref,
  schoolAdminDirectorySchema,
} from "@/services/super-admin/directory-schemas";

import {
  type Admin,
  adminState,
  canRemove,
  dateTime,
  deriveSchools,
  matchesSchool,
  schoolState,
  slicePage,
} from "@/components/super-admin/directory-model";

test("学校与管理员入口仅属于超级管理员，子页面不会同时高亮工作台", () => {
  const items = NAVIGATION.SUPER_ADMIN.flatMap((group) => group.items);
  const active = items.filter((item) =>
    isNavigationItemActive("/super-admin/schools", item),
  );
  assert.deepEqual(
    active.map((item) => item.label),
    ["合作学校和管理员"],
  );
  for (const role of ["ADMIN", "TEACHER", "STUDENT"] as const) {
    assert.ok(
      NAVIGATION[role].every((group) =>
        group.items.every((item) => !item.href.startsWith("/super-admin")),
      ),
    );
  }
  assert.equal(
    getDashboardPageTitle("/super-admin/schools", NAVIGATION.SUPER_ADMIN),
    "合作学校和管理员",
  );
  assert.deepEqual(
    buildBreadcrumbs("/super-admin/schools").map((item) => item.label),
    ["超级管理员工作台", "合作学校和管理员"],
  );
});

test("目录参数有安全默认值，并拒绝非法视图、分页与未知字段", () => {
  assert.deepEqual(schoolAdminDirectorySchema.parse({}), {
    view: "SCHOOLS",
    keyword: "",
    page: 1,
  });
  for (const input of [
    { view: "SUPER_ADMIN" },
    { page: 0 },
    { page: "1.5" },
    { page: 10001 },
    { keyword: "a".repeat(101) },
    { role: "SUPER_ADMIN" },
  ]) {
    assert.equal(schoolAdminDirectorySchema.safeParse(input).success, false);
  }
});

test("分页保留视图和搜索词，搜索字符不会覆盖路由参数", () => {
  const query = schoolAdminDirectorySchema.parse({
    view: "ADMINS",
    keyword: " 南京&view=SCHOOLS ",
    page: "2",
  });
  const url = new URL(directoryHref(query, 3), "https://example.test");
  assert.equal(url.pathname, "/super-admin/schools");
  assert.equal(url.searchParams.get("view"), "ADMINS");
  assert.equal(url.searchParams.get("page"), "3");
  assert.equal(url.searchParams.get("keyword"), "南京&view=SCHOOLS");
});

const now = "2026-12-31T16:01:00.000Z";
const current: Admin = {
  id: "current",
  schoolId: "school",
  displayName: "林远",
  email: "Lin@example.invalid",
  status: "ACTIVE",
  mustChangePassword: false,
  hasCredential: true,
  passwordChangedAt: now,
  lastLoginAt: now,
  createdAt: now,
  updatedAt: now,
  handoverFromId: null,
};
const invited: Admin = {
  ...current,
  id: "invited",
  displayName: "陈明",
  email: null,
  mustChangePassword: true,
  passwordChangedAt: null,
  lastLoginAt: null,
};
const disabled: Admin = { ...current, id: "disabled", status: "INACTIVE" };
const reset = { ...current, mustChangePassword: true };

function school(admins: Admin[], pausedAt: string | null = null) {
  const count = admins.filter((a) => a.schoolId === "school").length;
  return deriveSchools({
    admins,
    updatedAt: now,
    schools: [
      {
        id: "school",
        name: "江北科技学院",
        provinceCode: "320000",
        createdAt: now,
        pausedAt,
        teacherCount: 0,
        studentCount: 0,
        adminCount: count,
        boundUsers: count,
        courseCount: 0,
        classroomCount: 0,
        collegeCount: 0,
        majorCount: 0,
      },
    ],
  })[0];
}

test("学校仅统计本校管理员，全部停用时仍需配备管理员", () => {
  const s = school([
    disabled,
    { ...current, schoolId: "other" },
    { ...invited, schoolId: null },
  ]);
  assert.deepEqual(s.members, [disabled]);
  assert.equal(adminState(disabled, s), "已停用");
  assert.equal(schoolState(s), "待配管理员");
  assert.equal(s.pending, true);
  assert.equal(schoolState(school([])), "待配管理员");
});

test("首登激活与重置后改密分别列入待办，改密后恢复合作中", () => {
  for (const [admin, label] of [
    [invited, "待激活"],
    [reset, "待改密"],
    [current, "已启用"],
  ] as const) {
    const s = school([admin]);
    assert.equal(adminState(admin, s), label);
    assert.equal(schoolState(s), admin === current ? "合作中" : label);
    assert.equal(s.reason, schoolState(s));
    assert.equal(s.pending, admin !== current);
  }
});

test("交接期间维持合作，接任人激活后待确认，暂停合作时隐藏待办", () => {
  const successor = { ...invited, handoverFromId: current.id };
  const waiting = school([current, successor]);
  assert.equal(schoolState(waiting), "合作中");
  assert.equal(waiting.reason, "待激活");
  const members = [
    current,
    { ...successor, mustChangePassword: false, passwordChangedAt: now },
  ];
  const active = school(members);
  assert.equal(active.reason, "待确认交接");
  assert.equal(active.pending, true);
  const paused = school(members, now);
  assert.equal(schoolState(paused), "已暂停");
  assert.equal(adminState(current, paused), "学校已暂停");
  assert.equal(paused.pending, false);
  assert.equal(paused.reason, "已暂停合作");
});

test("删除保护要求另有可用管理员，未激活与停用账号均不能接替", () => {
  for (const admin of [current, reset]) {
    const s = school([admin, invited, disabled]);
    assert.equal(canRemove(admin, s), false);
    assert.equal(canRemove(invited, s), true);
    assert.equal(canRemove(disabled, s), true);
    assert.equal(
      canRemove(admin, school([admin, { ...current, id: "backup" }])),
      true,
    );
  }
});

test("搜索匹配校名、地区、姓名和邮箱，忽略首尾空格和大小写", () => {
  const s = school([
    invited,
    current,
    { ...disabled, schoolId: "other", displayName: "张三" },
  ]);
  for (const keyword of [" ", "科技", "江苏省", "陈明", " LIN@EXAMPLE "]) {
    assert.equal(matchesSchool(s, keyword), true, keyword);
  }
  assert.equal(matchesSchool(s, "张三"), false);
});

test("筛选后越界页码回落到有效页，空列表保留第一页", () => {
  const list = [1, 2, 3, 4, 5];
  assert.deepEqual(slicePage(list, 0, 2), {
    items: [1, 2],
    page: 1,
    totalPages: 3,
  });
  assert.deepEqual(slicePage(list, 2, 2), {
    items: [3, 4],
    page: 2,
    totalPages: 3,
  });
  assert.deepEqual(slicePage(list, 8, 2), {
    items: [5],
    page: 3,
    totalPages: 3,
  });
  assert.deepEqual(slicePage([], 3, 2), { items: [], page: 1, totalPages: 1 });
});

test("登录时间按北京时间跨年，未登录时显示提示", () => {
  assert.equal(dateTime(now), "2027-01-01 00:01");
  assert.equal(dateTime(null), "尚未登录");
});
