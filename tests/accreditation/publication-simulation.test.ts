import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  hasSimulation,
  parseSimulation,
  simulationPath,
} from "@/services/accreditation/publication-simulation";

const sample = {
  kind: "publication-simulation-v1",
  workspaceId: "major",
  cycleId: "2025",
  name: "2025级",
  generatedAt: "2026-01-01T00:00:00.000Z",
  plan: {
    name: "软件工程",
    version: "样例",
    source: "模拟",
    threshold: 0.68,
    confirmed: true,
    requirements: ["工程知识"],
    courses: ["数学", "程序设计"].map((name) => ({
      name,
      goals: [{ id: "OBJ-1", name: "应用" }],
    })),
    points: [
      {
        id: "1-1",
        description: "应用",
        supports: ["数学", "程序设计"].map((course, i) => ({
          course,
          weight: i === 0 ? 0.75 : 0.25,
          goals: [{ id: "OBJ-1", weight: 1 }],
        })),
      },
    ],
  },
  scores: { 数学: { "OBJ-1": 0.8 }, 程序设计: { "OBJ-1": 0.6 } },
};
test("同一份模拟快照在开发环境可见，在正式环境不可见", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "accreditation-simulation-"));
  const env = process.env;
  t.after(async () => {
    process.env = env;
    await rm(root, { recursive: true, force: true });
  });
  t.mock.method(process, "cwd", () => root);
  const path = simulationPath(sample.workspaceId, sample.cycleId);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(sample));

  process.env = { ...env, NODE_ENV: "development" };
  assert.equal(await hasSimulation(sample.workspaceId, sample.cycleId), true);
  assert.equal(await hasSimulation(sample.workspaceId, "other"), false);
  process.env = { ...env, NODE_ENV: "production" };
  assert.equal(await hasSimulation(sample.workspaceId, sample.cycleId), false);
});
test("模拟发布按原支撑权重计算，课程状态同步通过，原输入保持不变", () => {
  const before = structuredClone(sample);
  const { cycle, report, statuses } = parseSimulation(sample, "major", "2025");
  assert.equal(cycle.phase, "已发布");
  assert.notEqual(cycle.id, sample.cycleId);
  assert.equal(cycle.planApproval, undefined);
  assert.equal(cycle.reviews, undefined);
  assert.equal(report.ready, true);
  assert.ok(Math.abs(report.minimum! - 0.75) < 1e-10);
  assert.deepEqual(statuses, { 数学: "通过", 程序设计: "通过" });
  assert.deepEqual(sample, before);
});
test("模拟结果限定专业与批次，缺失目标或混入实际课程绑定时拒绝展示", () => {
  assert.notEqual(simulationPath("a-b", "c"), simulationPath("a", "b-c"));
  assert.throws(() => parseSimulation(sample, "other", "2025"));
  assert.throws(() => parseSimulation(sample, "major", "2024"));
  assert.throws(() =>
    parseSimulation({ ...sample, scores: {} }, "major", "2025"),
  );
  const plan = {
    ...sample.plan,
    courses: sample.plan.courses.map((c) => ({
      ...c,
      sourceCourseId: "bound",
    })),
  };
  assert.throws(() => parseSimulation({ ...sample, plan }, "major", "2025"));
});
