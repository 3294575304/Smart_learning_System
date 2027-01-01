import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("Windows deployment documents machine-local start and stop scripts", async () => {
  const deploymentGuide = await readFile(
    new URL("../../deploy/windows-local/README.md", import.meta.url),
    "utf8",
  );
  const rootReadme = await readFile(
    new URL("../../README.md", import.meta.url),
    "utf8",
  );

  assert.match(deploymentGuide, /install-local-deployment\.ps1/u);
  assert.match(
    deploymentGuide,
    /start-all\.ps1.*stop-all\.ps1.*已从 Git 跟踪中移除/u,
  );
  assert.match(deploymentGuide, /Windows 任务计划程序中手动停止/u);
  assert.match(rootReadme, /本机启停脚本属于机器相关配置，不随仓库分发/u);
});

test(
  "Windows stops relative Next.js and worker entries only with this repository's Prisma engine",
  { skip: process.platform !== "win32" },
  () => {
    const command = String.raw`
      $ErrorActionPreference = 'Stop'
      $root = (Get-Location).Path
      $engine = Join-Path $root 'node_modules\.prisma\client\query_engine-windows.dll.node'
      $time = Get-Date
      $stopped = [Collections.Generic.List[int]]::new()
      $waited = [Collections.Generic.List[int]]::new()
      $relative = '"C:\Program Files\nodejs\node.exe" node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000'
      $commands = @(
        $relative,
        $relative,
        $relative,
        'node ".\node_modules\next\dist\bin\next" dev',
        'node --conditions=react-server .data/background-worker-build/main.js',
        'node node_modules/prisma/build/index.js studio',
        'node scripts/report.js node_modules/next/dist/bin/next start',
        'node node_modules/next/dist/bin/next build',
        $relative,
        ('node "' + $root + '\node_modules\next\dist\bin\next" start -H 127.0.0.1 -p 3000'),
        ('node scripts/report.js "' + $root + '\node_modules\next\dist\bin\next" start')
      )

      function Get-CimInstance {
        for ($i = 0; $i -lt $commands.Count; $i++) {
          [pscustomobject]@{
            Name = 'node.exe'; ProcessId = $i; CreationDate = $time; CommandLine = $commands[$i]
          }
        }
      }
      function Get-Process {
        param($Id)
        $modules = @([pscustomobject]@{ FileName = $engine })
        if ($Id -eq 1) { $modules = @([pscustomobject]@{ FileName = 'D:\other\node_modules\.prisma\client\query_engine-windows.dll.node' }) }
        if ($Id -in 2,9) { $modules = @() }
        $handle = [pscustomobject]@{
          Id = $Id; Modules = $modules; HasExited = $false; StartTime = $time
        }
        if ($Id -eq 8) { $handle.StartTime = $time.AddSeconds(10) }
        $handle | Add-Member ScriptMethod WaitForExit { $waited.Add($this.Id); return $true }
        $handle | Add-Member ScriptMethod Dispose {}
        return $handle
      }
      function Stop-Process {
        param($InputObject, [switch]$Force)
        $stopped.Add($InputObject.Id)
      }
      foreach ($dev in @($false, $true)) {
        $stopped.Clear()
        $waited.Clear()
        & .\deploy\windows-local\stop-repository-processes.ps1 -RepoRoot $root -SandboxHost 'test.invalid' -IncludeDevelopment:$dev
        $expected = if ($dev) { '0,3,4,9' } else { '0,4,9' }
        if (($stopped -join ',') -ne $expected -or ($waited -join ',') -ne $expected) {
          throw "Expected $expected, stopped $stopped, waited for $waited"
        }
      }
      $stopped.Clear()
      $waited.Clear()
      & .\deploy\windows-local\stop-repository-processes.ps1 -RepoRoot $root -SandboxHost 'test.invalid' -IncludeDevelopment -IncludePrismaStudio
      if (($stopped -join ',') -ne '0,3,4,5,9' -or ($waited -join ',') -ne '0,3,4,5,9') {
        throw "Unexpected Prisma preparation stops: $stopped"
      }
    `;
    const result = spawnSync(
      "powershell.exe",
      // 仅在此测试子进程中允许运行本地脚本，不改动用户或系统策略。
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "RemoteSigned",
        "-Command",
        command,
      ],
      {
        cwd: fileURLToPath(new URL("../../", import.meta.url)),
        encoding: "utf8",
        timeout: 15000,
      },
    );
    assert.equal(result.status, 0, result.stderr);
  },
);
