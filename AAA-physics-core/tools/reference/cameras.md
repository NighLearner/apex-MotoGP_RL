# F1 25 driving cameras: names, settings and the best numbers we could support

Collected 2026-11-22. Machine-readable copy: `cameras.json`. Frames used: `frames/cameras/`.

How to read the confidence labels:

- **from regulations**: read from the FIA rule book text. Describes the real car, not the game.
- **seen in frame**: read off a direct-capture F1 25 video frame.
- **estimated from frames**: worked out from pixel measurements on frames. A calculation, not a published number.
- **community**: published by players or guide sites. Not checked.
- **EA, older game**: EA's own page, but for F1 22. F1 25 may differ.

The game does not publish camera positions or field of view in real units anywhere we could find. Everything in metres or degrees for the game below is an estimate.

## 1. The cameras, in the order the game cycles through them

| # | Name in game | What it shows |
|---|---|---|
| 1 | TV Pod (default) | From on top of the airbox, above and behind the helmet. Halo, top of the helmet, steering wheel, both front tyres, both mirrors. |
| 2 | TV Pod Offset | The same view moved slightly to the car's left and tilted further down. |
| 3 | Near Chase | Behind and above the car; the car is about a third of the screen width. |
| 4 | Far Chase | Further back and higher; the car is about a quarter of the screen width. |
| 5 | Wing | Very low at the front of the car, looking straight ahead. No part of the car in view. |
| 6 | Nose | Low on the nose, centre line. Nose tip and front-wing flaps along the bottom of the picture. |
| 7 | Nose (alt) | On top of the chassis between the front wheels. Top of the nose, suspension arms, both front tyres large at the edges. |
| 8 | Cockpit | Driver's eye. Steering wheel and hands, halo arch across the top, mirrors at the screen edges. |

Where the list comes from:

- Seen in F1 25: the pause menu has a "Camera" row that steps Wing > Nose > Nose (alt) > Cockpit > TV Pod, and Camera Customisation steps TV Pod > TV Pod Offset > ... > Far Chase. Video "How to Change Camera Angle in F1 25", 0:00-0:30. https://www.youtube.com/watch?v=YlHg5OQo0Wc
- A replay showcase shows all eight in the order above (chapter list: TV Pod, TV Pod Offset, Near Chase, Far Chase, Wing, Nose, Nose (alt), Cockpit). https://www.youtube.com/watch?v=epMLE9pryvw
- EA's F1 22 settings page lists the same eight names (TV Pod, TV Pod offset, Near Chase, Far Chase, Cockpit, Nose (alt), Nose, Wing) and says TV Pod is the default. https://www.ea.com/able/resources/f1-22/ps5/camera
- EA calls TV Pod "the standard choice for clear visibility over the front wing and track limits". https://www.ea.com/games/f1/f1-25/news/f1-25-2026-season-edition-tips-and-tricks

Not verified: the exact step from TV Pod Offset to Near Chase was not seen on screen in F1 25 (the capture skipped it), and the name "Near Chase" was not read off an F1 25 frame; it comes from EA's F1 22 page and the showcase video's chapter titles. People often call it just "Chase".

## 2. Camera customisation settings

Screen: Settings > Camera Customisation (also reachable from the pause menu). Frame: `frames/cameras/camera-customisation-menu.jpg` (video above, about 0:29).

| Setting | Range | Default | Source |
|---|---|---|---|
| Car-Specific Settings | Disabled / Enabled | Disabled | seen in frame; options from EA, older game |
| Edit Camera Settings | Global / current team | Global | seen in frame; options from EA, older game |
| Camera (which one to edit) | the eight names | TV Pod | seen in frame |
| Field of View | -20 to 20 | 0 | default seen in frame; range EA, older game |
| Offset: Lateral (left/right) | -20 to 20 | 0 | same |
| Offset: Horizontal (forward/back) | -20 to 20 | 0 | same |
| Offset: Vertical (up/down) | -20 to 20 | 0 | same |
| Angle (tilt up/down) | -20 to 20 | 0 | same |
| Near Clip Plane | -20 to 20 | 0 | same |
| Mirror Angle | -20 to 20 | 0 in the F1 25 frame; EA's F1 22 page says -20 | sources disagree |
| Camera Shake | -20 to 20 | 20 | default seen in frame; range uncertain |
| Camera Movement | -20 to 20 | 20 | default seen in frame; range EA, older game |
| Look to Apex Limit | 0 to 15 | 4 | default seen in frame (greyed out for TV Pod); range EA, older game |
| Halo Column | On / Off | On | seen in frame. EA's F1 22 text: when On, the halo's centre pillar is not drawn |

