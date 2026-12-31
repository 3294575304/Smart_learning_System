import assert from "node:assert/strict";
import test from "node:test";
import {
  matchCourseName,
  matchImportedCourseName,
} from "@/services/accreditation/helpers";

test("导入时可双向识别省略的罗马数字序号", () => {
  for (const [short, full] of [
    ["面向对象程序设计", "面向对象程序设计Ⅱ"],
    ["数据结构", "数据结构（Ⅰ）"],
    ["软件工程", "软件工程 III"],
    ["数字图像处理实践", "数字图像处理Ⅰ实践"],
    ["大学物理（2）", "大学物理Ⅱ（2）"],
    ["Java程序设计", "Java 程序设计Ⅱ"],
  ]) {
    assert.equal(matchImportedCourseName(short, [full]).matched, full);
    assert.equal(matchImportedCourseName(full, [short]).matched, short);
    assert.equal(matchCourseName(short, [full]).matched, null);
  }
});

test("优先保留原名和明确序号，分册歧义不能靠报告文件名消除", () => {
  const courses = ["数据结构Ⅰ", "数据结构Ⅱ"];
  assert.equal(
    matchImportedCourseName("数据结构", courses, "数据结构Ⅱ.pdf").matched,
    null,
  );
  assert.equal(
    matchImportedCourseName("数据结构Ⅱ", ["数据结构Ⅰ"]).matched,
    null,
  );
  assert.equal(
    matchImportedCourseName("数据结构(II)", courses).matched,
    "数据结构Ⅱ",
  );
  assert.equal(
    matchImportedCourseName("数据结构", [...courses, "数据结构"]).matched,
    "数据结构",
  );
  assert.equal(
    matchImportedCourseName("数据结构Ⅲ", ["数据结构", "数据结构Ⅰ"]).matched,
    null,
  );
});

test("导入不混淆实践课、不同学期或英文缩写", () => {
  for (const [raw, other] of [
    ["数据结构", "数据结构课程设计"],
    ["面向对象程序设计", "面向对象程序设计实践"],
    ["体育（1）", "体育（2）"],
    ["高等数学Ⅰ（1）", "高等数学Ⅰ（2）"],
    ["生成式AI", "生成式A"],
    ["计算机组成原理", "计算机组成与体系结构"],
  ]) {
    assert.equal(matchImportedCourseName(raw, [other]).matched, null);
  }
  assert.equal(
    matchImportedCourseName("", ["数据结构Ⅰ"], "《数据结构》.pdf").matched,
    "数据结构Ⅰ",
  );
});
