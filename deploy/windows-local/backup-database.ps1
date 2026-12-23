param(
  [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path,
  [string]$BackupDir = "",
  [int]$RetentionDays = 14
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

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
$envFile = Join-Path $RepoRoot ".env"
$rawUrl = Read-DatabaseUrl -EnvFile $envFile
# pg_dump rejects Prisma-specific ?schema= query parameters; strip query string cleanly.
$cleanUrl = ($rawUrl -split '\?', 2)[0]
$pgDump = Resolve-PgTool -ToolName "pg_dump.exe"

if ([string]::IsNullOrWhiteSpace($BackupDir)) {
  $BackupDir = Join-Path $RepoRoot ".data\backups"
}
if (-not (Test-Path -LiteralPath $BackupDir)) {
  New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$dumpPath = Join-Path $BackupDir "zhixue-$timestamp.dump"
$hashPath = "$dumpPath.sha256"

Write-Output "[1/3] Backing up PostgreSQL database..."
& $pgDump --format=custom --no-owner --no-privileges --file=$dumpPath $cleanUrl
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $dumpPath)) {
  throw "pg_dump failed with exit code $LASTEXITCODE."
}

Write-Output "[2/3] Generating SHA256 checksum..."
$hash = (Get-FileHash -LiteralPath $dumpPath -Algorithm SHA256).Hash.ToLowerInvariant()
$fileName = Split-Path -Leaf $dumpPath
"$hash  $fileName" | Set-Content -LiteralPath $hashPath -Encoding ASCII

Write-Output "[3/3] Rotating backups older than $RetentionDays day(s)..."
$cutoff = (Get-Date).AddDays(-$RetentionDays)
$removed = 0
Get-ChildItem -LiteralPath $BackupDir -Filter "zhixue-*.dump" -ErrorAction SilentlyContinue |
  Where-Object { $_.LastWriteTime -lt $cutoff } |
  ForEach-Object {
    Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath "$($_.FullName).sha256" -Force -ErrorAction SilentlyContinue
    $removed += 1
  }

$sizeMb = [Math]::Round(((Get-Item -LiteralPath $dumpPath).Length / 1MB), 2)
Write-Output "BACKUP_OK=1"
Write-Output "BackupFile=$dumpPath ($sizeMb MB)"
Write-Output "ChecksumFile=$hashPath"
Write-Output "ExpiredRemoved=$removed"
