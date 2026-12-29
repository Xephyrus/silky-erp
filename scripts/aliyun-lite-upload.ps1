#Requires -Version 7.0
<#
.SYNOPSIS
  从仓库根目录 .env 读取配置，上传 lite 镜像到阿里云轻量机并可选启动。

.DESCRIPTION
  依赖：PowerShell 7 + Posh-SSH（首次自动安装）。
  先打包：pwsh -File scripts/aliyun-lite-pack-images.ps1

  在 .env 中配置（勿提交真实密码）：
    ALIYUN_SSH_HOST=47.x.x.x
    ALIYUN_SSH_PASSWORD=...
    ALIYUN_SSH_USER=root          # 可选，默认 root
    ALIYUN_SSH_PORT=22            # 可选
    ALIYUN_REMOTE_DIR=/opt/silky-erp

  同时会用 .env 里的 DATABASE_URL / JWT_* / BOOTSTRAP_* 等生成远程 .env.docker
  （CORS/WEB 自动设为 http://ALIYUN_SSH_HOST，NODE_ENV=production）。

.EXAMPLE
  pwsh -File scripts/aliyun-lite-upload.ps1
#>

param(
  [switch]$SkipImageUpload,
  [switch]$SkipLoadImages
)

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$EnvFile = Join-Path $Root '.env'

function Read-DotEnv {
  param([Parameter(Mandatory)][string]$Path)
  if (-not (Test-Path $Path)) {
    throw "找不到 $Path — 请先复制 .env.example 为 .env 并填写 ALIYUN_SSH_* / DATABASE_URL 等"
  }
  $map = [ordered]@{}
  foreach ($raw in Get-Content -Path $Path -Encoding utf8) {
    $line = $raw.Trim()
    if (-not $line -or $line.StartsWith('#')) { continue }
    $eq = $line.IndexOf('=')
    if ($eq -le 0) { continue }
    $key = $line.Substring(0, $eq).Trim()
    $val = $line.Substring($eq + 1).Trim()
    if (
      ($val.StartsWith('"') -and $val.EndsWith('"')) -or
      ($val.StartsWith("'") -and $val.EndsWith("'"))
    ) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    $map[$key] = $val
  }
  return $map
}

function Get-EnvOrDefault {
  param($Map, [string]$Key, [string]$Default = '')
  if ($Map.Contains($Key) -and -not [string]::IsNullOrWhiteSpace([string]$Map[$Key])) {
    return [string]$Map[$Key]
  }
  return $Default
}

function Ensure-PoshSSH {
  if (Get-Module -ListAvailable -Name Posh-SSH) {
    Import-Module Posh-SSH -ErrorAction Stop
    return
  }
  Write-Host '==> 安装 Posh-SSH（CurrentUser）…'
  Set-PSRepository -Name PSGallery -InstallationPolicy Trusted -ErrorAction SilentlyContinue
  Install-Module -Name Posh-SSH -Scope CurrentUser -Force -AllowClobber
  Import-Module Posh-SSH -ErrorAction Stop
}

function Assert-DockerSaveArchive {
  param([Parameter(Mandatory)][string]$Path)
  $tarCommand = Get-Command tar -ErrorAction SilentlyContinue
  if (-not $tarCommand) { return }
  $arguments = if ($Path.EndsWith('.gz')) {
    @('-tzf', $Path, 'manifest.json')
  } else {
    @('-tf', $Path, 'manifest.json')
  }
  & $tarCommand.Source @arguments *> $null
  if ($LASTEXITCODE -ne 0) {
    throw @"
镜像归档不是有效的 docker save 归档：$Path
常见原因：对 .tar 执行了 tar -czf，导致归档里又包了一层 tar；远端 docker load 会报 dist/json 不存在。
请运行 pwsh -File scripts/aliyun-lite-pack-images.ps1 重新打包，
或删除旧的 dist/silky-erp-lite-images.tar.gz 后直接上传 dist/silky-erp-lite-images.tar。
"@
  }
}

function Find-ImageArchive {
  $gz = Join-Path $Root 'dist/silky-erp-lite-images.tar.gz'
  $tar = Join-Path $Root 'dist/silky-erp-lite-images.tar'
  if (Test-Path $gz) {
    Assert-DockerSaveArchive -Path $gz
    return $gz
  }
  if (Test-Path $tar) {
    Assert-DockerSaveArchive -Path $tar
    return $tar
  }
  throw "找不到镜像包。请先运行：pwsh -File scripts/aliyun-lite-pack-images.ps1`n期望：$gz"
}

