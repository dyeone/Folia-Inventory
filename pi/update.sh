#!/usr/bin/env bash
# Bring the printer station's copy of the bridge up to date with GitHub.
# Runs as the thebae-bridge user before every bridge start (and so nightly).
# Any failure (no internet, GitHub down) leaves the current code in place.

set -euo pipefail
APP_DIR=${THEBAE_APP_DIR:-/opt/thebae-bridge}
BRANCH=$(cat "$APP_DIR/.git/thebae-branch" 2>/dev/null || echo main)

cd "$APP_DIR"
timeout 60 git fetch -q --depth 1 origin "$BRANCH"
before=$(git rev-parse HEAD)
git reset -q --hard FETCH_HEAD
after=$(git rev-parse HEAD)
if [ "$before" != "$after" ]; then
  echo "thebae-bridge updated: $(git log -1 --format='%h %s' | cut -c1-80)"
fi
