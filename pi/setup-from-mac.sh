#!/usr/bin/env bash
# Set up (or update) the theBAE printer station on a Raspberry Pi, from a Mac
# that has theBAE Bridge installed. It takes the theBAE connection settings
# from this Mac's theBAE Bridge (the token is never shown), copies them to the
# Pi over SSH, and runs the Pi installer there.
#
#   curl -fsSL https://raw.githubusercontent.com/dyeone/theBAE-Inventory/main/pi/setup-from-mac.sh | bash -s -- <user>@<pi-name>.local
#
# e.g. ... | bash -s -- bae@thebae-printer.local
# It asks for the Pi's password (the one set in Raspberry Pi Imager).
# THEBAE_BRANCH=<branch> installs a branch other than main.

set -euo pipefail

TARGET="${1:-}"
BRANCH="${THEBAE_BRANCH:-main}"
RAW="https://raw.githubusercontent.com/dyeone/theBAE-Inventory/$BRANCH/pi/install.sh"

fail() { printf '\n✗ %s\n' "$*" >&2; exit 1; }

[ -n "$TARGET" ] || fail "Say which Pi:  bash setup-from-mac.sh <user>@<pi-name>.local"
[ "$(uname -s)" = "Darwin" ] || fail "Run this on a Mac that has theBAE Bridge."

# The Mac app keeps its own settings in bridge.env; a fresh install runs on the
# settings baked into the app. Same order the bridge itself uses. Macs that
# haven't taken the theBAE Bridge update yet still have the Folia-era folder,
# app name and FOLIA_API_URL key, so those are read too.
CFGS=(
  "$HOME/Library/Application Support/thebae-bridge-mac/bridge.env"
  "$HOME/Library/Application Support/folia-bridge-mac/bridge.env"
  "/Applications/theBAE Bridge.app/Contents/Resources/bridge/builtin.env"
  "/Applications/Folia Bridge.app/Contents/Resources/bridge/builtin.env"
)
setting() { # setting KEY [LEGACY_KEY]
  local f k v
  for f in "${CFGS[@]}"; do
    [ -f "$f" ] || continue
    for k in "$@"; do
      v=$(sed -n "s/^$k=//p" "$f" | tail -n 1 | tr -d '"'"'")
      if [ -n "$v" ]; then printf '%s' "$v"; return 0; fi
    done
  done
  return 0
}
TOKEN=$(setting BRIDGE_TOKEN)
API_URL=$(setting THEBAE_API_URL FOLIA_API_URL)
# The old web address still works, but new installs use the new one.
[ "$API_URL" = "https://folia-inventory.vercel.app" ] && API_URL="https://thebae-inventory.vercel.app"
[ -n "$TOKEN" ] || fail "No theBAE Bridge settings on this Mac. Run this on the Mac that runs theBAE Bridge."

# One SSH connection for both steps, so the Pi's password is asked once.
CTL="$HOME/.ssh/thebae-setup-%C"
mkdir -p "$HOME/.ssh"
SSH=(ssh -o ControlMaster=auto -o "ControlPath=$CTL" -o ControlPersist=300 -o StrictHostKeyChecking=accept-new)

echo "→ Connecting to $TARGET"
# 1. Hand over the settings (private file, deleted by the installer).
printf 'THEBAE_API_URL=%s\nBRIDGE_TOKEN=%s\n' "${API_URL:-https://thebae-inventory.vercel.app}" "$TOKEN" \
  | "${SSH[@]}" "$TARGET" 'umask 077; cat > ~/.thebae-bridge-setup.env'
unset TOKEN

# 2. Run the installer with a terminal, so it can ask about the printers.
#    </dev/tty: when this script arrives through `curl | bash`, stdin is the
#    script itself — the keyboard has to come from the terminal.
"${SSH[@]}" -t "$TARGET" \
  "curl -fsSL '$RAW' -o /tmp/thebae-install.sh && sudo bash /tmp/thebae-install.sh --branch '$BRANCH' --config \"\$HOME/.thebae-bridge-setup.env\"" </dev/tty

"${SSH[@]}" -O exit "$TARGET" </dev/null 2>/dev/null || true
