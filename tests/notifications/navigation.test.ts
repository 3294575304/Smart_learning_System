import assert from "node:assert/strict";
import test from "node:test";

import { buildBreadcrumbs } from "@/components/dashboard/breadcrumbs";
import {
  filterAccreditationNavigation,
  NAVIGATION,
} from "@/components/dashboard/navigation";
import { notificationNavigation } from "@/components/notifications/navigation";

const teacher = { role: "TEACHER", accreditationManager: true } as const;
const manager = { ...teacher, accreditationManagementOnly: true };
const batch = "workspaceId=soft&cycleId=2026";
const original = new URLSearchParams(batch + "&step=4&view=detail&from=other");
const center = "/notifications";
const detail = "/notifications/abc";

test("院级与专业管理员打开铃铛、详情及面包屑时保留管理菜单和原批次", () => {
  for (const scope of ["major", "college"] as const) {
    const bell = notificationNavigation(
      manager,
      "/teacher/accreditation/home",
      original,
    );
    assert.equal(bell.notificationQuery, "?" + batch + "&from=accreditation");
    for (const pathname of [center, detail]) {
      const nav = notificationNavigation(
        manager,
        pathname,
        new URLSearchParams(bell.notificationQuery),
      );
      assert.deepEqual(nav, bell);
      const links = filterAccreditationNavigation(
        NAVIGATION.TEACHER,
        true,
        nav.management,
        false,
        scope,
      ).flatMap((group) => group.items.map((item) => item.href));
      assert.ok(!links.includes("/teacher/classrooms"));
      assert.ok(
        links.includes(
          "/teacher/accreditation/" +
            (scope === "major" ? "wizard" : "approval"),
        ),
      );
      const trail = buildBreadcrumbs(pathname, undefined, {
        accreditationScope: scope,
        ...nav,
      });
      assert.equal(
        trail[0].label,
        scope === "college" ? "院级评价管理" : "专业评价管理",
      );
      assert.equal(trail[0].href, "/teacher/accreditation/home?" + batch);
      assert.equal(trail[1].href, center + bell.notificationQuery);
      assert.equal(
        trail.at(-1)?.label,
        pathname === center ? "通知中心" : "通知中心详情",
      );
    }
    assert.ok(
      notificationNavigation(manager, center, new URLSearchParams()).management,
    );
  }
});

test("兼任管理员的两个工作台分别保留身份，不在普通教师页沿用评价参数", () => {
  const inTeacher = notificationNavigation(
    teacher,
    "/teacher/classrooms",
    original,
  );
  assert.equal(inTeacher.management, false);
  assert.equal(inTeacher.notificationQuery, "");
  const inManagement = notificationNavigation(
    teacher,
    "/teacher/accreditation/wizard",
    original,
  );
  assert.equal(inManagement.management, true);
  for (const route of [center, detail]) {
    assert.equal(
      notificationNavigation(
        teacher,
        route,
        new URLSearchParams(inTeacher.notificationQuery),
      ).management,
      false,
    );
    assert.equal(
      notificationNavigation(
        teacher,
        route,
        new URLSearchParams(inManagement.notificationQuery),
      ).management,
      true,
    );
  }
  assert.equal(
    notificationNavigation(
      teacher,
      "/teacher/classrooms",
      new URLSearchParams(inManagement.notificationQuery),
    ).management,
    false,
  );
});

test("来源参数不能赋予评价管理权限或改变校级、超级管理员与学生导航", () => {
  const forged = new URLSearchParams("from=accreditation&" + batch);
  for (const role of ["TEACHER", "ADMIN", "SUPER_ADMIN", "STUDENT"] as const) {
    assert.deepEqual(notificationNavigation({ role }, center, forged), {
      management: false,
      notificationQuery: "",
      batchQuery: "",
    });
  }
  assert.equal(
    notificationNavigation(
      { role: "ADMIN" },
      "/admin/accreditation/home",
      original,
    ).batchQuery,
    "?" + batch,
  );
});

test("不把半组批次标识或其他页面参数带入通知，特殊字符始终编码", () => {
  assert.equal(
    notificationNavigation(
      manager,
      center,
      new URLSearchParams("cycleId=2026&to=/teacher/classrooms"),
    ).notificationQuery,
    "?from=accreditation",
  );
  const q = notificationNavigation(
    manager,
    detail,
    new URLSearchParams({
      workspaceId: "a&b",
      cycleId: "2026级",
      view: "review",
    }),
  );
  assert.equal(
    new URLSearchParams(q.notificationQuery).get("workspaceId"),
    "a&b",
  );
  assert.equal(
    new URLSearchParams(q.notificationQuery).get("cycleId"),
    "2026级",
  );
  assert.ok(!q.notificationQuery.includes("view="));
});

test("专业与院级设置按授权保留当前管理端及批次，面包屑返回对应总览", () => {
  for (const scope of ["major", "college"] as const) {
    const root = "/teacher/accreditation/home";
    const label = scope === "major" ? "专业评价管理" : "院级评价管理";
    const nav = notificationNavigation(teacher, root, original);
    const query = new URLSearchParams(nav.notificationQuery);
    for (const [user, params] of [
      [teacher, query],
      [manager, new URLSearchParams()],
    ] as const) {
      const settings = notificationNavigation(
        user,
        "/teacher/settings",
        params,
      );
      assert.ok(settings.management);
      const crumbs = buildBreadcrumbs("/teacher/settings", undefined, {
        accreditationScope: scope,
        ...settings,
      });
      assert.deepEqual(
        crumbs.map((c) => c.label),
        [label, "账号设置"],
      );
      assert.equal(
        crumbs[0].href,
        root + (user === teacher ? "?" + batch : ""),
      );
    }
    assert.equal(
      buildBreadcrumbs("/teacher/accreditation/plan", undefined, {
        ...nav,
        accreditationScope: scope,
      })[0].href,
      root + "?" + batch,
    );
  }
});
test("兼任账号在教学端保留教师设置，无授权账号不能靠链接进入管理视角", () => {
  for (const [user, params] of [
    [teacher, new URLSearchParams()],
    [
      { ...teacher, accreditationManager: false },
      new URLSearchParams("from=accreditation"),
    ],
  ] as const) {
    const nav = notificationNavigation(user, "/teacher/settings", params);
    assert.equal(nav.management, false);
    assert.equal(
      buildBreadcrumbs("/teacher/settings", undefined, {
        ...nav,
        accreditationScope: "major",
      })[0].href,
      "/teacher",
    );
  }
});
