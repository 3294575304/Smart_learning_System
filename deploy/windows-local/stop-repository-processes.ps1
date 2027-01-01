param(
  [Parameter(Mandatory = $true)][string]$RepoRoot,
  [Parameter(Mandatory = $true)][string]$SandboxHost,
  [switch]$IncludeDevelopment,
  [switch]$IncludePrismaStudio
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

# Task Scheduler may stop a wrapper while leaving its native child running.
$RepoRoot = (Resolve-Path -LiteralPath $RepoRoot).Path
$enginePath = Join-Path $RepoRoot "node_modules\.prisma\client\query_engine-windows.dll.node"
$absoluteRoot = [regex]::Escape($RepoRoot.TrimEnd('\')) + '\\'
$next = 'node_modules\\(?:\.bin\\+\.\.\\)?next\\dist\\bin\\next(?:\.js)?"?\s+'
$entries = @(
  '\.data\\(?:programming-judge|background)-worker-build\\main\.js"?'
)
if ($IncludeDevelopment) {
  $entries += $next + '(?:dev|start)'
  $entries += 'node_modules\\next\\dist\\server\\lib\\start-server\.js"?'
} else {
  $entries += $next + 'start\s+-H\s+(?:127\.0\.0\.1\s+-p\s+\d+|::1\s+-p\s+3000)'
}
if ($IncludePrismaStudio) {
  # Relative Studio entries must also load this repository's engine before stopping.
  $entries += 'node_modules\\prisma\\build\\index\.js"?\s+studio'
}
# Match the script argument, not a path passed to some other Node program.
$nodePrefix = '^\s*(?:"[^"]+"|\S+)\s+(?:--[\w-]+(?:=\S+)?\s+)*"?'
$entryPattern = '(?:' + ($entries -join '|') + ')(?:\s|$)'
$absoluteEntry = $nodePrefix + $absoluteRoot + $entryPattern
$relativeEntry = $nodePrefix + '(?:\.\\)?' + $entryPattern

$processes = Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = 'ssh.exe'"
foreach ($process in $processes) {
  $commandLine = ([string]$process.CommandLine).Replace('/', '\')
  $checkEngine = $false
  if ($process.Name -eq "node.exe") {
    if ($commandLine -notmatch $absoluteEntry) {
      if ($commandLine -notmatch $relativeEntry) {
        continue
      }
      $checkEngine = $true
    }
  } elseif ($IncludePrismaStudio -or $process.Name -ne "ssh.exe" -or
            $commandLine -notlike "*-L 18788:127.0.0.1:8788*" -or
            $commandLine -notlike "*root@$SandboxHost*") {
    continue
  }

  $processHandle = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
  if ($null -eq $processHandle) {
    continue
  }
  try {
    # Guard against PID reuse between the CIM snapshot and opening the handle.
    if ($processHandle.HasExited) {
      continue
    }
    $ageDifference = [math]::Abs(($processHandle.StartTime.ToUniversalTime() -
      $process.CreationDate.ToUniversalTime()).TotalSeconds)
    if ($ageDifference -gt 1) {
      continue
    }
    # A relative entry alone is ambiguous across repositories.
    if ($checkEngine) {
      $loaded = $processHandle.Modules | Where-Object {
        [string]::Equals($_.FileName, $enginePath, [StringComparison]::OrdinalIgnoreCase)
      }
      if (-not $loaded) {
        continue
      }
    }
    Write-Output "Stopping repository $($process.Name) (PID $($process.ProcessId))..."
    try {
      Stop-Process -InputObject $processHandle -Force -ErrorAction Stop
    } catch {
      if (-not $processHandle.HasExited) {
        throw
      }
    }
    if (-not $processHandle.WaitForExit(45000)) {
      throw "Repository process $($process.ProcessId) did not exit within 45 seconds."
    }
  } finally {
    $processHandle.Dispose()
  }
}
