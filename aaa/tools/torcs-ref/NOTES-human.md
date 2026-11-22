# Notes: TORCS human driver port (`src/torcs/human.js`)

Source: `src/drivers/human/human.cpp`, `pref.cpp`, `preferences.xml`, plus `GfctrlGetRefByName` and the joystick button edges from `src/libs/tgfclient/control.cpp`. Commit ff5c1aa. Check script: `node tools/torcs-ref/js/human-check.mjs`.

## API

```js
import { createHuman } from './torcs/human.js';
const human = createHuman(prefs);       // InitFuncPt + HmReadPrefs. Make a new one for every race.
human.initTrack(track);                 // optional; reads track.pits.speedLimit for the speed limiter
human.newRace(car, traintype);          // traintype = the car file's Drivetrain/type: 'RWD' (default), 'FWD', '4WD'
human.drive(car, input, dt, currentTime); // fills car.ctrl
human.HCtx                              // the driver's state (ParamAbs, ParamAsr, AutoReverseEngaged, ...), for a HUD
```

- `dt` = seconds since the previous `drive()` call (`s->driveDeltaTime[RM_DRV_HUMAN]`).
- `currentTime` = `s->currentTime`, race time in seconds, 0 at the green light (TORCS counts from -2.0 before it and calls the driver during the countdown too). Only used for one thing: the throttle/brake key ramp is off until `currentTime > 1.0`. If left out, the port sums `dt` since `newRace`.
- `human.js` imports `MIN, MAX, SIGN, NORM_PI_PI` from `./tgf.js`.

`input` fields (all optional):

| field | command (preferences name) | default binding | default behaviour |
|---|---|---|---|
| `left`, `right` | left steer, right steer | Left Arrow, Right Arrow | held = steering ramps |
| `accel`, `brake` | throttle, brake | Up Arrow, Down Arrow | held = 1, with ramp |
| `clutch` | clutch | `-` key | held = clutch 1, and auto clutch goes off for the rest of the race |
| `steer` | left steer + right steer as one joystick axis | | number: -1 = stick left, +1 = right |
| `accelAxis`, `brakeAxis`, `clutchAxis` | throttle, brake, clutch as joystick axes | | number 0..1 |
| `gearUp`, `gearDown` | up shift, down shift | BTN1-0, BTN2-0 (joystick buttons) | acts on press |
| `reverse`, `neutral`, `gear1`..`gear6` | reverse gear, neutral gear, 1st gear..6th gear | not bound | nothing |
| `absCmd`, `asrCmd` | ABS cmd, ASR cmd | `a`, `z` keys | toggles the aid on key release |
| `speedLimiter` | Speed Limiter | not bound | nothing |
| `brakeToFront`, `brakeToRear` | brake bias +, brake bias - | not bound | nothing |

Output sign: `car.ctrl.steer` positive = left (TORCS).

## Preferences and defaults

`prefs` is a flat object keyed by the original attribute names; it plays the part of the player's own section (`Preferences/Drivers/1`), which wins over everything. `prefs.mouse` and `prefs.joystick` can replace values of those two sections. Lookup order is the original's: code default (`CmdControlRef`), then section `joystick` for joystick axes or section `mouse` for every other control, then the player's section. Yes/no settings take `'yes'`/`'no'` (or true/false). Numbers are in the units `GfParmGetNum` returns, so `steer dead zone` is a fraction (0.04 = the file's 4 %).

Defaults (stock `preferences.xml`, keyboard player):

| setting | value | effect |
|---|---|---|
| transmission | auto | `drive_at` |
| ABS on | yes | |
| ASR on | yes | |
| auto reverse | yes | not in the file; `pref.cpp` and the driver menu both default it to yes |
| release gear button goes neutral | yes (section mouse) | |
| sequential shifter allow neutral | no | |
| steer sensitivity | 0.8 | key steering rate 1/0.8 = 1.25 per second: full lock in 0.8 s at standstill; back to 0 at once on release |
| steer speed sensitivity | 0.7 | key rate divided by (1 + 0.007 * speed / 10), speed in m/s |
| steer dead zone | 0.04 | not used by keys |
| throttle / brake / clutch min, max, sensitivity, power | 0, 1, 1, 1 | not used by keys |
| left / right steer min, max, power | 0, 300, 0.0034 | mouse values, not used by keys |

