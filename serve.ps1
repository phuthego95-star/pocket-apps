<#
  Pocket Apps — local static server.

  Usage:
      powershell -ExecutionPolicy Bypass -File .\serve.ps1
      powershell -ExecutionPolicy Bypass -File .\serve.ps1 -Port 9000 -NoBrowser
      powershell -ExecutionPolicy Bypass -File .\serve.ps1 -Lan

  -Lan also binds the machine's LAN address so a phone on the same Wi-Fi can
  open the app. Note that a LAN URL is plain http: usable in the phone's
  browser, but browsers only allow "install to home screen" and offline
  caching on https:// (or localhost). For a real installable app, host this
  folder on any static HTTPS host.

  Why a server: browsers treat file:// pages as opaque origins, which breaks
  the barcode scanner (needs a secure context) and can break cross-origin
  fetches. http://localhost is a secure context and behaves like a normal site.

  Uses HttpListener. On Windows, binding "http://localhost:<port>/" normally
  works without elevation; if it does not, run once from an elevated prompt:
      netsh http add urlacl url=http://localhost:8787/ user=%USERDOMAIN%\%USERNAME%
  -Lan needs the same for the LAN prefix, e.g.:
      netsh http add urlacl url=http://192.168.1.20:8787/ user=%USERDOMAIN%\%USERNAME%
#>

