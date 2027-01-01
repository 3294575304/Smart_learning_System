import assert from "node:assert/strict";
import test from "node:test";
import {
  listSuffix,
  complianceHref,
  governanceBack,
} from "@/components/admin/list-navigation";
import {
  accreditationBack,
  rememberSection,
  schoolAuditHref,
  schoolInspectionTabs,
} from "@/services/accreditation/navigation";

const tabs = [
  ["home", "专业总览"],
  ["instances", "历届评价档案"],
  ["improvement", "历届对比与持续改进"],
  ["wizard", "毕业要求达成度评价"],
  ["courses", "课程目标达成数据"],
  ["points", "指标点管理"],
] as const;

test("从档案打开其他届次，切换届次和刷新后仍返回来源专业与原届次", () => {
  const query = new URLSearchParams("workspaceId=major1&cycleId=2024");
  rememberSection(query, "instances", "improvement");
  query.set("from", "instances");
  query.set("cycleId", "2025");
  const back = accreditationBack(
    "major",
    "improvement",
    tabs,
    new URLSearchParams(query.toString()),
  );
  assert.deepEqual(back, {
    href: "/teacher/accreditation/instances?workspaceId=major1&cycleId=2024",
    label: "返回历届评价档案",
  });
});

test("专业管理员从档案继续评价再跳到指标点时逐级返回，往返不重复堆积路径", () => {
  const query = new URLSearchParams("workspaceId=m");
  rememberSection(query, "instances", "wizard");
  query.set("cycleId", "2025");
  rememberSection(query, "wizard", "points", "4");
  const wizard = accreditationBack("major", "points", tabs, query);
  assert.equal(wizard?.label, "返回评价第 4 步");
  assert.ok(wizard);
  const params = new URL(wizard.href, "https://example.org").searchParams;
  assert.equal(params.get("step"), "4");
  assert.equal(params.get("cycleId"), "2025");
  assert.equal(
    accreditationBack("major", "wizard", tabs, params)?.label,
    "返回历届评价档案",
  );
  rememberSection(query, "points", "wizard");
  assert.deepEqual(query.getAll("via"), params.getAll("via"));
});

test("直接打开或从侧栏进入管理页面时，专业、届次和筛选条件不触发返回按钮", () => {
  const direct = new URLSearchParams(
    "workspaceId=m&cycleId=2025&compareTo=2024",
  );
  for (const [section] of tabs) {
    assert.equal(accreditationBack("major", section, tabs, direct), null);
  }
  for (const section of ["home", "audit", "approval"]) {
    assert.equal(
      accreditationBack(
        "school",
        section,
        schoolInspectionTabs,
        direct,
        "2025级",
      ),
      null,
    );
  }
  const college = [
    ["home", "院级评价驾驶舱"],
    ["approval", "毕业要求达成度审核"],
  ] as const;
  assert.equal(accreditationBack("college", "approval", college, direct), null);
  direct.append("via", "section=wizard");
  direct.append("via", "section=//example.org");
  direct.set("from", "invalid");
  assert.equal(accreditationBack("college", "approval", college, direct), null);
  assert.equal(
    accreditationBack("school", "home", schoolInspectionTabs, direct),
    null,
  );
});

test("通过档案、评价步骤或校级驾驶舱的入口进入才显示对应返回按钮", () => {
  const query = new URLSearchParams(
    "workspaceId=m&cycleId=2025&from=instances",
  );
  assert.equal(
    accreditationBack("major", "improvement", tabs, query)?.label,
    "返回历届评价档案",
  );
  query.set("from", "wizard");
  query.set("step", "3");
  assert.equal(
    accreditationBack("major", "courses", tabs, query)?.label,
    "返回评价第 3 步",
  );
  query.set("from", "cockpit");
  query.set("scopeCollege", "c");
  assert.equal(
    accreditationBack("school", "approval", schoolInspectionTabs, query)?.href,
    "/admin?collegeId=c",
  );
});

