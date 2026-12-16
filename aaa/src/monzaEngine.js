// Browser GP's saved real-f1-monza-2025 tune. The editor expresses wing
// clicks with 25 as neutral, anti-roll bars with 10 as neutral and brake
// pressure as a fraction of this car's full braking torque.
export const monzaTune = Object.freeze({grip:115, power:120, brakes:130, wingF:-20, wingR:-20});
export const monzaSetup = Object.freeze([5,5,50,10,10,56,100]);
export function engineSetup([front,rear,differential,barF,barR,bias,pressure]) {
  return {...monzaTune, wingF:front-25, wingR:rear-25, bias,
    brakes:Math.round(monzaTune.brakes*pressure/100),
    diff:Math.round((differential-50)/5)*10,
    barF:(barF-10)*5, barR:(barR-10)*5};
}
