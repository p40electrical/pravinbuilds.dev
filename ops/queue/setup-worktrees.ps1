param(
  [int]$Count = 3,
  [string]$BaseRef = "HEAD",
  [string]$Prefix = "wt-agent",
  [switch]$SkipInstall
)

$ErrorActionPreference = "Stop"

$repoRoot = (git rev-parse --show-toplevel).Trim()
if (-not $repoRoot) {
  Write-Error "Must be run inside a Git repository."
  exit 1
}

git rev-parse --verify $BaseRef 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Error "Cannot resolve '$BaseRef'. Create an initial commit on main first (e.g. git add . && git commit -m 'chore: initial commit')."
  exit 1
}

$parentDir = Split-Path -Parent $repoRoot
$sharedDb = Join-Path $repoRoot "ops\queue\queue.db"
$pnpmCmd = if (Get-Command pnpm -ErrorAction SilentlyContinue) { "pnpm" } else { "corepack pnpm" }

for ($i = 1; $i -le $Count; $i++) {
  $wtName = "$Prefix$i"
  $wtPath = Join-Path $parentDir $wtName
  $pwPort = 4321 + $i

  if (-not (Test-Path $wtPath)) {
    Write-Host "Creating worktree $wtPath (detached at $BaseRef)..."
    git worktree add --detach $wtPath $BaseRef
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } else {
    Write-Host "Worktree $wtPath already exists, skipping creation."
  }

  if (-not $SkipInstall) {
    $nmPath = Join-Path $wtPath "node_modules"
    if (-not (Test-Path $nmPath)) {
      Write-Host "Installing dependencies in $wtPath..."
      Push-Location $wtPath
      try {
        Invoke-Expression "$pnpmCmd install --frozen-lockfile"
      } finally {
        Pop-Location
      }
    }
  }

  Write-Host ("Agent {0}: path={1} | shared_db={2} | PLAYWRIGHT_PORT={3}" -f $i, $wtPath, $sharedDb, $pwPort)
}
