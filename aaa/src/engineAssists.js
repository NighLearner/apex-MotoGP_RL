// One instance per player. Leave bots, the live tuning panel and other cars alone.
export function engineAssists(track) {
  let sim, direct = 0, forgiving = false;
  function attach(next) {
    sim = next;
    direct = 0;
    const ground = sim.vehicle.ground;
    sim.vehicle.setGround({
      smooth: ground.smooth,
      query(x,z,y,out) {
        const hit = ground.query(x,z,y,out);
        // Preserve the original surface tag for lap validity and dirt effects.
        if (hit && forgiving && (out.surface === 'grass' || out.surface === 'gravel')) {
          out.grip = Math.max(out.grip, .92);
        }
        return hit;
      }
    });
  }
  function controls(input, car, ctl, hold) {
    const a = input.assists;
    if (!a) return;
    const absLevel = a.abs ? 5 : 0, tcLevel = a.tc ? 5 : 0;
    if (sim.absLevel !== absLevel || sim.tcLevel !== tcLevel) sim.setLiveTuner({absLevel, tcLevel});
    forgiving = !!a.grass;
    sim.gamepadAssistEnabled = !!a.steer;
    if (!a.steer && ctl.kbSteer !== undefined) {
      // Unassisted digital keys still need finite steering travel.
      const rate = ctl.kbSteer ? .005 : .009;
      direct += Math.max(-rate,Math.min(rate,ctl.kbSteer-direct));
      ctl.analogSteer = direct;
      ctl.kbSteer = undefined;
    } else direct = 0;
    if (hold || !a.brake || !input.help?.line || car.vx < 7 || car.idx < 0 || car.gear < 1) return;
    const line = input.help.line.v, i = car.idx;
    // Only intervene on the falling part of the speed plan or in the bend.
    // A constant-speed straight must not cap the car at the old engine's vmax.
    const look = Math.round(car.vx * (.06 + (1-input.help.pace)*1.8) / track.ds);
    const j = (i + look) % line.length;
    if (line[j] >= line[i] && input.help.line.kap[j] < .002) return;
    const excess = car.vx - line[j] * input.help.pace;
    if (excess > 0) {
      ctl.throttle = 0;
      ctl.brake = Math.max(ctl.brake, Math.min(1, excess / 5));
    }
  }
  return {attach,controls,reset(){direct=0;}};
}
