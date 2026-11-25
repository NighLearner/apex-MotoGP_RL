#!/bin/sh
# A circuit's fly-over, one Blender, inside the memory guard (on the processor: 11 GB, or under 20% of the Mac free:
# the Mac restarted once mid-render on 24 Nov with the floor at 12%, cause not found, so it now stops earlier).
#   sh render.sh [circuit, default monza]          the film: 1080p, 192 frames, about 40 minutes (2 h 20 on the processor)
#   sh render.sh [circuit] draft                   a draft of the whole move to look at: quarter size, 16 samples, every
#                                                  second frame (96), about 6 minutes; started afresh each time
# The film carries on from the last finished frame if it was stopped. Both end with the video and a sheet of frames.
C=${1:-monza}; MODE=${2:-film}; D=$(cd "$(dirname "$0")" && pwd)
cd "$D" || exit 1
if pgrep -f "Blender.app/Contents/MacOS/Blender -b" >/dev/null; then echo "another Blender is running: not starting"; exit 2; fi
if [ "$MODE" = draft ]; then W=960; H=540; SAMPLES=16; FPS=12; FR=draft; NAME=browser-gp-flyover-$C-draft; rm -rf "$D/out/${C}_draft"
else W=1920; H=1080; SAMPLES=32; FPS=24; FR=frames; NAME=browser-gp-flyover-$C; fi
# DEV=GPU draws on the graphics card, DEV=CPU on the processor. CAP = most GB for Blender, FLOOR = stop under this % of
# memory free. Measured on Monza, 25 Nov (the scene takes 2.6 min to build either way):
#   draft   processor 6.7 s a frame, 13 min, 8.5 GB, Mac 52% free   graphics card 2.1 s a frame, 6 min, 15.4 GB, Mac 23% free
#   film    processor about 43 s a frame, 2 h 20, 9 GB               graphics card 12 s a frame (four pictures), 17.4 GB, Mac 22% free
# The graphics card also added about 5 GB of swap, which comes off the free disk, so it is not started with under 15 GB of
# disk free. Both the draft and the film use the graphics card unless told otherwise (the film about 40 min, not yet run
# whole that way: 17.4 GB is close to all this Mac has, so the guard may stop it, and it then carries on when run again):
#   DEV=CPU sh render.sh monza draft          DEV=CPU sh render.sh monza
DEV=${DEV:-GPU}; THREADS=${THREADS:-10}
if [ "$DEV" = GPU ]; then
  [ "$MODE" = draft ] && CAP=${CAP:-18} || CAP=${CAP:-20}; FLOOR=${FLOOR:-10}
  GB=$(df -g /System/Volumes/Data | awk 'NR==2 { print $4 }')
  if [ "$GB" -lt 15 ]; then echo "only $GB GB of disk free: not starting on the graphics card (DEV=CPU uses less)"; exit 3; fi
else CAP=${CAP:-11}; FLOOR=${FLOOR:-20}; fi
N=$((8 * FPS)); T0=$(date +%s)
FRAMES=$FR FLOOR=$FLOOR DEVICE=$DEV THREADS=$THREADS W=$W H=$H SAMPLES=$SAMPLES FPS=$FPS sh guard.sh $CAP out/${C}_clip.log /Applications/Blender.app/Contents/MacOS/Blender -b -P build.py -- "$C" clip 8 | tee -a out/${C}_guard.log | grep -E "STOPPED|peak|00 s:"
HAVE=$(ls out/${C}_$FR | wc -l | tr -d ' ')
echo "frames: $HAVE of $N, in $(( ($(date +%s) - T0) / 60 )) min"
[ "$HAVE" -lt "$N" ] && { grep -E "Error|Traceback" -A3 out/${C}_clip.log | tail -8; exit 1; }
mkdir -p "$HOME/Movies/apex-gp"
ffmpeg -y -loglevel error -framerate $FPS -start_number 1 -i out/${C}_$FR/f%04d.jpg -r 24 -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -movflags +faststart -an "$HOME/Movies/apex-gp/$NAME.mp4" || exit 1
ffmpeg -y -loglevel error -framerate $FPS -start_number 1 -i out/${C}_$FR/f%04d.jpg -vf "select='not(mod(n\,$FPS))',scale=640:-1,tile=4x2" -frames:v 1 -q:v 3 out/${C}_${FR}_sheet.jpg
ls -la "$HOME/Movies/apex-gp/$NAME.mp4" out/${C}_${FR}_sheet.jpg | awk '{printf "%.1f MB %s\n", $5/1048576, $9}'
