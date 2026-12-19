# Shared test spec: native TORCS simuv2 vs the JavaScript port

Both sides run the same scripted drives on the same flat test strip and write the same CSV, so the two can be compared line by line.

## Source
`upstream/torcs-src/torcs/torcs/` = TORCS master, commit ff5c1aa (2026-09-30), GPL v2+. Physics = `src/modules/simu/simuv2`. Car = `data/cars/models/car1-ow1/car1-ow1.xml`, loaded as it is (no category or driver set-up merge).

## Units and axes (TORCS's own)
World: X forward along the strip, Y to the left, Z up. Yaw 0 = facing +X. SI units. Step = 0.002 s (RCM_MAX_DT_SIMU), `SimUpdate(s, 0.002, -1)`.

## Test strip (stand-in for the track module)
Flat ground, Z = 0 everywhere, normal (0,0,1), track direction +X (side tangent angle 0). Three surfaces chosen by |Y| of the queried point (each WHEEL asks for its own point), values from e-track-3.xml:

| |Y| | name | friction | rolling resistance | roughness | roughness wavelength |
|---|---|---|---|---|---|
| <= 6.5 | asphalt-e3-1 | 1.1 | 0.02 | 0.0005 | 2.0 |
| 6.5 to 7.8 | curb-red-e3 | read from e-track-3.xml | | | |
| > 7.8 | grass-e3 | 0.4 | 0.04 | 0.01 | 0.5 |

Fields not present in the XML take the defaults the TORCS track module gives them (read `src/modules/track` to find them: rebound, dammage and so on). Local position for a point: toStart = X, toMiddle = Y, toRight = Y + 50, toLeft = 50 - Y, segment type straight. No walls, no other cars: car-to-car (SOLID) and wall collision are left out. Keep the chassis-to-ground check if it only needs ground height and normal.

Anything else the physics reads from the track that this table does not settle: pick the simplest value, and write it down in your notes file so the other side can match it.

## Scenario files (`scenarios/*.txt`)
- Lines starting with `#` are comments.
- `start <Y0>`: the car starts at rest at X = 0, Y = Y0, yaw 0, placed the way TORCS places a car on the grid (SimConfig, then at ground height), fuel = the car file's `initial fuel`.
- Every other line: `tEnd steer accel brake clutch gear`. Those controls hold from the previous tEnd (0 at first) until tEnd seconds. steer in [-1,1] with + = left, accel/brake/clutch in [0,1], gear = integer (-1 reverse, 0 neutral, 1..7). They go straight into `car->ctrl` (steer, accelCmd, brakeCmd, clutchCmd, gear). No driver aids.
- The run ends at the last tEnd.

## Output CSV (`out-native/<scenario>.csv`, `out-js/<scenario>.csv`)
One header line, then one row every 10 steps (every 0.02 s), starting with the row after step 10. Numbers printed with 6 decimals. Columns:

`t,X,Y,Z,roll,pitch,yaw,vx,vy,vz,yawRate,rpm,gear,w0,w1,w2,w3,fz0,fz1,fz2,fz3`

- X,Y,Z,roll,pitch,yaw = `car->DynGCg.pos` (x,y,z,ax,ay,az)
- vx,vy,vz = `car->DynGC.vel` x,y,z (car frame), yawRate = `car->DynGC.vel.az`
- rpm = engine `rads` converted to rev/min, gear = `car->transmission.gearbox.gear`
- w0..w3 = `wheel[i].spinVel`, fz0..fz3 = `wheel[i].forces.z`, wheel order as TORCS (FRNT_RGT, FRNT_LFT, REAR_RGT, REAR_LFT)

## Parameter dump
The native side also writes `out-native/params.json`: every GfParmGetNum / GfParmGetStr call the physics makes while configuring the car, in call order, as `{"path","key","unit","default","value"}`. The JS side must reproduce every value (unit conversion included).
