# F1 25 front-end flow and look

Collected 2026-11-22 from direct-capture YouTube videos of EA Sports F1 25 (PS5 and PC/Xbox captures). All frames are F1 25; no F1 24 material was needed. Frames are in `frames/` and are private reference only.

Three limits on this document:

1. Only the picture was studied. The video streams were pulled without sound, so **nothing about music or sound effects is verified**. Where a line says what is heard, it is inferred from on-screen subtitles and marked as such.
2. Times are read from contact sheets (one frame every 2-5 s), so durations are good to a few seconds.
3. Two things were **not captured**: the online time-trial leaderboard screen (the one behind "View Leaderboard"), and a time-trial lap in progress with its ghost and delta display. What is known about them is in section 15.

Videos used:

| Tag | Video | Link |
|---|---|---|
| V1 | "F1 25 - PS5 Gameplay", Section Plays (PS5, from the console home screen to a race) | https://www.youtube.com/watch?v=QpCVl3JJrd4 |
| V2 | "How to Create a Single Race in F1 25", Games & Apps Tutorials | https://www.youtube.com/watch?v=0OLfWMdRqeI |
| V3 | "How to Do Time Trial in F1 25", Games & Apps Tutorials | https://www.youtube.com/watch?v=SDxRVsm_Feg |
| V4 | "How to Manage Driving Assists in F1 25", Games & Apps Tutorials | https://www.youtube.com/watch?v=RzmHj8o5xXA |
| V5 | "How to Change Camera Angle in F1 25", sadeqe info | https://www.youtube.com/watch?v=YlHg5OQo0Wc |
| V6 | "F1 25 Gameplay HD (PC) NO COMMENTARY", FullThrough (low-res overview only) | https://www.youtube.com/watch?v=NTBlrHQ5Jvc |
| V7 | "F1 25 - All Camera Views Showcase", chunzprocessor (camera frames) | https://www.youtube.com/watch?v=epMLE9pryvw |
| V8 | "F1 25 part 1 Full Game - Longplay Walkthrough No Commentary", Foredoomer Longplays (low-res overview of the first 2.5 minutes only) | https://www.youtube.com/watch?v=DGcFdwrMBYw |
| V9 | "F1 25 Time Trial Challenge - Can I Beat the Leaderboard?", iiiamsteveGaming (low-res overview of the first 2.5 minutes only: an idle title screen, with a webcam inset) | https://www.youtube.com/watch?v=mm66Gx-qojI |

## Frames kept

| File | What it shows | Source and time |
|---|---|---|
| `frames/01-title-press-button.jpg` | Title screen: key art, logo top-left, "PRESS OPTIONS BUTTON", version number | V1, 0:26 |
| `frames/02-main-menu.jpg` | Main menu: text list on the left, three drivers on a red background, news card, top status bar | V2, 0:01 |
| `frames/03-play-hub-mode-tiles.jpg` | F1 World "Play" hub: row of big mode tiles over a world map, description block, Fanzone card | V2, 0:13 |
| `frames/04-circuit-select.jpg` | Two screens stacked. Top: Grand Prix track list (Custom Championship) with the circuit facts panel. Bottom: Time Trial "Select Event" with the circuit card strip, facts panel, car and "View Leaderboard" prompt | V2, 0:41 and V3, 0:25 |
| `frames/05-team-select.jpg` | Team select: car side-on, huge outlined team name, row of team logo chips | V2, 0:57 |
| `frames/06-session-settings.jpg` | Grand Prix Settings: "Start Event" tile plus the grid of option tiles | V2, 1:06 |
| `frames/07-loading.jpg` | Loading screen: circuit picture, "GRAND PRIX", "RACE / BELGIUM / ROUND 1/3", tip text | V2, 1:57 |
| `frames/08-prerace-flyover-title-card.jpg` | Aerial fly-over with the event title card and commentary subtitle | V1, about 2:42 |
| `frames/09-prerace-circuit-map.jpg` | 3D circuit map with place tag, track distance and turns | V1, about 3:02 |
| `frames/10-starting-grid.jpg` | Starting grid presentation: two drivers, grid slots, over the national flag | V1, about 3:25 |
| `frames/11-start-lights.jpg` | Five red lights at the start, seen from in front of the car, with the HUD and the clutch prompts | V1, about 4:57 |
| `frames/12-race-hud.jpg` | The race HUD while driving, Near Chase camera, 194 km/h | V1, about 5:32 |
| `frames/13-pause-menu.jpg` | Pause menu with all entries and the hint block | V5, 0:01 |
| `frames/14-results-race-and-time-trial.jpg` | Two screens stacked. Top: race results, "RESULTS (OVERALL)", with the winner portrait. Bottom: time-trial results with the player's lap, personal best and a rival's lap | V1, about 11:21 and V7, about 19:34 |

