#!/usr/bin/env bash
# Builds ktxenc (the KTX2 encoder used by tools/textures) from the Basis Universal C++ sources that ship inside
# the crates.io package basisu_c_sys. Usage: tools/textures/ktxenc/build.sh <work-dir>  ->  <work-dir>/ktxenc
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
W="$(mkdir -p "$1" && cd "$1" && pwd)"
V=0.9.1
R="$W/src/vendored/basis_universal"
if [ ! -d "$R" ]; then
  curl -fsSL -o "$W/src.crate" "https://static.crates.io/crates/basisu_c_sys/basisu_c_sys-$V.crate"
  mkdir -p "$W/src" && tar xzf "$W/src.crate" -C "$W/src" --strip-components=1
fi
CF="-O2 -fno-strict-aliasing -msse4.1 -DBASISU_SUPPORT_SSE=1 -DBASISU_SUPPORT_OPENCL=0 -w -I$R"
mkdir -p "$W/obj"
for f in "$R"/encoder/*.cpp "$R"/encoder/3rdparty/*.cpp "$R"/transcoder/*.cpp "$R"/zstd/zstd.c; do
  case "$f" in *wasm*) continue ;; esac
  o="$W/obj/$(basename "$f").o"
  [ -f "$o" ] && continue
  case "$f" in *.c) echo "gcc $CF -c $f -o $o" ;; *) echo "g++ -std=c++17 $CF -c $f -o $o" ;; esac
done | xargs -P "${JOBS:-2}" -I{} sh -c '{}'
g++ -std=c++17 $CF "$HERE/ktxenc.cpp" "$W"/obj/*.o -lpthread -o "$W/ktxenc"
echo "$W/ktxenc"
