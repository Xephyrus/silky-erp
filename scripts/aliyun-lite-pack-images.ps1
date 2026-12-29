# Build and pack lite images on a developer machine (not on 2G cloud hosts).
# Usage (repo root):
#   powershell -ExecutionPolicy Bypass -File scripts/aliyun-lite-pack-images.ps1
# Output: dist/silky-erp-lite-images.tar.gz  (or .tar if compression fails)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$outDir = Join-Path $root "dist"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$tar = Join-Path $outDir "silky-erp-lite-images.tar"
$gz = "$tar.gz"

Write-Host "==> Build lite-tagged images (needs RAM on THIS machine)..."
Write-Host "    CN tip: if Docker Hub fails, mirror then rebuild with --pull=false:"
Write-Host "      docker pull docker.m.daocloud.io/library/node:24-bookworm-slim"
Write-Host "      docker tag  docker.m.daocloud.io/library/node:24-bookworm-slim node:24-bookworm-slim"
Write-Host "      docker pull docker.m.daocloud.io/library/nginx:1.30.9-alpine"
Write-Host "      docker tag  docker.m.daocloud.io/library/nginx:1.30.9-alpine nginx:1.30.9-alpine"
docker compose -f docker-compose.yml -f docker-compose.lite.yml build --pull=false
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> docker save -> $gz"
if (Test-Path $gz) { Remove-Item -Force $gz }
if (Test-Path $tar) { Remove-Item -Force $tar }
docker save silky-erp/api:lite silky-erp/web:lite silky-erp/nginx:lite -o $tar
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (Get-Command gzip -ErrorAction SilentlyContinue) {
  gzip -f $tar
  Write-Host "Done: $gz"
} elseif (Get-Command python -ErrorAction SilentlyContinue) {
  python -c "import gzip,shutil; shutil.copyfileobj(open(r'$tar','rb'), gzip.open(r'$gz','wb',compresslevel=6))"
  Remove-Item -Force $tar
  Write-Host "Done: $gz"
} else {
  Write-Host "gzip/python not found; compressing with .NET GZipStream..."
  try {
    $inStream = [System.IO.File]::OpenRead($tar)
    $outStream = [System.IO.File]::Create($gz)
    $gzipStream = New-Object System.IO.Compression.GZipStream($outStream, [System.IO.Compression.CompressionLevel]::Optimal)
    try {
      $inStream.CopyTo($gzipStream)
    } finally {
      $gzipStream.Dispose()
      $outStream.Dispose()
      $inStream.Dispose()
    }
    Remove-Item -Force $tar
    Write-Host "Done: $gz"
  } catch {
    Remove-Item -Force $gz -ErrorAction SilentlyContinue
    Write-Host "Compression failed; keep uncompressed tar for upload."
    Write-Host "Done: $tar"
  }
}

Write-Host "Upload to server, then:"
Write-Host "  gunzip -c silky-erp-lite-images.tar.gz | docker load"
Write-Host "  # or: docker load -i silky-erp-lite-images.tar"