function Format-EnvDockerValue {
  param([string]$Value)
  if (
    $Value.IndexOf('$') -lt 0 -and
    $Value.IndexOf("'") -lt 0 -and
    $Value.IndexOf('"') -lt 0 -and
    $Value.IndexOf("`r") -lt 0 -and
    $Value.IndexOf("`n") -lt 0
  ) {
    return $Value
  }
  # Single-quoted env_file values are literal in Docker Compose (no $VAR
  # interpolation), so secrets containing `$` survive byte-for-byte.
  if ($Value.IndexOf("'") -lt 0) {
    return "'$Value'"
  }
  $escaped = $Value.Replace('\', '\\').Replace('"', '\"').Replace('$', '$$')
  return '"' + $escaped + '"'
}

function New-EnvDockerContent {
  param($Map, [string]$PublicHost)

  $dbType = Get-EnvOrDefault $Map 'DB_TYPE' 'postgres'
  $dbUrl = Get-EnvOrDefault $Map 'DATABASE_URL'
  $dbSsl = Get-EnvOrDefault $Map 'DB_SSL' 'true'
  $jwt = Get-EnvOrDefault $Map 'JWT_SECRET'
  $jwtExp = Get-EnvOrDefault $Map 'JWT_EXPIRES_IN' '15m'
  $jwtRef = Get-EnvOrDefault $Map 'JWT_REFRESH_EXPIRES_IN' '7d'
  $tz = Get-EnvOrDefault $Map 'BUSINESS_TIMEZONE' 'Asia/Shanghai'
  $seed = Get-EnvOrDefault $Map 'SEED_DEMO' 'false'
  $bootEmail = Get-EnvOrDefault $Map 'BOOTSTRAP_ADMIN_EMAIL'
  $bootPass = Get-EnvOrDefault $Map 'BOOTSTRAP_ADMIN_PASSWORD'
  $bootSlug = Get-EnvOrDefault $Map 'BOOTSTRAP_TENANT_SLUG' 'default'
  $pool = Get-EnvOrDefault $Map 'DB_POOL_MAX' '5'
  $connTimeout = Get-EnvOrDefault $Map 'DB_CONNECT_TIMEOUT_MS' '30000'
  $httpPort = Get-EnvOrDefault $Map 'SILKY_HTTP_PORT' '80'
  $cors = Get-EnvOrDefault $Map 'ALIYUN_CORS_ORIGIN' "http://$PublicHost"
  $web = Get-EnvOrDefault $Map 'ALIYUN_WEB_URL' "http://$PublicHost"

  if ($dbType -ne 'postgres' -or [string]::IsNullOrWhiteSpace($dbUrl)) {
    throw '.env 需要 DB_TYPE=postgres 且 DATABASE_URL 已填写（Aiven/Neon）'
  }
  if ([string]::IsNullOrWhiteSpace($jwt) -or $jwt -match 'replace-with') {
    throw '.env 需要可用的 JWT_SECRET（不要用 example 占位符）'
  }

  $lines = @(
    '# Generated by scripts/aliyun-lite-upload.ps1 from local .env — do not commit'
    'NODE_ENV=production'
    'PORT=3333'
    'API_PREFIX=/api/v1'
    ''
    "DB_TYPE=postgres"
    "DATABASE_URL=$(Format-EnvDockerValue $dbUrl)"
    "DB_SSL=$(Format-EnvDockerValue $dbSsl)"
    'DB_KEEPALIVE_MINUTES=0'
    "DB_POOL_MAX=$pool"
    "DB_CONNECT_TIMEOUT_MS=$connTimeout"
    'CACHE_TTL_MS=300000'
    ''
    "JWT_SECRET=$(Format-EnvDockerValue $jwt)"
    "JWT_EXPIRES_IN=$(Format-EnvDockerValue $jwtExp)"
    "JWT_REFRESH_EXPIRES_IN=$(Format-EnvDockerValue $jwtRef)"
    ''
    "SEED_DEMO=$(Format-EnvDockerValue $seed)"
  )
  if ($bootEmail) { $lines += "BOOTSTRAP_ADMIN_EMAIL=$(Format-EnvDockerValue $bootEmail)" }
  if ($bootPass) { $lines += "BOOTSTRAP_ADMIN_PASSWORD=$(Format-EnvDockerValue $bootPass)" }
  if ($bootSlug) { $lines += "BOOTSTRAP_TENANT_SLUG=$(Format-EnvDockerValue $bootSlug)" }
  $lines += @(
    ''
    "CORS_ORIGIN=$(Format-EnvDockerValue $cors)"
    "WEB_URL=$(Format-EnvDockerValue $web)"
    "BUSINESS_TIMEZONE=$(Format-EnvDockerValue $tz)"
    ''
    "SILKY_HTTP_PORT=$httpPort"
  )
  return ($lines -join "`n") + "`n"
}

function Invoke-Remote {
  param(
    [Parameter(Mandatory)] $Session,
    [Parameter(Mandatory)] [string] $Command,
    [switch] $AllowFail
  )
  Write-Host '---- remote ----'
  Write-Host $Command
  $r = Invoke-SSHCommand -SessionId $Session.SessionId -Command $Command -TimeOut 600
  if ($r.Output) { $r.Output | ForEach-Object { Write-Host $_ } }
  if ($r.Error) { $r.Error | ForEach-Object { Write-Host $_ -ForegroundColor Yellow } }
  if (-not $AllowFail -and $r.ExitStatus -ne 0) {
    throw "远程命令失败 (exit $($r.ExitStatus))"
  }
  return $r
}

function Split-RemotePath {
  param([Parameter(Mandatory)][string]$Path)
  $normalized = $Path.Replace('\', '/')
  $index = $normalized.LastIndexOf('/')
  if ($index -lt 0) {
    return @{ Directory = '.'; Leaf = $normalized }
  }
  if ($index -eq 0) {
    return @{ Directory = '/'; Leaf = $normalized.Substring(1) }
  }
  return @{
    Directory = $normalized.Substring(0, $index)
    Leaf = $normalized.Substring($index + 1)
  }
}

function Join-RemotePath {
  param([string]$Directory, [string]$Leaf)
  if ($Directory -eq '/') { return "/$Leaf" }
  return "$($Directory.TrimEnd('/'))/$Leaf"
}

function New-LfTextCopy {
  param(
    [Parameter(Mandatory)][string]$Path,
    [Parameter(Mandatory)][string]$TempDir
  )
  $name = Split-Path $Path -Leaf
  $target = Join-Path $TempDir $name
  $text = [System.IO.File]::ReadAllText($Path)
  $lf = $text.Replace("`r`n", "`n").Replace("`r", "`n")
  [System.IO.File]::WriteAllText($target, $lf, [System.Text.UTF8Encoding]::new($false))
  return $target
}

# --- load .env ---
$envMap = Read-DotEnv -Path $EnvFile
$ServerHost = Get-EnvOrDefault $envMap 'ALIYUN_SSH_HOST'
$Username = Get-EnvOrDefault $envMap 'ALIYUN_SSH_USER' 'root'
$Password = Get-EnvOrDefault $envMap 'ALIYUN_SSH_PASSWORD'
$SshPort = [int](Get-EnvOrDefault $envMap 'ALIYUN_SSH_PORT' '22')
$RemoteDir = Get-EnvOrDefault $envMap 'ALIYUN_REMOTE_DIR' '/opt/silky-erp'
$RemoteDir = $RemoteDir.Trim()
if (-not $RemoteDir.StartsWith('/')) { $RemoteDir = "/$RemoteDir" }
if ($RemoteDir.Length -gt 1) { $RemoteDir = $RemoteDir.TrimEnd('/') }
$DoLoadImages = (Get-EnvOrDefault $envMap 'ALIYUN_DO_LOAD' 'true') -ne 'false'
$DoBootstrapSwap = (Get-EnvOrDefault $envMap 'ALIYUN_DO_SWAP' 'true') -ne 'false'
$DoTryUp = (Get-EnvOrDefault $envMap 'ALIYUN_DO_UP' 'true') -ne 'false'

if ([string]::IsNullOrWhiteSpace($ServerHost)) {
  throw '请在 .env 设置 ALIYUN_SSH_HOST=公网IP'
}
if ([string]::IsNullOrWhiteSpace($Password)) {
  throw '请在 .env 设置 ALIYUN_SSH_PASSWORD=SSH密码'
}

Ensure-PoshSSH
$archive = $null
if (-not $SkipImageUpload -or ($DoLoadImages -and -not $SkipLoadImages)) {
  $archive = Find-ImageArchive
}
$archiveName = if ($archive) { Split-Path $archive -Leaf } else { $null }

# Build .env.docker locally then upload (never print secrets)
$envDockerPath = Join-Path $Root 'dist/.env.docker.aliyun'
New-Item -ItemType Directory -Force -Path (Split-Path $envDockerPath) | Out-Null
$envDockerBody = New-EnvDockerContent -Map $envMap -PublicHost $ServerHost
Set-Content -Path $envDockerPath -Value $envDockerBody -Encoding utf8NoBOM -NoNewline:$false

Write-Host "==> 目标 ${Username}@${ServerHost}:${SshPort} → ${RemoteDir}"
if ($archive) {
  Write-Host "==> 镜像包 $archiveName ($([math]::Round((Get-Item $archive).Length / 1MB, 1)) MB)"
} else {
  Write-Host '==> 跳过镜像包上传与 docker load'
}
Write-Host "==> 已从 .env 生成远程 .env.docker（CORS/WEB → http://${ServerHost}）"

$secure = ConvertTo-SecureString $Password -AsPlainText -Force
$cred = [pscredential]::new($Username, $secure)
$session = New-SSHSession -ComputerName $ServerHost -Port $SshPort -Credential $cred -AcceptKey -ConnectionTimeout 30
if (-not $session) { throw 'SSH 连接失败' }
$uploadTempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("silky-aliyun-upload-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $uploadTempDir | Out-Null

try {
  Invoke-Remote -Session $session -Command "mkdir -p '${RemoteDir}/deploy/aliyun' '${RemoteDir}/dist' '${RemoteDir}/scripts' /tmp/silky-upload"

  $uploads = @(
    @{ Local = (Join-Path $Root 'docker-compose.yml'); Remote = "$RemoteDir/docker-compose.yml" }
    @{ Local = (Join-Path $Root 'docker-compose.lite.yml'); Remote = "$RemoteDir/docker-compose.lite.yml" }
    @{ Local = (Join-Path $Root 'deploy/aliyun/bootstrap-host.sh'); Remote = "$RemoteDir/deploy/aliyun/bootstrap-host.sh" }
    @{ Local = (Join-Path $Root 'deploy/aliyun/up.sh'); Remote = "$RemoteDir/deploy/aliyun/up.sh" }
    @{ Local = (Join-Path $Root 'deploy/aliyun/env.docker.lite.example'); Remote = "$RemoteDir/deploy/aliyun/env.docker.lite.example" }
    @{ Local = (Join-Path $Root 'scripts/api-entrypoint.sh'); Remote = "$RemoteDir/scripts/api-entrypoint.sh" }
    @{ Local = $envDockerPath; Remote = "$RemoteDir/.env.docker" }
  )
  if (-not $SkipImageUpload) {
    $uploads += @{ Local = $archive; Remote = "/tmp/silky-upload/$archiveName" }
  }

  foreach ($u in $uploads) {
    if (-not (Test-Path $u.Local)) { throw "本地文件不存在：$($u.Local)" }
    $destDir = (Split-RemotePath -Path $u.Remote).Directory
    $leaf = Split-Path $u.Local -Leaf
    # PowerShell/Git on Windows may check out shell scripts and compose/env
    # files with CRLF. Linux bash fails on `pipefail\r`; normalize every text
    # upload to LF and keep the binary image archive untouched.
    $sourcePath = if ($u.Local -eq $archive) {
      $u.Local
    } else {
      New-LfTextCopy -Path $u.Local -TempDir $uploadTempDir
    }
    Write-Host "==> SCP $leaf → $($u.Remote)"
    Set-SCPItem -ComputerName $ServerHost -Port $SshPort -Credential $cred -AcceptKey `
      -Path $sourcePath -Destination $destDir -Force
    $uploadedAs = Join-RemotePath -Directory $destDir -Leaf $leaf
    if ($uploadedAs -ne $u.Remote) {
      # .env.docker 从 dist/.env.docker.aliyun 上传后需改名
      Invoke-Remote -Session $session -Command "mv -f '$uploadedAs' '$($u.Remote)'"
    }
  }

  Invoke-Remote -Session $session -Command "chmod +x '${RemoteDir}/deploy/aliyun/'*.sh '${RemoteDir}/scripts/api-entrypoint.sh'"

  if ($DoBootstrapSwap) {
    Write-Host '==> 远程 bootstrap（swap）…'
    Invoke-Remote -Session $session -Command "bash '${RemoteDir}/deploy/aliyun/bootstrap-host.sh'" -AllowFail
  }

  if ($DoLoadImages -and -not $SkipLoadImages) {
    Write-Host '==> 远程 docker load（可能需数分钟）…'
    if ($archiveName.EndsWith('.gz')) {
      Invoke-Remote -Session $session -Command "gunzip -c '/tmp/silky-upload/$archiveName' | docker load"
    } else {
      Invoke-Remote -Session $session -Command "docker load -i '/tmp/silky-upload/$archiveName'"
    }
    Invoke-Remote -Session $session -Command "docker image ls --filter=reference='silky-erp/*:lite'"
  }

  if ($DoTryUp) {
    Write-Host '==> 远程 up.sh …'
    Invoke-Remote -Session $session -Command "cd '${RemoteDir}' && bash deploy/aliyun/up.sh"
    Write-Host ''
    Write-Host "浏览器打开：http://${ServerHost}/" -ForegroundColor Green
  }

  Write-Host ''
  Write-Host '完成。可选清理：'
  if ($archiveName) {
    Write-Host "  ssh ${Username}@${ServerHost} `"rm -f /tmp/silky-upload/$archiveName`""
  }
}
finally {
  if ($session) {
    Remove-SSHSession -SessionId $session.SessionId | Out-Null
  }
  if ($uploadTempDir -and (Test-Path $uploadTempDir)) {
    Remove-Item -LiteralPath $uploadTempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
