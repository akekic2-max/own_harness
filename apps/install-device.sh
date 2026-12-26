#!/bin/sh
# Installiert Agent und Oberfläche auf einem Mac oder Linux-Gerät. Derselbe Befehl aktualisiert und
# repariert. Adminrechte braucht er nicht, alles liegt in ~/.marketing-harness-app.
#
#   curl -fsSL https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.sh | sh
set -eu

# Alles in einer Funktion: Bricht der Download mittendrin ab, wird nichts halb ausgeführt.
main() {
  app="$HOME/.marketing-harness-app"
  code="https://github.com/akekic2-max/own_harness/archive/${HARNESS_REF:-main}.zip"

  # uv bringt das passende Python mit. Es landet nur in unserem Ordner und ändert sonst nichts.
  curl -LsSf https://github.com/astral-sh/uv/releases/download/0.13.10/uv-installer.sh |
    env UV_INSTALL_DIR="$app/bin" UV_NO_MODIFY_PATH=1 INSTALLER_PRINT_QUIET=1 sh

  UV_CACHE_DIR="$app/cache" UV_PYTHON_INSTALL_DIR="$app/python" UV_PYTHON_PREFERENCE=only-managed \
    "$app/bin/uv" tool run --quiet --refresh-package harness-device --python 3.12 \
    --from "harness-device @ $code#subdirectory=apps/device" harness-device install </dev/null
}

main
