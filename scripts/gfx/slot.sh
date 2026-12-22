#!/usr/bin/env bash
# Runs a heavy command (browser, bake, Blender render) in one of N machine-wide slots, so that several people
# working on the same machine do not exhaust its memory. Waits for a free slot, then runs the command.
#   scripts/gfx/slot.sh node scripts/gfx/shots.mjs ...
#   SLOTS=3 (default)   SLOT_WAIT=5400 seconds to wait before giving up (exit 75)
set -u
dir="${TMPDIR:-/tmp}/scope-creep-slots"; mkdir -p "$dir"
n="${SLOTS:-3}"; end=$((SECONDS + ${SLOT_WAIT:-5400}))
while :; do
  for i in $(seq 1 "$n"); do
    exec 9>"$dir/$i"
    if flock -n 9; then nice -n 10 "$@"; exit $?; fi
  done
  [ "$SECONDS" -ge "$end" ] && { echo "slot.sh: no free slot" >&2; exit 75; }
  sleep 1
done
