# Notes: JavaScript port of TORCS simuv2 (`aaa/src/torcs`)

Source: `upstream/torcs-src/torcs/torcs/src/modules/simu/simuv2`, commit ff5c1aa, GPL v2+. The port keeps the file names, function names, struct member names and the order of every operation.

## Run

```
node tools/torcs-ref/js/run.mjs                 # all scenarios -> out-js/<name>.csv + out-js/params.json
node tools/torcs-ref/js/run.mjs kerb --every=1  # one scenario, a row after every step
node tools/torcs-ref/js/compare.mjs             # out-js against out-native, plus sanity numbers
node tools/torcs-ref/js/compare.mjs launch_brake --until=20   # only the rows up to t = 20 s
sh   tools/torcs-ref/js/lockstep/build.sh       # once: native state dumper (uses harness/build/obj)
node tools/torcs-ref/js/lockstep.mjs            # step-by-step check against the native code
```

## Files

| JS file | From |
|---|---|
| `aero.js axle.js brake.js car.js differential.js engine.js steer.js susp.js transmission.js wheel.js atmosphere.js` | the simuv2 `.cpp` of the same name, complete except the `...ReConfig` functions |
| `simu.js` | `simu.cpp`: `SimInit`, `SimConfig`, `SimUpdate`, `ctrlCheck`, `RemoveCar` |
| `collide.js` | `collide.cpp`: only `SimCarCollideZ` (chassis against ground). `SimCarCollideXYScene` is an empty function |
| `sim.js` | `sim.h` globals (`Sim.SimDeltaTime`, `Sim.SimCarTable`, rule factors) + `categories.cpp` tables + `urandom` |
| `carstruct.js` | `carstruct.h` and the part headers: `newCar()` = a zeroed `tCar` |
| `interfaces.js` | `interfaces/car.h`, `track.h`, `raceman.h`: constants, section and parameter names, `newCarElt()` = a zeroed `tCarElt` |
| `tgf.js` | `PI`, `G`, `SIGN`, `MIN`, `MAX`, `NORM_PI_PI`, `RAD2DEG`... from `tgf.h` |
| `sg.js` | the plib functions used: `sgMakeCoordMat4`, `sgMakeRotMat4`, `sgTransposeNegateMat4`, `sgXformVec3` |
| `params.js` | the read side of `libs/tgf/params.cpp` with its own small XML reader |
| `index.js` | `createSim(carXml, ground, options)`; the ground functions are described at the top of the file |

The C shortcut macros (`_pos_X`, `_gear`, `_skillLevel`...) are not kept: use the full path (`car.pub.DynGC.pos.x`, `car.priv.gear`, `car.info.skillLevel`).

## Start state used by `run.mjs` (same as NOTES-native.md)

