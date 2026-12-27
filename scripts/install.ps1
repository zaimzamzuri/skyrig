# Skyrig for Windows, in one line (in PowerShell):
#
#   irm https://zaimzamzuri.my/skyrig/win | iex
#
# Downloads the newest package from GitHub, compares it with the published
# SHA-256 fingerprint and puts it into your own user folder (no administrator
# rights, no questions). If this computer has no Node.js 24 or newer, Skyrig gets
# its own copy from nodejs.org, checked the same way, that nothing else sees.
# Run it again to update: your stacks, accounts and history stay where they are.
param(
  [string]$From = '',  # for tests: a folder with skyrig.tgz and its .sha256
  [string]$To = '',    # another folder than %LOCALAPPDATA%\Programs\Skyrig
  [switch]$NoPath,     # do not add the command to your PATH
  [switch]$NoLaunch,   # do not start it afterwards
  [switch]$Remove      # take the program away; your data stays
)

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # Windows PowerShell 5.1 downloads slowly while it draws a progress bar
  $repo = 'zaimzamzuri/skyrig'
  $nodeLine = 'latest-v24.x'
  $dir = if ($To) { $To } else { Join-Path $env:LOCALAPPDATA 'Programs\Skyrig' }
  $tmp = $null
  function Get-Sum($file) {
    $stream = [IO.File]::OpenRead($file)
    try { [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)).Replace('-', '') } finally { $stream.Dispose() }
  }
  function Set-UserPath([bool]$On) {
    # Read and written as it is, so entries like %USERPROFILE%\bin keep their form.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    try {
      $old = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
      $parts = @($old -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -ne $dir })
      if ($On) { $parts += $dir }
      $new = $parts -join ';'
      if ($new -ne $old.TrimEnd(';')) {
        $key.SetValue('Path', $new, [Microsoft.Win32.RegistryValueKind]::ExpandString)
        [Environment]::SetEnvironmentVariable('SKYRIG_PATH_NOTICE', $null, 'User') # tells open programs that something changed
      }
    } finally { $key.Close() }
  }
  try {
    if (-not [Environment]::Is64BitOperatingSystem -or [Environment]::OSVersion.Version.Major -lt 10) { throw 'It needs 64-bit Windows 10 or 11.' }
    $script = Join-Path $dir 'app\skyrig.mjs'
    # The part before "\app\" tells our own process from any other Node.js program.
    $open = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($script) })
    if ($open.Count -gt 0) { throw 'It is running. Stop it with Ctrl+C in its window, close coding agents that use it, and run this line again.' }
    if ($Remove) {
      if (-not (Test-Path -LiteralPath $script)) { throw "It is not in $dir." }
      foreach ($part in 'app', 'node', 'skyrig.cmd') { $p = Join-Path $dir $part; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force } }
      if (-not (Get-ChildItem -LiteralPath $dir -Force)) { Remove-Item -LiteralPath $dir }
      if (-not $NoPath) { Set-UserPath $false }
      Write-Host "==> Skyrig is gone. Your stacks and history are still in $env:LOCALAPPDATA\Skyrig, and your keys in the Windows Credential Manager." -ForegroundColor Green
      return
    }

    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
    if (-not (Test-Path -LiteralPath $tar)) { throw 'This Windows is too old: it has no tar.exe. Please update Windows first.' }
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('skyrig-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $package = Join-Path $tmp 'skyrig.tgz'
    if ($From) {
      Copy-Item -LiteralPath (Join-Path $From 'skyrig.tgz'), (Join-Path $From 'skyrig.tgz.sha256') -Destination $tmp
    } else {
      # The address of the newest version says its number, so both files are of the same version.
      $ask = [Net.WebRequest]::Create("https://github.com/$repo/releases/latest")
      $ask.AllowAutoRedirect = $false
      $ask.UserAgent = 'install'
      $answer = $ask.GetResponse()
      $at = $answer.Headers['Location']
      $answer.Close()
      if ($at -notmatch '/releases/tag/(v[0-9]+\.[0-9]+\.[0-9]+)$') { throw 'GitHub did not say which version is the newest. Try again in a minute.' }
      $tag = $Matches[1]
      Write-Host "==> Downloading Skyrig $($tag.Substring(1))" -ForegroundColor Cyan
      foreach ($part in 'skyrig.tgz', 'skyrig.tgz.sha256') {
        Invoke-WebRequest -UseBasicParsing -UserAgent 'install' -Uri "https://github.com/$repo/releases/download/$tag/$part" -OutFile (Join-Path $tmp $part)
      }
    }
    $want = ((Get-Content -LiteralPath "$package.sha256" -Raw).Trim() -split '\s+')[0]
    if ($want -notmatch '^[0-9a-fA-F]{64}$' -or $want -ne (Get-Sum $package)) { throw 'The download does not match its published fingerprint, so it was not used.' }
    & $tar -xzf $package -C $tmp
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $tmp 'skyrig\skyrig.mjs'))) { throw 'The package could not be unpacked. Is the disk full?' }

    $own = Join-Path $dir 'node\node.exe'
    $have = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $major = 0
    if ($have) { try { $major = [int]((& $have.Source --version) -replace '^v(\d+)\..*$', '$1') } catch { $major = 0 } }
    if ($major -lt 24 -and -not (Test-Path -LiteralPath $own)) {
      $cpu = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
      Write-Host '==> Downloading Node.js from nodejs.org, only for Skyrig' -ForegroundColor Cyan
      $sums = (Invoke-WebRequest -UseBasicParsing -UserAgent 'install' -Uri "https://nodejs.org/dist/$nodeLine/SHASUMS256.txt").Content
      if ($sums -is [byte[]]) { $sums = [Text.Encoding]::ASCII.GetString($sums) }
      if ($sums -notmatch "(?m)^([0-9a-f]{64})\s+(node-(v[0-9.]+)-win-$cpu\.zip)\s*$") { throw 'nodejs.org did not say which file is the right one. Try again in a minute.' }
      $sum = $Matches[1]; $zip = $Matches[2]; $v = $Matches[3]
      Invoke-WebRequest -UseBasicParsing -UserAgent 'install' -Uri "https://nodejs.org/dist/$v/$zip" -OutFile (Join-Path $tmp $zip)
      if ($sum -ne (Get-Sum (Join-Path $tmp $zip))) { throw 'Node.js does not match its published fingerprint, so it was not used.' }
      & $tar -xf (Join-Path $tmp $zip) -C $tmp
      if ($LASTEXITCODE -ne 0) { throw 'Node.js could not be unpacked. Is the disk full?' }
      New-Item -ItemType Directory -Force -Path (Join-Path $dir 'node') | Out-Null
      $folder = Join-Path $tmp ($zip -replace '\.zip$', '')
      Copy-Item -LiteralPath (Join-Path $folder 'node.exe'), (Join-Path $folder 'LICENSE') -Destination (Join-Path $dir 'node') -Force
    }

    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $app = Join-Path $dir 'app'; $next = Join-Path $dir 'app.new'; $last = Join-Path $dir 'app.old'
    foreach ($p in $next, $last) { if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force } }
    # Beside the old one first, so that only a whole one ever takes its place.
    Copy-Item -LiteralPath (Join-Path $tmp 'skyrig') -Destination $next -Recurse
    if (Test-Path -LiteralPath $app) { Move-Item -LiteralPath $app -Destination $last }
    try { Move-Item -LiteralPath $next -Destination $app } catch { if (Test-Path -LiteralPath $last) { Move-Item -LiteralPath $last -Destination $app }; throw }
    if (Test-Path -LiteralPath $last) { Remove-Item -LiteralPath $last -Recurse -Force }
    $lines = '@echo off', 'setlocal', 'set "SKYRIG_NODE=%~dp0node\node.exe"', 'if not exist "%SKYRIG_NODE%" set "SKYRIG_NODE=node"', '"%SKYRIG_NODE%" --disable-warning=ExperimentalWarning "%~dp0app\skyrig.mjs" %*'
    [IO.File]::WriteAllText((Join-Path $dir 'skyrig.cmd'), ($lines -join "`r`n") + "`r`n", [Text.Encoding]::ASCII)
    $says = & (Join-Path $dir 'skyrig.cmd') --version
    if ($LASTEXITCODE -ne 0) { throw 'It does not start on this computer.' }
    if (-not $NoPath) { Set-UserPath $true; if (($env:Path -split ';') -notcontains $dir) { $env:Path += ";$dir" } }
    Write-Host "==> Skyrig $says is ready. Start it at any time with: skyrig start" -ForegroundColor Green
    if (-not $NoLaunch) { Start-Process -FilePath (Join-Path $dir 'skyrig.cmd') -ArgumentList 'start' }
  } catch {
    Write-Host "Skyrig was not $(if ($Remove) { 'removed' } else { 'installed' }). $($_.Exception.Message)" -ForegroundColor Red
    if ($PSCommandPath) { exit 1 } # only as a file: in the one line it would close your window
  } finally {
    if ($tmp -and (Test-Path -LiteralPath $tmp)) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  }
}