Fixed in the code, not settings: key throttle and brake rise at 10 per second (fall at once), only after `currentTime > 1.0`.

**With these defaults `gearUp`, `gearDown`, `reverse` and `neutral` do nothing**: in automatic mode the whole manual-shift block is skipped while auto reverse is on, and reverse/neutral are not bound at all. Reverse is: hold brake below 1 m/s. To get manual shifting on keys in automatic mode: `{ 'auto reverse': 'no', 'up shift': 'e', 'down shift': 'q', 'reverse gear': 'r', 'neutral gear': 'n' }` (the letters only say "this is a key"). For a manual gearbox: `{ transmission: 'manual', ... }`.

Binding strings only choose the control type, as `GfctrlGetRefByName` does: `BTNn-j` = joystick button, `AXISn-j` = joystick axis, the special key names (`Left Arrow`, `F1`...) and anything else = key. A key's "edge up" is its **release**; a joystick button's "edge up" is its **press**. So a shift bound to a key happens when the key is released, and one bound to a button when it is pressed. With `release gear button goes neutral` = yes, pressing a direct gear key selects neutral and releasing it selects the gear (buttons: the other way round). An empty string cannot unbind a command (it falls back to the default, as in the original). Mouse bindings throw.

Joystick axis defaults (used when `input` carries an analog value) are **not** the stock `joystick` section. The stock min/max there (1.0 / -1.1) are placeholders: a centred stick would give steer -0.05 and throttle 0.57. In TORCS the player must run the joystick calibration, and saving the control menu then writes into the player's section: min/max from the calibration, power 1.0 for all axes, and the menu's steer numbers taken from the `mouse` section. For axes that rest at 0 and reach -1 / +1 (stick) or 1 (pedals) that gives what the port uses:

| setting | value |
|---|---|
| left steer min, max, power | -1, 0, 1 |
| right steer min, max, power | 0, 1, 1 |
| steer sensitivity | 0.8 (steer = \|axis\|^1.25) |
| steer speed sensitivity | 0.7 (divided by 1 + 0.007 * speed; no /10 on the axis path) |
| steer dead zone | 0.04 (also caps full lock at 0.95) |
| throttle / brake / clutch min, max, sensitivity, power | 0, 1, 1, 1 |

Stock `joystick` section, if wanted instead: steer sensitivity 0.8, no speed sensitivity, no dead zone, steer power 1.0, throttle/brake/clutch power 1.2, sensitivity 1.0, every min 1.0 and max -1.1. Pass them in `prefs.joystick`.

## Car fields

Read every call:
- `car.pub.speed`
- `car.pub.DynGC.vel.x` (`_speed_x`)
- `car.pub.DynGC.pos.az` (`_yaw`)
- `car.pub.DynGCg.vel.x`, `car.pub.DynGCg.vel.y` (`_speed_X`, `_speed_Y`)
- `car.priv.wheel[0..3].spinVel` (`_wheelSpinVel(i)`)
- `car.info.wheel[0..3].wheelRadius` (`_wheelRadius(i)`)
- `car.priv.gear`, `car.priv.gearNb`
- `car.priv.brakeRepartitionCmd` (copied to `car.ctrl.brakeRepartitionCmd` every call)
- ASR only: `car.pub.trkPos.seg.type` (numbers as in track.h: TR_RGT 1, TR_LFT 2, TR_STR 3), `car.pub.trkPos.seg.angle[0]` (TR_ZS), `car.pub.trkPos.toStart`
- automatic transmission only: `car.priv.gearOffset`, `car.priv.gearRatio[]`, `car.priv.enginerpmRedLine`
- brake bias inputs only: `car.priv.repCmdMaxClicks`

