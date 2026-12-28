import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AiJobProgress, aiJobTickDelay } from "@/components/ui/ai-job-progress";
import { AiTaskProgressCard } from "@/components/ui/ai-task-progress-card";
import { examGenerationProgress } from "@/components/exams/exam-generation-progress";

Object.assign(globalThis, { React });

test("新任务从 1% 显示，进度条有名称，已完成时保留 100% 且停止流光", () => {
  for (const title of ["AI 解析教学大纲", "AI 生成候选题"]) {
    const start = renderToStaticMarkup(
      React.createElement(AiJobProgress, {
        title,
        phase: "submitting",
        runningLabel: "执行中",
        successLabel: "已完成",
        subtitle: "进度自动更新",
      }),
    );
    assert.ok(start.includes(`role="progressbar" aria-label="${title}"`));
    assert.match(start, /aria-valuenow="1"/);
    assert.match(start, /width:1%/);
    assert.match(start, /预估进度/);
    assert.doesNotMatch(start, /生成报告/);
    const end = renderToStaticMarkup(
      React.createElement(AiTaskProgressCard, {
        title,
        progress: 100,
        statusLabel: "已完成",
      }),
    );
    assert.match(end, /aria-valuenow="100"/);
    assert.match(end, /width:100%/);
    assert.doesNotMatch(end, /aiShimmer|animate-ping/);
  }
});

test("排队和解析逐步推进，后台进度跳跃时加速，只有成功才跑完每个百分比", () => {
  assert.equal(aiJobTickDelay(1, "succeeded"), 350);
  assert.equal(aiJobTickDelay(15, "queued"), null);
  assert.ok(Number(aiJobTickDelay(15, "running")) > 0);
  assert.equal(aiJobTickDelay(96, "running"), null);
  assert.equal(aiJobTickDelay(15, "running", 82), 45);
  assert.equal(aiJobTickDelay(80, "running", 12), null);
  assert.equal(aiJobTickDelay(99, "running", 100), null);
  for (let value = 1; value < 100; value++) {
    assert.ok(Number(aiJobTickDelay(value, "succeeded")) > 0);
  }
  assert.equal(aiJobTickDelay(100, "succeeded"), null);
});

const run = { key: "run", ids: ["a", "b"], planned: 2, requested: 20 };
const a = {
  status: "READY",
  requestedCount: 15,
  generatedCount: 15,
  job: null,
};
const b = {
  status: "RUNNING",
  requestedCount: 5,
  generatedCount: 1,
  job: { status: "RUNNING", progress: 40, errorCode: null },
};

test("只按本轮各批题量汇总进度，缺失批次、提前回报 100% 不会触发完成", () => {
  assert.equal(examGenerationProgress(run, {}, true)?.phase, "submitting");
  assert.equal(examGenerationProgress(run, {}, false)?.phase, "queued");
  assert.equal(examGenerationProgress(run, { a }, false)?.reported, 75);
  assert.deepEqual(
    examGenerationProgress(run, { a, b, historical: a }, false),
    {
      phase: "running",
      generated: 16,
      reported: 85,
    },
  );
  const full = { ...b, generatedCount: 5, job: { ...b.job, progress: 100 } };
  assert.equal(
    examGenerationProgress(run, { a, b: full }, false)?.phase,
    "running",
  );
  assert.equal(
    examGenerationProgress(run, { a, b: { ...full, status: "READY" } }, false)
      ?.phase,
    "succeeded",
  );
});

test("部分生成、取消、失败或提交中断不显示满格，重试可单独跟踪", () => {
  for (const status of ["PARTIAL", "CANCELLED", "FAILED"]) {
    assert.equal(
      examGenerationProgress(run, { a, b: { ...b, status } }, false),
      null,
    );
  }
  assert.equal(
    examGenerationProgress({ ...run, ids: ["a"] }, { a }, false),
    null,
  );
  assert.deepEqual(
    examGenerationProgress(
      { key: "retry", ids: ["b"], planned: 1, requested: 5 },
      { a, b },
      false,
    ),
    {
      phase: "running",
      generated: 1,
      reported: 40,
    },
  );
});
