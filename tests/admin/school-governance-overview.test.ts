import assert from "node:assert/strict";
import test from "node:test";
import { buildBreadcrumbs } from "@/components/dashboard/breadcrumbs";
import {
  ADMIN_FOOTER_NAVIGATION,
  filterAccreditationNavigation,
  NAVIGATION,
} from "@/components/dashboard/navigation";
import { createPlan } from "@/services/accreditation/calculation.mjs";
import computerSeed from "@/services/accreditation/computer.json";
import securitySeed from "@/services/accreditation/security.json";
import type { State } from "@/services/accreditation/schemas";
import {
  classifyGrantStatus,
  scanMajorComplianceAnomalies,
} from "@/services/accreditation/school-overview-types";

test("校级合规扫描器能自动捕获 2026 版培养方案权重异常与待核对标记而不篡改原数据", () => {
  const csPlan = createPlan(computerSeed) as unknown as State;
  const csAnomalies = scanMajorComplianceAnomalies({
    collegeId: "col-cs",
    collegeName: "计算机学院",
    workspaceId: "ws-cs",
    majorName: "计算机科学与技术",
    state: csPlan,
    cycleId: "2026",
    minimumAttainment: null,
  });

  // 2026 计科方案指标点 5-3 原始权重合计为 90%（0.9），应被识别为阻断级异常
  const weight53 = csAnomalies.find(
    (item) => item.kind === "WEIGHT_SUM_INVALID" && item.pointId === "5-3",
  );
  assert.ok(weight53, "应自动拦截计科 5-3 权重不满 100%");
  assert.equal(weight53.severity, "BLOCKING");

  // 2026 信息安全方案中带「待核对」标记的支撑关系应生成核对级预警
  const secPlan = createPlan(securitySeed) as unknown as State;
  const secAnomalies = scanMajorComplianceAnomalies({
    collegeId: "col-cs",
    collegeName: "计算机学院",
    workspaceId: "ws-sec",
    majorName: "信息安全",
    state: secPlan,
    cycleId: "2026",
    minimumAttainment: 0.55,
  });

  assert.ok(
    secAnomalies.some((item) => item.kind === "ATTAINMENT_BELOW_THRESHOLD"),
    "低于达标阈值应触发阻断预警",
  );
  assert.ok(
    secAnomalies.some((item) => item.kind === "LEVEL_CHECK_REQUIRED"),
    "附表支撑等级为待核对时应生成核对级预警",
  );
});

test("分级授权状态正确识别空缺、过期、14天内临期与长期有效", () => {
  const now = Date.parse("2026-12-29T00:00:00+08:00");
  assert.equal(classifyGrantStatus([], "", now).status, "VACANT");
  assert.equal(classifyGrantStatus(["u1"], "", now).status, "ACTIVE");
  assert.equal(classifyGrantStatus(["u1"], "2026-12-20", now).status, "EXPIRED");
  assert.equal(
    classifyGrantStatus(["u1"], "2027-01-05", now).status,
    "EXPIRING",
  );
  assert.equal(classifyGrantStatus(["u1"], "2027-08-31", now).status, "ACTIVE");
});

test("校级管理员侧栏包含四级治理完整分组、不重复注入专业端菜单且面包屑指向真实根页", () => {
  assert.deepEqual(
    NAVIGATION.ADMIN.map((g) => g.label),
    ["总览", "组织与四级授权", "专业评价监管", "教学资源治理"],
  );
  const filtered = filterAccreditationNavigation(NAVIGATION.ADMIN, true, false);
  assert.equal(filtered.length, 4, "校级端不应再追加专业端重复分组");
  assert.deepEqual(
    ADMIN_FOOTER_NAVIGATION[0]?.items.map((item) => item.label),
    ["系统公告", "系统配置"],
  );
  const crumbs = buildBreadcrumbs("/admin/governance/compliance");
  assert.deepEqual(
    crumbs.map((c) => [c.href, c.label, c.linkable]),
    [
      ["/admin", "校级驾驶舱", true],
      ["/admin/governance/compliance", "培养方案合规审查", false],
    ],
  );
  const adminAccCrumbs = buildBreadcrumbs("/admin/accreditation/overview");
  assert.deepEqual(
    adminAccCrumbs.map((c) => [c.href, c.label, c.linkable]),
    [
      ["/admin", "校级驾驶舱", true],
      ["/admin/accreditation/home", "单专业穿透核查", true],
      ["/admin/accreditation/overview", "毕业要求达成度", false],
    ],
  );
});

test("院级和专业管理员共用历届档案，专业端独立开展评价，面包屑无冗余重定向", () => {
  const collegeMenu = filterAccreditationNavigation(
    NAVIGATION.TEACHER,
    true,
    true,
    false,
    "college",
  );
  assert.deepEqual(
    collegeMenu.map((g) => g.label),
    ["本院总览", "组织与审核", "督办与追溯"],
  );
  const collegeHrefs = collegeMenu.flatMap((g) => g.items).map((i) => i.href);
  assert.equal(collegeHrefs.length, 8, "院级端包含审核和历届档案");
  const archiveHref = "/teacher/accreditation/instances";
  assert.deepEqual(
    collegeMenu.flatMap((g) => g.items).filter((i) => i.href === archiveHref).map((i) => i.label),
    ["历届评价档案"],
  );
  assert.ok(
    collegeHrefs.includes("/teacher/accreditation/approval"),
    "院级管理员应包含 4 步院级审批向导入口",
  );
  assert.ok(
    collegeHrefs.includes("/teacher/accreditation/permissions"),
    "院级管理员应保留本院专业与授权入口",
  );
  assert.equal(
    collegeHrefs.includes("/teacher/accreditation/wizard"),
    false,
    "院级管理员不显示专业端毕业要求达成度评价",
  );

  const majorMenu = filterAccreditationNavigation(
    NAVIGATION.TEACHER,
    true,
    true,
    false,
    "major",
  );
  assert.deepEqual(
    majorMenu.map((g) => g.label),
    ["工作台", "方案与指标", "评价与计算", "追溯与改进"],
  );
  const majorEntries = majorMenu.flatMap((g) => g.items);
  const majorHrefs = majorEntries.map((i) => i.href);
  assert.deepEqual(
    majorEntries.filter((i) => i.href === archiveHref).map((i) => i.label),
    ["历届评价档案"],
  );
  assert.deepEqual(
    majorEntries.filter((i) => i.href === "/teacher/accreditation/wizard").map((i) => i.label),
    ["毕业要求达成度评价"],
  );
  assert.equal(majorHrefs.length, 9, "专业端应为完整 4 组 9 项");
  assert.ok(
    majorHrefs.includes("/teacher/accreditation/wizard") &&
      majorHrefs.includes("/teacher/accreditation/improvement"),
    "专业端应包含毕业要求达成度评价与评价报告",
  );
  assert.equal(
    majorHrefs.includes("/teacher/accreditation/permissions"),
    false,
    "专业管理员不应看到无权限的本院专业与授权入口",
  );

  const teacherAccHome = buildBreadcrumbs("/teacher/accreditation/home");
  assert.deepEqual(
    teacherAccHome.map((c) => [c.href, c.label, c.linkable]),
    [["/teacher/accreditation/home", "专业评价管理", false]],
  );
});
