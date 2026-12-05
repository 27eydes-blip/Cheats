#!/bin/sh
# Gleyde Sentinel installer for Linux and macOS.
#
#   sudo sh install.sh gleyde-sentinel-<version>-<platform>.tar.gz          install (asks before setup)
#   sudo sh install.sh ARCHIVE --setup                                       install, then run `sentinel setup`
#   sudo sh install.sh ARCHIVE --answers answers.toml                        scripted: setup --non-interactive
#   sudo sh install.sh --uninstall                                           remove services and program files
#
# The archive's SHA-256 is checked against ARCHIVE's .sha256 file (or --sha256 FILE) BEFORE
# anything is extracted. Nothing is downloaded. The program goes in $PREFIX (default
# /opt/gleyde-sentinel); config and state live in $STATE (default /var/lib/gleyde-sentinel on
# Linux, /Library/Application Support/Gleyde Sentinel on macOS). Uninstall keeps $STATE: it holds
# the quarantine vault and history. Delete it yourself once you are sure you do not need them.
set -eu

PREFIX=/opt/gleyde-sentinel
BINDIR=/usr/local/bin
case "$(uname -s)" in
  Darwin) STATE="/Library/Application Support/Gleyde Sentinel" ;;
  *)      STATE=/var/lib/gleyde-sentinel ;;
esac
ARCHIVE=""
SUMFILE=""
MODE=install
RUN_SETUP=ask
ANSWERS=""
SERVICES=1

die() { echo "install.sh: $*" >&2; exit 1; }
usage() { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --uninstall) MODE=uninstall ;;
    --setup) RUN_SETUP=yes ;;
    --no-setup) RUN_SETUP=no ;;
    --answers) shift; [ $# -gt 0 ] || die "--answers needs a file"; ANSWERS=$1; RUN_SETUP=yes ;;
    --no-services) SERVICES=0 ;;
    --sha256) shift; [ $# -gt 0 ] || die "--sha256 needs a file"; SUMFILE=$1 ;;
    --prefix) shift; [ $# -gt 0 ] || die "--prefix needs a folder"; PREFIX=$1 ;;
    --bindir) shift; [ $# -gt 0 ] || die "--bindir needs a folder"; BINDIR=$1 ;;
    --state) shift; [ $# -gt 0 ] || die "--state needs a folder"; STATE=$1 ;;
    -h|--help) usage 0 ;;
    -*) echo "unknown option: $1" >&2; usage 2 ;;
    *) [ -z "$ARCHIVE" ] || die "only one archive, please"; ARCHIVE=$1 ;;
  esac
  shift
done

CONFIG="$STATE/sentinel.toml"
EXE="$PREFIX/sentinel"

# ---------------------------------------------------------------- uninstall
if [ "$MODE" = uninstall ]; then
  if [ -x "$EXE" ]; then
    export GLEYDE_SENTINEL_CONFIG="$CONFIG"
    for kind in "" "--scheduler" "--file-watcher"; do
      for scope in --system --user; do
        # shellcheck disable=SC2086
        "$EXE" service uninstall $scope $kind >/dev/null 2>&1 || true
      done
    done
    echo "services removed (any that were installed)"
  fi
  if [ -L "$BINDIR/sentinel" ] || { [ -f "$BINDIR/sentinel" ] && grep -q "Gleyde Sentinel launcher" "$BINDIR/sentinel" 2>/dev/null; }; then
    rm -f "$BINDIR/sentinel"
  fi
  if [ -f "$PREFIX/.gleyde-sentinel-install" ]; then
    rm -rf "$PREFIX"
    echo "removed $PREFIX"
  elif [ -e "$PREFIX" ]; then
    die "$PREFIX does not look like a Gleyde Sentinel install (no marker file); not deleting it"
  fi
  echo "kept $STATE (config, quarantine vault, history). Remove it yourself when you no longer need it."
  exit 0
fi

# ---------------------------------------------------------------- install
[ -n "$ARCHIVE" ] || usage 2
[ -f "$ARCHIVE" ] || die "no such archive: $ARCHIVE"
if [ -z "$SUMFILE" ]; then
  SUMFILE="${ARCHIVE%.tar.gz}.sha256"
fi
[ -f "$SUMFILE" ] || die "checksum file not found: $SUMFILE (pass --sha256 FILE). Refusing to install unverified files."

