import "dotenv/config";

import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import {
  dropIsolatedSchema,
  isolatedDatabaseUrl,
  validateTestDatabaseUrl,
} from "../database";

function run(command: string, args: string[], env: NodeJS.ProcessEnv): void {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${command} exited with status ${result.status ?? "unknown"}`,
    );
  }
}

async function main(): Promise<void> {
  const baseUrl = validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  const schema = `http_it_${Date.now()}_${randomBytes(4).toString("hex")}`;
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: isolatedDatabaseUrl(baseUrl, schema),
    HTTP_INTEGRATION_SCHEMA: schema,
    AI_PROVIDER: "mock",
    // The seed requires an explicit credential; it exists only in this test schema.
    SEED_SUPER_ADMIN_PASSWORD:
      process.env.SEED_SUPER_ADMIN_PASSWORD ??
      `Test-${randomBytes(24).toString("base64url")}-Aa1!`,
  };
  const prismaCli = resolve("node_modules/prisma/build/index.js");
  const testFiles = [
    "tests/auth/http-integration.ts",
    "tests/admin/http-integration.ts",
    "tests/classrooms/http-integration.ts",
    "tests/courses/http-integration.ts",
    "tests/knowledge-graph/publishing.integration.ts",
    "tests/questions/http-integration.ts",
    "tests/questions/ai-generation.integration.ts",
    "tests/assignments/http-integration.ts",
    "tests/background-jobs/http-integration.ts",
    "tests/programming-attempts/http-integration.ts",
    "tests/concept-mastery/http-integration.ts",
    "tests/ai-analysis/http-integration.ts",
    "tests/recommendations/http-integration.ts",
    "tests/notifications/http-integration.ts",
    "tests/wrong-questions/http-integration.ts",
    "tests/accreditation/http-integration.ts",
    "tests/super-admin/http-integration.ts",
  ];
  const requestedSuites = process.env.HTTP_INTEGRATION_SUITES?.split(",")
    .map((suite) => suite.trim())
    .filter(Boolean);
  const selectedFiles = requestedSuites?.length
    ? testFiles.filter((file) =>
        requestedSuites.some((suite) => file.startsWith(`tests/${suite}/`)),
      )
    : testFiles;
  if (selectedFiles.length === 0)
    throw new Error("HTTP_INTEGRATION_SUITES 未匹配任何测试目录");

  try {
    run(process.execPath, [prismaCli, "migrate", "deploy"], environment);
    run(process.execPath, [prismaCli, "db", "seed"], environment);
    for (const testFile of selectedFiles) {
      run(
        process.execPath,
        ["--conditions=react-server", "--import", "tsx", resolve(testFile)],
        environment,
      );
    }
  } finally {
    await dropIsolatedSchema(baseUrl, schema);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown error";
  console.error(`HTTP integration test runner failed: ${message}`);
  process.exitCode = 1;
});