Camera reference frames (for `cameras.md`) are in `frames/cameras/`: one frame per camera on the same straight (V7 at 3:58, 5:53, 7:49, 9:44, 11:39, 13:34, 15:29, 17:24), three corner frames (V7 at 7:54, 9:49, 17:29) and the Camera Customisation menu (V5, 0:29).

## The sequence, launch to driving and back

### 1. Boot and splash (about 22 s, no input)

- 0-4 s: a still splash. Full-screen key art (three drivers, three cars on a dark floor, red diagonal slashes), EA Sports badge and F1 25 logo top-left. Nothing moves.
- about 8 s: cut to black.
- about 10-15 s: EA Sports intro film: fast white, black and blue shapes, a helmet, a tyre, a chequered flag, ending on the EA Sports badge on white with the caption "EA SPORTS. It's in the game." (subtitle seen, so a voice says it).
- about 16-19 s: a tunnel of red and white light streaks with two car silhouettes, fading to black.
- about 20 s: Codemasters logo, white on black.
- about 22 s: the key art fades in from a blur.
(V1, 0:00-0:24. https://www.youtube.com/watch?v=QpCVl3JJrd4)

### 2. Title screen: "press any button" (waits for input)

Frame `01`. The same key art as the splash. Top-left: EA Sports badge, F1 25 logo with the small "Formula 1 licensed product" mark. Under it, centred on the logo, "PRESS OPTIONS BUTTON" in small, thin, widely spaced capitals on two lines, then a tiny build number. The art is a still; nothing was seen moving. On PC/Xbox the wording will differ. If nobody presses anything, the EA Sports intro film plays again roughly every 65 s and then returns to this screen (V9, about 0:45 and 1:50). After the press, the prompt is replaced by three slanted bars that animate ("///") for about 8 s, then the art blurs and "/// PLEASE WAIT..." appears top-left for about 6 s, then a dark red streak background with "/// COMMUNICATING WITH ONLINE SERVICES..." for about 2 s. (V1, 0:24-0:48)

Music: not verified.

### 3. Transition wipe (about 1 s)

Between the title and the main menu, and again every time you enter or leave a major area, the screen is covered by flowing red and pink ribbons on black, with the EA Sports badge and F1 25 logo riding diagonally across. (V1, 0:48; V2, 0:08)

### 4. Main menu

Frame `02`. Background: three drivers in race suits, waist up, on a bright red field of blurred light streaks. Left column, top to bottom:

- logo
- four primary items in large heavy capitals: BRAKING POINT, CAREER, F1 THE MOVIE, F1 WORLD (the PS5 capture, a later game version, adds SURVIVAL CHALLENGE as a fifth)
- a thin rule, then secondary items in smaller capitals: LOCAL MULTIPLAYER, LEAGUE RACING, STORE, THEATRE, SETTINGS (the PS5 capture also shows PLAYER HUB)
- three lines of description for the highlighted item
- a wide news card with a picture, a coloured tag (GAMEPLAY / NEWS / MAIL) and a headline

Top-right status bar: "Go To Player Hub" prompt, level chip in a green diamond, Tier, Tech Level, a currency icon, the player name, a mail icon. Bottom-right: button prompts (Accessibility, Select, Quit Game).

Selection: the highlighted item gets a white rounded outline with a slightly lighter fill. Choosing Career opens a sub-list in the same place (DRIVER CAREER, MY TEAM CAREER, TWO PLAYER CAREER, CHALLENGE CAREER) (V8, 0:00).

There is no "Quick Race", "Grand Prix" or "Time Trial" item on this menu. All three sit inside F1 WORLD. (V2 and V3)

### 5. F1 World landing, then the Play hub

- F1 World landing: a 3D showroom with three player avatars standing in front of a large F1 logo wall. Left text list: PLAY, GARAGE, CUSTOMISATION, TROPHIES, SHOWROOM, with a description and "Upcoming Events" underneath. Fanzone card top-right. (V3, 0:09)
- Play hub, frame `03`: a dark, textured world map in pink behind everything. Top-left: a "PLAY" tag, then the highlighted mode's name in big capitals and four or five lines of description. Under it: "Equal Performance: OFF / CONFIGURABLE". Across the lower half: one horizontal row of large tiles that scrolls sideways, each with its name top-left and a round icon bottom-right. A thin white bar under the row shows the scroll position. Tiles seen, left to right: WHAT IS F1 WORLD?, SERIES, SOLO & MULTIPLAYER EVENTS, INVITATIONALS, RANKED MULTIPLAYER, GOALS (locked: "Complete 5 F1 World races"), GRAND PRIX, MULTIPLAYER GRAND PRIX, TIME TRIAL. (V2, 0:12-0:27; V3, 0:11-0:15)
- Time Trial's description reads: "Set the fastest time you can with the car and track of your choice. Your best lap is recorded, along with your player name and car, for other players around the world to beat! Visit EA Racenet to compare your best lap telemetry to that of other players." (V3, 0:13)

### 6. Choosing a Grand Prix (the "quick race")

Steps, each a full screen (V2, 0:27-1:05):

1. **Car class**: three tall picture cards side by side: F1 WORLD CAR, F1 2025, F2 2024 (the later PS5 version shows F1 2025, F2 2025, F2 2024). Close-up car photos; the selected card is brighter with a white outline and a pink underline under its title.
2. **Track list**, upper half of frame `04`: titled "CUSTOM CHAMPIONSHIP | 2025 FIA FORMULA ONE WORLD CHAMPIONSHIP". Left: a table with ROUND and TRACK columns; each row is a flag, the country in bold and the circuit name, with left/right arrows to change it; the next row says "Highlight To Add Next Track". You can build a race of one round or a short championship. Prompts: Insert Track Above, Delete Track, Advance, Back.
3. **Team select**, frame `05`: the car side-on in a studio, lit in the team colour, over big flat colour blocks and thin white outline shapes. The team's short name fills the width in huge outlined capitals behind the car; the full team name sits top-left under a "TEAM SELECT" tag. Along the bottom: a row of eleven square logo chips (ten teams plus the player's own); the selected chip has a white outline. Top-right: "EQUAL PERFORMANCE: OFF" with its toggle button. When you move to another team the screen briefly drops to a plain dark grey with three small slanted bars while the next car loads.
4. **Driver select**: a waist-up portrait of the driver, the name in huge letters behind (first name outlined, surname solid), on the team colour. One button changes driver.

