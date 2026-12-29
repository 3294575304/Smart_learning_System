import test from "node:test";
import assert from "node:assert/strict";
import {
  NAVIGATION,
  filterAccreditationNavigation as visible,
} from "../../components/dashboard/navigation.ts";
const paths = (groups) => groups.flatMap((g) => g.items.map((i) => i.href));
test("普通教师隐藏认证管理，保留课程班级作业入口", () => {
  const result = paths(visible(NAVIGATION.TEACHER, false));
  assert.ok(!result.includes("/teacher/accreditation"));
  for (const p of [
    "/teacher/courses",
    "/teacher/classrooms",
    "/teacher/assignments",
  ])
    assert.ok(result.includes(p));
});
test("授权管理员显示认证入口", () =>
  assert.ok(
    paths(visible(NAVIGATION.TEACHER, true)).includes("/teacher/accreditation"),
  ));
test("学校管理员入口不受教师导航过滤影响", () =>
  assert.ok(
    paths(visible(NAVIGATION.ADMIN, false)).includes(
      "/admin/accreditation/home",
    ),
  ));
test("导航过滤不修改共享导航", () => {
  const before = JSON.stringify(NAVIGATION);
  visible(NAVIGATION.TEACHER, false);
  assert.equal(JSON.stringify(NAVIGATION), before);
});

test("专业管理账号无教学课程时只显示专业评价，不要求建课", () => {
  const result = paths(visible(NAVIGATION.TEACHER, true, true));
  assert.equal(result.length, 9);
  assert.ok(result.every((p) => p.startsWith("/teacher/accreditation/")));
});

test("专业与学院按职责分组，院级审核不包含专业录入入口", () => {
  const major = visible(NAVIGATION.TEACHER, true, true, false, "major");
  const college = visible(NAVIGATION.TEACHER, true, true, false, "college");
  assert.deepEqual(
    major.map((g) => g.label),
    ["工作台", "方案与指标", "评价与计算", "追溯与改进"],
  );
  assert.deepEqual(
    college.map((g) => g.label),
    ["本院总览", "组织与审核", "督办与追溯"],
  );
  for (const key of ["points", "courses", "wizard"]) {
    assert.ok(paths(major).includes("/teacher/accreditation/" + key));
    assert.ok(!paths(college).includes("/teacher/accreditation/" + key));
  }
  for (const key of ["plan", "overview", "audit"])
    assert.ok(paths(college).includes("/teacher/accreditation/" + key));
});

test("学校管理员保留原有教学治理与运维入口", () => {
  const links = paths(visible(NAVIGATION.ADMIN, false));
  for (const path of paths(NAVIGATION.ADMIN).filter(
    (path) => path !== "/admin/accreditation",
  ))
    assert.ok(links.includes(path));
});
