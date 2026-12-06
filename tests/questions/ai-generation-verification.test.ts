import assert from "node:assert/strict";
import test from "node:test";

import { verifyProgrammingCandidate } from "@/services/ai-question-generation/verify-programming";
import type { ProgrammingConfigRevisionInput } from "@/services/programming-questions/schemas";
import type { SandboxExecutor } from "@/services/sandbox-executor/executor";
import type { SandboxExecutionResult } from "@/services/sandbox-executor/schemas";

const config: ProgrammingConfigRevisionInput = {
  standardCode: "print(input())",
  starterCode: "",
  totalPoints: 2,
  limits: {
    cpuTimeMs: 1000,
    wallTimeMs: 2000,
    memoryBytes: 67_108_864,
    outputBytes: 65_536,
    processCount: 1,
  },
  testCases: [
    {
      name: "公开",
      visibility: "PUBLIC",
      stdin: "a\n",
      expectedOutput: "a\n",
      points: 1,
      sortOrder: 1,
    },
    {
      name: "隐藏",
      visibility: "HIDDEN",
      stdin: "b\n",
      expectedOutput: "b\n",
      points: 1,
      sortOrder: 2,
    },
  ],
};

function executor(
  resultFor: (stdin: string) => Partial<SandboxExecutionResult>,
) {
  let lastInput = "";
  const remote: SandboxExecutor = {
    transport: "REMOTE",
    async submitExecution(request) {
      lastInput = request.stdin;
      return { executionId: "test-execution", executorVersion: "test" };
    },
    async getExecution() {
      return {
        executionId: "test-execution",
        executorVersion: "test",
        status: "SUCCEEDED",
        errorType: "NONE",
        exitCode: 0,
        stdout: lastInput,
        stderr: "",
        resourceUsage: null,
        tests: [],
        ...resultFor(lastInput),
      };
    },
    async cancelExecution() {},
    async health() {
      return {
        status: "ok",
        executorVersion: "test",
        active: 0,
        queued: 0,
        maxConcurrency: 1,
        maxQueueDepth: 1,
      };
    },
  };
  return remote;
}

test("reference code must pass every generated case before review", async () => {
  await verifyProgrammingCandidate(
    config,
    executor(() => ({})),
  );
  await assert.rejects(
    verifyProgrammingCandidate(
      config,
      executor((stdin) => (stdin === "b\n" ? { stdout: "wrong\n" } : {})),
    ),
    /隐藏.*实际输出与预期输出不一致/,
  );
});

test("missing Python dependency is reported as a candidate defect", async () => {
  await assert.rejects(
    verifyProgrammingCandidate(
      config,
      executor(() => ({
        status: "FAILED",
        errorType: "RUNTIME_ERROR",
        stderr: "ModuleNotFoundError: No module named 'jieba'",
      })),
    ),
    /运行环境缺少代码依赖/,
  );
});
