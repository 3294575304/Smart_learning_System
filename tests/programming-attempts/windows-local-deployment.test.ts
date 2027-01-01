import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Windows tasks require manual startup and only the background worker retries on failure", async () => {
  const installer = await readFile(
    new URL(
      "../../deploy/windows-local/install-local-deployment.ps1",
      import.meta.url,
    ),
    "utf8",
  );
  const deploymentGuide = await readFile(
    new URL("../../deploy/windows-local/README.md", import.meta.url),
    "utf8",
  );

  assert.match(installer, /-DontStopOnIdleEnd/u);
  assert.match(installer, /-DontStopIfGoingOnBatteries/u);
  assert.match(installer, /-MultipleInstances IgnoreNew/u);
  assert.doesNotMatch(
    installer,
    /New-ScheduledTaskTrigger|(?:^|\s)-Trigger\b/imu,
  );
  const retryBranch = installer.match(
    /if \(\$definition\.Name -eq "Zhixue-Background-Worker"\) \{([^{}]+)\} else \{([^{}]+)\}/u,
  );
  assert.ok(
    retryBranch,
    "only the background worker may use recovery settings",
  );
  const [branch, worker, otherTasks] = retryBranch;
  assert.match(
    worker,
    /-RestartCount 999 -RestartInterval \(New-TimeSpan -Minutes 1\)/u,
  );
  assert.match(worker, /New-ScheduledTask .*-Settings \$workerSettings\b/u);
  assert.match(otherTasks, /New-ScheduledTask .*-Settings \$settings\b/u);
  assert.doesNotMatch(
    installer.replace(branch, otherTasks),
    /-RestartCount|-RestartInterval/iu,
  );
  assert.match(deploymentGuide, /无开机、登录或定时触发器/u);
  assert.match(deploymentGuide, /stop-all\.ps1.*已从 Git 跟踪中移除/u);
  assert.match(deploymentGuide, /Windows 任务计划程序中手动停止/u);
});

test("Windows wrappers keep native stderr from terminating services", async () => {
  const wrappers = await Promise.all(
    ["run-next.ps1", "run-worker.ps1", "run-tunnel.ps1"].map((file) =>
      readFile(
        new URL(`../../deploy/windows-local/${file}`, import.meta.url),
        "utf8",
      ),
    ),
  );

  for (const wrapper of wrappers) {
    assert.match(wrapper, /\$ErrorActionPreference = "Continue"/u);
  }
  assert.match(wrappers[0], /"127\.0\.0\.1"/u);
  assert.match(wrappers[0], /\$config\.appPort/u);
  assert.doesNotMatch(wrappers[0], /while \(\$true\)/u);
  assert.match(wrappers[0], /\$processExitCode = \$LASTEXITCODE/u);
  assert.match(wrappers[1], /\$processExitCode = \$LASTEXITCODE/u);
});

test("Windows production build is isolated from the Next.js development output", async () => {
  const [installer, nextConfig] = await Promise.all([
    readFile(
      new URL(
        "../../deploy/windows-local/install-local-deployment.ps1",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(new URL("../../next.config.ts", import.meta.url), "utf8"),
  ]);

  assert.match(
    nextConfig,
    /distDir: process\.env\.NEXT_DIST_DIR\?\.trim\(\) \|\| "\.next"/u,
  );
  assert.match(installer, /nextBuildDirectory = "\.data\/next-production"/u);
  assert.match(installer, /routesManifest\.dataRoutes/u);
  assert.match(installer, /originalTypeFiles/u);
  assert.match(installer, /Test-LocalAppPort/u);
  assert.match(
    installer,
    /APPLICATION_INTERNAL_URL = "http:\/\/127\.0\.0\.1:\$appPort"/u,
  );
});

test("public-run polling shows a connection interruption instead of stale running text", async () => {
  const component = await readFile(
    new URL(
      "../../components/assignments/programming-question-input.tsx",
      import.meta.url,
    ),
    "utf8",
  );

  assert.match(component, /error\s*\?\s*"状态查询中断，请重试查询"/u);
});
