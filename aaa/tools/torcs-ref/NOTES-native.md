# Native reference: notes for the porter

The harness in `harness/` runs the original TORCS simuv2 code (commit ff5c1aa) on the test strip of SPEC.md. This file lists everything needed to reproduce its runs, and what in the original code is easy to get wrong.

## Build and run

```
sh harness/build.sh     # about 10 s, clang, no dependencies; binary = harness/build/harness
sh harness/run.sh       # all scenarios -> out-native/<scenario>.csv + out-native/params.json
```

One scenario by hand:

```
harness/build/harness <car.xml> <track.xml> <scenario.txt> <out.csv> [params.json] [rowEvery] [telemetryStep]
```

- `rowEvery` (default 10): `1` writes a row after every step.
- `telemetryStep`: prints simuv2's own telemetry block for that one step (slip, wheel forces, accelerations).
- `harness/compare.py a.csv b.csv [limit]`: largest difference per column and when it first passes the limit.

## What is compiled

No upstream file is edited or copied. These are compiled straight from `upstream/`:

- simuv2: `simu car aero engine axle steer susp brake wheel transmission differential categories atmosphere` (.cpp), and `collide.cpp` through a two-line wrapper (first row of the table)
- parameter reader: `libs/tgf/params.cpp`, `libs/tgf/hash.cpp`, and the bundled expat `libs/txml/xmlparse.c xmltok.c xmlrole.c hashtable.c`

What stands in for the rest (every difference from a real TORCS build):

| What | How | Why |
|---|---|---|
| Wall contact `SimCarCollideXYScene` | `collide_wrap.cpp` includes upstream `collide.cpp` with that one function renamed, and supplies an empty one | SPEC: no walls |
| SOLID library (car-to-car and wall shapes) | `solid_stub.cpp`: empty functions, `dtTest()` returns 0. `SimCarCollideCars` is still the original code and runs every step; it finds nothing | SPEC: no other cars |
| plib `sg.h` | `include/plib/sg.h`, written to behave as plib 1.8.5 (plib is not installed and Homebrew has no formula). Used by the physics: `sgMakeRotMat4`, `sgMakeCoordMat4`, `sgTransposeNegateMat4`, `sgXformVec3`. The 2D vector helpers and `sgFullXformPnt3` are only there to link; they never run | needed by carstruct.h |
| Track module + `libs/robottools/rttrack.cpp` | `track_stub.cpp` (below) | SPEC: flat strip |
| `GfParmGetNum` / `GfParmGetStr` | `parmlog.h` is force-included in front of the simuv2 files and renames the two calls to logging wrappers that call the real functions | params.json |
| `GfCreateDirForFile` | one-line stand-in in `tgf_stub.cpp` (only used when writing parameter files) | to link params.cpp |
| `simuitf.cpp` | not compiled (module loader entry only) | |

Compiler flags that matter: `-O2 -ffp-contract=off` (no fused multiply-add, so every float operation is a plain IEEE operation), no `-ffast-math`. `-DHAVE_STRNDUP` only stops `portability.h` from redefining `strndup`.

Checked: address and undefined-behaviour sanitizers report nothing on the six runs, and filling uninitialised stack variables with zero or with a pattern does not change one output byte.

## Start state

The harness does what `initStartingGrid` + `SimConfig` do, for one car:

