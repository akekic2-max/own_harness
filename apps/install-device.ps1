# Installiert Agent und Oberfläche auf einem Windows-Gerät. Derselbe Befehl aktualisiert und
# repariert. Adminrechte braucht er nicht, alles liegt in %USERPROFILE%\.marketing-harness-app.
#
#   powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.ps1 | iex"
$ErrorActionPreference = "Stop"

$app = Join-Path $HOME ".marketing-harness-app"
$ref = if ($env:HARNESS_REF) { $env:HARNESS_REF } else { "main" }
$code = "https://github.com/akekic2-max/own_harness/archive/$ref.zip"

# uv bringt das passende Python mit. Es landet nur in unserem Ordner und ändert sonst nichts.
$env:UV_INSTALL_DIR = Join-Path $app "bin"
$env:UV_NO_MODIFY_PATH = "1"
$env:INSTALLER_PRINT_QUIET = "1"
Invoke-RestMethod https://github.com/astral-sh/uv/releases/download/0.13.10/uv-installer.ps1 | Invoke-Expression

$env:UV_CACHE_DIR = Join-Path $app "cache"
$env:UV_PYTHON_INSTALL_DIR = Join-Path $app "python"
$env:UV_PYTHON_PREFERENCE = "only-managed"
& (Join-Path $app "bin\uv.exe") tool run --quiet --refresh-package harness-device --python 3.12 `
  --from "harness-device @ $code#subdirectory=apps/device" harness-device install
if ($LASTEXITCODE -ne 0) { throw "Die Installation wurde abgebrochen." }
