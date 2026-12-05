#!/usr/bin/env bash
# theBAE printer station — install (or update) the printer bridge on a
# Raspberry Pi running Raspberry Pi OS (64-bit).
#
# The Pi takes over printing from the Mac: the two D530 Pro label printers
# plug into the Pi, and the bridge on the Pi picks up every print job from
# theBAE (shipping labels, box and plant stickers) and prints it. No printer
# driver: the bridge turns each PDF into the printers' own language (TSPL).
#
# Easiest: from a Mac that has theBAE Bridge, run pi/setup-from-mac.sh — it
# brings the connection settings over and runs this for you. On the Pi itself:
#
#   curl -fsSL https://raw.githubusercontent.com/dyeone/theBAE-Inventory/main/pi/install.sh -o install.sh
#   sudo bash install.sh            (asks for the bridge token)
#
# Options:
#   --config FILE   take THEBAE_API_URL / BRIDGE_TOKEN from FILE, then delete it
#   --branch NAME   install from a branch other than main
#
# Safe to run again: it updates the code and keeps the settings.

set -euo pipefail

REPO_URL="https://github.com/dyeone/theBAE-Inventory.git"
BRANCH="main"
APP_DIR=/opt/thebae-bridge
CONF_DIR=/etc/thebae-bridge
CONF=$CONF_DIR/bridge.env
SVC_USER=thebae-bridge
DEFAULT_API_URL="https://app.thebae.live"
SETUP_FILE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --config) SETUP_FILE="${2:-}"; shift 2 ;;
    --branch) BRANCH="${2:-main}"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

