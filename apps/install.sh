#!/usr/bin/env bash
# Installiert den Agent auf einem Server mit Ubuntu oder Debian. Derselbe Befehl aktualisiert ihn
# später auch; Daten, Name und Zugangscode bleiben dabei erhalten.
#
#   curl -fsSL https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install.sh | sudo bash
#
# HARNESS_REF installiert einen anderen Stand als main. HARNESS_HOST setzt eine eigene Adresse, dann
# wird Tailscale nicht gebraucht.
set -euo pipefail

REPO="${HARNESS_REPO:-https://github.com/akekic2-max/own_harness}"
REF="${HARNESS_REF:-main}"
APP=/opt/marketing-harness
DATA=/var/lib/marketing-harness
BACKUPS=/var/backups/marketing-harness
CONFIG=/etc/marketing-harness.env
UPDATE_REQUEST="$DATA/update-request"
UPDATE_STATUS=/var/lib/marketing-harness-update/status.json
PORT=8000
WEB_PORT=3000

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\nAbgebrochen: %s\n' "$*" >&2; exit 1; }

check_system() {
  [ "$(id -u)" = 0 ] || fail "Bitte mit sudo starten."
  command -v apt-get >/dev/null || fail "Es wird Ubuntu oder Debian gebraucht."
  command -v systemctl >/dev/null || fail "Es wird ein System mit systemd gebraucht."
}

install_tools() {
  say "Benötigte Programme"
  apt-get update -qq
  apt-get install -y -qq git curl ca-certificates >/dev/null
  command -v uv >/dev/null ||
    curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh
}

# Der Agent ist nur im privaten Tailscale-Netz erreichbar, nie über das offene Internet.
find_address() {
  if [ -n "${HARNESS_HOST:-}" ]; then
    ADDRESS="$HARNESS_HOST"
    return
  fi
  if ! command -v tailscale >/dev/null; then
    say "Tailscale"
    curl -fsSL https://tailscale.com/install.sh | sh
  fi
  if ! tailscale ip -4 >/dev/null 2>&1; then
    say "Öffne den folgenden Link und melde den Server in deinem Tailscale-Netz an."
    tailscale up
  fi
  ADDRESS="$(tailscale ip -4 | head -n 1)"
}

install_app() {
  say "Agent"
  id harness >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin harness
  if [ -d "$APP/.git" ]; then
    git -C "$APP" fetch -q --depth 1 origin "$REF"
    git -C "$APP" reset -q --hard FETCH_HEAD
  else
    git clone -q --depth 1 --branch "$REF" "$REPO" "$APP"
  fi
  bash "$APP/apps/update.sh" build_agent
}

# Tailscale behält die Adresse auch nach einem Neustart. Zugemacht wird sie nur, wenn sie zu
# diesem Port führt.
close_phone_address() {
  # Andere Adressen in „tailscale serve“ gehören jemand anderem und bleiben, wie sie sind.
  if tailscale serve status 2>/dev/null | sed -n '/^https:.*:8443/,/^$/p' |
    grep -E "127\.0\.0\.1:$WEB_PORT(/|$)" >/dev/null; then
    tailscale serve --https=8443 --yes off || echo "Schließe sie bitte selbst: tailscale serve --https=8443 off"
  fi
}

