param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path,
  [switch]$ConfirmRestore,
  [switch]$SkipStopServices
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

if (-not $ConfirmRestore) {
  throw "Refusing to overwrite database without -ConfirmRestore. Verify target backup and re-run with -ConfirmRestore."
}

function Resolve-PgTool {
  param([Parameter(Mandatory = $true)][string]$ToolName)

  $fromPath = Get-Command $ToolName -ErrorAction SilentlyContinue
  if ($null -ne $fromPath) {
    return $fromPath.Source
  }
  $candidates = @(
    Get-ChildItem -Path "C:\Program Files\PostgreSQL\*\bin\$ToolName" -ErrorAction SilentlyContinue |
      Sort-Object FullName -Descending
  )
  if ($candidates.Count -gt 0) {
    return $candidates[0].FullName
  }
  throw "Could not locate $ToolName. Ensure PostgreSQL client tools are installed and in PATH."
}

function Read-DatabaseUrl {
  param([Parameter(Mandatory = $true)][string]$EnvFile)

  if (-not [string]::IsNullOrWhiteSpace($env:DATABASE_URL)) {
    return $env:DATABASE_URL.Trim()
  }
  if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) {
    throw "Environment file not found: $EnvFile"
  }
  foreach ($line in Get-Content -LiteralPath $EnvFile -Encoding UTF8) {
    if ($line -match '^\s*DATABASE_URL\s*=\s*(.+?)\s*$') {
      $val = $Matches[1].Trim().Trim('"').Trim("'")
      if (-not [string]::IsNullOrWhiteSpace($val)) {
        return $val
      }
    }
  }
  throw "DATABASE_URL is not configured in $EnvFile or environment."
}

$RepoRoot = (Resolve-Path -LiteralPath $RepoRoot).Path
$resolvedBackup = (Resolve-Path -LiteralPath $BackupFile).Path
$hashFile = "$resolvedBackup.sha256"

Write-Output "[1/3] Verifying backup integrity..."
if (Test-Path -LiteralPath $hashFile -PathType Leaf) {
  $expectedHash = ((Get-Content -LiteralPath $hashFile -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
  $actualHash = (Get-FileHash -LiteralPath $resolvedBackup -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($expectedHash -ne $actualHash) {
    throw "SHA256 checksum mismatch for $resolvedBackup. Aborting restore."
  }
  Write-Output "SHA256 checksum verified: PASS"
} else {
  Write-Warning "No .sha256 file found beside backup; proceeding without checksum verification."
}

if (-not $SkipStopServices) {
  $stopScript = Join-Path $RepoRoot "stop-all.ps1"
  if (Test-Path -LiteralPath $stopScript -PathType Leaf) {
    Write-Output "[2/3] Stopping local repository services..."
    & $stopScript -RepoRoot $RepoRoot
  }
}

$rawUrl = Read-DatabaseUrl -EnvFile (Join-Path $RepoRoot ".env")
$cleanUrl = ($rawUrl -split '\?', 2)[0]
$pgRestore = Resolve-PgTool -ToolName "pg_restore.exe"

Write-Output "[3/3] Restoring PostgreSQL database from $resolvedBackup..."
& $pgRestore --clean --if-exists --no-owner --no-privileges --dbname=$cleanUrl $resolvedBackup
if ($LASTEXITCODE -ne 0) {
  throw "pg_restore failed with exit code $LASTEXITCODE."
}

Write-Output "RESTORE_OK=1"
Write-Output "Next steps: run .\start-all.ps1 and npm run verify:delivery to confirm service health."
