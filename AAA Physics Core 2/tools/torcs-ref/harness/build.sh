#!/bin/sh
# Builds harness/build/harness from the unmodified upstream sources plus the files in this folder.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
SRC="$HERE/../upstream/torcs-src/torcs/torcs/src"
SIMU="$SRC/modules/simu/simuv2"
B="$HERE/build"
CXX=${CXX:-c++}
CC=${CC:-cc}

[ -f "$SIMU/simu.cpp" ] || { echo "upstream TORCS source not found at $SRC" >&2; exit 1; }
mkdir -p "$B/inc" "$B/obj"
# TORCS installs libs/math as <tmath/...>
ln -sfn "$SRC/libs/math" "$B/inc/tmath"

INC="-I$B/inc -I$HERE/include -I$HERE -I$SIMU -I$SIMU/SOLID-2.0/include -I$SRC/interfaces \
 -I$SRC/libs/tgf -I$SRC/libs/txml -I$SRC/libs/robottools -I$SRC/libs/portability -I$SRC/linux"

# -ffp-contract=off: no fused multiply-add, so float results are plain IEEE single/double
# operations (what an x86-64 TORCS build and a JavaScript port compute). No -ffast-math.
OPT=${OPT:--O2}
CXXFLAGS="$OPT -g -ffp-contract=off -fno-strict-aliasing -std=gnu++14 -w -DHAVE_STRNDUP $INC"
CFLAGS="$OPT -g -ffp-contract=off -fno-strict-aliasing -std=gnu89 -w $INC"

OBJS=""
# simuv2 physics, straight from upstream; parmlog.h only reroutes GfParmGetNum/GfParmGetStr
for f in simu car aero engine axle steer susp brake wheel transmission differential categories atmosphere; do
	$CXX $CXXFLAGS -include "$HERE/parmlog.h" -c "$SIMU/$f.cpp" -o "$B/obj/simu_$f.o"
	OBJS="$OBJS $B/obj/simu_$f.o"
done
# TORCS parameter file reader and its bundled expat
for f in params hash; do
	$CXX $CXXFLAGS -c "$SRC/libs/tgf/$f.cpp" -o "$B/obj/tgf_$f.o"
	OBJS="$OBJS $B/obj/tgf_$f.o"
done
for f in xmlparse xmltok xmlrole hashtable; do
	$CC $CFLAGS -c "$SRC/libs/txml/$f.c" -o "$B/obj/txml_$f.o"
	OBJS="$OBJS $B/obj/txml_$f.o"
done
# upstream collide.cpp through a wrapper that drops the wall check (see collide_wrap.cpp)
$CXX $CXXFLAGS -include "$HERE/parmlog.h" -c "$HERE/collide_wrap.cpp" -o "$B/obj/h_collide_wrap.o"
OBJS="$OBJS $B/obj/h_collide_wrap.o"
# harness
for f in solid_stub track_stub tgf_stub parmlog harness; do
	$CXX $CXXFLAGS -c "$HERE/$f.cpp" -o "$B/obj/h_$f.o"
	OBJS="$OBJS $B/obj/h_$f.o"
done
$CXX $OBJS $LDFLAGS -o "$B/harness"
echo "built $B/harness"
