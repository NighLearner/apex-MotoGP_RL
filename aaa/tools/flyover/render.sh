#!/bin/sh
# A circuit's fly-over on the processor, one Blender, inside the memory guard (11 GB, or under 20% of the Mac free:
# the Mac restarted once mid-render on 24 Nov with the floor at 12%, cause not found, so it now stops earlier).
#   sh render.sh [circuit, default monza]     1080p, 192 frames; the set with haze and the real town peaks near 8.5 GB
# Run again after a stop and it carries on from the last finished frame. Then makes the video and a sheet of frames.
C=${1:-monza}; D=$(cd "$(dirname "$0")" && pwd)
cd "$D" || exit 1
if pgrep -f "Blender.app/Contents/MacOS/Blender -b" >/dev/null; then echo "another Blender is running: not starting"; exit 2; fi
FLOOR=20 DEVICE=CPU THREADS=10 W=1920 H=1080 SAMPLES=32 FPS=24 sh guard.sh 11 out/${C}_clip.log /Applications/Blender.app/Contents/MacOS/Blender -b -P build.py -- "$C" clip 8 | tee -a out/${C}_guard.log | grep -E "STOPPED|peak|00 s:"
N=$(ls out/${C}_frames | wc -l | tr -d ' ')
echo "frames: $N of 192"
[ "$N" -lt 192 ] && { grep -E "Error|Traceback" -A3 out/${C}_clip.log | tail -8; exit 1; }
mkdir -p "$HOME/Movies/apex-gp"
ffmpeg -y -loglevel error -framerate 24 -start_number 1 -i out/${C}_frames/f%04d.jpg -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -movflags +faststart -an "$HOME/Movies/apex-gp/browser-gp-flyover-$C.mp4" || exit 1
ffmpeg -y -loglevel error -framerate 24 -start_number 1 -i out/${C}_frames/f%04d.jpg -vf "select='not(mod(n\,24))',scale=640:-1,tile=4x2" -frames:v 1 -q:v 3 out/${C}_clip_sheet.jpg
ls -la "$HOME/Movies/apex-gp/browser-gp-flyover-$C.mp4" out/${C}_clip_sheet.jpg | awk '{printf "%.1f MB %s\n", $5/1048576, $9}'
