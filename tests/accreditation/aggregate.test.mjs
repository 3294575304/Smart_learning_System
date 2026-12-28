import test from "node:test";
import assert from "node:assert/strict";
import { aggregatePublishedResults as aggregate } from "../../services/accreditation/aggregate.mjs";
const row = (value, ids) => ({
  attainmentIndex: value,
  participantCount: ids.length,
  studentIds: ids,
});
test("跨班按有效参评人数加权", () =>
  assert.deepEqual(aggregate([row(0.8, ["a"]), row(0.4, ["b", "c", "d"])]), {
    value: 0.5,
    participantCount: 4,
  }));
test("重复学生阻止汇总", () =>
  assert.throws(() => aggregate([row(0.8, ["a"]), row(0.4, ["a"])]), /重复/));
test("零达成度合法", () => assert.equal(aggregate([row(0, ["a"])]).value, 0));
test("无参评人数、空值和越界阻止汇总", () => {
  for (const r of [row(0.8, []), row(null, ["a"]), row(1.1, ["a"])])
    assert.throws(() => aggregate([r]));
});
test("人数不符阻止汇总", () =>
  assert.throws(
    () => aggregate([{ ...row(0.8, ["a"]), participantCount: 2 }]),
    /人数/,
  ));

test("空字符串和非数值结果不能转换为零分", () => {
  for (const raw of ["", " ", false, undefined, NaN])
    assert.throws(() => aggregate([row(raw, ["a"])]));
});