[CmdletBinding()]
param(
    [int]$Port = 8800,
    [switch]$NoBrowser,
    [switch]$Lan
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
if (-not $root) { $root = Split-Path -Parent $MyInvocation.MyCommand.Path }
$root = (Resolve-Path -LiteralPath $root).Path

$mime = @{
    '.html' = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.webp' = 'image/webp'
    '.ico'  = 'image/x-icon'
    '.woff2' = 'font/woff2'
    '.txt'  = 'text/plain; charset=utf-8'
    '.md'   = 'text/plain; charset=utf-8'
    '.map'  = 'application/json; charset=utf-8'
    '.webmanifest' = 'application/manifest+json; charset=utf-8'
}

$lanIp = $null
if ($Lan) {
    try {
        $lanIp = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object {
                $_.IPAddress -notlike '127.*' -and
                $_.IPAddress -notlike '169.254.*' -and
                $_.InterfaceAlias -notmatch 'Loopback|vEthernet|VirtualBox|VMware|Hyper-V'
            } |
            Sort-Object -Property InterfaceMetric |
            Select-Object -First 1 -ExpandProperty IPAddress
    }
    catch { }
    if (-not $lanIp) {
        Write-Host ""
        Write-Host "  -Lan: no LAN address found; serving localhost only." -ForegroundColor Yellow
        Write-Host ""
    }
}

function New-StaticListener {
    param([string[]]$Prefixes)
    $l = New-Object System.Net.HttpListener
    foreach ($p in $Prefixes) { $l.Prefixes.Add($p) }
    return $l
}

$prefix = "http://localhost:$Port/"
$prefixes = @($prefix)
if ($lanIp) { $prefixes += "http://$lanIp`:$Port/" }

$listener = New-StaticListener -Prefixes $prefixes

try {
    $listener.Start()
}
catch {
    if ($lanIp) {
        # The LAN prefix usually needs a urlacl; keep localhost working.
        try { $listener.Close() } catch { }
        $listener = New-StaticListener -Prefixes @($prefix)
        try {
            $listener.Start()
            Write-Host ""
            Write-Host "  LAN binding refused; serving localhost only." -ForegroundColor Yellow
            Write-Host "  To let your phone connect, run once as administrator:" -ForegroundColor Yellow
            Write-Host "  netsh http add urlacl url=http://$lanIp`:$Port/ user=$env:USERDOMAIN\$env:USERNAME"
            Write-Host "  then start again with -Lan."
            Write-Host ""
        }
        catch {
            Write-Host ""
            Write-Host "Could not start the server on $prefix" -ForegroundColor Red
            Write-Host $_.Exception.Message -ForegroundColor DarkGray
            Write-Host ""
            Write-Host "Try a different port, e.g.:" -ForegroundColor Yellow
            Write-Host "  powershell -ExecutionPolicy Bypass -File .\serve.ps1 -Port 9000"
            Write-Host ""
            exit 1
        }
    }
    else {
        Write-Host ""
        Write-Host "Could not start the server on $prefix" -ForegroundColor Red
        Write-Host $_.Exception.Message -ForegroundColor DarkGray
        Write-Host ""
        Write-Host "Try a different port, e.g.:" -ForegroundColor Yellow
        Write-Host "  powershell -ExecutionPolicy Bypass -File .\serve.ps1 -Port 9000"
        Write-Host ""
        Write-Host "Or grant permission once from an elevated prompt:" -ForegroundColor Yellow
        Write-Host "  netsh http add urlacl url=$prefix user=$env:USERDOMAIN\$env:USERNAME"
        Write-Host ""
        exit 1
    }
}

$url = "http://localhost:$Port/"
Write-Host ""
Write-Host "  Pocket Apps is running" -ForegroundColor Green
Write-Host "  $url" -ForegroundColor Cyan
if ($listener.Prefixes -contains "http://$lanIp`:$Port/") {
    Write-Host "  Phone (same Wi-Fi): http://$lanIp`:$Port/" -ForegroundColor Cyan
    Write-Host "  Plain http on the LAN: works in the browser, but install/offline needs https." -ForegroundColor DarkGray
    Write-Host "  If the phone cannot connect, allow the port through Windows Firewall." -ForegroundColor DarkGray
}
Write-Host "  Serving $root"
Write-Host "  Press Ctrl+C to stop."
Write-Host ""

if (-not $NoBrowser) {
    try { Start-Process $url | Out-Null } catch { }
}

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        $req = $ctx.Request
        $res = $ctx.Response

        $path = '/'
        $status = 200
        $bytes = $null

        try {
            if ($req.HttpMethod -ne 'GET' -and $req.HttpMethod -ne 'HEAD') {
                $status = 405
                $bytes = [System.Text.Encoding]::UTF8.GetBytes('Method not allowed')
                $res.ContentType = 'text/plain; charset=utf-8'
            }
            else {
                $path = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
                if ($path -eq '/' -or $path -eq '') { $path = '/index.html' }

                $rel = $path.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
                $full = [System.IO.Path]::GetFullPath((Join-Path $root $rel))

                if (-not $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
                    $status = 403
                    $bytes = [System.Text.Encoding]::UTF8.GetBytes('Forbidden')
                    $res.ContentType = 'text/plain; charset=utf-8'
                }
                elseif (Test-Path -LiteralPath $full -PathType Container) {
                    if (-not $path.EndsWith('/')) {
                        # /label-lens -> /label-lens/ so relative URLs resolve.
                        $status = 301
                        $res.Headers['Location'] = $path + '/'
                        $bytes = [byte[]]@()
                    }
                    else {
                        $full = Join-Path $full 'index.html'
                        if (Test-Path -LiteralPath $full -PathType Leaf) {
                            $bytes = [System.IO.File]::ReadAllBytes($full)
                            $res.ContentType = 'text/html; charset=utf-8'
                        }
                        else {
                            $status = 404
                            $bytes = [System.Text.Encoding]::UTF8.GetBytes("Not found: $path")
                            $res.ContentType = 'text/plain; charset=utf-8'
                        }
                    }
                }
                elseif (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
                    $status = 404
                    $bytes = [System.Text.Encoding]::UTF8.GetBytes("Not found: $path")
                    $res.ContentType = 'text/plain; charset=utf-8'
                }
                else {
                    $bytes = [System.IO.File]::ReadAllBytes($full)
                    $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
                    if ($mime.ContainsKey($ext)) { $res.ContentType = $mime[$ext] }
                    else { $res.ContentType = 'application/octet-stream' }
                }
            }
        }
        catch {
            $status = 500
            $bytes = [System.Text.Encoding]::UTF8.GetBytes('Internal server error')
            $res.ContentType = 'text/plain; charset=utf-8'
        }

        try {
            $res.StatusCode = $status
            $res.Headers['Cache-Control'] = 'no-store'
            $res.Headers['X-Content-Type-Options'] = 'nosniff'
            $res.Headers['Referrer-Policy'] = 'no-referrer'
            $res.ContentLength64 = $bytes.Length

            if ($req.HttpMethod -ne 'HEAD') {
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
            }
            $res.OutputStream.Close()
        }
        catch {
            # Client disconnected mid-response — harmless.
        }
        finally {
            try { $res.Close() } catch { }
        }

        $code = if ($status -eq 200) { 'ok  ' } else { "$status" }
        Write-Host ("  {0} {1} {2}" -f $code, $req.HttpMethod, $path) -ForegroundColor DarkGray
    }
}
finally {
    $listener.Stop()
    $listener.Close()
    Write-Host ""
    Write-Host "  Server stopped." -ForegroundColor Yellow
}
