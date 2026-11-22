# Apex GP: new version (first slice)

One car on Harbor Ring, rebuilt from scratch to test the look and the driving feel. No AI cars, menus or multiplayer yet.

## Run

```
npm install
npm run assets   # downloads ~45 MB of free textures and the sky (once)
npm run dev
```

Open http://localhost:5391

Keys: W/↑ gas, S/↓ brake (hold when stopped to reverse), A D/← → steer, R back on track, C camera, M sound. A gamepad also works (RT gas, LT brake, left stick).

Add `?auto` to the address to watch a test driver do laps, `?mute` for no sound.

## Credits

- Car: "( FREE ) Formula One LP-830 SDC" by Lambo_SC04 (Sketchfab), CC BY 4.0. The livery carries real logos (Pirelli, Sketchfab, Blender); repaint before any public release.
- Engine sound: cut from "Red Bull-Cosworth RB1 (2005).ogg" by Edvvc, Wikimedia Commons, CC BY-SA 3.0 (`tools/make-engine-loop.py` makes the loop). Share-alike: the edited loop must stay under the same licence.
- Textures and sky: Poly Haven, CC0 (asphalt_track, sparse_grass, metal_plate, kloofendal_48d_partly_cloudy_puresky).
