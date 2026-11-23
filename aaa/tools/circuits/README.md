# Real circuit centre lines

Makes `public/circuits/<id>.json` (one per circuit, in the format `src/track.js` loads) and
`public/circuits/index.json`, and draws `sheet.svg` / `sheet.png` so a person can compare every shape
with a real track map.

## Run it

Python 3 (standard library only) and node. From this folder:

```sh
python3 fetch.py        # download the sources into cache/ (skips what is already there)
python3 build.py        # write public/circuits/*.json (fetches street-circuit roads and heights it still needs)
node check.mjs          # run the game's buildTrack() on every file and print the checks
python3 sheet.py        # draw sheet.svg and, if Chrome or Brave is installed, sheet.png
```

`python3 fetch.py monza spa` and `python3 build.py monza spa` do only those circuits.
`python3 build.py --dry` builds without writing; `--noheights` skips the height servers. `python3 sheet.py --check monza` writes
`cache/check_monza.png`: our line in black, a real Formula 1 lap in red, the hand-drawn guide as blue dots
(add `--box=xmin,ymin,xmax,ymax` in metres to zoom in).

Everything downloaded is kept in `cache/` (git-ignored), so a second run does not fetch again. Requests carry a
generic User-Agent and nothing else. The servers are slow on purpose: Overpass takes about a minute per circuit,
the height server one request a second, OpenF1 thirty a minute. A full first run takes about 40 minutes.

To add a circuit, add a row to `circuits.py` and run the four commands.

## Where the data comes from

| What | Source | Licence | Shipped in the JSON? |
|---|---|---|---|
| Shape of most circuits | OpenStreetMap ways tagged `highway=raceway` (Overpass API) | ODbL 1.0, © OpenStreetMap contributors | yes |
| Which ways belong to the Formula 1 layout; shape where OpenStreetMap cannot close the lap | [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits) GeoJSON | MIT, © Tomislav Bacinger | only for circuits whose `source` says so |
| Road width | "Reference width" column of the FIA's list of licensed circuits (fia.com, `circuits_fia<date>.pdf`); the figures are in `circuits.py` | published list | width number only |
| Second shape to compare with; a second, satellite-measured width | [TUMFTM/racetrack-database](https://github.com/TUMFTM/racetrack-database) | LGPL-3.0 | width number only (`widthMeasured`) |
| Heights | opentopodata.org (`eudem25m`, `srtm30m`, `ned10m`, `aster30m`, `mapzen`); IGN RGE ALTI for Monaco | open data (EU-DEM, NASA SRTM/ASTER, USGS 3DEP, Mapzen terrain; IGN: Licence Ouverte 2.0) | yes |
| Start/finish line, racing direction, and a check of shape and heights | one lap of Formula 1 car positions per circuit from the MultiViewer circuit API and the OpenF1 API | no open licence (Formula 1 timing data) | no, used to check and to place the start line |

Each JSON names its own source and licence in `source` and `sourceLicence`. Note that ODbL asks for the credit
"© OpenStreetMap contributors" wherever the data is shown or shipped, and that a changed copy of the data stays
under ODbL.

## How a circuit is built

1. **Guide.** The bacinger line (about one point every 40 m, drawn by hand) says where the current Formula 1
   layout runs.
2. **Shape.** OpenStreetMap maps each circuit as many short ways, with pit lanes, old layouts and kart tracks
   mixed in. `build.py` joins them into one loop by walking the map from mark to mark along the guide and keeping
   the cheapest chain of paths (pit lanes, kart tracks and ruins are left out first). If the raceway ways do not
   close the lap (street circuits), public roads are added, and as a last try short steps across medians (a lap
   that needs more than 40 m of such steps is thrown away). If that fails too, or agrees worse with the real lap,
   the hand-drawn guide itself is used, with a smooth curve through its points.
3. **Check against a real lap.** A lap of Formula 1 car positions is laid over the shape (it may turn, shift and
   scale, never mirror). A car does not drive the centre line, so a few metres of difference are normal; a shape
   whose 95% distance is over 8 m or whose worst distance is over 16 m is left out. The lap's first point is the
   timing line and its order is the racing direction: that is how the start/finish line and direction are set.
4. **Smoothing.** The joined line is sampled every 2 m and smoothed over about 4 m, which rounds the small corners
   between hand-placed map points without moving a hairpin by more than about half a metre.
5. **Heights.** Sampled every 20 m. Samples in a tunnel or at a bridge (from OpenStreetMap tags) are replaced by a
   straight ramp, because a height model sees the roof or the ground below. Then a 3-sample median and smoothing
   over about 35 m, around the closed loop so there is no step at the line. The result is compared with the height
   the Formula 1 car reported along the same lap. If the error is more than half the spread of the real heights,
   or the total rise is off by more than a quarter, the model is not believable and the circuit is shipped flat (`"heights": "flat"`).
6. **Control points.** The game runs a uniform Catmull-Rom spline through the points. That spline is only smooth
   to first order, so the points are placed half a bend's radius apart (about 30° of turn between two points:
   15 to 25 m in normal corners, 5 to 8 m in a hairpin), up to 45 m on straights, with the spacing changing slowly.
   Then it is checked: the game's spline through them must stay within 0.45 m of the smoothed line.
7. **Output.** Racing direction, start/finish first, bounding box centred on (0, 0), lowest point at height 0,
   x = east, z = south, no repeated closing point.

`python3 build.py --heights=car` uses the Formula 1 car heights themselves instead of a height model. They are
better (they match the published figures to about a metre) but come from Formula 1's timing feed, which has no
open licence, so this is not the default.

## What `check.mjs` checks

For every file, after the game's own `buildTrack()`: lap length within 1.5% of the official length; no control
point gap over 60 m; no kink (no single 2 m heading step may stand out from the steps either side of it by more than 3°);
minimum corner radius at least 6 m (shown with its distance from the start, so it can be matched to the real
hairpin); the first real corner turns the way the real Turn 1 does; the loop runs clockwise or anticlockwise as
officially stated; centred; lowest point 0; no slope over 22%. It also prints the total rise next to the published
figure.

## Circuits that are left out

`build.py` deletes the JSON of a circuit that fails and prints why. On 22 Nov 2026 three did:

- **Albert Park (Melbourne)**: the track crosses a car park that has no mapped road, and the hand-drawn line still
  has the chicane that was removed in 2022 (up to 20 m from the real lap).
- **Marina Bay (Singapore)** and **Las Vegas**: both the road centre lines and the hand-drawn line sit 8 to 9 m
  (95% figure) from the real lap. On wide boulevards the track is not the middle of the road.

## Known limits

- The start/finish line is right to about 30 m. The three sources that mark it (MultiViewer, OpenF1, the first
  point of the TUM files) differ by that much.
- The line is the middle of the mapped track, not the racing line, and the width is one number for the whole lap: the
  FIA's reference width. Real roads change width round the lap (Monza measures 8 to 11.5 m in the TUM files, Suzuka
  8 to 14.5 m); the game does not follow that yet. Madrid is not in an FIA list yet, so its 12 m is an estimate.
- The first point is the timing (finish) line. At some circuits the starting grid is further on: about 310 m at
  Monza and 230 m in Mexico City.
- Suzuka's bridge: the two levels come out only about 1 m apart in height (really about 5 m); the height model
  does not see the bridge deck.
- Height models are coarse (25 to 30 m cells). Banking, kerbs and short crests are not in them.