Sources: the F1 25 frame above, and https://www.ea.com/able/resources/f1-22/ps5/camera

The screen itself says: "the settings provided here are intentionally broad, using extreme values may result in graphical issues such as clipping" (read from the frame).

Not found anywhere: how many degrees or centimetres one slider step is. One guide says each car has slightly different camera defaults, which is what the "Car-Specific Settings" row is for. https://racinggames.gg/article/f1-25-best-camera-settings-dominate-the-track-with-optimal-views

## 3. Numbers

Car used for all numbers: a 2022-2025 Formula 1 car. Wheelbase 3.6 m, width 2.0 m, tyre diameter 0.72 m. "Centre" is on the ground, on the centre line, halfway between the axles, so the front axle is at z = +1.8 m and the rear axle at z = -1.8 m. x is to the car's left, y is up, z is forward.

### (a) Where the real cameras are (from regulations)

All from the FIA 2025 Formula 1 Technical Regulations, Issue 3, Article 8.17 "Cameras and camera housings" and the articles named. https://www.fia.com/sites/default/files/documents/fia_2025_formula_1_technical_regulations_-_issue_03_-_2025-04-07.pdf

The rule book measures in millimetres: X backwards along the car from a named plane, Y out from the centre line, Z up from the "reference plane" (the flat bottom of the car, not the ground). XC = 0 is plane C-C at the rear of the cockpit; XF = 0 is the front axle.

