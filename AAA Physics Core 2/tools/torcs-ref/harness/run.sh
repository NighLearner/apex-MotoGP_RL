#!/bin/sh
# Runs every scenario in ../scenarios and writes ../out-native/<scenario>.csv and ../out-native/params.json.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT="$HERE/.."
DATA="$ROOT/upstream/torcs-src/torcs/torcs/data"
CAR="$DATA/cars/models/car1-ow1/car1-ow1.xml"
TRACK="$DATA/tracks/road/e-track-3/e-track-3.xml"
OUT="$ROOT/out-native"

[ -x "$HERE/build/harness" ] || sh "$HERE/build.sh"
mkdir -p "$OUT"
PARAMS="$OUT/params.json"
for sc in "$ROOT"/scenarios/*.txt; do
	name=$(basename "$sc" .txt)
	echo "== $name"
	"$HERE/build/harness" "$CAR" "$TRACK" "$sc" "$OUT/$name.csv" "$PARAMS"
	PARAMS=""
done
