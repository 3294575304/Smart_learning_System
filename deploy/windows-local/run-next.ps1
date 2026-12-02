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

$stdoutPath = Join-Path $config.logRoot "next.stdout.log"
$stderrPath = Join-Path $config.logRoot "next.stderr.log"
$nextCommand = if ($config.environment.NODE_ENV -eq "development") { "dev" } else { "start" }
# Keep development on the default Webpack HMR protocol used by Next.js 15.
$arguments = @(
  (Join-Path $config.repoRoot "node_modules/next/dist/bin/next"),
  $nextCommand
)
$arguments += @("-H", "127.0.0.1", "-p", [string]$config.appPort)

Push-Location $config.repoRoot
try {
  # Windows PowerShell 5 promotes native stderr to NativeCommandError when the
  # global preference is Stop. Next.js legitimately writes request failures to
  # stderr, which must not terminate the wrapper prematurely.
  $ErrorActionPreference = "Continue"
  & $config.nodeExecutable @arguments 1>> $stdoutPath 2>> $stderrPath
  $processExitCode = $LASTEXITCODE
} finally {
  $ErrorActionPreference = "Stop"
  Pop-Location
}
exit $processExitCode