- The car must have eight camera positions. Positions 4 and 5 always carry a camera; positions 1, 2 (both sides) and 3 carry a camera or a dummy housing; a helmet camera or position 6 is carried on request (Art. 8.17.1).
- **Position 4, the T-camera** (the game's TV Pod): its forward-most point must be forward of XC = 80 (Art. 8.17.9). It sits on the roll hoop, which must have structure at XC = 55, Z = 968 (Art. 12.4.1). So the lens is roughly 1.0 to 1.07 m above the reference plane. The exact figure is on Drawing 2 of Appendix 2, which we could not read from the PDF text: not verified.
- **Position 3, beside the roll hoop** (the game's TV Pod Offset): forward-most point between XC = 0 and XC = 300, between Z = 865 and Z = 900, inner face 120 to 150 mm from the centre line (Art. 8.17.8).
- **Position 2, nose cameras** (the game's Nose): the whole camera must sit inside a box 150 to 450 mm ahead of the front axle, 0 to 330 mm from the centre line, 325 to 550 mm above the reference plane, trimmed by two sloping planes (Art. 8.17.7 and Appendix section 40, RV-CAMERA-2). Cameras in positions 2, 3 and 4 must point within 1 degree of level (Art. 8.17.5).
- **Position 1**: above the survival cell, ahead of the cockpit opening, behind the halo's front mount, pointing back at the driver (Art. 8.17.6). The halo's front mount is at XC = -975, Z = 660 (Art. 12.4.2).
- **Position 5**: the 360-degree camera, on the centre line, lens centre forward of XC = -1250 (Art. 8.17.10).
- **Position 6**: rear-facing, in the rear crash structure or tail (Art. 8.17.11).
- **Driver's eye**: no eye height is published. Derived by us: the rear of the helmet is 50 to 125 mm ahead of XC = 0, and the helmet must stay below a line from the halo's front mount to a point 75 mm below the top of the roll hoop (Art. 12.5.2), which is about 835 mm at the helmet. Eyes are about 120 to 140 mm below the top of a helmet, so at most about 0.70 m above the reference plane.

Dimensions of the real car, same document:

- Width: nothing but tyres, rims and wheel covers beyond Y = 1000, so 2.0 m wide (Art. 3.4.1).
- Wheelbase: at most 3600 mm (Art. 3.4.2).
- Front wing: starts at most 1350 mm ahead of the front axle (Appendix section 21). The rear crash structure ends 750 mm behind the final drive (Art. 13.7.1), and the final drive is within 60 mm of the rear axle (Art. 9.6.1). That bounds the length at about 5.75 m. "About 5.6 m" is the commonly quoted typical length; we did not check that figure against a primary source.
- Roll hoop top: structure required at Z = 968 mm (Art. 12.4.1).
- Rear of cockpit (plane C-C): at least 1830 mm behind the front bulkhead, and the front axle may not be more than 100 mm behind the bulkhead, so the rear of the cockpit is at least 1.73 m behind the front axle (Art. 12.1.4, 3.4.3).
- Tyres: at most 725 mm diameter; 345-375 mm wide at the front, 440-470 mm at the rear (Art. 10.8.1).
- Reference plane to ground: wheel centres must be at Z = 310-340 (front) and Z = 200-300 (rear) at legality ride height (Art. 10.1.4). With a 725 mm tyre that puts the reference plane about 20-50 mm above the ground at the front axle and 60-160 mm at the rear (our arithmetic). Add that to any Z figure to get height above ground.
- Minimum mass 800 kg without fuel (Art. 4.1).

2026 cars (smaller):

- Wheelbase at most 3400 mm (Art. C2.3.3). Roll hoop requirement unchanged, XC = 55, Z = 968 (Art. C12.4.1). Six camera positions instead of eight; position 3 at Z = 890-900, Y = 120-170; nose camera box 150-450 mm ahead of the front axle, up to 330 mm from the centre line, 325-550 mm high (Art. C8.16 and Appendix section 29). https://www.fia.com/system/files/documents/fia_2026_f1_regulations_-_section_c_technical_-_iss_14_-_2025-10-16.pdf
- Width 1900 mm (down from 2000) and minimum mass 768 kg, per the FIA's announcement. https://api.fia.com/news/new-era-competition-fia-showcases-future-focused-formula-1-regulations-2026-and-beyond

### (b) Community numbers for the game

No measured field of view in degrees and no measured chase distance was found for F1 23, 24 or 25. What exists are slider presets. We could not open any of these three pages (404, 403 and a robot check); the values are as quoted in search results, so treat them as unchecked.

| Game | Camera | Preset | Source |
|---|---|---|---|
| F1 25 | TV Pod Offset | Field of View -10, Lateral -12, Horizontal 14, Angle -3, Shake and Movement off | https://racinggames.gg/article/f1-25-best-camera-settings-dominate-the-track-with-optimal-views |
| F1 25 | Cockpit | Field of View -4 | same page |
| F1 25 | Cockpit "realistic" | Field of View about -10 | https://simracingsetup.com/ea-sports/f1-25-cockpit-camera-settings |
| F1 24 | TV Pod | Field of View -10, Lateral 0, Horizontal 2, Vertical 17, Angle -20, Near Clip Plane 20, Shake 0, Movement 0 | https://www.destructoid.com/best-f1-24-camera-settings/ |

The pattern across them: players narrow the view (negative Field of View), raise the TV Pod and tilt it down, and turn Camera Shake and Camera Movement off. EA's own advice is to lower Camera Shake and set Field of View to suit screen size and viewing distance. https://www.ea.com/games/f1/f1-25/news/f1-25-2026-season-edition-tips-and-tricks

### (c) Estimates from frames

Source video: one Suzuka lap replayed in each of the eight cameras, no HUD, 720p. https://www.youtube.com/watch?v=epMLE9pryvw (frames taken about 3 s and 8 s into each chapter: 3:55, 5:50, 7:46, 9:41, 11:36, 13:31, 15:26, 17:21).

Three things limit these numbers. It is a replay, so it is not proven that each replay camera sits exactly where the driving camera does (Near Chase was checked against one live frame and agrees; the others were not). We do not know whether the uploader had moved any slider. Pixel positions were read by eye on a grid, good to about 5 px.

Method:

1. **Height of a chase camera.** A camera's height is the height of whatever sits on its horizon line. The rear tyres are 2.0 m apart edge to edge and touch the road at the same distance from the camera, so: height = 2.0 m x (pixels from the road's vanishing point down to the tyre contact patch) / (pixels across the rear tyres). This does not depend on field of view.
   - Near Chase: 2.0 x 321 / 438 = **1.47 m**.
   - Far Chase: 2.0 x 283 / 340 = **1.66 m**.
2. **Distance of a chase camera.** The front tyres are also 2.0 m apart but 3.6 m further away, so (d + 3.6) / d = rear span / front span.
   - Near Chase: 438 / 222 gives d = **3.7 m behind the rear axle**.
   - Far Chase: 340 / 195 gives d = **4.85 m behind the rear axle**.
   - The front tyres are partly hidden, so this is the weakest reading. Allowing for it: Near 3.7-4.0 m, Far 4.85-5.2 m.
   - Cross-check on a live driving frame with the HUD on (Near Chase, Melbourne, 194 km/h, `frames/12-race-hud.jpg`, https://www.youtube.com/watch?v=QpCVl3JJrd4 at about 5:32): spans 486 and 237.5 px, contact patch 344 px below the vanishing point, which gives **1.42 m high and 3.45 m behind the rear axle**. That agrees with the replay within reading error, so the replay camera and the driving camera are at least very close. The table below uses the middle of the two: 1.45 m and 3.6 m. No live frame of Far Chase was captured.
3. **Field of view of the chase cameras.** Focal length in pixels = rear span x d / 2.0 = 810 (Near, replay), 836 (Near, live) and 825 (Far) on a 1280 px wide frame. That is **about 74 degrees across, 46 degrees vertically** (range 70-78 across). The two cameras agree, which suggests they share one lens setting.
4. **Field of view of the onboard cameras.** In a corner a distant Ferris wheel is the same size in all six onboard cameras and 16-17% larger in both chase cameras. So the onboard cameras are wider by that factor: **about 82 degrees across, 52 degrees vertically** (range 78-86 across). Cross-check: with that lens the TV Pod camera works out 1.9-2.1 m behind the front axle, which fits the rule that the rear of the cockpit is at least 1.73 m behind the front axle.
5. **Height of the TV Pod camera.** The tops of the front tyres (0.72 m) sit 110 px below the horizon and the tyres span 729 px: 0.72 + 2.0 x 110 / 729 = **1.02 m**. This matches the real T-camera (about 1.0-1.07 m above the reference plane, plus ride height).
6. **Tilt.** The road's vanishing point sits above the screen centre by 40 px (TV Pod), 120 px (TV Pod Offset), 86 px (Near Chase), 56 px (Far Chase), about 0 px (Wing), 20 px (Nose, Nose (alt)): tilt = atan(pixels / focal length).
7. **Wing, Nose, Nose (alt) heights.** From how steeply the track-edge lines run on screen compared with the TV Pod frame at the same place. Rough: about 0.1 m either way.
8. **Cockpit height.** The front tyre tops lie on the horizon, so the eye is at about 0.72 m.

Results (x left, y up from the ground, z forward from the middle of the wheelbase):

| Camera | x | y | z | Tilt | Field of view (vertical / across) | Confidence |
|---|---|---|---|---|---|---|
| TV Pod | 0 | 1.02 | -0.15 | -3 deg | 52 / 82 | estimated from frames |
| TV Pod Offset | +0.09 | 1.02 | -0.25 | -9 deg | 52 / 82 | estimated from frames |
| Near Chase | 0 | 1.45 | -5.4 (3.6 m behind the rear axle; range 3.4-4.0) | -6 deg | 46 / 74 | estimated from frames (replay and live agree) |
| Far Chase | 0 | 1.66 | -6.8 (5.0 m behind the rear axle) | -4 deg | 46 / 74 | estimated from frames |
| Wing | 0 | 0.45 | +3.1 | 0 deg | 52 / 82 | estimated from frames, rough |
| Nose | 0 | 0.5 | +2.4 | -1.5 deg | 52 / 82 | estimated from frames, rough |
| Nose (alt) | 0 | 0.82 | +1.0 | -1.5 deg | 52 / 82 | estimated from frames, rough |
| Cockpit | 0 | 0.72 | +0.25 | -1 deg | 52 / 82 | height estimated from frames; z placed from the regulations |

Look-at points for the chase cameras, if you prefer them to a tilt angle: the centre of the Near Chase picture hits the road about 14 m ahead of the camera (z = +8.4); Far Chase about 24 m ahead (z = +16.9).

### How the cameras move

- **Onboard cameras** (TV Pod, TV Pod Offset, Wing, Nose, Nose (alt), Cockpit) are fixed to the car body and roll and pitch with it. Two sliders add motion on top: Camera Shake and Camera Movement, both at 20 by default. Cockpit also has Look to Apex Limit (default 4, unit not stated), which turns the view toward the corner. (seen in frame; what each slider does is from EA's F1 22 page.) https://www.ea.com/able/resources/f1-22/ps5/camera
- **Chase cameras turn later than the car.** In the Near Chase corner frame (turn-in to a medium-speed left-hander) the car's nose points about 8 degrees further into the corner than the camera does, and the car's tail sits about 0.3 m to the outside of the picture's centre line. Far Chase shows the same kind of offset. To copy it, point the camera along a smoothed heading or along the direction of travel, and let the car rotate inside the frame. (estimated from one frame each: `cam-3-near-chase-corner.jpg`, `cam-4-far-chase-corner.jpg`.)
- Not measured: how the chase cameras behave under braking and acceleration (whether the distance stretches), and whether they ignore body roll. The horizon stays level in the corner frames, but a Formula 1 car rolls too little to tell.
- At the race start the game does not use the driving camera while the lights come on: the picture is from low in front of the player's car, looking back along the grid, with the five lights drawn as an overlay (frame `frames/11-start-lights.jpg`). The moment it cuts to the driving camera was not captured.

## 4. What could not be verified

- Any official or measured field of view in degrees. None found.
- Any official or measured chase distance or height. None found; ours are frame estimates.
- What one slider step equals.
- Whether the showcase frames were at default slider values.
- The real T-camera's exact height (it is on an FIA drawing, not in the article text).
- F1 24 material was not needed for the camera list; all frames are F1 25.