# Die Oberfläche läuft auf dem Server nur für Handys. Klappt etwas davon nicht, etwa weil der Arbeitsspeicher
# nicht reicht, arbeitet der Agent trotzdem. Hat jemand eine eigene Adresse außerhalb von Tailscale gewählt,
# gibt es keine fürs Handy.
install_phone() {
  say "Oberfläche fürs Handy"
  PHONE_URL="" PHONE_PROBLEM="" WEB_READY=""
  # Ein fremdes Programm an diesem Port wäre sonst im ganzen Tailscale-Netz zu sehen. Ob es eines gibt, zeigt
  # sich, wenn die eigene Oberfläche kurz steht.
  systemctl stop marketing-harness-web.service 2>/dev/null || true
  if (: </dev/tcp/127.0.0.1/$WEB_PORT) 2>/dev/null; then
    PHONE_PROBLEM="Port $WEB_PORT ist schon von einem anderen Programm belegt."
    close_phone_address
    return
  fi
  systemctl start marketing-harness-web.service 2>/dev/null || true
  if ! bash "$APP/apps/update.sh" build_web >/dev/null; then
    PHONE_PROBLEM="Die Oberfläche ließ sich nicht bauen."
    # Nach einem Update läuft dann die bisherige weiter.
    [ -d "$APP/.web" ] || return 0
  fi
  WEB_READY=yes
  [ "$ADDRESS" = "$(tailscale ip -4 2>/dev/null | head -n 1)" ] || return 0
  PHONE_URL="$(HARNESS_HOST="$ADDRESS" HARNESS_PORT="$PORT" HARNESS_WEB_PORT="$WEB_PORT" \
    "$APP/apps/api/.venv/bin/harness-phone" 2>&1)" || { PHONE_PROBLEM="$PHONE_URL" PHONE_URL=""; }
}

# Name und Zugangscode entstehen nur beim ersten Mal.
write_config() {
  if [ ! -f "$CONFIG" ]; then
    local name="${HARNESS_ADMIN_NAME:-}"
    # Das Skript kommt über die Standardeingabe, deshalb liest die Frage direkt vom Terminal.
    [ -n "$name" ] || read -r -p "Wie heißt du? " name </dev/tty
    # Anführungszeichen und Umbrüche würden die Datei beschädigen.
    name="$(printf '%s' "$name" | tr -d '"\\\n')"
    [ -n "$name" ] || fail "Ohne Namen geht es nicht."
    install -m 600 /dev/null "$CONFIG"
    {
      echo "HARNESS_ADMIN_NAME=\"$name\""
      echo "HARNESS_ACCESS_CODE=$(head -c 24 /dev/urandom | base64 | tr '+/' '-_')"
      echo "HARNESS_DATA_DIR=$DATA/daten"
      echo "HARNESS_PORT=$PORT"
    } >>"$CONFIG"
  fi
  # Diese Angaben gelten immer so, wie sie zuletzt installiert wurden.
  sed -i -E '/^HARNESS_(HOST|REF|PHONE_URL|UPDATE_REQUEST|UPDATE_STATUS)=/d' "$CONFIG"
  {
    echo "HARNESS_HOST=$ADDRESS"
    echo "HARNESS_REF=$REF"
    echo "HARNESS_PHONE_URL=$PHONE_URL"
    echo "HARNESS_UPDATE_REQUEST=$UPDATE_REQUEST"
    echo "HARNESS_UPDATE_STATUS=$UPDATE_STATUS"
  } >>"$CONFIG"
}

