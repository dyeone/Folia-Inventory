#!/usr/bin/env bash
# Set up (or update) the Folia printer station on a Raspberry Pi, from a Mac
# that has Folia Bridge installed. It takes the Folia connection settings
# from this Mac's Folia Bridge (the token is never shown), copies them to the
# Pi over SSH, and runs the Pi installer there.
#
#   curl -fsSL https://raw.githubusercontent.com/dyeone/Folia-Inventory/main/pi/setup-from-mac.sh | bash -s -- <user>@<pi-name>.local
#
# e.g. ... | bash -s -- folia@folia-printer.local
# It asks for the Pi's password (the one set in Raspberry Pi Imager).
# FOLIA_BRANCH=<branch> installs a branch other than main.

set -euo pipefail

TARGET="${1:-}"
BRANCH="${FOLIA_BRANCH:-main}"
RAW="https://raw.githubusercontent.com/dyeone/Folia-Inventory/$BRANCH/pi/install.sh"

fail() { printf '\n✗ %s\n' "$*" >&2; exit 1; }

[ -n "$TARGET" ] || fail "Say which Pi:  bash setup-from-mac.sh <user>@<pi-name>.local"
[ "$(uname -s)" = "Darwin" ] || fail "Run this on a Mac that has Folia Bridge."

# The Mac app keeps its own settings in bridge.env; a fresh install runs on the
# settings baked into the app. Same order the bridge itself uses.
CFG="$HOME/Library/Application Support/folia-bridge-mac/bridge.env"
BUILTIN="/Applications/Folia Bridge.app/Contents/Resources/bridge/builtin.env"
setting() {
  local f v
  for f in "$CFG" "$BUILTIN"; do
    [ -f "$f" ] || continue
    v=$(sed -n "s/^$1=//p" "$f" | tail -n 1 | tr -d '"'"'")
    if [ -n "$v" ]; then printf '%s' "$v"; return 0; fi
  done
  return 0
}
TOKEN=$(setting BRIDGE_TOKEN)
API_URL=$(setting FOLIA_API_URL)
[ -n "$TOKEN" ] || fail "No Folia Bridge settings on this Mac. Run this on the Mac that runs Folia Bridge."

# One SSH connection for both steps, so the Pi's password is asked once.
CTL="$HOME/.ssh/folia-setup-%C"
mkdir -p "$HOME/.ssh"
SSH=(ssh -o ControlMaster=auto -o "ControlPath=$CTL" -o ControlPersist=300 -o StrictHostKeyChecking=accept-new)

echo "→ Connecting to $TARGET"
# 1. Hand over the settings (private file, deleted by the installer).
printf 'FOLIA_API_URL=%s\nBRIDGE_TOKEN=%s\n' "${API_URL:-https://folia-inventory.vercel.app}" "$TOKEN" \
  | "${SSH[@]}" "$TARGET" 'umask 077; cat > ~/.folia-bridge-setup.env'
unset TOKEN

# 2. Run the installer with a terminal, so it can ask about the printers.
#    </dev/tty: when this script arrives through `curl | bash`, stdin is the
#    script itself — the keyboard has to come from the terminal.
"${SSH[@]}" -t "$TARGET" \
  "curl -fsSL '$RAW' -o /tmp/folia-install.sh && sudo bash /tmp/folia-install.sh --branch '$BRANCH' --config \"\$HOME/.folia-bridge-setup.env\"" </dev/tty

"${SSH[@]}" -O exit "$TARGET" </dev/null 2>/dev/null || true
