#!/bin/sh
# Start a field soak on a real office PC (Linux or macOS). Run as root, AFTER Sentinel is installed and set up.
#   sudo sh tools/field-soak.sh "front desk PC"
# What it does: checks the install, makes sure the scheduler service (which takes the samples) is running,
# starts the soak, and prints the checklist from docs/sentinel/FIELD-SOAK.md. It changes nothing else.
set -eu
LABEL="${1:-$(hostname)}"
SENTINEL="${SENTINEL:-sentinel}"
if ! command -v "$SENTINEL" >/dev/null 2>&1; then
  echo "sentinel is not on PATH (set SENTINEL=/path/to/sentinel)"; exit 1
fi
if [ "$(id -u)" != 0 ]; then
  echo "run as root (the services run as root; the soak must read their data folder)"; exit 1
fi
echo "== sentinel doctor"
"$SENTINEL" doctor || echo "(doctor reported problems: fix FAILs before trusting the soak; WARNs are recorded)"
echo "== starting the soak: $LABEL"
rc=0
"$SENTINEL" soak start --label "$LABEL" --days 14 || rc=$?
if [ "$rc" = 5 ]; then  # started, but the scheduler service (which takes the samples) is not running
  echo "installing the scheduler service"
  "$SENTINEL" service install --scheduler
  sleep 60
  "$SENTINEL" soak status
elif [ "$rc" != 0 ]; then
  exit "$rc"
fi
"$SENTINEL" soak note "started by tools/field-soak.sh on $(uname -sr)"
cat <<'TXT'

Soak running. Over the next 14+ days (details: docs/sentinel/FIELD-SOAK.md):
  day 1    sudo sentinel soak crash-test --service canary-watcher --yes
           sudo sentinel soak crash-test --service scheduler --yes
  day 2-3  restart the PC once; put it to sleep overnight once (laptops: close the lid)
  daily    sentinel alerts list   ->  sudo sentinel soak label <id> real|false --note "..."
  any time sudo sentinel soak status
  any time sudo sentinel soak note "Windows/macOS/apt updates installed"
  day 14+  sudo sentinel soak stop && sudo sentinel soak report
TXT
