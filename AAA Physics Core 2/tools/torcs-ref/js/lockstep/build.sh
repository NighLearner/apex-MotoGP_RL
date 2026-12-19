#!/bin/sh
# Builds ../../out-js/dbg/dump from dump.cpp and the objects the native harness already built
# (harness/build/obj, read only). Run harness/build.sh first if those are missing.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT="$HERE/../.."
SRC="$ROOT/upstream/torcs-src/torcs/torcs/src"
SIMU="$SRC/modules/simu/simuv2"
HB="$ROOT/harness/build"
OUT="$ROOT/out-js/dbg"
mkdir -p "$OUT/gen"
node "$HERE/gen.mjs" "$OUT/gen"
INC="-I$OUT/gen -I$HB/inc -I$ROOT/harness/include -I$ROOT/harness -I$SIMU -I$SIMU/SOLID-2.0/include -I$SRC/interfaces \
 -I$SRC/libs/tgf -I$SRC/libs/txml -I$SRC/libs/robottools -I$SRC/libs/portability -I$SRC/linux"
OBJS=$(ls "$HB"/obj/*.o | grep -v h_harness.o)
c++ -O2 -g -ffp-contract=off -fno-strict-aliasing -std=gnu++14 -w -DHAVE_STRNDUP $INC "$HERE/dump.cpp" $OBJS -o "$OUT/dump"
echo "built $OUT/dump"