- `SimInit(1, track, fuelFactor = 1, damageFactor = 1, tireFactor = 0)`
- car file read with `GfParmReadFile(car1-ow1.xml)`, nothing merged
- X = 0, Y = `(float)Y0`, yaw = 0, roll = pitch = 0, all velocities 0
- **Z = 0.2** (`DynGCg.pos.z` = ground height 0 + "initial height"). 0.2 is the value in every shipped race manager file (`src/raceman/*.xml`); the code default of 0.3 is only used when the file has none. For this car `GC height` is also 0.2, so the car floor starts exactly on the ground with the suspension at travel 0. The springs throw the car up (Z peaks at 0.4116 at t = 0.24 s, wheels off the ground from about 0.1 to 0.3 s) and it settles at Z = 0.29304, pitch = 0.00356 by t = 1.0 s. That is the original behaviour for this start height.
- then `SimConfig`: the whole car state is zeroed first (`memset`), so wheel speeds, suspension travel, forces, brake temperatures all start at 0. Engine speed = tickover (523.598816 rad/s = 5000 rpm), gear 0, clutch state "releasing" with 0 time left.
- fuel = 100 (the file's `initial fuel`; tank = 100). Car mass 600, so the moving mass starts at 700 and drops as fuel burns.
- driver skill level = 3 (pro): `simSkidFactor` = 0, `simDammageFactor` = 1. With `tireFactor` = 0 the tyre temperature / wear model never runs and `currentGripFactor` stays 1.
- `s->_raceState = RM_RACE_RUNNING` for every step, `s->_maxDammage = 10000`, `carElt->_state = 0`, `s->_ncars = 1`.

Per step k = 1, 2, ...:

1. Controls: a scenario line applies up to and including step `round(tEnd / 0.002)`. So steps 1..500 use the line with tEnd = 1.0 and step 501 is the first with the next line. `ctrl.steer, accelCmd, brakeCmd, clutchCmd, gear` are written every step; all other `ctrl` fields stay 0.
2. `SimUpdate(&s, 0.002, -1)`.
3. After steps 10, 20, ... one CSV row with t = k * 0.002.

What the real race engine does around these calls and the harness does not:

- one `SimUpdate` and then 1500 more with `brakeCmd = 1` and race state 0 (3 s for the suspension to settle) before the race clock starts. Here the first second of each scenario does that job, without brakes.
- 2 s of countdown with `RM_RACE_PRESTART` (only steering, gearbox and engine run; gear forced to 0).
- `ReManage` after every step (laps, pits, penalties). It does not touch the physics unless the car is broken or out of fuel; neither happens in the six runs (damage stays 0).
- the category file and driver set-up merge, pit set-up (`SimReConfig`): never used.
- robots rewrite `ctrl` only every 0.02 s (humans 0.004 s). Here it is every step, as SPEC says. This matters in one place: see "controls are edited" below.

## The strip (`track_stub.cpp`)

Three segments (road, kerb, grass). Each is straight, width 100, no side segments, no barriers.

| Function | Returns |
|---|---|
| `RtTrackGlobal2Local(seg, X, Y, p, type)` and `...D` (double X, Y) | `toStart = X`, `toMiddle = Y`, `toRight = Y + 50`, `toLeft = 50 - Y`, each computed in the precision of the arguments and then rounded to float. `p->seg`: for `TR_LPOS_SEGMENT` chosen from `|Y|` (compared as double): `<= 6.5` road, `<= 7.8` kerb, else grass. For `TR_LPOS_MAIN` and `TR_LPOS_TRACK` always the road segment (as in TORCS, where these two always answer with the main segment) |
| `RtTrackHeightL`, `RtTrackHeightG` | 0 |
| `RtTrackSurfaceNormalL` | (0, 0, 1) |
| `RtTrackSideTgAngleL` | 0 |
| `RtTrackLocal2Global(p, X, Y, flag)` | `X = toStart`; `Y = toMiddle`, or `toRight - 50`, or `50 - toLeft` by flag. Only used to place the car |
| `RtTrackGetSideNeighbourSeg` | NULL, always |

Who asks for what: each wheel asks with `TR_LPOS_SEGMENT` and its own world X, Y (doubles) every step, and uses that segment's `kFriction` and `kRollRes`. The car body asks with `TR_LPOS_MAIN` (result not used by the physics). `SimCarCollideZ` asks for the point under the centre of gravity and under the four body corners.

Consequence of `toLeft = 50 - Y`: wheel.cpp blends the friction of two neighbouring surfaces when a tyre is within half its width of its segment's edge. With the SPEC's definition the edge is at |Y| = 50, and the neighbour is NULL, so **no blending ever happens**; each wheel takes one surface, switching at exactly 6.5 and 7.8.

Surfaces, loaded from e-track-3.xml with TORCS's own reader and the same six calls, defaults and conversions as `getTrackSurface()` in `modules/track/track4.cpp` (values are floats):

| | kFriction | kRollRes | kRoughness | kRoughWaveLen | kDammage | kRebound |
|---|---|---|---|---|---|---|
| asphalt-e3-1 | 1.10000002 | 0.0199999996 | 0.000250000012 | 3.14159274 | 10 | 0.5 |
| curb-red-e3 | 1 | 0.0199999996 | 0.00999999978 | 6.28318548 | 10 | 0.5 |
| grass-e3 | 0.400000006 | 0.0399999991 | 0.00499999989 | 12.566371 | 10 | 0.5 |

`kRoughness` = file "roughness" / 2, `kRoughWaveLen` = 2π / file "roughness wavelength". Kerb file values: friction 1.0, rolling resistance 0.02, roughness 0.02, wavelength 1.0. `dammage` and `rebound` are not in the file: defaults 10 and 0.5.

Only `kFriction`, `kRollRes` (wheel.cpp) and `kDammage` (`SimCarCollideZ`) are read on the strip. **Roughness does nothing here.** In TORCS it is not in simuv2 at all: `RtTrackHeightL` adds `kRoughness * sin(kRoughWaveLen * toRight) * sin(kRoughWaveLen * lengthAlongSegment)` to the ground height (and a ramp plus ripple on kerbs), and the surface normal is taken from those heights. Flat ground leaves all of that out, so grass and kerbs are smoother here than in the game.

## Left out

- walls, other cars (above)
- tyre temperature and wear (`tireFactor` = 0)
- ground bumps and kerb height (flat strip)
- surface blending at edges (above)
- slipstream (one car)

Kept: `SimCarCollideZ` (chassis against ground), damage, fuel use, the rev limiter, everything else. In the six runs the chassis never touches the ground (collision flags and damage stay 0).

## Output details

- CSV values are the 32-bit floats of the listed fields, printed with `%.6f`. `gear` is printed the same way (`3.000000`). `-0.000000` appears; compare numbers, not text.
- `rpm` = `engine.rads * 9.549296585` (TORCS's `RADS2RPM`, in double). Idle shows as 5000.000385.
- `params.json`: 300 calls, in call order. Numbers are printed with `%.9g`, enough to read back the exact float. `unit` is always null because simuv2 never passes a unit: the file's own `unit="..."` is converted to SI when the file is read. `GfParmGetEltNb("Engine/data points")` (= 21) is not logged.

Unit conversion in params.cpp, for anyone re-implementing it: the value is read with `sscanf("%g")` into a float. The unit string is cut at `.` `/` and `2`; each piece multiplies the float by a float factor, or divides once a `/` has been seen; `2` applies the piece before it twice. Unknown pieces (`l`, `N`, `m`, `kg`, `s`, `Pa`, `rad`) count as 1. `lbs` = 0.45359237 with no g, so `lbs/in` springs come out as kg/m and are then used as N/m (2000 lbs/in becomes 35716, not 350254). `deg` = `(float)(M_PI/180)`, `rpm` = 0.104719755f.

## Numbers: float, double, and how close a port can get

- `tdble` is a 32-bit float. Every stored value is rounded to float.
- An expression with a plain literal (`1.0 / car->mass`, `x / 2.0`, the `* 0.01` inside `RELAXATION2`, `RAD2DEG`) is computed in double and rounded when stored. With an `f` literal it stays in float.
- `SimDeltaTime` is a float: 0.0020000000949949026, not 0.002.
- `G` = 9.80665f. `PI` is a double.
- Position: `worldPosX/Y` are doubles (`+= (double)vx * SimDeltaTime`), and `DynGCg.pos.x/y` are those rounded to float. Wheel world X, Y are doubles, wheel Z is a float.
- Every rotation goes through plib in degrees: angle × (180/π) in double, rounded to a float, × the float 3.1415926535f/180f, then float sin and cos.
- `sin cos tan atan atan2 asin exp log sqrt fabs` with float arguments are the float versions (C++ overloads), not the double ones.
- The engine code calls `rand()` each step, for exhaust smoke only. No output depends on it.

Last-digit differences in sin and cos are enough to change the result a little. Proof: the same source built with `OPT=-O0 sh harness/build.sh` (separate `sinf`/`cosf` calls instead of clang's merged one, which differs in the last bit for about 1.3% of inputs) gives identical rows at first (up to t = 0.9 to 1.3 s; 3.0 s for grass_coast), then drifts apart by at most:

| scenario | X, Y (m) | yaw (rad) | vx, vy (m/s) | yawRate | rpm | wheel speed (rad/s) | fz (N) |
|---|---|---|---|---|---|---|---|
| corner | 0.007 | 0.002 | 0.010 | 0.008 | 26 | 0.7 | 13 |
| grass_coast | 0.010 | 0.0002 | 0.005 | 0.022 | 0.15 | 1.4 | 12 |
| kerb | 0.002 | 0.0002 | 0.012 | 0.013 | 0.16 | 0.8 | 21 |
| launch_brake | 0.021 | 0.011 | 0.019 | 0.044 | 70 | 1.1 | 20 |
| spin_grass | 0.006 | 0.0006 | 0.008 | 0.008 | 0.34 | 0.7 | 13 |
| split_grass | 0.0001 | 0.0002 | 0.004 | 0.005 | 0.15 | 0.3 | 4 |

(Z, roll, pitch, vz stay within 0.0003.) The large rpm and fz figures are single spikes at gear changes and at the rev limiter. A correct port that does not copy the float rounding step by step should land in this range, not on identical digits. A port that is wrong in the physics will be off by far more.

## Things in the original code that are easy to get wrong

Data:

- **Only the front right wheel has an `inertia` entry** in car1-ow1.xml (1.22). The other three take the code default 1.5. The car is not left-right symmetric.
- Brake `inertia` is read but never used: `wheel->I += wheel->brake.I` runs before the brake is configured, when it is still 0.
- `initial fuel` has unit `l`, which is unknown to the reader, so 100 litres is used as 100 kg.
- Springs: see `lbs/in` above.

Order inside one `SimUpdate` (per car): atmosphere, `ctrlCheck`, steer, gearbox, engine torque, wheel world positions, brake system, aero, wings, `SimWheelUpdateRide` ×4, axles ×2, `SimWheelUpdateForce` ×4, transmission (differential, engine speed, free wheels), `SimWheelUpdateRotation`, `SimCarUpdate` (forces, speed, corner positions, position, ground contact).

- `car->speed` is set at the very end, so aero and rolling resistance use the speed of the step before. Aero lift also uses the ride heights of the step before.
- **Controls are edited in place.** `ctrlCheck` clamps them, and after a gear change `SimGearboxUpdate` opens the clutch by itself (transfer 0) and cuts `ctrl->accelCmd` to 0.1 for the shift time (0.05 s, about 25 steps), unless the clutch pedal is already pressed. The harness rewrites the controls every step and the cut is applied again each step of those 25. A gear request made while the clutch is still releasing is ignored until it is done.
- `clutch->transferValue = 1 - clutchCmd` is set every step in `ctrlCheck`; the engine speed blend uses its 4th power, the torque path uses `min(3 * transferValue, 1)`.
- `RELAXATION2(x, prev, 50)` is "average of this step's raw value and last step's raw value". It is applied to the tyre forces Ft and Fn, and to wheel spin **inside** the integration loop (the next step integrates from the averaged spin). The effect on spin is that a wheel reacts to torque as if its inertia were 1.5 times larger.
- `SimWheelUpdateForce` starts with `wheel->state = 0`, which wipes the "wheel in the air" flag set a moment earlier in `SimWheelUpdateRide`. Both tests of that flag in the force code are therefore always false. A wheel only stops making force when its vertical force is negative or the suspension is fully extended.
- Rev limiter: above `revs limiter` the engine speed is set back to the limit and torque to 0 for that step. In gear with the clutch engaged, engine speed never goes below tickover (it is clamped, the wheels are not affected).
- Weight is turned into the car's tilted frame, but wheel loads act along the car's own Z and tyre forces along its own X. With the nose-down rest pitch of 0.00356 rad this leaves a constant forward push of m·g·sin(pitch), about 24 N.
- Rolling resistance = Σ wheel load × `kRollRes`, applied against the velocity, plus a yaw brake of `R * wheelbase / 2` that switches sign with the yaw rate. The car's inertia uses the mass without fuel; accelerations use mass + fuel.
- `SIGN(0)` is +1. Yaw rate is clamped to ±9 rad/s, roll and pitch to ±1.04 rad.

Behaviour that looks like a bug but is the original:

- **At standstill nothing comes to rest.** Slip is `(vt - wheelSpeed * r) / |vt|`, so at walking-pace-and-below speeds tiny numbers give full tyre force. In neutral the wheels keep twitching by about ±1 rad/s, with brakes locked the body speed flips around ±0.003 m/s, and the car slowly creeps and turns (yaw drifts by roughly 0.005 to 0.01 rad/s). These phases are the hardest to match digit for digit.
- **Full throttle in a low gear spins the car.** The rear wheels go straight to the rev limiter (about 112 rad/s in 1st while the car does 4 to 12 m/s), the tyres have almost no sideways grip left, and the small left-right differences above grow until the car swaps ends. A left-right symmetric copy of the car (front right inertia set to 1.5 like the other three) spins too, under a second later. With part throttle in the low gears (`harness/diag/straight_topspeed.txt`) the same build runs straight to 315.8 km/h.

## Sanity numbers (this build)

| | |
|---|---|
| launch_brake, top speed | 16.86 m/s = 60.7 km/h forward (vx) at t = 3.12 s; 18.3 m/s counting sideways speed at t = 3.36 s. The car spins at about 3 s and never recovers speed |
| launch_brake, braking (from t = 14 s) | starts at only 6 m/s, pointing back up the strip (yaw 2.1 rad), front wheels on the grass by then: 0.85 g steady, 1.09 g best 0.1 s, 1.23 g best single 0.02 s sample |
| grass_coast, coasting on grass | 0.340 m/s² = 0.035 g (t = 10.6 to 13.0 s, about 5 m/s). On the road stretch it crosses later: 0.017 g |
| no NaN | all six runs finish; the harness stops with an error on any non-finite value |

All six scenarios spin within the first 2.3 to 4.8 s (|yaw| passes 0.5 rad at: split_grass 2.32, kerb 2.74, corner / launch_brake / spin_grass 3.16, grass_coast 4.74 s), because each one uses 0.6 to 1.0 throttle in 1st gear. So none of them reaches the part its comment describes in the intended state.

Also: wheel centres sit at Y ± 0.70 (front) and ± 0.75 (rear) from the car's Y. With `start 7.3` (split_grass) the right wheels are at 6.55 to 6.6, which is kerb, not road.

Two extra runs, to check the harness and not part of the shared set (`harness/diag/`):

- `straight_topspeed.txt` (0.25 / 0.35 / 0.5 / 0.7 throttle in gears 1 to 4, then full): stays straight, top speed 87.7 m/s = 315.8 km/h. A hand estimate from engine power and the drag terms gives about 320.
- `straight_brake.txt` (same launch to 48 m/s, then full brake on the road): 3.25 g peak at 47 m/s with downforce, 1.87 g at 20 m/s, 1.66 g at 9 m/s with all four wheels locked. A hand calculation from the tyre formula at those wheel loads gives 1.67 g.

Coasting on grass by hand: rolling resistance 0.04 × 6954 N = 278 N, drag 25 N, minus the 24 N forward push from the pitch and 35 N from the wheels giving back their spin: 244 N on 700 kg = 0.348 m/s². The run gives 0.348 at that moment.