Not read: `car.priv.enginerpm` (human.cpp never uses it). The auto shift points are worked out on every call from `enginerpmRedLine * wheelRadius(2) * 0.95 / gearRatio[gear + gearOffset]`; nothing is cached in `newRace`.

Written every call: `car.ctrl.steer`, `accelCmd`, `brakeCmd`, `clutchCmd`, `gear`, `brakeRepartitionCmd`; `raceCmd` and `lightCmd` are set to 0. Other members of `car.ctrl` are not touched. Values are not clamped here (clutch from the auto clutch can be slightly below 0, an axis with power above 1 can pass 1): simuv2 `ctrlCheck` clamps them.

Order inside one call, as in the original: raw commands, key ramp, swap of throttle and brake while auto reverse is engaged, ABS, ASR, speed limiter, then gear choice (which reads the already modified throttle and brake), then auto clutch.

## How often to call drive()

`raceengine.cpp` calls the human driver **before** the physics step whenever `currentTime - lastDriveTime >= RCM_MAX_DT_HUMAN (0.004)`, and passes that difference as the delta. `currentTime` grows by 0.002 per step in a double, so the test sometimes fails by rounding: counted over 500,000 steps from time 0, 53 % of the calls come 2 steps after the previous one and 47 % come 3 steps after (delta 0.004 or 0.006). Simplest use: call `drive()` every second physics step with `dt = 0.004`. For the exact TORCS pattern, keep `currentTime` and `lastDriveTime` as doubles and use the same `>=` test. The driver sees the car state left by the previous physics step.

## Left out

Menus, preference file reading and writing (the ABS/ASR toggles change the state but save nothing), pit stops (`pitcmd`, `raceCmd = RM_CMD_PIT_ASKED`, programmed pit stops, fuel set-up in `initTrack`), HUD text (`ctrl.msg`, `msgColor`), telemetry, lights, all mouse controls, car set-up file lookup.

## Places where the translation may not be exact

1. **float vs double.** `tdble` is a 32-bit float; the port computes in doubles (apart from `NORM_PI_PI` in tgf.js). Differences are around 1e-7, but a ramp or auto clutch step can land one call earlier or later.
2. **Control type chosen per call.** TORCS fixes each control's type when the driver loads. Here a command is handled as a joystick axis on any call where its analog field in `input` is a number, otherwise by its binding (keys by default). Pass `steer`/`accelAxis`/`brakeAxis` only while the gamepad is in use (leave them undefined otherwise), or keys are ignored for that command. The key ramp memory (`paccel`, `pbrake`, `prevLeftSteer`) is not updated on axis calls.
3. **Joystick axis defaults** are my reading of what a calibrated TORCS player ends up with, not a file in the source tree (see above).
4. **`currentTime`** falls back to time since `newRace` when not passed.
5. **Drivetrain** comes in as an argument because the car parameter handle (`car.priv.carHandle`) has no agreed form in the port yet. As in the original, an unknown string leaves the previous value (RWD at first).
6. **Key state is per command, not per key code.** In TORCS two commands bound to one key share that key's edge flags; here each command has its own `input` field. The original's quirk that an edge flag is only refreshed in its own branch (pressed refreshes "edge down", released refreshes "edge up") is kept.
7. **File-level statics** (`speedLimiter`, `Vtarget`, key tables) are shared by all human players in TORCS; here each `createHuman` has its own.
8. **State across races.** TORCS unloads the driver after a race, so every race starts with a zeroed context. `newRace` alone does not reset `AutoReverseEngaged`, the ramps or the clutch timer: create a new human per race.
9. **`car.pub.trkPos.seg`** is assumed to be a track.h segment. On a straight, ASR's only use of it is a floor of min(throttle, 0.2) when the car is sliding more than 0.2 rad.
10. `joyPresent`: TORCS skips the joystick read when no joystick exists; the port always reads `input`.