test("校级穿透核查沿用审计筛选或合规检查范围，不使用外部返回地址", () => {
  const audit = new URLSearchParams({
    from: "audit",
    auditFilters: "collegeId=a&evalPage=2&next=//example.org",
  });
  assert.equal(
    accreditationBack("school", "approval", [], audit)?.href,
    "/admin/audit-logs?collegeId=a&evalPage=2",
  );
  const compliance = new URLSearchParams({
    from: "compliance",
    scopeBatch: "2025级",
    scopeCollege: "school1",
  });
  assert.equal(
    accreditationBack("school", "home", [], compliance)?.href,
    complianceHref({ cycleName: "2025级", collegeId: "school1" }),
  );
});

test("核查返回保留校级预警类别、筛选词与原批次，不携带其他专业的定位目标", () => {
  const query = new URLSearchParams({
    from: "cockpit", scopeTab: "alerts", scopeFilter: "材料阻断", scopeBatch: "2026级",
    scopeCollege: "software", workspaceId: "m", cycleId: "2026", pointId: "2-3",
    course: "数据结构", step: "4",
  });
  rememberSection(query, "approval", "overview");
  const via = accreditationBack("school", "overview", schoolInspectionTabs, query);
  const restored = new URL(via!.href, "http://localhost").searchParams;
  assert.equal(restored.get("pointId"), "2-3");
  assert.equal(restored.get("course"), "数据结构");
  const back = accreditationBack("school", "approval", schoolInspectionTabs, restored);
  const scope = new URL(back!.href, "http://localhost").searchParams;
  assert.equal(scope.get("scopeTab"), "alerts");
  assert.equal(scope.get("scopeFilter"), "材料阻断");
  assert.equal(scope.get("cycleName"), "2026级");
  assert.equal(scope.get("collegeId"), "software");
  assert.ok(!scope.has("pointId") && !scope.has("course"));
  restored.set("from", "compliance");
  restored.set("scopeQuery", "权重");
  const report = accreditationBack("school", "approval", schoolInspectionTabs, restored);
  assert.equal(new URL(report!.href, "http://localhost").searchParams.get("scopeQuery"), "权重");
});

test("从校级单专业查看审计记录不限制届次，返回时还原原专业、批次和上级来源", () => {
  const source = new URLSearchParams(
    "workspaceId=m&cycleId=2024&from=compliance&scopeCollege=c",
  );
  const url = new URL(
    schoolAuditHref("courses", source),
    "https://example.org",
  );
  assert.equal(url.pathname, "/admin/audit-logs");
  assert.equal(url.searchParams.get("workspaceId"), "m");
  assert.equal(url.searchParams.has("cycleId"), false);
  const back = accreditationBack(
    "school",
    "audit",
    schoolInspectionTabs,
    url.searchParams,
  );
  assert.deepEqual(back, {
    label: "返回课程目标达成数据",
    href: "/admin/accreditation/courses?workspaceId=m&cycleId=2024&from=compliance&scopeCollege=c",
  });
});

test("校级菜单不推断来源，驾驶舱和业务入口保留对应的返回路径", () => {
  const scope = { cycleName: "2025级", collegeId: "c" };
  for (const page of ["organization", "grants", "compliance"] as const) {
    assert.equal(governanceBack(page, scope), undefined);
    assert.equal(
      governanceBack(page, { ...scope, from: "cockpit" })?.href,
      "/admin?" + new URLSearchParams(scope),
    );
  }
  assert.equal(
    governanceBack("organization", { from: "grants" })?.href,
    "/admin/governance/grants",
  );
  assert.equal(
    governanceBack("grants", { ...scope, from: "compliance" })?.href,
    complianceHref(scope),
  );
  assert.equal(
    governanceBack("organization", { from: "//example.org" }),
    undefined,
  );
});

test("管理列表进入编辑页只携带筛选和分页，保留关键字中的特殊字符", () => {
  const suffix = listSuffix({
    page: "2",
    keyword: "张 & 李",
    role: "TEACHER",
    returnUrl: "//example.org",
    status: ["a", "b"],
  });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(suffix)), {
    page: "2",
    keyword: "张 & 李",
    role: "TEACHER",
  });
});
