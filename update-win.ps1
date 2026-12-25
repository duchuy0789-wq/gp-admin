$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
[Net.ServicePointManager]::SecurityProtocol = 3072

Write-Host '========================================================' -ForegroundColor Cyan
Write-Host '  GROUPPOST PRO - CAP NHAT TU DONG (WINDOWS)' -ForegroundColor Cyan
Write-Host '========================================================' -ForegroundColor Cyan
Write-Host '[1/3] Dang tim thu muc grouppost-extension...'

$eid = 'hnilfghbifacmflkdobdmpfmkehpknlk'
$kp = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsOnGTP'
$targets = New-Object System.Collections.ArrayList

function Add-TargetDir($d) {
  if ([string]::IsNullOrWhiteSpace($d)) { return }
  $d = $d.Trim().TrimEnd('\', '/')
  $mf = Join-Path $d 'manifest.json'
  if (!(Test-Path -LiteralPath $mf)) { return }
  $raw = Get-Content -LiteralPath $mf -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
  if ($raw -and $raw.Contains($kp) -and ($targets -notcontains $d)) {
    [void]$targets.Add($d)
  }
}

$browserBases = @(
  'Google\Chrome\User Data',
  'Microsoft\Edge\User Data',
  'BraveSoftware\Brave-Browser\User Data',
  'CocCoc\Browser\User Data'
)

foreach ($rel in $browserBases) {
  $basePath = Join-Path $env:LOCALAPPDATA $rel
  if (!(Test-Path -LiteralPath $basePath)) { continue }
  foreach ($profDir in (Get-ChildItem -LiteralPath $basePath -Directory -ErrorAction SilentlyContinue)) {
    foreach ($fn in @('Preferences', 'Secure Preferences')) {
      $pf = Join-Path $profDir.FullName $fn
      if (!(Test-Path -LiteralPath $pf)) { continue }
      $raw = Get-Content -LiteralPath $pf -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
      if (!$raw -or !$raw.Contains($eid)) { continue }
      $pat = '"' + $eid + '"\s*:\s*\{[\s\S]{0,25000}?"path"\s*:\s*"([^"]+)"'
      $m = [regex]::Match($raw, $pat)
      if ($m.Success) {
        try {
          $resolved = [regex]::Unescape($m.Groups[1].Value)
        } catch {
          $resolved = $m.Groups[1].Value -replace '\\\\', '\'
        }
        Add-TargetDir $resolved
      }
    }
  }
}

if ($targets.Count -eq 0) {
  function Scan-Shallow($dir, $depth) {
    if ($depth -gt 3 -or !(Test-Path -LiteralPath $dir)) { return }
    Add-TargetDir $dir
    foreach ($sub in (Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue)) {
      if ($sub.Name -eq 'node_modules' -or $sub.Name.StartsWith('.')) { continue }
      Scan-Shallow $sub.FullName ($depth + 1)
    }
  }
  $fallbackRoots = @(
    [Environment]::GetFolderPath('Desktop'),
    (Join-Path $env:USERPROFILE 'Downloads'),
    [Environment]::GetFolderPath('MyDocuments'),
    (Join-Path $env:USERPROFILE 'OneDrive\Desktop'),
    (Join-Path $env:USERPROFILE 'OneDrive\Documents')
  )
  foreach ($root in $fallbackRoots) {
    if ($root -and (Test-Path -LiteralPath $root)) {
      Scan-Shallow $root 0
    }
  }
}

if ($targets.Count -eq 0) {
  Write-Host '[LOI] Khong tim thay thu muc grouppost-extension tren may.' -ForegroundColor Red
  Write-Host 'Hay dam bao ban da giai nen grouppost-extension trong Desktop, Downloads hoac Documents.' -ForegroundColor Yellow
  return
}

$manifestUrl = 'https://duchuy0789-wq.github.io/gp-admin/version.json'
$zipUrl = 'https://duchuy0789-wq.github.io/gp-admin/GroupPost-Pro-latest.zip'
$ts = [DateTime]::UtcNow.Ticks
$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('gp_upd_' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp -Force | Out-Null

try {
  $wc = New-Object System.Net.WebClient
  $wc.Encoding = [System.Text.Encoding]::UTF8
  try {
    $mRaw = $wc.DownloadString($manifestUrl + '?t=' + $ts)
    $mj = $mRaw | ConvertFrom-Json
    if ($mj.downloadUrl -and ($mj.downloadUrl -match '^https?://')) {
      $zipUrl = $mj.downloadUrl
    }
  } catch {
    # Fallback to default zipUrl
  }

  Write-Host '[2/3] Dang tai goi cap nhat moi nhat...'
  $sep = '?t='
  if ($zipUrl.Contains('?')) { $sep = '&t=' }
  $zp = Join-Path $tmp 'update.zip'
  $wc.DownloadFile(($zipUrl + $sep + $ts), $zp)

  Write-Host '[3/3] Dang giai nen va cap nhat...'
  $ed = Join-Path $tmp 'extracted'
  New-Item -ItemType Directory -Path $ed -Force | Out-Null
  try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zp, $ed)
  } catch {
    Expand-Archive -LiteralPath $zp -DestinationPath $ed -Force
  }

  $src = $null
  if (Test-Path -LiteralPath (Join-Path $ed 'grouppost-extension\manifest.json')) {
    $src = Join-Path $ed 'grouppost-extension'
  } elseif (Test-Path -LiteralPath (Join-Path $ed 'manifest.json')) {
    $src = $ed
  } else {
    $found = Get-ChildItem -LiteralPath $ed -Filter 'manifest.json' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $src = $found.DirectoryName }
  }

  if (!$src) {
    throw 'Goi tai ve thieu manifest.json hop le.'
  }

  $newM = Get-Content -LiteralPath (Join-Path $src 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if (!$newM.version) {
    throw 'manifest.json thieu version.'
  }

  foreach ($t in $targets) {
    $curM = Get-Content -LiteralPath (Join-Path $t 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($curM.key -and ($newM.key -ne $curM.key)) {
      Write-Host ('[BO QUA] Khac key: ' + $t) -ForegroundColor Yellow
      continue
    }
    foreach ($item in (Get-ChildItem -LiteralPath $src -Recurse -File -Force)) {
      $relPath = $item.FullName.Substring($src.Length).TrimStart('\', '/')
      $destFile = Join-Path $t $relPath
      $destDir = Split-Path -Path $destFile -Parent
      if (!(Test-Path -LiteralPath $destDir)) {
        New-Item -ItemType Directory -Path $destDir -Force | Out-Null
      }
      Copy-Item -LiteralPath $item.FullName -Destination $destFile -Force
    }
    Write-Host ('[OK] Da cap nhat: ' + $t + ' -> v' + $newM.version) -ForegroundColor Green
  }

  Write-Host ''
  Write-Host ('[THANH CONG] Da cap nhat len phien ban v' + $newM.version + '!') -ForegroundColor Cyan
  Write-Host 'Quay lai tab GroupPost Pro tren Chrome va bam [Kich hoat ban moi ngay].' -ForegroundColor Cyan
} catch {
  Write-Host ('[LOI] ' + $_.Exception.Message) -ForegroundColor Red
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
