#!/bin/sh
# Makes the game's tree pictures (public/assets/trees.webp) and their sizes (src/treeKinds.js) from Poly Haven's scanned
# trees (CC0). Needs Blender, ffmpeg and cwebp.   sh tools/trees/make.sh
set -e
T="$(cd "$(dirname "$0")" && pwd)"; A="$(dirname "$(dirname "$T")")"; B="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
python3 "$T/fetch.py"; mkdir -p "$T/out"
bake() { "$B" -b -P "$T/bake.py" -- "$T/cache/$1/$1.gltf" "$T/out" "$1" 512 $2 | grep -E "^TREE|Error" || true; }
bake island_tree_01; bake island_tree_02; bake island_tree_03; bake tree_small_02; bake jacaranda_tree; bake searsia_lucida one; bake fir_sapling_medium one
ffmpeg -loglevel error -y -pattern_type glob -i "$T/out/*_?.png" -vf "tile=4x4:color=black@0.0,format=rgba" -frames:v 1 "$T/out/_atlas.png"
cwebp -quiet -q 84 -alpha_q 92 -exact "$T/out/_atlas.png" -o "$A/public/assets/trees.webp"
python3 - "$T" "$A" <<'PY'
import json, glob, sys
T, A = sys.argv[1], sys.argv[2]
kinds = [json.load(open(f)) for f in sorted(glob.glob(T + '/out/*.json'))]
body = ',\n'.join("  { name: '%s', w: %s, h: %s }" % (k['name'], k['w'], k['h']) for k in kinds)
open(A + '/src/treeKinds.js', 'w').write("// Made by tools/trees/make.sh: the plants on /assets/trees.webp, in the sheet's order (4 pictures a row, two views of\n// each plant side by side), with how many metres wide and high each picture is.\nexport const TREE_KINDS = [\n" + body + "\n];\n")
PY
