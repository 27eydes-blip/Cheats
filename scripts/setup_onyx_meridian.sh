#!/usr/bin/env bash
# ONYX MERIDIAN: one-step setup and start on a Mac or Linux computer.
# Research and simulation tool only. Not investment advice. No profitability is implied or
# guaranteed. Trading involves risk, including loss of capital. Backtests are research tools,
# not proof of future performance.
#
# Usage:   bash setup_onyx_meridian.sh
# Safe to run again: it skips anything already done.
set -euo pipefail

REPO_URL="https://github.com/27eydes-blip/Cheats"
BRANCH="onyx-meridian-phase1"
DIR="${ONYX_DIR:-$HOME/onyx-meridian}"
AUTH_DB="$HOME/.onyx-meridian/auth.sqlite"

say()  { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
ask()  { local a; read -r -p "$1 " a </dev/tty || a=""; printf '%s' "$a"; }

# ---------------------------------------------------------------- 1. Python 3.13 and git
say "Checking for git and Python 3.13"
command -v git >/dev/null || { echo "git is not installed. Mac: run 'xcode-select --install'. Linux: install git with your package manager."; exit 1; }
PY=""
for c in python3.13 python3; do
  if command -v "$c" >/dev/null && "$c" -c 'import sys; sys.exit(0 if sys.version_info[:2] >= (3, 13) else 1)'; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "Python 3.13 or newer is needed (the project is tested on 3.13)."
  echo "  Mac:   install it from https://www.python.org/downloads/  (or: brew install python@3.13)"
  echo "  Linux: install python3.13 with your package manager"
  exit 1
fi
echo "Using $($PY --version) ($PY)"

# ---------------------------------------------------------------- 2. the code
if [ -d "$DIR/.git" ]; then
  say "Updating the code in $DIR"
  git -C "$DIR" fetch origin "$BRANCH"
  git -C "$DIR" checkout -q "$BRANCH"
  git -C "$DIR" merge --ff-only "origin/$BRANCH"
else
  say "Downloading the code into $DIR"
  git clone --branch "$BRANCH" --single-branch "$REPO_URL" "$DIR"
fi
cd "$DIR"

# ---------------------------------------------------------------- 3. libraries
say "Installing the tested library versions (a few minutes the first time)"
[ -d .venv ] || "$PY" -m venv .venv
# shellcheck disable=SC1091
source .venv/bin/activate
python -m pip install --quiet --upgrade pip
python -m pip install --quiet -r requirements.lock

# ---------------------------------------------------------------- 4. settings (.env)
say "Settings: user file at $AUTH_DB (outside the project)"
[ -f .env ] || cp .env.example .env
python - "$AUTH_DB" <<'PY'
import sys
from pathlib import Path
p, db = Path(".env"), sys.argv[1]
lines = [ln for ln in p.read_text().splitlines() if not ln.startswith("ONYX_AUTH_DB=")]
lines.append(f"ONYX_AUTH_DB={db}")
p.write_text("\n".join(lines) + "\n")
PY
chmod 600 .env

# ---------------------------------------------------------------- 5. your user
if python main.py users list 2>/dev/null | grep -q " operator "; then
  say "An operator user already exists (add more with: python main.py users add NAME --role viewer)"
else
  say "Create your sign-in (operator: can use the kill switch and approve simulated orders)"
  NAME=""
  while ! [[ "$NAME" =~ ^[A-Za-z0-9_.-]{1,64}$ ]]; do NAME="$(ask "Choose a username (letters, digits, . _ -):")"; done
  until python main.py users add "$NAME" --role operator </dev/tty; do echo "Try again."; done
fi

# ---------------------------------------------------------------- 6. data and results (optional)
if [ ! -f data/processed/GOOG.parquet ] || [ "$(ask 'Download the price data again? [y/N]')" = "y" ]; then
  if [ "$(ask 'Download the price data from Yahoo Finance now (a few minutes)? [Y/n]')" != "n" ]; then
    say "Downloading and validating price data"
    python main.py data || echo "WARNING: the GOOG/SPY/QQQ download failed; the dashboard will show 'not found' messages."
    python main.py data --universe || echo "WARNING: the 20-ticker download failed."
  fi
fi
if [ ! -f reports/phase4/phase4_results.json ]; then
  echo
  echo "The backtest results are not stored in GitHub, so the result pages start empty."
  echo "Re-creating them takes about 2 hours 20 minutes (Phase 4 ~16 min, Phase 5 ~2 h)."
  echo "Note: if Yahoo has revised its price history since the freeze, the frozen backtests"
  echo "refuse to run (the freeze check doing its job). The dashboard still works."
  if [ "$(ask 'Run them now? [y/N]')" = "y" ]; then
    say "Running the backtests (leave this window open)"
    { python main.py backtest && python main.py multiticker && python main.py validation-status \
      && python main.py report; } || echo "WARNING: a results step stopped; see the messages above."
  fi
fi

# ---------------------------------------------------------------- 7. daily update and launcher (optional)
if ! python main.py schedule status 2>/dev/null | grep -q INSTALLED; then
  echo
  echo "The Live (shadow) page updates once a day from new prices. A daily update can fetch them"
  echo "automatically after the US market close (it only downloads prices; nothing is traded)."
  if [ "$(ask 'Install the daily update on this computer? [Y/n]')" != "n" ]; then
    python main.py schedule install || echo "WARNING: could not install the daily update; use Refresh now on the Live page."
  fi
fi
if [ "$(uname)" = "Darwin" ] && [ ! -f "$HOME/Desktop/ONYX MERIDIAN.command" ]; then
  if [ "$(ask 'Put a double-click ONYX MERIDIAN launcher on your Desktop? [Y/n]')" != "n" ]; then
    cat > "$HOME/Desktop/ONYX MERIDIAN.command" <<LAUNCH
#!/bin/bash
# Starts the ONYX MERIDIAN dashboard and opens it in your browser. Close this window to stop it.
cd "$DIR" && source .venv/bin/activate
( sleep 5; open http://127.0.0.1:8501 ) &
exec python main.py serve
LAUNCH
    chmod +x "$HOME/Desktop/ONYX MERIDIAN.command"
    echo "Launcher created: double-click 'ONYX MERIDIAN' on your Desktop."
  fi
fi

# ---------------------------------------------------------------- 8. start
say "Starting the dashboard: open http://127.0.0.1:8501 and sign in (Ctrl+C to stop)"
echo "Next time, start it with:  cd $DIR && source .venv/bin/activate && python main.py serve"
exec python main.py serve
