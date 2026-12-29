param(
  [Parameter(Mandatory = $true)]
  [string]$ConfigPath
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$config = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($entry in $config.environment.PSObject.Properties) {
  [Environment]::SetEnvironmentVariable($entry.Name, [string]$entry.Value, "Process")
}

$stdoutPath = Join-Path $config.logRoot "background-worker.stdout.log"
$stderrPath = Join-Path $config.logRoot "background-worker.stderr.log"
$workerEntry = Join-Path $config.repoRoot ".data/background-worker-build/main.js"
$lifecycleLog = Join-Path $config.logRoot "background-worker.lifecycle.log"
Add-Content -LiteralPath $lifecycleLog -Value "$(Get-Date -Format o) starting wrapper=$PID"
Push-Location $config.repoRoot
try {
  $ErrorActionPreference = "Continue"
  $retrySeconds = 10
  while ($true) {
    $startedAt = Get-Date
    & $config.nodeExecutable --conditions=react-server $workerEntry 1>> $stdoutPath 2>> $stderrPath
    $processExitCode = $LASTEXITCODE
    if (((Get-Date) - $startedAt).TotalMinutes -ge 5) { $retrySeconds = 10 }
    Add-Content -LiteralPath $lifecycleLog -Value "$(Get-Date -Format o) worker exited code=$processExitCode wrapper=$PID retrySeconds=$retrySeconds"
    Start-Sleep -Seconds $retrySeconds
    $retrySeconds = [Math]::Min(60, $retrySeconds * 2)
  }
} finally {
  $ErrorActionPreference = "Stop"
  Pop-Location
}
