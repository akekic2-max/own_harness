#!/usr/bin/env bash
# Das Update hinter dem Knopf in den Einstellungen, für den Agent auf einem Server. install.sh
# richtet dafür den Dienst marketing-harness-update ein.
set -euo pipefail

APP=/opt/marketing-harness

# Meldet der App, welche Version läuft und wie weit das Update ist.
report() {
  local phase="$1" error="${2:-}"
  install -d -m 755 "$(dirname "$HARNESS_UPDATE_STATUS")"
  printf '{"version":"%s","date":"%s","phase":"%s","error":%s}\n' \
    "$(git -C "$APP" rev-parse HEAD)" "$(git -C "$APP" log -1 --format=%cI)" "$phase" \
    "$([ -n "$error" ] && printf '"%s"' "$error" || echo null)" >"$HARNESS_UPDATE_STATUS.new"
  mv "$HARNESS_UPDATE_STATUS.new" "$HARNESS_UPDATE_STATUS"
}

# Ein Neustart würde eine laufende Antwort abbrechen. Länger als 15 Minuten wartet das Update nicht.
wait_for_bots() {
  for _ in $(seq 180); do
    curl -fs --noproxy '*' "http://$HARNESS_HOST:$HARNESS_PORT/api/health" |
      grep -q '"busy":true' || return 0
    sleep 5
  done
}

# Holt immer das neueste Installationsskript, denn nur das kennt alle Schritte der neuen Version.
install_newest() {
  local script
  script="$(mktemp)"
  curl -fsSL -o "$script" \
    "https://raw.githubusercontent.com/akekic2-max/own_harness/$HARNESS_REF/apps/install.sh" &&
    HARNESS_PHASE=restarting bash "$script"
}

# Python liegt neben dem Agent, damit auch der eingeschränkte Benutzer es ausführen darf.
sync_python() {
  UV_PYTHON_INSTALL_DIR="$APP/.python" uv sync -q --frozen --no-dev --directory "$APP/apps/$1"
}

# Der Agent selbst, ohne Oberfläche.
build_agent() {
  sync_python api
}

# Node.js kommt als Python-Paket aus apps/device, wie auf einem eigenen Gerät. npm-Pakete rufen selbst
# „node“ auf und müssen genau diese Version finden.
# Gebaut wird in einem eigenen Ordner: Geht dabei etwas schief, läuft die bisherige Oberfläche unberührt weiter.
# Die Schritte hängen an „&&“, weil „set -e“ beim Zurückgehen nach einem gescheiterten Update nicht gilt.
build_web() {
  export PATH="$APP/apps/device/.venv/bin:$PATH" NEXT_TELEMETRY_DISABLED=1
  sync_python device &&
    rm -rf "$APP/.web-new" &&
    cp -R "$APP/apps/web" "$APP/.web-new" &&
    cd "$APP/.web-new" &&
    npm ci --include=dev --no-audit --no-fund --loglevel=error &&
    node node_modules/next/dist/bin/next build &&
    rm -rf "$APP/.web" &&
    mv "$APP/.web-new" "$APP/.web"
}

# Nach einem gescheiterten Update läuft wieder die Version von vorher.
go_back() {
  git -C "$APP" reset -q --hard "$1"
  build_agent
  wait_for_bots
  systemctl restart marketing-harness.service
  # Vor der Handy-App gab es auf dem Server keine Oberfläche.
  if systemctl is-enabled -q marketing-harness-web.service 2>/dev/null; then
    build_web >/dev/null
    systemctl restart marketing-harness-web.service
  fi
}

run() {
  rm -f "$HARNESS_UPDATE_REQUEST"
  local previous
  previous="$(git -C "$APP" rev-parse HEAD)"
  report waiting
  wait_for_bots
  report preparing
  if systemctl start marketing-harness-backup.service && install_newest; then
    report idle
    return
  fi
  go_back "$previous" || true
  report idle "Das Update ist fehlgeschlagen. Die bisherige Version läuft weiter."
}

# Das Update tauscht auch diese Datei aus. „exit“ in derselben Zeile sorgt dafür, dass danach nichts
# aus der neuen Datei gelesen wird.
"$@"; exit
