param(
  [Parameter(Mandatory = $true)]
  [string]$ConfigPath
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$config = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
$stdoutPath = Join-Path $config.logRoot "tunnel.stdout.log"
$stderrPath = Join-Path $config.logRoot "tunnel.stderr.log"

function Write-TunnelError {
  param([Parameter(Mandatory = $true)][string]$Message)
  $line = "[{0}] {1}" -f (Get-Date).ToString("s"), $Message
  Add-Content -LiteralPath $stderrPath -Value $line -Encoding UTF8
}

# -SkipSandbox 安装写出的 service-config.json 中 sshExecutable 为空字符串。
# 直接 & "" 会在重定向生效前抛错，日志保持 0 字节、18788 永不就绪，
# 上游只能看到 "Port 18788 did not become ready"。因此这里回退到 PATH，
# 并在确实不可用时明确失败，而不是静默空转。
$sshExecutable = [string]$config.sshExecutable
if ([string]::IsNullOrWhiteSpace($sshExecutable) -or
    -not (Test-Path -LiteralPath $sshExecutable -PathType Leaf)) {
  $resolvedSsh = Get-Command ssh.exe -ErrorAction SilentlyContinue
  if ($null -eq $resolvedSsh) {
    Write-TunnelError "Cannot start the sandbox tunnel: sshExecutable is not configured and ssh.exe was not found on PATH. Re-run install-local-deployment.ps1 -EnableSandbox, or start without the sandbox."
    exit 1
  }
  $sshExecutable = $resolvedSsh.Source
}
foreach ($requiredSshFile in @([string]$config.sshKeyPath, [string]$config.knownHostsPath)) {
  if ([string]::IsNullOrWhiteSpace($requiredSshFile) -or
      -not (Test-Path -LiteralPath $requiredSshFile -PathType Leaf)) {
    Write-TunnelError "Cannot start the sandbox tunnel: required SSH file is missing ($requiredSshFile). Re-run install-local-deployment.ps1 -EnableSandbox."
    exit 1
  }
}

$arguments = @(
  "-N",
  "-i", $config.sshKeyPath,
  "-o", "IdentitiesOnly=yes",
  "-o", "BatchMode=yes",
  "-o", "ConnectTimeout=10",
  "-o", "ConnectionAttempts=1",
  "-o", "StrictHostKeyChecking=yes",
  "-o", "UserKnownHostsFile=$($config.knownHostsPath)",
  "-o", "ExitOnForwardFailure=yes",
  "-o", "ServerAliveInterval=30",
  "-o", "ServerAliveCountMax=3",
  "-L", "18788:127.0.0.1:8788",
  "root@$($config.sandboxHost)"
)

while ($true) {
  Push-Location $config.repoRoot
  try {
    # SSH warnings and reconnect diagnostics are expected on stderr. Keeping
    # native errors non-terminating lets this loop reconnect as designed.
    $ErrorActionPreference = "Continue"
    & $sshExecutable @arguments 1>> $stdoutPath 2>> $stderrPath
  } finally {
    $ErrorActionPreference = "Stop"
    Pop-Location
  }
  Start-Sleep -Seconds 3
}