### 7. Circuit facts shown

On the Grand Prix track list (upper half of frame `04`), the panel on the right shows:

- a strip of small round flags for every venue, with the current one enlarged
- a photo of the circuit with its outline drawn over it as a thick white line
- the tyre choices for the event: S C3, M C2, H C1, Intermediate, Full Wet, each with its coloured ring
- Location, Track Difficulty (Easy / Medium / Hard), Turns, Circuit Length (km and miles), Lap Record, Lap Record Holder (name and year)

On Time Trial's "Select Event" (lower half of frame `04`): a strip of circuit cards along the bottom (country name plus white outline), a facts panel top-left (outline with sector numbers 1/2/3, TURNS, CIRCUIT LENGTH, TRACK DIFFICULTY, LAP RECORD, LAP RECORD HOLDER), the country name in huge outlined letters, and the chosen car side-on at the right. Prompts: View Leaderboard, Start Session, Back.

### 8. Session options

Frame `06`: "GRAND PRIX SETTINGS". A large START EVENT tile on the left (a steering wheel wrapped in red ribbons), then a grid of option tiles three rows high that scrolls sideways. Top-right: "SETTINGS FILTER: Casual / Standard / Expert", which hides or shows rows. Bottom-left: a "Report Code".

Tiles seen in F1 25: ASSISTS, DIFFICULTY, WEEKEND STRUCTURE, WEATHER AND TIME OF DAY, RULES & FLAGS, SIMULATION SETTINGS, CONTROLS VIBRATION & FORCE FEEDBACK, AUDIO SETTINGS, ACCESSIBILITY OPTIONS; and from inside a session also ON-SCREEN DISPLAY, CAMERA CUSTOMISATION, GRAPHICS SETTINGS, TELEMETRY SETTINGS. (V2, 1:04-1:55; V5, 0:16-0:27)

