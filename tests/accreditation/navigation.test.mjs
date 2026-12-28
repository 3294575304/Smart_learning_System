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
      "/admin/accreditation/instances",
    ),
  ));
test("导航过滤不修改共享导航", () => {
  const before = JSON.stringify(NAVIGATION);
  visible(NAVIGATION.TEACHER, false);
  assert.equal(JSON.stringify(NAVIGATION), before);
});

test("专业管理账号无教学课程时只显示专业评价，不要求建课", () => {
  const result = paths(visible(NAVIGATION.TEACHER, true, true));
  assert.equal(result.length, 7);
  assert.ok(result.every((p) => p.startsWith("/teacher/accreditation/")));
});

test("管理端按基础管理、专业评价和评价管理分组，导航无课程教学", () => {
  for (const groups of [
    visible(NAVIGATION.TEACHER, true, true),
    visible(NAVIGATION.ADMIN, false),
  ]) {
    assert.deepEqual(
      groups.slice(-3).map((g) => g.label),
      ["基础管理", "专业评价", "评价管理"],
    );
    const entries = paths(groups);
    assert.ok(!entries.includes("/teacher/courses"));
    assert.ok(entries.some((p) => p.endsWith("/points")));
    assert.ok(entries.some((p) => p.endsWith("/courses")));
    assert.ok(entries.some((p) => p.endsWith("/audit")));
  }
});

test("学校管理员保留原有教学治理与运维入口", () => {
  const links = paths(visible(NAVIGATION.ADMIN, false));
  for (const path of paths(NAVIGATION.ADMIN).filter(
    (path) => path !== "/admin/accreditation",
  ))
    assert.ok(links.includes(path));
});