# systemd startet den Agent nach einem Neustart oder Absturz wieder. Er darf nur in seinen
# Datenordner schreiben.
write_services() {
  cat >/etc/systemd/system/marketing-harness.service <<UNIT
[Unit]
Description=Marketing Harness
Wants=network-online.target
After=network-online.target tailscaled.service
StartLimitIntervalSec=0

[Service]
User=harness
EnvironmentFile=$CONFIG
ExecStart=$APP/apps/api/.venv/bin/harness-api
Restart=always
RestartSec=5
TimeoutStopSec=20
StateDirectory=marketing-harness
StateDirectoryMode=0700
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
UNIT
  # Die Oberfläche ist nur auf dem Server selbst erreichbar, den Weg zum Handy öffnet Tailscale.
  cat >/etc/systemd/system/marketing-harness-web.service <<UNIT
[Unit]
Description=Marketing Harness: Oberfläche fürs Handy
After=network.target
StartLimitIntervalSec=0

[Service]
User=harness
WorkingDirectory=$APP/.web
Environment=NEXT_TELEMETRY_DISABLED=1
ExecStart=$(echo "$APP"/apps/device/.venv/lib/python3*/site-packages/nodejs_wheel/bin/node) node_modules/next/dist/bin/next start -H 127.0.0.1 -p $WEB_PORT
Restart=always
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
UNIT
  cat >/etc/systemd/system/marketing-harness-backup.service <<UNIT
[Unit]
Description=Marketing Harness: Sicherung

[Service]
Type=oneshot
User=harness
EnvironmentFile=$CONFIG
ExecStart=$APP/apps/api/.venv/bin/harness-backup $BACKUPS
UNIT
  cat >/etc/systemd/system/marketing-harness-backup.timer <<UNIT
[Unit]
Description=Marketing Harness: tägliche Sicherung

[Timer]
OnCalendar=*-*-* 02:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  # Der Agent darf sich nicht selbst ändern. Er legt nur eine Datei als Wunsch ab, das Update macht
  # dann dieser Dienst. Was in der Datei steht, spielt keine Rolle.
  cat >/etc/systemd/system/marketing-harness-update.path <<UNIT
[Unit]
Description=Marketing Harness: wartet auf den Update-Knopf

[Path]
PathExists=$UPDATE_REQUEST

[Install]
WantedBy=multi-user.target
UNIT
  cat >/etc/systemd/system/marketing-harness-update.service <<UNIT
[Unit]
Description=Marketing Harness: Update

[Service]
Type=oneshot
EnvironmentFile=$CONFIG
Environment=HOME=/root
ExecStart=/bin/bash $APP/apps/update.sh run
UNIT
  install -d -m 700 -o harness -g harness "$BACKUPS"
  systemctl daemon-reload
  systemctl enable -q marketing-harness.service marketing-harness-backup.timer
  systemctl restart marketing-harness.service
  if [ -n "$WEB_READY" ]; then
    systemctl enable -q marketing-harness-web.service
    systemctl restart marketing-harness-web.service
  fi
  systemctl start marketing-harness-backup.timer
  systemctl enable -q --now marketing-harness-update.path
}

wait_until_ready() {
  say "Start"
  for _ in $(seq 30); do
    curl -fs --noproxy '*' "http://$ADDRESS:$PORT/api/health" >/dev/null && return
    sleep 1
  done
  journalctl -u marketing-harness -n 20 --no-pager >&2 || true
  fail "Der Agent antwortet nicht."
}

show_result() {
  say "Fertig. Trag das in der Oberfläche unter „Auf einem Server“ ein:"
  echo "  Adresse:     $ADDRESS"
  echo "  Zugangscode: $(sed -n 's/^HARNESS_ACCESS_CODE=//p' "$CONFIG")"
  echo
  if [ -n "$PHONE_URL" ]; then
    echo "Für Handy und weitere PCs: $PHONE_URL"
    echo "Den QR-Code fürs Handy findest du in den Einstellungen unter „Handy“. Auf einem PC reicht nur die App,"
    echo "der Befehl dafür steht in der README unter „Nur die App“."
  fi
  if [ -n "$PHONE_PROBLEM" ]; then
    echo "Die Handy-App ist noch nicht auf dem neuesten Stand: $PHONE_PROBLEM"
    echo "Behebe das und führe den Installationsbefehl dann noch einmal aus."
  fi
  echo
  echo "Hast du den Code in der App erneuert, gilt nur noch der neue."
  echo "Der Code ist der des Admins. Dein Team lädst du in den Einstellungen unter „Team“ ein."
}

# Alles in einer Funktion: Bricht der Download mittendrin ab, wird nichts halb ausgeführt.
main() {
  check_system
  install_tools
  find_address
  install_app
  install_phone
  write_config
  # Ab hier fehlt nur noch der Neustart. Inzwischen kann ein Bot wieder angefangen haben.
  HARNESS_HOST="$ADDRESS" HARNESS_PORT="$PORT" bash "$APP/apps/update.sh" wait_for_bots
  HARNESS_UPDATE_STATUS="$UPDATE_STATUS" bash "$APP/apps/update.sh" report "${HARNESS_PHASE:-idle}"
  write_services
  wait_until_ready
  show_result
}

main "$@"; exit