step() { printf '\n→ %s\n' "$*"; }
fail() { printf '\n✗ %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "Run it with sudo:  sudo bash install.sh"
[ "$(uname -s)" = "Linux" ] || fail "This installer is for the Raspberry Pi (Linux)."

# ─── 1. Packages ────────────────────────────────────────────────────────────
step "Installing CUPS, poppler, git and Node.js (a few minutes the first time)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq cups poppler-utils git nodejs curl ca-certificates >/dev/null
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
[ "$NODE_MAJOR" -ge 18 ] || fail "Node.js $NODE_MAJOR is too old (need 18+). Update Raspberry Pi OS, then run this again."
systemctl enable --now cups >/dev/null 2>&1 || true
echo "  ✓ node $(node -v), $(pdftoppm -v 2>&1 | head -n 1)"

# ─── 2. Service user ────────────────────────────────────────────────────────
step "Creating the $SVC_USER service user"
if ! id "$SVC_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$APP_DIR" --no-create-home --shell /usr/sbin/nologin "$SVC_USER"
fi
# lp: may print; lpadmin: may re-enable a queue a USB hiccup disabled.
usermod -a -G lp,lpadmin "$SVC_USER"
echo "  ✓ $SVC_USER"

# ─── 3. Code ────────────────────────────────────────────────────────────────
step "Fetching the bridge ($BRANCH)"
# The checkout belongs to $SVC_USER; git refuses to work in another user's
# repository ("dubious ownership") unless told it's safe — as root here.
rgit() { git -c safe.directory="$APP_DIR" -C "$APP_DIR" "$@"; }
if [ -d "$APP_DIR/.git" ]; then
  rgit config remote.origin.fetch "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
  echo "$BRANCH" > "$APP_DIR/.git/thebae-branch"
else
  rm -rf "$APP_DIR"
  git clone -q --depth 1 --filter=blob:none --sparse --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
  rgit sparse-checkout set mac-app/bridge pi
  echo "$BRANCH" > "$APP_DIR/.git/thebae-branch"
fi
chown -R "$SVC_USER:$SVC_USER" "$APP_DIR"
runuser -u "$SVC_USER" -- env HOME="$APP_DIR" bash "$APP_DIR/pi/update.sh" || true
chmod 755 "$APP_DIR/pi/thebae-printers.sh" "$APP_DIR/pi/update.sh"
ln -sf "$APP_DIR/pi/thebae-printers.sh" /usr/local/bin/thebae-printers
echo "  ✓ $(rgit log -1 --format='%h %s' | cut -c1-70)"

# ─── 4. Settings ────────────────────────────────────────────────────────────
step "Writing settings ($CONF)"
mkdir -p "$CONF_DIR"
touch "$CONF"
chown root:"$SVC_USER" "$CONF"
chmod 640 "$CONF"   # holds the bridge token

conf_get() { sed -n "s/^$1=//p" "$CONF" | tail -n 1 | tr -d '"'"'"; }
conf_set() { # key value — replace the line or add it
  local tmp
  tmp=$(mktemp)
  grep -v "^$1=" "$CONF" > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  cat "$tmp" > "$CONF"
  rm -f "$tmp"
}
conf_default() { [ -n "$(conf_get "$1")" ] || conf_set "$1" "$2"; }
file_get() { sed -n "s/^$2=//p" "$1" | tail -n 1 | tr -d '"'"'"; }

if [ -n "$SETUP_FILE" ]; then
  [ -f "$SETUP_FILE" ] || fail "--config file not found: $SETUP_FILE"
  t=$(file_get "$SETUP_FILE" BRIDGE_TOKEN)
  u=$(file_get "$SETUP_FILE" THEBAE_API_URL)
  [ -n "$t" ] && conf_set BRIDGE_TOKEN "$t"
  [ -n "$u" ] && conf_set THEBAE_API_URL "$u"
  rm -f "$SETUP_FILE"
  unset t u
fi
if [ -z "$(conf_get BRIDGE_TOKEN)" ] && [ -n "${BRIDGE_TOKEN:-}" ]; then
  conf_set BRIDGE_TOKEN "$BRIDGE_TOKEN"
fi
if [ -z "$(conf_get BRIDGE_TOKEN)" ]; then
  { : </dev/tty; } 2>/dev/null || fail "No bridge token. Run pi/setup-from-mac.sh from a Mac that has theBAE Bridge, or run this in a terminal."
  printf '  Paste the bridge token (it stays hidden), then press Enter: ' >/dev/tty
  IFS= read -rs token </dev/tty
  printf '\n' >/dev/tty
  [ -n "$token" ] || fail "No token entered."
  conf_set BRIDGE_TOKEN "$token"
  unset token
fi
conf_default THEBAE_API_URL "$DEFAULT_API_URL"
conf_default BRIDGE_ROLE printer          # print jobs only — the phone stays on the Mac
conf_default PRINT_LANGUAGE tspl          # PDF → TSPL in the bridge, raw queues
conf_default PRINT_STATION 1              # the printer station: gets labels when they print only here
conf_default U2_URL off                   # no phone here
conf_default SHIPPING_PRINTER Shipping_label
conf_default LABEL_PRINTER Box_labels
conf_default SHIPPING_DENSITY 2           # darkness 2: dense labels don't stall half way
chown root:"$SVC_USER" "$CONF"
chmod 640 "$CONF"
echo "  ✓ role $(conf_get BRIDGE_ROLE), shipping → $(conf_get SHIPPING_PRINTER), stickers → $(conf_get LABEL_PRINTER)"

# ─── 5. Service ─────────────────────────────────────────────────────────────
step "Installing the thebae-bridge service"
cat > /etc/systemd/system/thebae-bridge.service <<EOF
[Unit]
Description=theBAE printer bridge (prints theBAE label jobs on the D530 printers)
Wants=network-online.target
After=network-online.target cups.service

[Service]
User=$SVC_USER
Group=$SVC_USER
SupplementaryGroups=lp lpadmin
Environment=HOME=$APP_DIR
EnvironmentFile=$CONF
WorkingDirectory=$APP_DIR/mac-app/bridge
# Pick up the latest bridge from GitHub on every start (failure = run what's here).
ExecStartPre=-/bin/bash $APP_DIR/pi/update.sh
ExecStart=/usr/bin/node index.js
Restart=always
RestartSec=5
TimeoutStartSec=120

[Install]
WantedBy=multi-user.target
EOF

# A nightly restart, so updates land without anyone touching the Pi.
cat > /etc/systemd/system/thebae-bridge-update.service <<'EOF'
[Unit]
Description=Restart the theBAE printer bridge to pick up updates

[Service]
Type=oneshot
ExecStart=/bin/systemctl restart thebae-bridge.service
EOF
cat > /etc/systemd/system/thebae-bridge-update.timer <<'EOF'
[Unit]
Description=Nightly theBAE printer bridge update

[Timer]
OnCalendar=*-*-* 04:30:00
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable thebae-bridge.service thebae-bridge-update.timer >/dev/null 2>&1
systemctl start thebae-bridge-update.timer
echo "  ✓ starts at boot, restarts if it stops, updates nightly at 4:30"

# ─── 6. Printers ────────────────────────────────────────────────────────────
step "Printers"
if lpstat -p Shipping_label >/dev/null 2>&1 && lpstat -p Box_labels >/dev/null 2>&1; then
  echo "  ✓ queues already set up (redo with: sudo thebae-printers)"
else
  thebae-printers || echo "  ⚠ printers not set up yet — plug them in, then run:  sudo thebae-printers"
fi

# ─── 7. Start + check ───────────────────────────────────────────────────────
step "Starting the bridge"
systemctl restart thebae-bridge.service
sleep 12
if ! systemctl is-active --quiet thebae-bridge.service; then
  journalctl -u thebae-bridge -n 20 --no-pager | sed -E 's/(BRIDGE_TOKEN=)[^ ]+/\1[hidden]/'
  fail "The bridge isn't running — see the log above."
fi
if journalctl -u thebae-bridge --since "-15s" --no-pager | grep -qiE 'poll error|unauthorized|invalid'; then
  journalctl -u thebae-bridge -n 10 --no-pager | sed -E 's/(BRIDGE_TOKEN=)[^ ]+/\1[hidden]/'
  fail "The bridge can't reach theBAE — check the token (run pi/setup-from-mac.sh again) and the Pi's internet."
fi
echo "  ✓ connected to $(conf_get THEBAE_API_URL)"

cat <<'EOF'

Done — this Pi now prints every theBAE label job.

  Live log:          journalctl -u thebae-bridge -f
  Printers:          lpstat -t
  Redo printers:     sudo thebae-printers
  Test labels:       sudo thebae-printers --test
  Restart bridge:    sudo systemctl restart thebae-bridge

Important: stop the Macs from taking print jobs. On the Mac with the phone,
set "This machine's role" to Palmstreet. On a Mac that only printed, stop
its bridge (don't set it to Palmstreet: with no phone it can't do phone jobs).
EOF
