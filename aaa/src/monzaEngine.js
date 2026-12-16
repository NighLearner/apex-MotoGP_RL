// Browser GP's default car: the real-f1-monza-2025 tune (grip, power, brakes, wings) on top of
// Shubam's v2 set, as the testers drove it on 16 Dec 2026. The editor expresses wing
// clicks with 25 as neutral, anti-roll bars with 10 as neutral and brake
// pressure as a fraction of this car's full braking torque.
export const monzaTune = Object.freeze({grip:115, power:120, brakes:130, wingF:-20, wingR:-20,
  bias:61.5, keysLow:115, keysHigh:150, keysBack:95, steer:-0.5, barR:-10, diff:-20});
// The editor's brake balance has whole steps, so the default shows 62; it drives at 61.5.
export const monzaSetup = Object.freeze([5,5,40,10,8,62,100]);
export function engineSetup(v) {
  if (v.every((x, i) => x === monzaSetup[i])) return {...monzaTune};
  const [front,rear,differential,barF,barR,bias,pressure] = v;
  return {...monzaTune, wingF:front-25, wingR:rear-25, bias,
    brakes:Math.round(monzaTune.brakes*pressure/100),
    diff:Math.round((differential-50)/5)*10,
    barF:(barF-10)*5, barR:(barR-10)*5};
}
