#!/usr/bin/env bash
# Spielt auf dem Server eine Sicherung ein, zum Beispiel beim Umzug vom PC:
#   sudo bash /opt/marketing-harness/apps/restore.sh umzug.tar.gz
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo starten." >&2; exit 1; }
[ -f "${1:-}" ] || { echo "Datei nicht gefunden: ${1:-}" >&2; exit 1; }

# Der Agent startet in jedem Fall wieder, auch wenn die Sicherung nicht passt.
systemctl stop marketing-harness
trap 'systemctl start marketing-harness' EXIT

# Der eingeschränkte Benutzer bekommt eine eigene Kopie, denn fremde Ordner darf er nicht lesen.
copy="$(mktemp --suffix=.tar.gz)"
install -m 600 -o harness "$1" "$copy"
data="$(sed -n 's/^HARNESS_DATA_DIR=//p' /etc/marketing-harness.env)"
runuser -u harness -- env HARNESS_DATA_DIR="$data" \
  /opt/marketing-harness/apps/api/.venv/bin/harness-restore "$copy" || { rm -f "$copy"; exit 1; }
rm -f "$copy"