expected=$(awk 'NR==1 {print tolower($1)}' "$SUMFILE")
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$ARCHIVE" | awk '{print tolower($1)}')
elif command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 256 "$ARCHIVE" | awk '{print tolower($1)}')
else
  die "neither sha256sum nor shasum is available to verify the archive"
fi
case "$expected" in
  *[!0-9a-f]*|"") die "checksum file $SUMFILE is not a SHA-256 digest" ;;
esac
[ "${#expected}" -eq 64 ] || die "checksum file $SUMFILE is not a SHA-256 digest"
if [ "$expected" != "$actual" ]; then
  die "CHECKSUM MISMATCH: expected $expected, got $actual. Do not install this file."
fi
echo "checksum OK: $actual"

if [ -e "$PREFIX" ] && [ ! -f "$PREFIX/.gleyde-sentinel-install" ]; then
  die "$PREFIX exists and is not a Gleyde Sentinel install; choose another --prefix"
fi

TMP=$(mktemp -d "${TMPDIR:-/tmp}/gleyde-install.XXXXXX")
trap 'rm -rf "$TMP"' EXIT INT TERM
# --no-same-owner: never keep the owner recorded in the archive (see the chown below).
tar --no-same-owner -xzf "$ARCHIVE" -C "$TMP"
[ -x "$TMP/gleyde-sentinel/sentinel" ] || die "archive does not contain gleyde-sentinel/sentinel"
if [ "$(uname -s)" = Darwin ]; then
  # Unsigned download: clear the quarantine flag on the verified files so Gatekeeper lets them run.
  xattr -dr com.apple.quarantine "$TMP/gleyde-sentinel" 2>/dev/null || true
fi

mkdir -p "$(dirname "$PREFIX")"
if [ -d "$PREFIX" ]; then
  rm -rf "$PREFIX.old"
  mv "$PREFIX" "$PREFIX.old"
fi
mv "$TMP/gleyde-sentinel" "$PREFIX"
rm -rf "$PREFIX.old"
echo "$actual  $(basename "$ARCHIVE")" > "$PREFIX/.gleyde-sentinel-install"
chmod -R go-w "$PREFIX"
if [ "$(id -u)" = 0 ]; then
  # The root services run this program: no other account may own any of it.
  chown -R 0:0 "$PREFIX"
fi

mkdir -p "$BINDIR" "$STATE"
chmod 700 "$STATE"
cat > "$BINDIR/sentinel" <<EOF
#!/bin/sh
# Gleyde Sentinel launcher (written by install.sh; removed by install.sh --uninstall)
: "\${GLEYDE_SENTINEL_CONFIG:=$CONFIG}"
export GLEYDE_SENTINEL_CONFIG
exec "$EXE" "\$@"
EOF
chmod 755 "$BINDIR/sentinel"
echo "installed $("$EXE" --version) in $PREFIX; command: $BINDIR/sentinel"

if [ "$SERVICES" = 0 ]; then
  NS="--no-services"
else
  NS=""
fi
if [ "$RUN_SETUP" = ask ]; then
  if [ -f "$CONFIG" ]; then
    RUN_SETUP=no
  elif [ -t 0 ]; then
    printf 'Run the setup wizard now? [Y/n] '
    read -r reply || reply=n
    case "$reply" in n*|N*) RUN_SETUP=no ;; *) RUN_SETUP=yes ;; esac
  else
    RUN_SETUP=no
  fi
fi
if [ "$RUN_SETUP" = yes ]; then
  if [ -n "$ANSWERS" ]; then
    # shellcheck disable=SC2086
    "$EXE" --config "$CONFIG" setup --non-interactive --answers "$ANSWERS" $NS
  else
    # shellcheck disable=SC2086
    "$EXE" --config "$CONFIG" setup $NS
  fi
elif [ -f "$CONFIG" ] && [ "$SERVICES" = 1 ]; then
  # Upgrade: the services point at $EXE, which was replaced in place. A plain re-install does not restart a
  # running unit (seen on real systems in Phase 3D) and used to forget the file watcher: stop and re-create
  # every service the config calls for, so they all run the new files now.
  export GLEYDE_SENTINEL_CONFIG="$CONFIG"
  "$EXE" --config "$CONFIG" service reinstall --system --configured || echo "warning: not every service restarted" >&2
else
  echo "next: sudo sentinel --config \"$CONFIG\" setup     (then: sentinel doctor)"
fi