A sub-screen (for example Assists, V4 at 0:41; no frame kept) is a list of rows on the left (name, left/right arrows, value), with a help panel on the right that explains the highlighted row and the current value. "Reset to Defaults" and "Back" bottom-right.

What each area offers:

| Area | Options | How sure |
|---|---|---|
| Assists | Driving Proficiency (preset or Custom), Steering Assist, Braking Assist, Anti-Lock Brakes, Traction Control, Dynamic Racing Line (seen: Corners Only), Dynamic Racing Line Type (2D / 3D), Colourblind Mode (Dynamic Racing Line), Hi-Vis Racing Line, Gearbox (seen: Automatic; Manual and Suggested Gear), Pit Assist, Pit Release Assist, ERS Assist, DRS Assist, Recurring Rewind Prompt. With the Casual filter only Steering Assist, Recurring Rewind Prompt and Colourblind Mode show. | read from F1 25 frames (V4) |
| Difficulty | AI Difficulty slider with named bands. EA says to change it 5 points at a time, then 1-2 points per circuit. | slider seen in F1 25; range not readable. EA: https://www.ea.com/games/f1/f1-25/news/f1-25-2026-season-edition-tips-and-tricks |
| Weekend Structure | Weekend Structure (seen: Standard), Practice Format (seen: Full, Off, Single Session), Qualifying Format (seen: Off, One-Shot, Full), Session Length (seen: Quickfire, Very Short, Short, Medium, Long). Session Length is how the number of laps is set; the captured race was 3 laps. | read from F1 25 frames (V2 and V8); exact lap counts per length not readable |
| Weather and Time of Day | F1 22 list: Quick Weather (Dynamic, Clear, Light Cloud, Wet, Very Wet), Session Start Time (Realistic, Random, Sunrise, Morning, Midday, Afternoon, Sunset, Dusk, Midnight, Dawn), custom weather per session, Forecast Accuracy. | tile seen in F1 25; rows are EA's F1 22 page: https://www.ea.com/able/resources/f1-22/ps5/weather-time |
| Rules & Flags | F1 22 list: Rules and Flags (On / Corner Cutting Only), Corner Cutting Stringency, Parc Ferme Rules, Pit Stop Experience (Broadcast / Immersive), Safety Car, Formation Lap, Formation Lap Experience. | tile and a similar row list seen in F1 25; row names are EA's F1 22 page: https://www.ea.com/able/resources/f1-22/ps5/rules |
| Simulation Settings (damage, collisions, opponents' strength) | F1 22 list: AI Difficulty 0-110, Recovery Mode (None / Flashbacks / Auto-Reset), Flashback Limit, Car Damage (Reduced / Standard / Simulation), Car Damage Rate, Collisions (On / Off), Race Starts (Assisted / Manual), Surface Type, Low Fuel Mode, Tyre Temperature. | tile seen in F1 25; rows are EA's F1 22 page: https://www.ea.com/able/resources/f1-22/ps5/simulation |
| Time Trial (ghosts) | F1 22 list: Display My Ghost (default On), Personal Best Telemetry Mode, Display Rivals Ghost (default Off), Rival Telemetry Mode, Current Lap Telemetry Mode, Reset Personal Best Ghost. | EA's F1 22 page only: https://www.ea.com/able/resources/f1-22/ps5/time-trial |

Not found: a setting for the number of opponents. The grid in the captured Grand Prix was the full 20 cars. Time Trial has no opponents and its team select shows "EQUAL PERFORMANCE: ON".

### 9. Loading screen

Frame `07`. A full-screen still of a corner of the circuit. Top-left chip: three slanted bars and "LOADING...". Lower-left: the mode in very large heavy white capitals ("GRAND PRIX", or "TIME TRIAL"), then a line of small bold capitals split by thin red bars ("RACE | BELGIUM | ROUND 1/3"; for time trial, the event name), then a tip: a bold heading and three lines of text. Right side: tall translucent red blocks and thin pale teal lines with small arrow ticks. Length not measured. (V2, 1:56; V3, 0:31)

### 10. Pre-race sequence (about 2 minutes if nothing is skipped)

Times are seconds after the loading screen ends (V1, 2:35-4:55):

| When | What is on screen |
|---|---|
| 0-3 s | Black. |
| 3-23 s | **Aerial fly-over** of the circuit and the city behind it, slow drifting camera, daylight. At about 6-11 s the **event title card** is laid over the centre (frame `08`): a dark slate rounded rectangle about half the screen wide, a thin light border, two red slanted bars top and bottom centre, the EA Sports and F1 25 logos, then the official race title in three lines of wide heavy white capitals. At about 18-20 s a smaller card of the same style shows the **weather**: sun icon, "21°C", "Clear (Dry)". Commentary subtitles run along the bottom throughout, so a commentator is talking. |
| 24-37 s | **3D circuit map** (frame `09`): the track as a glowing red and white ribbon on a dark model of the area with plain white block buildings, under curved red lines. Top-left tag "MELBOURNE - AUSTRALIA" with a flag. Bottom-left: TRACK DISTANCE (km / miles) and TURNS, in red numerals. The camera circles while labels switch on in turn: start line, SECTOR 1/2/3, DRS ZONE 1-4, DETECTION points, then turn numbers. A sponsor strip runs along the bottom near the end. |
| 38-46 s | **Country flag card**: the host country's flag waving, full screen, with a small "STARTING GRID" plate in the middle. |
| 47-86 s | **Starting grid** (frame `10`): a dark navy panel over the flag. Race title in a line above it. "STARTING GRID" centred at the top. Two drivers at a time, standing figures left and right, with the position in huge numerals in the top corners ("1ST", "2ND"), first name in light type over the surname in heavy capitals, team logo beside the name. Down the middle, the staggered grid slots fill in with three-letter codes. Ten pairs, about 4 s each; the commentator reads the names (subtitles). |
| 87-90 s | The flag again, briefly. |
| 91-117 s | **Grid shots**: four or five close shots on the real grid: the safety car, then individual cars with mechanics, tyre blankets, umbrellas and crowd behind. A lower-third tag bottom-left gives position, driver name and team ("3RD / Yuki TSUNODA / Red Bull"). Two commentators talk (subtitles; one introduces "Naomi Schiff"). |
| 118 s on | Black, then the **player's cockpit view on the grid**, crew standing around, a TV cameraman ahead. Subtitle "Radio check. Radio check." Bottom-right prompts: "Car Setup", "Start Race". This waits for the player. Car Setup opens a row of six preset cards (Custom Setup, Maximum Downforce, Increased Downforce, Balanced, Increased Top Speed, Maximum Top Speed). |

Whether each part can be skipped was not checked. The PC capture (V6) shows the same order: fly-over, title card, weather card, then a strategy screen before the grid.

Sound: commentary and race-engineer radio are confirmed only through their subtitles. Music under the sequence: not verified.

### 11. The five-light start

Frame `11`. The view is not the driving camera: it is low in front of the player's car, looking back along the grid, with name tags floating over the cars behind. Five large red circles sit in a row at the top centre of the screen as an overlay and light one at a time, left to right, about one per second; then all go out. The HUD is already on. Bottom-right, a prompt panel walks through the manual start: "HOLD CLUTCH" and "REACH OPTIMAL RPM", then "RELEASE THE CLUTCH" and "ACCELERATE". The cut to the driving camera happens at about lights-out; the exact moment was not captured. (V1, 4:50-4:57)

### 12. Driving HUD

Read from frames `12` (driving) and `11` (start).

| Where | Element |
|---|---|
| Top-left | **Session and timing tower**: a dark translucent block about 16% of the screen wide. Header: F1 logo and "RACE". Under it "LAP 1 / 3". Then five rows, the two cars ahead, the player, the two behind: position number, a thin team-colour bar, team logo, surname in capitals, a tyre-compound ring, and in an extension to the right the gap to the player ("-1.001", "+0.351"; the player's own row shows dashes). |
| Top-centre | **Start lights** (at the start only). Later, **message tags** such as a green "CLEAN LAPS x1". |
| Top-right | **Lap panel**: a dark block with three small sector bars labelled S1 S2 S3, the position as "5 / 20" on the left, the running lap time on the right, and a red rule underneath. Extra lines (last and best lap) drop down under it at times; they were too small to read in the overview frames. |
| Over other cars | **Driver tags**: a small dark label with position, a team-colour bar and surname. |
| Around the car | **Proximity arrows**: red chevrons at the side of the screen or next to a car when someone is alongside or close behind. |
| Bottom-left | **Mini-map**: no box, just a short ribbon of the track ahead and behind, dark with a bright green end, a coloured dot per car, an arrow for the player and a chequered marker at the line. It turns with the car. |
| Bottom-centre | **Dial cluster**, see-through, sitting over the car's shadow: left ring "BATT 100%" (lime ring that drains), centre the gear in a large numeral ("N", "1", "5") with a row of shift-light dots above it, right ring with speed ("KPH 194") over "RPM 10306" and a red arc at high revs. A small white downward triangle sits just above the cluster; what it marks was not verified. |
| Bottom-right | **MFD** (multi-function display): folded away it is a slanted strip with three small icons (radio, menu, a ring). It opens into a panel for brake bias, differential and similar; at the start it carries the clutch prompts. |
| Bottom-centre, lower | **Subtitles** for the race engineer and commentary, white on a dark strip. Short system lines such as "DRS now enabled" appear bottom-left. |

The same elements stay in the same places in other cameras (seen in TV Pod and Nose in V1, about 7:20; cockpit view has its own on/off switch in F1 22). EA's F1 22 page lists the movable HUD pieces as: Virtual Rear View Mirror, Central Message System, Session Timer, Lap Counter, Lap Information, Pit Window, Dial, MFD, Wrong Way Indicator, Track Map, Objectives & Tutorials, Position Information, Position Counter, Flag Message System, Practice Program Information, Pit Timer; with switches for Delta Time, Proximity Arrows, Driver Tags, Start Lights, Virtual Rearview Mirror, Mini-Map or Full Track Map, and Map Rotation. F1 25 lets you turn individual HUD elements off or all of it. https://www.ea.com/able/resources/f1-22/ps5/on-screen and https://www.ea.com/en-au/able/resources/f1-25

Not verified for F1 25: the time-trial HUD (delta to ghost, sector colours) and the virtual mirror, because no time-trial lap was captured.

### 13. Pause menu

Frame `13`. The picture freezes and dims. Top-left tag "PAUSE MENU". A list panel on the left two-thirds:

1. Instant Replay / Rewind
2. Restart Session
3. Race Director
4. Camera (changed in place with left/right: Wing, Nose, Nose (alt), Cockpit, TV Pod...)
5. Settings
6. Tutorials
7. Invites & Requests
8. Retire from Session
9. Quit to Main Menu

A one-line description of the highlighted row sits in a small panel at the right. Bottom-left: a rotating hint (bold heading, three lines, "NEXT HINT" button). Bottom-right: Back. This capture is from an online-capable F1 World race; a time-trial pause menu may differ and was not captured. (V5, 0:00-0:14)

### 14. End of race and the results screen

Sequence after the chequered flag in a 3-lap Grand Prix (V1, 9:28-12:40; times good to about 8 s):

| When | What is on screen |
|---|---|
| 9:28 | Flag. The driving view continues on the slow-down lap with the HUD removed; race-engineer subtitles. |
| 9:44 | A full-screen red wipe with the F1 logo, and the commentator's line about the winner (subtitle). |
| 9:52-10:10 | Celebration shots: the winner's mechanics, the winner standing on the car. |
| 10:16-10:50 | Podium ceremony: the drivers walk on, a wide shot of the podium with three flags above it, the team in the crowd, champagne. A subtitle mentions the winner's national anthem. EA says these podium sequences were reworked for F1 25. https://www.ea.com/games/f1/f1-25/news/f1-25-advancements-deep-dive |
| 10:56 | "PODIUM PASS" logo on black (the game's progression track), about 2 s. |
| 11:04 | "TOTAL SESSION XP +200" over a dimmed view of the circuit. |
| 11:12 | Podium Pass level bar with a short list of what earned XP. |
| 11:20 | **Results screen** (upper half of frame `14`). |
| 11:28 | A short menu on the results screen: Advance, View Replay, Race Director, View Highlights. |
| 12:16 | Loading screen ("F1 25", "SAVING GAME...") back to F1 World. |
| 12:32 | "RACE REWARDS: +15 FAN POINTS" screen, then (not seen) the hub. |

The results screen: the circuit, live and slightly blurred, behind one large dark rounded panel. Tag top-left "RESULTS (OVERALL)". Inside: "FORMULA 1" in very large capitals, under it "AUSTRALIAN GRAND PRIX - RACE". Left: a standing portrait of the winner with "WINNER" across the bottom. Right: the table.

| Column | Shows |
|---|---|
| POS. | Position, with a small green up arrow, red down arrow or white dash for places gained or lost against the grid |
| DRIVER | Flag, a thin team-colour bar, first name and SURNAME |
| GRID | Starting position |
| STOPS | Pit stops |
| BEST | Best lap; the fastest lap of the race is in purple |
| TIME | Total race time for the winner, gap ("+1.783") for everyone else |
| PTS. | Points |

Fourteen rows fit; the list scrolls. Two rows carry a thin white marker at the left edge: the player's car and the team-mate's. Commentary continues over it (subtitles). Prompt: Advance.

### 15. Time trial: results, rivals and the leaderboard

**Captured: the results screen at the end of a time-trial session** (lower half of frame `14`; V7, 19:16-19:37). The session ends with the same Podium Pass steps as a race: logo on black; then over a dimmed aerial of the circuit "XP HIGHLIGHTS" lines arrive one at a time ("COMPLETE LAP +25", "COMPLETE PERSONAL BEST LAP +25", "NEW LEADERBOARD POSITION +25"); "TOTAL SESSION XP +75"; the level bar; then the results panel.

The panel is titled "FORMULA 1 / JAPAN - TIME TRIAL" and has three blocks:

1. **FASTEST LAP**, three rows: the player's best lap this session (row outlined in white), "Personal Best", and the rival (another player's name and team).
2. **SESSION BEST LAP TIMES**: a numbered list of the session's laps (NO., LAP), five rows, empty rows shown as dashes.
3. **SESSION THEORETICAL BEST**: the sum of the best sectors, on a darker strip at the bottom.

| Column | Shows |
|---|---|
| DRIVER | Player name, "Personal Best", or the rival's name |
| TEAM | Team icon and team name |
| TIME | Lap time |
| GAP | "+/-" for the reference rows, a signed gap for the rival ("-0.157") |
| S1, S2, S3 | Sector times |
| PEN. | Penalties |
| CUSTOM SETUP | Yes / No |
| ASSISTS | Three small round icons, lit green when that assist was on, grey when off |

Colour carries the comparison: a time in green is the player's own best, a time in purple is the best of the rows shown (here the rival's lap and first two sectors). So the player's own lap, personal best and one rival sit directly under each other.

Prompts along the bottom: Replay, Replay Fastest Lap, View Super Licence, Restart, View Profile, Advance.

**Not captured: the online leaderboard itself.** What can be said:

- It opens from "View Leaderboard" on the Select Event screen (lower half of frame `04`) (V3, 0:25).
- The game says your best lap is stored with your player name and car, and that lap telemetry can be compared on EA Racenet (V3, 0:13).
- A new board position is rewarded when a session ends ("NEW LEADERBOARD POSITION +25", V7, 19:20).
- A player report for F1 25 mentions a "Friends" tab beside the global board. https://forums.ea.com/discussions/f1-games-franchise-discussion-de/connection-lost-when-switching-to-friends-tab-in-leaderboards-steam-%E2%80%93-f1-25/13226915
- An older F1 22 thread says a rival is chosen by selecting a row on the board and choosing "Set as rival". https://forums.ea.com/discussions/f1-games-franchise-discussion-en/race-friends-ghost-in-time-trial/8446410
- F1 22's settings show two ghosts on track: your own best lap (on by default) and one rival (off by default). https://www.ea.com/able/resources/f1-22/ps5/time-trial
- The leaderboard's own columns, how your row is marked there, and its filters: not verified. It is likely to reuse the columns of the results table above, but that is a guess. (Both forum pages were read only through search-result summaries; the pages refused direct access.)

### 16. Back to the menus

Quit to Main Menu from the pause menu, or Advance from the results screen; a loading screen with "SAVING GAME..." follows, then a rewards screen, then F1 World. The red ribbon wipe plays between menu areas.

## Visual language

Colours are averages of small patches in the JPEG frames, so they are approximate.

**Colours**

| Use | Approx. hex |
|---|---|
| Menu background, near black with a purple cast | #09000F to #19001D |
| Light streaks on the menu background | #532533 (dim) up to #A42830 and #BD544D (main menu red) |
| Label tags ("PLAY", "PAUSE MENU", "TEAM SELECT") and the underline of the selected tile | #DC4C6F, a raspberry pink-red |
| Thin red rules and separators | #B72345 |
| World map on the Play hub | #974050 on a dark green-grey #1D2B28 |
| Panels and list rows | #212528 to #35383D, slightly see-through; selected row #565960 |
| Unselected tile | #111018 |
| Pre-race card | #222832 with bars of pure red #E60009 |
| Starting-grid panel | navy #08142E to #100628 |
| HUD blocks | slate #2F333E, lap panel #1E2B3C, both see-through |
| Start lights | #FF3D4A |
| Battery ring | lime #C3F385 |
| Text | white; secondary text light grey |
| Team select | the whole screen takes the team colour (Alpine: #41ADC7) |

**Type**

- Headings, tile names, driver surnames and the big titles are a wide, heavy, upright sans in capitals with squared-off curves, close to Formula 1's own broadcast lettering. Numerals are very wide and squared ("2025", "1ST").
- Body copy, list rows and descriptions are a regular-weight geometric sans in sentence case, fairly small.
- First names are set light above heavy surnames.
- Background words (team, driver, country) are the same wide capitals drawn as a thin white outline with no fill, several times the height of anything else, partly hidden behind the car or driver.
- Small utility text ("PRESS OPTIONS BUTTON", "/// LOADING...") is light, widely spaced capitals.
- Italics appear only in the game logo. The slant shows up instead as the three-bar "///" device and the angled red bars on cards.

**Panels and shapes**

- Rectangles with small rounded corners (about 6-8 px at 720p) and a hairline lighter border. No drop shadows; depth comes from transparency over the moving background.
- Section name in a small filled tag at top-left, always in the same place (x about 5% of the width, y about 13% of the height).
- Wide left and right margins of about 5%; button prompts always bottom-right, built from the platform's coloured button glyph plus a word.
- Tiles hold a title top-left and a ghosted round icon bottom-right; a thin white bar under a tile row shows the scroll position.
- Pre-race and HUD graphics use the same dark slate blocks with red accents; thin pale teal lines with arrow ticks decorate the loading screen.

**How selection is shown**

- A white rounded outline around the item, the item's fill a step lighter, and for tiles a short raspberry underline beneath the title. Everything not selected is dimmed.
- Lists show left/right arrows beside a value that can be changed in place.
- A help panel at the right always explains the highlighted item.

**Motion**

- Backgrounds never sit still: blurred red and pink streaks drift diagonally.
- Area changes use the one-second ribbon wipe with the logos.
- Cars and drivers on select screens are live 3D renders that cut (through a brief plain grey holding screen) rather than slide.
- Pre-race cards pop in over slow aerial camera moves; the 3D map labels switch on one after another; grid pairs replace each other every 4 s or so.
- Easing and exact timings inside these moves could not be judged from frames 2-5 s apart.

## What could not be found or verified

- All music and sound. Commentary, engineer radio and the EA Sports sting are known only from subtitles.
- The online time-trial leaderboard screen, and the time-trial HUD with a ghost and delta.
- Lap counts behind each Session Length, the AI Difficulty range in F1 25, and the F1 25 row lists for Weather, Rules & Flags and Simulation (F1 22's lists are given instead).
- A setting for the number of opponents.
- Whether the pre-race parts can be skipped, how long loading takes, and the exact moment the start view cuts to the driving camera.
- What the small white triangle above the dial cluster marks.

## Track map (looked up 2026-11-23)

The official game has two kinds of track map, chosen in the on-screen display settings (EA's accessibility pages for
F1 22 and F1 24 describe them):

| Kind | What it shows | Notes |
|---|---|---|
| Mini-map | the road close round your car | the default; it turns so that ahead is up |
| Mini-map with map rotation off | the same close view, north always up | rotation is its own switch and only applies to the mini-map |
| Full track map | the whole lap, fixed | |

The map can also be switched off, scaled and faded like every other on-screen item. In this game: Track map tile in
the settings, N while driving (Mini-map, Mini-map not turning, Full track, Off).
