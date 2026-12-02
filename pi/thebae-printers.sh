#!/usr/bin/env bash
# thebae-printers — find the Phomemo D530 Pro printers on USB and set up the
# two print queues the bridge prints to:
#
#   Shipping_label  → the 4×6 shipping-label printer
#   Box_labels      → the 2×1 sticker printer
#
# The queues are raw: the bridge turns every PDF into the printer's own
# language (TSPL) before it gets here, so no printer driver is needed. Each
# queue is tied to its printer's USB serial number, so it doesn't matter which
# USB port a printer is plugged into.
#
# Usage:  sudo thebae-printers          set up (or redo) the queues
#         sudo thebae-printers --test   just print a test label on each

set -euo pipefail

SHIP_Q=Shipping_label
LABEL_Q=Box_labels
CONF=/etc/thebae-bridge/bridge.env
APP_DIR=/opt/thebae-bridge

say()  { printf '%s\n' "$*"; }
fail() { printf '\n✗ %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "Run it with sudo:  sudo thebae-printers"

have_tty() { { : </dev/tty; } 2>/dev/null; }
ask() { # ask "question" → the answer, read from the keyboard even when piped
  local reply=""
  printf '%s' "$1" >/dev/tty
  IFS= read -r reply </dev/tty || true
  printf '%s' "$reply"
}

conf_get() { [ -f "$CONF" ] && sed -n "s/^$1=//p" "$CONF" | tail -n 1 | tr -d '"'"'" || true; }

test_label() { # queue size density
  say "  printing a $2 test label on $1 …"
  if ! node "$APP_DIR/pi/test-label.mjs" "$1" "$2" "${3:-}"; then
    say "  ⚠ the test label didn't go through — see: lpstat -t"
  fi
}

print_tests() {
  lpstat -p "$SHIP_Q"  >/dev/null 2>&1 && test_label "$SHIP_Q"  4x6 "$(conf_get SHIPPING_DENSITY)"
  lpstat -p "$LABEL_Q" >/dev/null 2>&1 && test_label "$LABEL_Q" 2x1 "$(conf_get LABEL_DENSITY)"
  return 0
}

if [ "${1:-}" = "--test" ]; then
  print_tests
  exit 0
fi

systemctl is-active --quiet cups || systemctl start cups

# USB printers whose name says D530 (lpinfo lists e.g.
# usb://Unknown/D530%20Pro?serial=Q750E63K7670006).
find_d530() {
  lpinfo --include-schemes usb -v 2>/dev/null \
    | awk '{print $2}' | grep -i 'd530' | sort -u || true
}
serial_of() { printf '%s' "$1" | sed -n 's/.*[?&]serial=\([^&]*\).*/\1/p'; }

make_queue() { # name uri description
  lpadmin -p "$1" -E -v "$2" -m raw -D "$3" -L "theBAE printer station" -o printer-is-shared=false 2>/dev/null \
    || lpadmin -p "$1" -E -v "$2" -D "$3" -L "theBAE printer station" -o printer-is-shared=false
  cupsenable "$1" 2>/dev/null || true
  cupsaccept "$1" 2>/dev/null || true
  say "  ✓ $1 → printer serial $(serial_of "$2")"
}

say "→ Looking for D530 Pro printers on USB"
mapfile -t FOUND < <(find_d530)
SHIP_URI=""
LABEL_URI=""

case "${#FOUND[@]}" in
  0)
    say "  Printers the Pi can see on USB:"
    lpinfo --include-schemes usb -v 2>/dev/null | sed 's/^/    /' || true
    fail "No D530 Pro found. Plug both printers into the Pi's USB ports, turn them on, then run:  sudo thebae-printers"
    ;;
  1)
    say "  Found one: serial $(serial_of "${FOUND[0]}")"
    have_tty || fail "Run this from a terminal so it can ask which printer that is:  sudo thebae-printers"
    while :; do
      a=$(ask "  Is it the 4×6 SHIPPING printer (s) or the 2×1 STICKER printer (l)? ")
      case "$a" in
        s|S) SHIP_URI=${FOUND[0]}; break ;;
        l|L) LABEL_URI=${FOUND[0]}; break ;;
      esac
    done
    ;;
  2)
    say "  Found two: serials $(serial_of "${FOUND[0]}") and $(serial_of "${FOUND[1]}")"
    have_tty || fail "Run this from a terminal so it can tell the two printers apart:  sudo thebae-printers"
    say "  To tell them apart:"
    ask "    1. Unplug the USB cable of the 2×1 STICKER printer (leave the 4×6 one in), then press Enter " >/dev/null
    NOW=()
    for _ in $(seq 1 15); do
      mapfile -t NOW < <(find_d530)
      [ "${#NOW[@]}" -eq 1 ] && break
      sleep 1
    done
    [ "${#NOW[@]}" -eq 1 ] || fail "Still seeing ${#NOW[@]} printers. Run  sudo thebae-printers  again and unplug only the sticker printer."
    SHIP_URI=${NOW[0]}
    for u in "${FOUND[@]}"; do [ "$u" != "$SHIP_URI" ] && LABEL_URI=$u; done
    ask "    2. Plug the sticker printer back in, then press Enter " >/dev/null
    for _ in $(seq 1 15); do
      mapfile -t NOW < <(find_d530)
      [ "${#NOW[@]}" -ge 2 ] && break
      sleep 1
    done
    [ "${#NOW[@]}" -ge 2 ] || say "  ⚠ the sticker printer isn't back yet — its queue is set up anyway and will print once it's plugged in"
    ;;
  *)
    fail "Found ${#FOUND[@]} D530 printers — this station expects two (4×6 + 2×1). Unplug the extras and run  sudo thebae-printers  again."
    ;;
esac

say "→ Setting up print queues"
[ -n "$SHIP_URI" ]  && make_queue "$SHIP_Q"  "$SHIP_URI"  "D530 Pro — 4x6 shipping labels"
[ -n "$LABEL_URI" ] && make_queue "$LABEL_Q" "$LABEL_URI" "D530 Pro — 2x1 stickers"

if have_tty; then
  a=$(ask "→ Print a test label on each printer now? [Y/n] ")
  case "$a" in n|N) ;; *) print_tests ;; esac
fi
say "Done. Check the queues any time with:  lpstat -t"