- `SimInit(1, ground, fuelFactor 1, damageFactor 1, tireFactor 0)`, skill level 3, `raceInfo.state = RM_RACE_RUNNING` on every step, `maxDammage = 10000`.
- X = 0, yaw = 0, roll = pitch = 0, all speeds 0.
- Y = float(float(Y0 + 50) - 50), because the native harness goes through the float `trkPos.toRight`. That gives 6.20000076 for `start 6.2` and 7.15000153 for `start 7.15`; exact for 0, -4 and 12.
- Z (`DynGC.pos.z`) = ground height 0 + 0.2f = 0.200000003. The car is then thrown up by its springs and settles in the first second, as in the native run.
- Then `SimConfig`. Fuel = 100 (the file's `initial fuel`; unit `l` is unknown to the reader, so it counts as 100 kg). Tank 100. Engine at tickover, gear 0.
- Scenario line applies up to and including step `round(tEnd / 0.002)`. The five controls are written into `car.ctrl` before every step, as floats.
- CSV: `toFixed(6)` on every value (gear too), `rpm = rads * 9.549296585`, t = k * 0.002.
- Surfaces are read from e-track-3.xml with `params.js` and the same six calls as `track4.cpp` (friction, rolling resistance, roughness / 2, 2π / wavelength, dammage default 10, rebound default 0.5). Strip functions as in `harness/track_stub.cpp`; `RtTrackGetSideNeighbourSeg` returns null, so no surface blending.

`createSim` defaults are these same values (height 0.2, skill 3, factors 1 / 1 / 0, max damage 10000, running). All can be set through `options`.

## Numbers

Plain doubles everywhere, same order of arithmetic. Float rounding is reproduced only where a value is stored once and then used as a constant:

- `params.js`: values are parsed to float, every unit factor is applied in float, defaults come back as floats. `out-js/params.json` is byte-identical to `out-native/params.json` (300 calls).
- `Sim.SimDeltaTime = Math.fround(0.002)`, `G = fround(9.80665)`, `aMax`, the skid and damage tables, the rule factors, the `(tdble)(2π)` that `NORM_PI_PI` adds, plib's degrees-to-radians constant.
- `SimCarConfig`: the static wheel loads (`weight0`) are rounded to float at each step, and `wheel.js` / `differential.js` use the float values of `1.2f` / `0.33f`, because these make the defaults of "operating load" and "locking brake input torque". Without that, 3 of the 300 parameter entries differed in the 7th digit.
- `wheel.js`: the clamps `MIN(0.8f, lfMin)`, `MAX(1.6f, lfMax)`, `MAX(0.1f, RFactor)` use the float literal, since the literal can become the stored value.

Everything else (all per-step code) is double. So the port does not give the native digits; see "Comparison".

## Things I had to interpret

- **plib**: not on this Mac. `sg.js` is written from memory of plib's `sg.h` / `sg.cxx`. It agrees with `harness/include/plib/sg.h` on all four functions: same matrix layout, same shortcuts for an angle that is exactly 0, same formulas. Two small points: (1) I first wrote the degrees-to-radians constant as the literal `0.0174532925f`; the harness has `SG_PI / SG_180` with `SG_PI = 3.1415926535f`. Both are the same float (0.01745329238474369); `sg.js` now uses the harness form. (2) The one-argument `sgTransposeNegateMat4(m)`: I do not remember whether plib swaps in place or copies; both give the same result. Neither `sg.js` nor the harness header has been checked against plib's real source by me.
- **`urandom()`** (`rand()` in the original) feeds only the exhaust smoke value. Replaced by a fixed small generator; no output depends on it.
- **`getValNumFromStr`**: when `sscanf("%g")` converts nothing the original returns an uninitialised float. `params.js` returns 0. Does not happen with the car file.
- **Engine map**: the last curve element is 0/0 = NaN in the original (the extra point is a copy of the last one). Kept; it is never read because the rev limiter is below the last map point.
- **`car->Cosz`, `car->Sinz`** are never written in simuv2, so they are 0 and the corner velocities are not rotated. Kept (only the left-out wall check reads them).
- **`wheel->state = 0`** at the top of `SimWheelUpdateForce` wipes the on-air flag. Kept.
- **Duplicate names in a parameter file**: a duplicate parameter keeps the first one (the hash returns the first match); a duplicate section stops the parse, as in the original.
- **`RemoveCar`** (car out of fuel or damage above the limit) is ported, minus the SOLID call. The parking spot needs `ground.RtTrackLocal2Global`; without it the car is parked where it stopped. Not exercised by any test.
- **Globals**: simuv2 keeps `SimDeltaTime`, `SimCarTable`, the rule factors in file-level variables. They are on the `Sim` object; `createSim` points them at its own car before each step, so several simulations can exist.

## Left out

- Car-to-car and car-to-wall collision (SOLID), `SimCarCollideXYScene` (track borders), `SimCarCollideConfig/Init/Shutdown`.
- Pit stop: `SimReConfig` and every `...ReConfig` function, `SimAdjustPitCarSetupParam`, `RtInitCarPitSetup`.
- Telemetry printing (`SimTelemetryOut`), `SimShutdown`, `GfError` messages.
- What the race engine does around the physics: the 3 s settle with brakes on, the 2 s countdown (`RM_RACE_PRESTART` is handled inside `SimUpdate`, but nothing sets it), laps, penalties.
- Parameter files: writing, merging (category and driver set-up), `within` checks. `GfParmGetNum` does not clamp to min/max (the original does not either); min and max are stored and can be read with `GfParmGetNumBoundaries`.

## Checks

**Step by step (`lockstep.mjs`).** A small native program (`lockstep/dump.cpp`, linked with the harness's own object files) writes 283 members of `tCar` after every step. For each step the JS car is set to the native state of the step before, runs one step, and is compared with the native result. This has no accumulated drift, so a wrong formula or branch cannot hide. Result over the six scenarios (52,500 steps) plus two extra ones (`lockstep/scenarios`: full throttle with spin, rev limiter, reverse gear, gear requests during a shift, clutch slip), also run with a 2.5 m and a 6 m drop (chassis hits the ground, damage 23 and 94, skill 1 and 3) and with the tyre temperature model on (`--tire=1`):

- after `SimConfig` 403 of 409 set-up values agree to 2e-7. The 6 others are float cancellation in the original: `tireSpringRate` (never read after set-up, off by 2e-5) and two engine-map intercepts `b` (off by 3e-7).
- every member agrees after one step to about 2e-5 of its largest value, with two exceptions. Roll acceleration, roll speed and roll angle (up to 1.7e-3, 9e-4 and 1.6e-4): the left and right wheel loads cancel, and the 0.1 N noise comes from the damper force, which uses (travel - previous travel) / 0.002 and so magnifies float rounding of the travel. Longitudinal slip `sx` at standstill (up to 2.2e-4): a division by a speed near zero.
- no member shows a jump at a gear change, rev limiter, surface change, lock-up, landing or sign change.

**Event timing.** Clutch release after a shift takes 25 steps in float and in double; the steering rate limiter takes the same number of steps for the lock values used.

**Sanity** (JS; the native CSVs give the same numbers except where noted):

| | |
|---|---|
| no NaN | all runs finish; `run.mjs` stops on any non-finite value |
| launch_brake top speed | 78.49 m/s = 282.6 km/h at t = 20.0 s, still accelerating (native 78.49) |
| launch_brake braking from t = 20 s | best 0.1 s: 4.72 g at t = 20.04 (native 4.72); t = 20.2 to 20.7: 3.82 g (native 3.89); t = 22 to 22.5: 1.72 g (native 1.71) |
| grass_coast, clutch in, on grass | t = 11 to 14 s: 0.456 m/s² = 0.046 g, 11.4 to 10.0 m/s (native 0.456) |

## Comparison with out-native (new scenarios)

Largest absolute difference per scenario (`compare.mjs`):

| scenario | X | Y | yaw | vx | vy | yawRate | rpm | wheel speed | fz |
|---|---|---|---|---|---|---|---|---|---|
| corner | 0.036 | 0.161 | 0.0010 | 0.044 | 0.012 | 0.032 | 147 | 2.1 | 52 |
| grass_coast | 0.007 | 0.110 | 0.0007 | 0.014 | 0.006 | 0.016 | 0.0003 | 0.9 | 22 |
| kerb | 0.0002 | 0.004 | 0.0001 | 0.021 | 0.006 | 0.050 | 0.013 | 2.3 | 27 |
| launch_brake, t <= 20 | 0.042 | 0.534 | 0.0010 | 0.039 | 0.012 | 0.032 | 0.84 | 1.8 | 52 |
| launch_brake, whole run | 2.83 | 0.684 | 1.03 | 0.98 | 4.07 | 1.41 | 0.84 | 6.9 | 622 |
| spin_grass, t <= 12 | 0.024 | 0.152 | 0.0010 | 0.039 | 0.012 | 0.032 | 0.84 | 1.8 | 52 |
| spin_grass, whole run | 2.23 | 2.45 | 0.020 | 0.10 | 0.48 | 0.17 | 23 | 2.1 | 52 |
| split_grass | 0.084 | 0.026 | 0.035 | 0.068 | 0.10 | 0.060 | 0.0003 | 1.8 | 73 |

Z, roll and pitch agree to 0.0002 or better, vz to 0.004, except under braking in launch_brake (Z 0.0005, roll 0.0007, pitch 0.004, vz 0.014).

How I read them:

- **First second (standstill in neutral).** The rows are identical to 6 decimals for the first steps, then differ in the 5th to 6th decimal and grow: this is the phase where tiny speeds give full tyre force and the sign of a 1e-6 number decides the next step (NOTES-native.md says the same). It leaves a yaw difference of about 0.001 rad and wheel speed differences of 1 to 2 rad/s. All the "vx / yawRate / wheel speed / fz" maxima that occur before t = 1.7 s come from here.
- **Y** then grows with distance: 0.001 rad over 800 m is the 0.5 m in launch_brake at t = 20.
- **corner rpm 147**: one spike at t = 12.68. The car drifts left onto the grass; JS is 0.15 m further left and its left rear wheel reaches the grass 0.04 s earlier.
- **launch_brake after t = 20 and spin_grass after t = 12**: full braking from 78 m/s with locking wheels, and a spin. Both magnify small differences quickly. The JS port shows the same sensitivity to itself: changing the start height by one float step (0.2 to 0.20000002) moves its own launch_brake result by 3.1 m in X and 0.6 rad in yaw, and spin_grass by 2.1 m. Making the static wheel loads float-exact (a 1e-7 change) moved launch_brake's end point by 2.4 m.

These differences are larger than the -O0 / -O2 table in NOTES-native.md (which was measured on the first scenario set). I could not make them smaller without copying float rounding into every statement. I have no difference left that looks like a translation mistake, but the free-running comparison alone cannot prove that; the step-by-step check is the evidence.

## Places where the translation may not be exact

1. Float against double in all per-step code, and the C++ float versions of `sin cos atan2 sqrt exp...` against JS's double ones. One step differs by about 1e-7; see above for how that grows.
2. `sg.js` is from memory of plib (see above).
3. Branches no test reached: FWD and 4WD, free / viscous / none differentials (the limited slip and the spool path it falls into above the locking torque are covered), third suspension element and anti-roll bars (both zero in this car), slipstream (one car), `RemoveCar`, a broken / eliminated / finished car in `ctrlCheck`, surface blending at a segment edge (the strip has no neighbour), sloped ground (normal always (0,0,1)).
4. `params.js` XML reader is my own: it handles comments, DOCTYPE with external entities, attributes in any order, character entities. Attribute sorting before duplicate handling (the original sorts attributes) is not reproduced.
5. `GfParmGetStr` log entries and string defaults follow the native `parmlog.cpp` format; only 2 string calls exist (drivetrain type, differential type).
