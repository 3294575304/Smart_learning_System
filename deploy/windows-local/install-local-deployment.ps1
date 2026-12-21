param(
  [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path,
  [string]$SandboxHost = "8.133.167.139",
  [string]$SshKeyPath = "",
  [string]$KnownHostsPath = (Join-Path $HOME ".ssh\codex_sandbox_known_hosts_20260808"),
  [switch]$SkipBuild,
  [switch]$SkipSandbox,
  [switch]$EnableSandbox,
  [switch]$Dev
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

if ($SkipSandbox -and $EnableSandbox) {
  throw "Specify either -SkipSandbox or -EnableSandbox, not both."
}
$SkipSandbox = $SkipSandbox -or -not $EnableSandbox

if ([string]::IsNullOrWhiteSpace($SshKeyPath)) {
  $SshKeyPath = Join-Path $RepoRoot "codex.pem"
}

function New-RandomSecret {
  $bytes = [byte[]]::new(48)
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $generator.GetBytes($bytes)
  } finally {
    $generator.Dispose()
  }
  return ([BitConverter]::ToString($bytes) -replace "-", "").ToLowerInvariant()
}

function Wait-LocalPort {
  param(
    [Parameter(Mandatory = $true)][int]$Port,
    [Parameter(Mandatory = $true)][int]$TimeoutSeconds
  )
  $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
  while ([DateTime]::UtcNow -lt $deadline) {
    if ([System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object { $_.Port -eq $Port }) {
      return
    }
    Start-Sleep -Milliseconds 500
  }
  throw "Port $Port did not become ready within $TimeoutSeconds seconds. Check service logs in .data/local-deployment/logs and retry install-local-deployment.ps1."
}

function Test-LocalAppPort {
  param([Parameter(Mandatory = $true)][int]$Port)
  $listener = [System.Net.Sockets.TcpListener]::new(
    [System.Net.IPAddress]::Parse("127.0.0.1"), $Port
  )
  try {
    $listener.Start()
    return $true
  } catch [System.Net.Sockets.SocketException] {
    return $false
  } finally {
    $listener.Stop()
  }
}

if (-not (Test-Path -LiteralPath $RepoRoot -PathType Container)) {
  throw "Repository path does not exist: $RepoRoot"
}

$nodeExecutable = (Get-Command node.exe -ErrorAction Stop).Source
$npmExecutable = (Get-Command npm.cmd -ErrorAction Stop).Source
$machineName = [System.Environment]::MachineName
$sshExecutable = ""
if (-not $SkipSandbox) {
  foreach ($path in @($SshKeyPath, $KnownHostsPath)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
      throw "Required SSH file does not exist: $path"
    }
  }
  $sshExecutable = (Get-Command ssh.exe -ErrorAction Stop).Source
}
$powershellExecutable = (Get-Command powershell.exe -ErrorAction Stop).Source
$runtimeRoot = Join-Path $RepoRoot ".data/local-deployment"
$logRoot = Join-Path $runtimeRoot "logs"
$configPath = Join-Path $runtimeRoot "service-config.json"
$workerBuildRoot = Join-Path $RepoRoot ".data/programming-judge-worker-build"
$backgroundWorkerBuildRoot = Join-Path $RepoRoot ".data/background-worker-build"
$nextBuildDirectory = ".data/next-production"
$nextRuntimeDirectory = if ($Dev) { ".data/next-development" } else { $nextBuildDirectory }
$nextEnvironment = if ($Dev) { "development" } else { "production" }
$nextBuildRoot = Join-Path $RepoRoot $nextBuildDirectory
New-Item -ItemType Directory -Force -Path $runtimeRoot, $logRoot | Out-Null
if (-not $SkipBuild) {
  Push-Location $RepoRoot
  $previousDistDir = $env:NEXT_DIST_DIR
  $generatedTypeFiles = @(
    (Join-Path $RepoRoot "next-env.d.ts"),
    (Join-Path $RepoRoot "tsconfig.json")
  )
  $originalTypeFiles = @{}
  foreach ($generatedTypeFile in $generatedTypeFiles) {
    $originalTypeFiles[$generatedTypeFile] = [System.IO.File]::ReadAllBytes($generatedTypeFile)
  }
  try {
    $env:NEXT_DIST_DIR = $nextBuildDirectory
    # Same hazard as in start-all.ps1: under ErrorActionPreference=Stop,
    # PowerShell 5 turns a build tool's stderr output into a terminating
    # NativeCommandError. Relax the preference and check $LASTEXITCODE.
    $ErrorActionPreference = "Continue"
    if (-not $Dev) {
      # Next's webpack child process inherits NODE_OPTIONS from npm.
      $previousNodeOptions = $env:NODE_OPTIONS
      try {
        if ($previousNodeOptions -notmatch '--max[-_]old[-_]space[-_]size(?:[-_]percentage)?(?:=|\s)') {
          $env:NODE_OPTIONS = "$previousNodeOptions --max-old-space-size=8192".Trim()
          Write-Output "Next.js build heap limit: 8192 MiB"
        }
        & $npmExecutable run build 2>&1 | ForEach-Object { Write-Output ([string]$_) }
        $nextBuildExitCode = $LASTEXITCODE
      } finally {
        $env:NODE_OPTIONS = $previousNodeOptions
      }
      if ($nextBuildExitCode -ne 0) {
        throw "Next.js production build failed (exit code $nextBuildExitCode)"
      }
    }
    $judgeWorkerBuildExitCode = 0
    if (-not $SkipSandbox) {
      & $npmExecutable run build:programming-judge-worker 2>&1 | ForEach-Object { Write-Output ([string]$_) }
      $judgeWorkerBuildExitCode = $LASTEXITCODE
    }
    & $npmExecutable run build:background-worker 2>&1 | ForEach-Object { Write-Output ([string]$_) }
    $backgroundWorkerBuildExitCode = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    if ($judgeWorkerBuildExitCode -ne 0) {
      throw "Programming judge worker build failed"
    }
    if ($backgroundWorkerBuildExitCode -ne 0) {
      throw "Persistent background worker build failed"
    }
  } finally {
    $ErrorActionPreference = "Stop"
    foreach ($generatedTypeFile in $generatedTypeFiles) {
      [System.IO.File]::WriteAllBytes(
        $generatedTypeFile,
        [byte[]]$originalTypeFiles[$generatedTypeFile]
      )
    }
    $env:NEXT_DIST_DIR = $previousDistDir
    Pop-Location
  }
}
if (-not $Dev) {
  $routesManifestPath = Join-Path $nextBuildRoot "routes-manifest.json"
  if (-not (Test-Path -LiteralPath $routesManifestPath)) {
    throw "Next.js production routes manifest is missing"
  }
  $routesManifest = Get-Content -LiteralPath $routesManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($null -eq $routesManifest.dataRoutes -or
      $null -eq $routesManifest.dynamicRoutes -or
      $null -eq $routesManifest.staticRoutes) {
    throw "Next.js production routes manifest is invalid"
  }
}
if (-not $SkipSandbox -and -not (Test-Path -LiteralPath (Join-Path $workerBuildRoot "main.js"))) {
  throw "Programming judge worker build is missing"
}
if (-not (Test-Path -LiteralPath (Join-Path $backgroundWorkerBuildRoot "main.js"))) {
  throw "Persistent background worker build is missing"
}
if (-not $SkipSandbox) {
  [System.IO.File]::WriteAllText(
    (Join-Path $workerBuildRoot "package.json"),
    '{"type":"module"}',
    [System.Text.UTF8Encoding]::new($false)
  )
}

$existingSecret = ""
if (Test-Path -LiteralPath $configPath) {
  try {
    $existing = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $existingSecret = [string]$existing.environment.BACKGROUND_JOB_WORKER_SECRET
  } catch {
    $existingSecret = ""
  }
}
$workerSecret = if ($existingSecret.Length -ge 32) { $existingSecret } else { New-RandomSecret }

$executorApiKey = ""
if (-not $SkipSandbox) {
  $ErrorActionPreference = "Continue"
  $executorApiKeyOutput = @(& $sshExecutable `
    -i $SshKeyPath `
    -o IdentitiesOnly=yes `
    -o BatchMode=yes `
    -o StrictHostKeyChecking=yes `
    -o "UserKnownHostsFile=$KnownHostsPath" `
    "root@$SandboxHost" `
    "sed -n 's/^SANDBOX_EXECUTOR_API_KEY=//p' /etc/zhixue-sandbox-executor.env")
  $sshExitCode = $LASTEXITCODE
  $ErrorActionPreference = "Stop"
  if ($sshExitCode -ne 0) {
    throw "SSH authentication or remote credential retrieval failed for root@$SandboxHost. Verify that the selected private key is authorized on the remote host."
  }
  $executorApiKey = ($executorApiKeyOutput -join "`n").Trim()
  if ($executorApiKey.Length -lt 32) {
    throw "Unable to retrieve the remote executor credential"
  }
}

$allTaskDefinitions = @(
  @{ Name = "Zhixue-SSH-Tunnel"; Script = "run-tunnel.ps1" },
  @{ Name = "Zhixue-Next"; Script = "run-next.ps1" },
  @{ Name = "Zhixue-Judge-Worker"; Script = "run-worker.ps1" },
  @{ Name = "Zhixue-Background-Worker"; Script = "run-background-worker.ps1" }
)
$taskDefinitions = if ($SkipSandbox) {
  @($allTaskDefinitions | Where-Object { $_.Name -notin @("Zhixue-SSH-Tunnel", "Zhixue-Judge-Worker") })
} else {
  $allTaskDefinitions
}
foreach ($definition in $allTaskDefinitions) {
  Stop-ScheduledTask -TaskName $definition.Name -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 1
$deploymentProcesses = Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -eq "node.exe" -and (
    $_.CommandLine -like "*$RepoRoot\node_modules\next\dist\bin\next start -H 127.0.0.1 -p *" -or
    $_.CommandLine -like "*$RepoRoot\node_modules\next\dist\bin\next start -H ::1 -p 3000*" -or
    $_.CommandLine -like "*$RepoRoot\.data\programming-judge-worker-build\main.js*" -or
    $_.CommandLine -like "*$RepoRoot\.data\background-worker-build\main.js*"
  )) -or
  ($_.Name -eq "ssh.exe" -and
    $_.CommandLine -like "*-L 18788:127.0.0.1:8788*" -and
    $_.CommandLine -like "*root@$SandboxHost*")
}
foreach ($process in $deploymentProcesses) {
  Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop
}

$preferredAppPort = 3000
if (Test-Path -LiteralPath $configPath) {
  try {
    $previousConfig = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([int]$previousConfig.appPort -ge 1 -and [int]$previousConfig.appPort -le 65535) {
      $preferredAppPort = [int]$previousConfig.appPort
    }
  } catch {
    $preferredAppPort = 3000
  }
}
$appPort = @($preferredAppPort, 3000) + @(3100..3199) |
  Select-Object -Unique |
  Where-Object { Test-LocalAppPort -Port $_ } |
  Select-Object -First 1
if ($null -eq $appPort) {
  throw "No available local application port (3000 or 3100-3199)."
}

$config = [ordered]@{
  repoRoot = $RepoRoot
  logRoot = $logRoot
  appPort = $appPort
  nodeExecutable = $nodeExecutable
  sshExecutable = $sshExecutable
  sshKeyPath = $SshKeyPath
  knownHostsPath = $KnownHostsPath
  sandboxHost = $SandboxHost
  environment = [ordered]@{
    NODE_ENV = $nextEnvironment
    NEXT_DIST_DIR = $nextRuntimeDirectory
    BACKGROUND_JOB_WORKER_SECRET = $workerSecret
    APPLICATION_INTERNAL_URL = "http://127.0.0.1:$appPort"
    PROGRAMMING_JUDGE_WORKER_ID = "windows-local-$($machineName.ToLowerInvariant())"
    PROGRAMMING_JUDGE_POLL_INTERVAL_MS = "1000"
    PROGRAMMING_JUDGE_LEASE_DURATION_MS = "30000"
    PROGRAMMING_JUDGE_RECOVERY_INTERVAL_MS = "30000"
    BACKGROUND_LONG_TASK_WORKER_ID = "windows-local-long-task-$($machineName.ToLowerInvariant())"
    BACKGROUND_LONG_TASK_WORKER_POLL_INTERVAL_MS = "2000"
    BACKGROUND_LONG_TASK_WORKER_LEASE_DURATION_MS = "120000"
    BACKGROUND_LONG_TASK_WORKER_RECOVERY_INTERVAL_MS = "30000"
    BACKGROUND_LONG_TASK_WORKER_WAKE_PORT = "18789"
    BACKGROUND_LONG_TASK_WORKER_WAKE_URL = "http://127.0.0.1:18789/wake"
  }
}
if (-not $SkipSandbox) {
  $config.environment.SANDBOX_EXECUTOR_URL = "http://127.0.0.1:18788"
  $config.environment.SANDBOX_EXECUTOR_API_KEY = $executorApiKey
}
[System.IO.File]::WriteAllText(
  $configPath,
  ($config | ConvertTo-Json -Depth 5),
  [System.Text.UTF8Encoding]::new($false)
)

$currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls.exe $runtimeRoot /inheritance:r /grant:r "${currentUser}:(OI)(CI)(F)" "*S-1-5-18:(OI)(CI)(F)" | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Unable to restrict the local deployment directory ACL"
}
$workspaceToolUser = "$machineName\codexsandboxoffline"
if (Get-LocalUser -Name "codexsandboxoffline" -ErrorAction SilentlyContinue) {
  & icacls.exe $runtimeRoot /grant:r "${workspaceToolUser}:(OI)(CI)(RX)" | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw "Unable to grant workspace traversal permission"
  }
}
& icacls.exe $configPath /inheritance:r /grant:r "${currentUser}:(F)" "*S-1-5-18:(F)" | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Unable to restrict the runtime configuration ACL"
}
foreach ($logName in @(
  "next.stdout.log",
  "next.stderr.log",
  "worker.stdout.log",
  "worker.stderr.log",
  "background-worker.stdout.log",
  "background-worker.stderr.log",
  "tunnel.stdout.log",
  "tunnel.stderr.log"
)) {
  [System.IO.File]::WriteAllText(
    (Join-Path $logRoot $logName),
    "",
    [System.Text.UTF8Encoding]::new($false)
  )
}

$principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -DontStopOnIdleEnd `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew

foreach ($definition in $taskDefinitions) {
  $scriptPath = Join-Path $PSScriptRoot $definition.Script
  $arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$scriptPath`" -ConfigPath `"$configPath`""
  $action = New-ScheduledTaskAction -Execute $powershellExecutable -Argument $arguments -WorkingDirectory $RepoRoot
  # No trigger is registered: these tasks only run when start-all.ps1 (or the
  # operator) starts them explicitly, and they stay stopped after stop-all.ps1.
  $task = New-ScheduledTask -Action $action -Principal $principal -Settings $settings
  Register-ScheduledTask -TaskName $definition.Name -InputObject $task -Force | Out-Null
}

if (-not $SkipSandbox) {
  Start-ScheduledTask -TaskName "Zhixue-SSH-Tunnel"
  Wait-LocalPort -Port 18788 -TimeoutSeconds 60
}
Start-ScheduledTask -TaskName "Zhixue-Next"
Wait-LocalPort -Port $appPort -TimeoutSeconds 60
if (-not $SkipSandbox) {
  Start-ScheduledTask -TaskName "Zhixue-Judge-Worker"
}
Start-ScheduledTask -TaskName "Zhixue-Background-Worker"
Wait-LocalPort -Port 18789 -TimeoutSeconds 45
Start-Sleep -Seconds 2

if (-not $SkipSandbox) {
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:18788/health" -Headers @{
    Authorization = "Bearer $executorApiKey"
  } -TimeoutSec 10
  if ($health.status -ne "ok") {
    throw "Remote executor health check failed"
  }
}

$appTimeoutSeconds = if ($Dev) { 120 } else { 15 }
$appResponse = Invoke-WebRequest -Uri "http://127.0.0.1:$appPort/login" -UseBasicParsing -TimeoutSec $appTimeoutSeconds
if ($appResponse.StatusCode -ne 200) {
  throw "Next.js health check failed"
}

Get-ScheduledTask -TaskName ($taskDefinitions.Name) |
  Select-Object TaskName, State
Write-Output "LOCAL_DEPLOYMENT_READY=1"
Write-Output "APPLICATION_URL=http://127.0.0.1:$appPort"
