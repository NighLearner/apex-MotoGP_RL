#!/bin/sh
# Re-saves the ground and barrier pictures the game downloads as WebP, a quarter to a third of the JPEGs' size.
#   sh tools/textures/make.sh        from the game's folder; needs cwebp (brew install webp)
# The JPEGs from Poly Haven (tools/fetch-assets.mjs) stay beside them as the source; the game loads only the .webp.
# Colour pictures: quality 82. Pictures that hold numbers and not colour (surface direction in _nor, shade and
# roughness in _arm): -sharp_yuv, because WebP otherwise stores two of the three channels at half size, which smears
# them (the grass's _nor is 6.6 dB closer to the JPEG with it), and quality 90 for the surface direction.
set -e
T=public/assets/tex
for n in asphalt_track sparse_grass; do
  cwebp -quiet -m 6 -q 82 "$T/${n}_diff.jpg" -o "$T/${n}_diff.webp"
  cwebp -quiet -m 6 -q 90 -sharp_yuv "$T/${n}_nor.jpg" -o "$T/${n}_nor.webp"
  cwebp -quiet -m 6 -q 82 -sharp_yuv "$T/${n}_arm.jpg" -o "$T/${n}_arm.webp"
done
cwebp -quiet -m 6 -q 82 "$T/metal_plate_rough.jpg" -o "$T/metal_plate_rough.webp"
# the half-size copies the game shows first (src/world.js): ground pictures, and a sky that keeps the sun's light
/opt/homebrew/bin/python3.13 tools/textures/half.py
/opt/homebrew/bin/python3.13 tools/textures/sky-half.py public/assets/sky/sky_2k.hdr public/assets/sky/sky_1k.hdr
ls -l "$T"/*.webp | awk '{ s += $5; print $5, $9 } END { printf "%.2f MB in all\n", s / 1048576 }'
