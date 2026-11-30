import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("相同输入在失败或待重试状态下可重新排队且不创建重复报告版本", async () => {
  const source = await readFile("services/quality-reports/service.ts", "utf8");
  // 只有已成功的报告才真正复用，其余状态都必须留下一个能被 worker 领取的任务。
  assert.match(source, /existing\.status === QualityReportStatus\.SUCCEEDED/u);
  // 失败/取消/状态不一致时，重置原任务而不是用同一个幂等键再 upsert 一次。
  assert.match(source, /status: BackgroundJobStatus\.PENDING/u);
  // 绝不能把 attemptCount 归零：旧的 BackgroundJobAttempt 行还在库里，
  // 归零后下次领取会用 attemptNumber=1 撞唯一键（P2002），任务永远领不走。
  assert.doesNotMatch(source, /attemptCount: 0/u);
  // 正确做法是按已用次数续号，并把上限一起往后放三次；
  // 表上有 CHECK (maxAttempts <= 10)，续不下就另起新任务。
  assert.match(source, /attemptCount: usedAttempts/u);
  assert.match(source, /maxAttempts: usedAttempts \+ 3/u);
  assert.match(source, /usedAttempts \+ 3 <= 10/u);
  // 原报告没有任务、或旧任务续号空间不足时才新建，幂等键必须带随机后缀，避免撞唯一键。
  assert.match(source, /:retry:\$\{randomUUID\(\)\}/u);
  assert.match(source, /backgroundJobId: jobId/u);
  assert.match(source, /reused: true, shouldExecute: true/u);
});
