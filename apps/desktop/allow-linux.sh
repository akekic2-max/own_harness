#!/bin/sh
# Einmalig nötig unter Ubuntu ab 24.04 und manchen anderen Systemen: Dort sperrt AppArmor den Schutz, mit
# dem Electron Webseiten vom Rest des Geräts trennt. Ohne diese Freigabe öffnet sich die Harness im Browser.
# Den Schutz abzuschalten wäre einfacher, aber unsicher.
set -eu

sudo tee /etc/apparmor.d/marketing-harness >/dev/null <<EOF
abi <abi/4.0>,
include <tunables/global>

profile marketing-harness "$HOME/.marketing-harness-app/versions/*/apps/desktop/node_modules/electron/dist/electron" flags=(unconfined) {
  userns,
}
EOF
sudo apparmor_parser -r /etc/apparmor.d/marketing-harness
