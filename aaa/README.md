# Browser GP (was Apex GP): new version (first slice)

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

## Driving physics

The car runs on a JavaScript port of the TORCS simuv2 physics and TORCS's human-driver controls (`src/torcs/`, ported from TORCS commit ff5c1aa). The car is `public/torcs/apex-f1.xml`: TORCS's `car1-ow1` given the size of the car model (wheelbase, track widths, wheel size, body size; the note at the top of the file lists every change), with TORCS's engine, gearbox, mass, tyre grip, springs and wings unchanged. `src/torcsGround.js` gives TORCS our track, `src/torcsCar.js` connects it to the game. Add `?phys=old` to drive the first hand-written physics instead.

TORCS is under the GPL v2 or later, so the game's code has to be published under the GPL when the game is released. `tools/torcs-ref/` holds the check against the original C++ (see its README, SPEC.md and NOTES files).

## Credits

- Team cars in `public/cars/`: light game versions made by the car-models project in `~/Documents/repos/f1-teams` from models by "Dave Love SketchFab" (Sketchfab, CC BY 4.0); see that project's `models/CREDITS.md`. The liveries and logos are trademarks.
- Physics, driver controls and car data: TORCS (The Open Racing Car Simulator), torcs.sourceforge.net, GPL v2 or later. Car file `car1-ow1.xml` (C) SpeedyChonChon, Bernhard Wymann.
- Car: "( FREE ) Formula One LP-830 SDC" by Lambo_SC04 (Sketchfab), CC BY 4.0. The livery carries real logos (Pirelli, Sketchfab, Blender); repaint before any public release.
- What's new picture `public/news/verstappen.webp`: "Max Verstappen 2025 Italian Grand Prix FP3" by Eustace Bagge, Wikimedia Commons, CC BY 4.0 (https://commons.wikimedia.org/wiki/File:Max_Verstappen_2025_Italian_Grand_Prix_FP3.jpg), cropped and scaled. The livery carries real logos.
  With Max Verstappen's face from "2024-08-25 Motorsport, Formel 1, Großer Preis der Niederlande 2024 STP 3973 by Stepro (portrait cropped)" by Steffen Prößdorf, Wikimedia Commons, CC BY-SA 4.0 (https://commons.wikimedia.org/wiki/File:2024-08-25_Motorsport,_Formel_1,_Gro%C3%9Fer_Preis_der_Niederlande_2024_STP_3973_by_Stepro_(portrait_cropped).jpg), scaled and faded into the car picture. Share-alike: the combined picture is under CC BY-SA 4.0.
- Engine sound: cut from "Red Bull-Cosworth RB1 (2005).ogg" by Edvvc, Wikimedia Commons, CC BY-SA 3.0 (`tools/make-engine-loop.py` makes the loop). Share-alike: the edited loop must stay under the same licence.
- Textures and sky: Poly Haven, CC0 (asphalt_track, sparse_grass, metal_plate, kloofendal_48d_partly_cloudy_puresky).
