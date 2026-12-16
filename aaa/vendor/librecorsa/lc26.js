/*!
 * LibreCorsa F1 2026 car physics, commit 0b3dbd9b102dc318ff7e98cce9cbf328fab5e879 (14 Nov 2026),
 * https://github.com/librecorsa/librecorsa, bundled by tools/physics/libre/bundle.mjs. Their circuit is not included.
 *
 * MIT License
 *
 * Copyright (c) 2026 KhazP
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/lut.ts
var Lut = class {
  xs;
  ys;
  constructor(points) {
    if (points.length === 0) {
      throw new Error("Lut requires at least one point");
    }
    const sorted = [...points].sort((a, b) => a[0] - b[0]);
    this.xs = Float64Array.from(sorted.map((p) => p[0]));
    this.ys = Float64Array.from(sorted.map((p) => p[1]));
  }
  get minX() {
    return this.xs[0];
  }
  get maxX() {
    return this.xs[this.xs.length - 1];
  }
  /** Maximum Y value in the table (e.g. peak of a torque curve). */
  get maxY() {
    let m = -Infinity;
    for (let i = 0; i < this.ys.length; i++) m = Math.max(m, this.ys[i]);
    return m;
  }
  evaluate(x) {
    const xs = this.xs;
    const ys = this.ys;
    const n = xs.length;
    if (n === 1 || x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = lo + hi >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    const t = (x - xs[lo]) / (xs[hi] - xs[lo]);
    return ys[lo] + (ys[hi] - ys[lo]) * t;
  }
};

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/wet-tyres.ts
var SLICK_TRAITS = {
  dryGrip: 1,
  wetGrip: 0.54,
  clearMm: 0.42,
  treadDepthMm: 0,
  tempShiftC: 0,
  dryWearScale: 1,
  dryHeatScale: 1,
  wetWearScale: 0.5
};
var WET_TYRE_TRAITS = {
  soft: SLICK_TRAITS,
  medium: SLICK_TRAITS,
  hard: SLICK_TRAITS,
  // Intermediate: shallow grooves, high-silica compound for a damp or lightly wet track
  intermediate: {
    dryGrip: 0.91,
    wetGrip: 0.89,
    clearMm: 1.3,
    treadDepthMm: 2.5,
    tempShiftC: -30,
    dryWearScale: 3,
    dryHeatScale: 1.35,
    wetWearScale: 1
  },
  // Full wet (extreme wet): deep grooves and soft silica tread that clear standing water
  wet: {
    dryGrip: 0.84,
    wetGrip: 0.93,
    clearMm: 3.1,
    treadDepthMm: 5.5,
    tempShiftC: -42,
    dryWearScale: 4,
    dryHeatScale: 1.5,
    wetWearScale: 1
  }
};
var F1_RAIN_TYRE_PACK = {
  intermediate: {
    peakTempC: 75,
    thermalCurve: [
      [0, 0.9423],
      [20, 0.9645],
      [40, 0.9854],
      [60, 0.9983],
      [70, 0.9996],
      [75, 1],
      [80, 0.9996],
      [90, 0.985],
      [100, 0.97],
      [110, 0.95],
      [120, 0.92]
    ],
    wetWearScale: 1
  },
  wet: {
    peakTempC: 70,
    thermalCurve: [
      [0, 0.9423],
      [20, 0.9645],
      [40, 0.9854],
      [50, 0.9932],
      [60, 0.9983],
      [65, 0.9996],
      [70, 1],
      [75, 0.9996],
      [80, 0.9983],
      [90, 0.9932],
      [100, 0.9854],
      [120, 0.9645]
    ],
    wetWearScale: 0.7
  }
};
function f1RainTraits(kind, slickPeakC) {
  const pack = F1_RAIN_TYRE_PACK[kind];
  return { ...WET_TYRE_TRAITS[kind], tempShiftC: pack.peakTempC - slickPeakC, wetWearScale: pack.wetWearScale };
}
var DAMP_MM = 0.08;
var WET_MM = 0.5;
var REAR_FLAP_WET_THRESHOLD = 0.25;
function isRearFlapAllowedInWet(wetness) {
  return !(wetness >= REAR_FLAP_WET_THRESHOLD);
}
function wetnessFromWater(waterMm) {
  if (!(waterMm > 0)) return 0;
  return 1 - Math.exp(-waterMm / 0.4);
}
var smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
var CLEAR_REF_MS = 55.6;
function aquaplaneFactor(traits, waterMm, speedMs, wear = 0) {
  if (!(waterMm > 0)) return 1;
  const w = Math.min(1, Math.max(0, Number.isFinite(wear) ? wear : 0));
  const wearClearScale = (traits.treadDepthMm ?? 0) > 0 ? 1 - 0.55 * w : 1 - 0.2 * w;
  const capacity = Math.max(0.15, traits.clearMm * wearClearScale) * Math.pow(CLEAR_REF_MS / Math.max(12, Math.abs(speedMs)), 0.7);
  const excess = waterMm / capacity;
  return 1 - 0.8 * smoothstep(0.7, 1.8, excess);
}
function wetGripFactor(traits, waterMm, speedMs, severity = 1, wear = 0) {
  if (!(waterMm > 0) || !(severity > 0)) return 1;
  const wet = wetnessFromWater(waterMm);
  const film = 1 - (1 - traits.wetGrip) * wet;
  const slickBoundaryLoss = (traits.treadDepthMm ?? 0) === 0 ? 1 - 0.14 * smoothstep(DAMP_MM, WET_MM, waterMm) : 1;
  const full = film * slickBoundaryLoss * aquaplaneFactor(traits, waterMm, speedMs, wear);
  return 1 - (1 - full) * Math.min(1, severity);
}
function wetPneumaticTrailScale(traits, waterMm, speedMs, wear = 0) {
  if (!(waterMm > 0)) return 1;
  const aqua = aquaplaneFactor(traits, waterMm, speedMs, wear);
  const filmShift = 1 - 0.12 * wetnessFromWater(waterMm) * ((traits.treadDepthMm ?? 0) === 0 ? 1 : 0.45);
  return Math.max(0.25, filmShift * (0.3 + 0.7 * aqua));
}
function hydrodynamicDragN(waterMm, speedMs, tyreWidthM, fzN) {
  if (!(waterMm > 0.6) || !(speedMs > 1) || !(fzN > 10)) return 0;
  const hEffM = Math.min(45e-4, (waterMm - 0.6) * 1e-3);
  const v = Math.min(95, Math.abs(speedMs));
  const rawDragN = 0.5 * 1e3 * 0.16 * Math.max(0.2, tyreWidthM) * hEffM * v * v;
  return Math.min(0.14 * fzN, rawDragN);
}
function evaluateFlashTempAndWlfGrip(traits, surfaceTempC, slipSpeedMs, fzN, wetness) {
  const w = Math.min(1, Math.max(0, Number.isFinite(wetness) ? wetness : 0));
  const vs = Math.max(0, Number.isFinite(slipSpeedMs) ? slipSpeedMs : 0);
  const loadNorm = Math.min(2.2, Math.max(0, (Number.isFinite(fzN) ? fzN : 0) / 3800));
  const quench = 1 - 0.62 * w;
  const flashDeltaC = Math.min(24, 3.2 * loadNorm * Math.sqrt(Math.min(25, vs)) * quench);
  const tEff = surfaceTempC + 0.35 * flashDeltaC;
  const tRef = 92 + traits.tempShiftC;
  const dT = Math.max(-75, Math.min(80, tEff - tRef));
  const logAt = -8.86 * dT / (101.6 + dT);
  const logFreq = logAt + Math.log10(Math.max(0.08, vs));
  const dev = logFreq - -0.35;
  const wlfRaw = Math.exp(-0.028 * dev * dev);
  const activeBlend = Math.min(1, w * 0.85);
  const viscoelasticMult = 1 + (wlfRaw * (1 + 0.035 * (flashDeltaC / 12)) - 1) * activeBlend;
  return {
    flashDeltaC,
    viscoelasticMult: Math.min(1.05, Math.max(0.84, viscoelasticMult))
  };
}
function dynamicBristleRelaxationScale(fzN, fzRefN, wetness) {
  const w = Math.min(1, Math.max(0, Number.isFinite(wetness) ? wetness : 0));
  if (!(w > 0)) return 1;
  const loadRatio = Math.min(2.5, Math.max(0.35, fzN / Math.max(500, fzRefN)));
  const footprintStretch = Math.pow(loadRatio, 0.16);
  const wetAdhesiveShortening = 1 - 0.14 * w;
  return Math.min(1.22, Math.max(0.76, footprintStretch * wetAdhesiveShortening));
}
function surfaceWetMultiplier(wetFriction, wetness, severity = 1) {
  const w = Math.min(1, Math.max(0, wetness * Math.min(1, severity)));
  return 1 + (wetFriction - 1) * w;
}
function wetWearScale(traits, wetness) {
  const w = Math.min(1, Math.max(0, wetness));
  return traits.dryWearScale + (traits.wetWearScale - traits.dryWearScale) * w;
}
function wetHeatScale(traits, wetness) {
  const w = Math.min(1, Math.max(0, wetness));
  return traits.dryHeatScale + (1 - traits.dryHeatScale) * w;
}
function wetRoadCoolingWK(wetness, speedMs) {
  const w = Math.min(1, Math.max(0, wetness));
  return w * (20 + 1.6 * Math.abs(speedMs));
}
function wetExternalGasCoolingWK(wetness, speedMs) {
  const w = Math.min(1, Math.max(0, wetness));
  const transition = smoothstep(0.05, 0.45, w);
  return transition * (2.5 + 0.18 * Math.abs(speedMs));
}
function rimWetEnvironmentCoolingWK(wetness, speedMs) {
  const w = Math.min(1, Math.max(0, wetness));
  const transition = smoothstep(0.08, 0.5, w);
  return transition * (0.45 + 0.035 * Math.abs(speedMs));
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/lc26-data.ts
function buildLc26LoadCurve(dRef, fz0, lsExp) {
  const loads = [0, 500, 1e3, 1500, 2e3, 2500, 3e3, 3500, 4e3, 4500, 5e3, 6e3, 7e3, 8e3, 9e3, 10500];
  return loads.map((fz) => {
    const ratio = Math.max(0.18, fz / fz0);
    const baseMu = dRef * Math.pow(ratio, lsExp - 1);
    const highLoadSaturation = fz > 6500 ? 1 - 0.01 * Math.pow((fz - 6500) / 3500, 1.3) : 1;
    return [fz, Number((baseMu * highLoadSaturation).toFixed(4))];
  });
}
var WEAR_PER_J_SOFT = 41e-9;
var WEAR_PER_J = {
  soft: WEAR_PER_J_SOFT,
  medium: 0.65 * WEAR_PER_J_SOFT,
  hard: 0.45 * WEAR_PER_J_SOFT
};
var CAMBER_GAIN = {
  soft: { front: 0.136, rear: 0.159 },
  medium: { front: 0.136 * (1.8115 / 1.85569), rear: 0.159 * (1.88516 / 1.93114) },
  hard: { front: 0.136 * (1.76732 / 1.85569), rear: 0.159 * (1.83918 / 1.93114) }
};
var TCURVE_SOFT = [
  [0, 0.75],
  [20, 0.8],
  [40, 0.85],
  [60, 0.9],
  [90, 0.995],
  [95, 1],
  [110, 1],
  [115, 0.995],
  [140, 0.96],
  [180, 0.94],
  [240, 0.88],
  [300, 0.6]
];
var TCURVE_MED = [
  [0, 0.75],
  [20, 0.8],
  [40, 0.85],
  [60, 0.93],
  [95, 0.99],
  [100, 1],
  [125, 1],
  [140, 0.98],
  [180, 0.95],
  [240, 0.88],
  [300, 0.7]
];
var TCURVE_HARD = [
  [0, 0.75],
  [20, 0.8],
  [40, 0.85],
  [60, 0.95],
  [100, 0.99],
  [105, 1],
  [140, 1],
  [150, 0.99],
  [180, 0.97],
  [240, 0.9],
  [300, 0.75]
];
var FRONT_COMMON = {
  width: 0.305,
  radius: 0.35975,
  rimRadius: 0.2286,
  lsExpY: 0.894284,
  lsExpX: 0.929284,
  fz0: 3930,
  frictionLimitAngleDeg: 6.71311,
  peakSlipRatio: 0.10051,
  falloffSpeed: 2,
  dcamber0: 1.2,
  dcamber1: -11,
  contactCamberC1: 1,
  contactCamberC2: 45,
  speedSensitivity: 2e-3,
  rollingResistance: 0.011,
  angularInertia: 1.15,
  relaxationLength: 0.12,
  pressureRefPsi: 23.5,
  brakeDxMod: 0.05
};
var REAR_COMMON = {
  width: 0.405,
  radius: 0.3582,
  rimRadius: 0.2286,
  // Wider 405/720-18 rear carcass has a flatter load-sensitivity curve than the 305 front so rear grip holds up
  // under combined aero + longitudinal acceleration load transfer
  lsExpY: 0.9125,
  lsExpX: 0.9445,
  fz0: 4080,
  frictionLimitAngleDeg: 6.53704,
  peakSlipRatio: 0.10051,
  falloffSpeed: 2,
  dcamber0: 1.32,
  dcamber1: -11,
  contactCamberC1: 1,
  contactCamberC2: 45,
  speedSensitivity: 2e-3,
  rollingResistance: 0.011,
  angularInertia: 1.45,
  relaxationLength: 0.14,
  pressureRefPsi: 21.5,
  brakeDxMod: 0.05
};
var LC26_SLICKS = {
  soft: {
    front: {
      ...FRONT_COMMON,
      name: "Slick Soft (S)",
      rate: 332218,
      damp: 1367.08,
      dyRef: 1.85569,
      dxRef: 1.96326,
      dyCurve: buildLc26LoadCurve(1.85569, FRONT_COMMON.fz0, FRONT_COMMON.lsExpY),
      dxCurve: buildLc26LoadCurve(1.96326, FRONT_COMMON.fz0, FRONT_COMMON.lsExpX),
      falloffLevel: 0.81,
      camberGain: CAMBER_GAIN.soft.front,
      thermalCurve: TCURVE_SOFT,
      wearPerJ: WEAR_PER_J.soft
    },
    rear: {
      ...REAR_COMMON,
      name: "Slick Soft (S)",
      rate: 364491,
      damp: 1499.88,
      dyRef: 1.93114,
      dxRef: 2.04199,
      dyCurve: buildLc26LoadCurve(1.93114, REAR_COMMON.fz0, REAR_COMMON.lsExpY),
      dxCurve: buildLc26LoadCurve(2.04199, REAR_COMMON.fz0, REAR_COMMON.lsExpX),
      falloffLevel: 0.81,
      camberGain: CAMBER_GAIN.soft.rear,
      thermalCurve: TCURVE_SOFT,
      wearPerJ: WEAR_PER_J.soft
    }
  },
  medium: {
    front: {
      ...FRONT_COMMON,
      name: "Slick Medium (M)",
      rate: 345507,
      damp: 1421.76,
      dyRef: 1.8115,
      dxRef: 1.91707,
      dyCurve: buildLc26LoadCurve(1.8115, FRONT_COMMON.fz0, FRONT_COMMON.lsExpY),
      dxCurve: buildLc26LoadCurve(1.91707, FRONT_COMMON.fz0, FRONT_COMMON.lsExpX),
      falloffLevel: 0.8,
      camberGain: CAMBER_GAIN.medium.front,
      thermalCurve: TCURVE_MED,
      wearPerJ: WEAR_PER_J.medium
    },
    rear: {
      ...REAR_COMMON,
      name: "Slick Medium (M)",
      rate: 364491,
      damp: 1499.88,
      dyRef: 1.88516,
      dxRef: 1.99395,
      dyCurve: buildLc26LoadCurve(1.88516, REAR_COMMON.fz0, REAR_COMMON.lsExpY),
      dxCurve: buildLc26LoadCurve(1.99395, REAR_COMMON.fz0, REAR_COMMON.lsExpX),
      falloffLevel: 0.8,
      camberGain: CAMBER_GAIN.medium.rear,
      thermalCurve: TCURVE_MED,
      wearPerJ: WEAR_PER_J.medium
    }
  },
  hard: {
    front: {
      ...FRONT_COMMON,
      name: "Slick Hard (H)",
      rate: 345507,
      damp: 1421.76,
      dyRef: 1.76732,
      dxRef: 1.87087,
      dyCurve: buildLc26LoadCurve(1.76732, FRONT_COMMON.fz0, FRONT_COMMON.lsExpY),
      dxCurve: buildLc26LoadCurve(1.87087, FRONT_COMMON.fz0, FRONT_COMMON.lsExpX),
      falloffLevel: 0.79,
      camberGain: CAMBER_GAIN.hard.front,
      thermalCurve: TCURVE_HARD,
      wearPerJ: WEAR_PER_J.hard
    },
    rear: {
      ...REAR_COMMON,
      name: "Slick Hard (H)",
      rate: 364491,
      damp: 1499.88,
      dyRef: 1.83918,
      dxRef: 1.9459,
      dyCurve: buildLc26LoadCurve(1.83918, REAR_COMMON.fz0, REAR_COMMON.lsExpY),
      dxCurve: buildLc26LoadCurve(1.9459, REAR_COMMON.fz0, REAR_COMMON.lsExpX),
      falloffLevel: 0.79,
      camberGain: CAMBER_GAIN.hard.rear,
      thermalCurve: TCURVE_HARD,
      wearPerJ: WEAR_PER_J.hard
    }
  }
};
function deriveLc26RainTyre(base, kind) {
  const traits = f1RainTraits(kind, 102.5);
  const k = traits.dryGrip;
  const thermalCurve = F1_RAIN_TYRE_PACK[kind].thermalCurve;
  return {
    ...base,
    name: kind === "wet" ? "Full Wet (W)" : "Intermediate (I)",
    dyRef: base.dyRef * k,
    dxRef: base.dxRef * k,
    dyCurve: base.dyCurve?.map(([fz, mu]) => [fz, Number((mu * k).toFixed(4))]),
    dxCurve: base.dxCurve?.map(([fz, mu]) => [fz, Number((mu * k).toFixed(4))]),
    frictionLimitAngleDeg: base.frictionLimitAngleDeg * (kind === "wet" ? 1.12 : 1.06),
    peakSlipRatio: base.peakSlipRatio * (kind === "wet" ? 1.12 : 1.06),
    relaxationLength: base.relaxationLength * (kind === "wet" ? 1.1 : 1.05),
    falloffLevel: Math.min(0.92, base.falloffLevel + (kind === "wet" ? 0.06 : 0.04)),
    thermalCurve,
    wearPerJ: WEAR_PER_J.medium,
    wet: traits
  };
}
var LC26_TYRES = {
  ...LC26_SLICKS,
  intermediate: {
    front: deriveLc26RainTyre(LC26_SLICKS.medium.front, "intermediate"),
    rear: deriveLc26RainTyre(LC26_SLICKS.medium.rear, "intermediate")
  },
  wet: {
    front: deriveLc26RainTyre(LC26_SLICKS.medium.front, "wet"),
    rear: deriveLc26RainTyre(LC26_SLICKS.medium.rear, "wet")
  }
};
var LC26_TYRE_SETUP_RANGES = {
  coldPsiRange: [14, 27],
  frontCamberRange: [-4.5, -1.5],
  rearCamberRange: [-3, -0.5]
};
var LC26_CHASSIS = {
  name: "LC26 2026",
  /** Total mass incl. driver, excluding fuel (kg) [mod] */
  totalMassKg: 768,
  /** Default race fuel (kg) [setup] */
  fuelKg: 40,
  /** Tank capacity (kg) [assumed — 110 is not in the package; cardata field 1.6 = 120 may be the tank size] */
  fuelTankKg: 110,
  /** Fuel use at full throttle (kg/s) — 2026 energy-flow limit (≈ 70 kg/h) [assumed] */
  fuelFlowKgS: 0.0194,
  /**
   * Equivalent uniform-box dimensions W×H×L (m) for the principal chassis moments of inertia. Not the car's outside
   * size: the mass sits in the tub, power unit, gearbox and wheels, well inside the 1.9 × 5.6 m envelope, so the box that
   * gives the right moments is much smaller. ≈ 930 kg·m² in yaw and 900 in pitch at race weight, the range of a modern
   * F1 car and of a 2026 reference car model; the full envelope gave twice that and made the car slow to rotate.
   * [derived]
   */
  inertiaBox: { width: 0.9, height: 0.62, length: 3.6 },
  /** Wheelbase (m) [mod] */
  wheelbase: 3.4,
  /** Static fraction of weight on the front axle (CG_LOCATION) [mod] */
  frontWeightFraction: 0.454,
  steering: {
    /** Steering-wheel lock (deg) [mod] */
    lockDeg: 270,
    /** Steering ratio [setup] */
    ratio: 14,
    /** Force feedback multiplier [mod] */
    ffbMult: 1.1,
    /** Mechanical trail (m) [assumed] */
    mechanicalTrail: 0.012,
    /** Maximum hand steering speed at the steering wheel (deg/s) [assumed — human limit] */
    maxWheelSpeedDegS: 900
  },
  front: {
    springRate: 2e5,
    progressiveRate: 25e3,
    bumpStopTravel: 0.03831,
    bumpStopRate: 25e4,
    droopTravel: 0.01031,
    damper: { bumpSlow: 1100, bumpFast: 1460, reboundSlow: 3500, reboundFast: 3850, bumpThreshold: 0.05, reboundThreshold: 0.12 },
    heaveRate: 6e4,
    heaveProgressiveRate: 15e3,
    heavePackerTravel: 0.035,
    heavePackerRate: 6e5,
    heaveDamping: 7e3,
    arbRate: 64e3,
    unsprungMassKg: 13,
    staticCamberDeg: -2.6,
    camberGainDegPerM: 4.6,
    staticToeDeg: 0.1,
    staticRideHeight: 0.044,
    track: 1.55,
    baseY: -0.072,
    hardpoints: [
      [0.68522, 0.223332, -0.0138],
      [0.64544, 0.157367, -0.3252],
      [0.6874, 0.021199, 0.0715],
      [0.64544, -0.017681, -0.3252],
      [0.12506, 0.17361, -0.0138],
      [0.0725, -0.025136, 0.0185]
    ]
  },
  rear: {
    springRate: 185e3,
    progressiveRate: 2e4,
    bumpStopTravel: 0.0466301,
    bumpStopRate: 25e4,
    droopTravel: 0.02063,
    damper: { bumpSlow: 1460, bumpFast: 2060, reboundSlow: 4990, reboundFast: 5560, bumpThreshold: 0.05, reboundThreshold: 0.12 },
    heaveRate: 5e4,
    heaveProgressiveRate: 1e4,
    heavePackerTravel: 0.016,
    heavePackerRate: 6e5,
    heaveDamping: 8e3,
    arbRate: 2e4,
    unsprungMassKg: 15,
    staticCamberDeg: -1,
    camberGainDegPerM: -12.7,
    staticToeDeg: 0.2,
    staticRideHeight: 0.06,
    track: 1.476,
    baseY: -0.074,
    hardpoints: [
      [0.66332, 0.103062, 0.342009],
      [0.738479, 0.182562, 0.079167],
      [0.69821, 0.025027, 0.052143],
      [0.74228, -0.01693, -0.212241],
      [0.119245, 0.196534, 0.06647],
      [0.09259, 0.0129, 0.052143]
    ]
  }
};
var AOA_BODY_CL = [[-10, -0.2], [0, 0], [2, 0], [5, 0], [8, 0], [10, 0.2]];
var AOA_BODY_CD = [[-10, 1], [-2, 0.488], [2, 0.478], [3, 0.48], [4, 0.49], [5, 0.51], [8, 0.59], [10, 0.68], [12, 0.69], [14, 0.71], [16, 0.73], [20, 0.75], [24, 0.94], [26, 0.96], [30, 1]];
var AOA_FRONT_CL = [[-10, 0.11], [-4, 0.53], [0, 0.68], [15, 0.9]];
var AOA_FRONT_CD = [[-20, 0.06], [-15, 0.05], [0, 0.1], [15, 0.38]];
var AOA_REAR_CL = [[-10, -0.7], [5, 0.19], [20, 1.4]];
var AOA_REAR_CD = [[-20, 0.15], [0, 0.06], [30, 0.508]];
var AOA_REAR2_CL = [[-10, -0.05], [0, 0.11], [15, 0.442]];
var AOA_REAR2_CD = [[-10, 0.9], [0, 0.02], [15, 0.181], [16, 0.188], [17, 0.193], [18, 0.195], [20, 0.21], [25, 0.26], [28, 0.28], [33, 0.3]];
var AOA_DIFF_CL = [[0, 0.8], [3, 0.86], [3.5, 0.8], [4.115, 0.393333], [5.16353, 0.128333], [10, 0]];
var AOA_DIFF_CD = [[-10, 1], [0, 0.04], [2, 0.06], [3, 0.09], [3.5, 0.1], [4, 0.11], [5, 0.14], [10, 0.35]];
var GH_FRONTWING_CL = [[0, 0.4], [0.019, 0.438], [0.0537562, 0.468], [0.134525, 0.48], [0.16825, 0.486], [0.18887, 0.483]];
var GH_FRONTWING_CD = [[0, 0.97], [5e-3, 0.99], [0.01, 0.994], [0.02, 0.998], [0.03, 1], [0.04, 1.002], [0.05, 1.004], [0.06, 1.006]];
var GH_FLOOR_CL = [[0, 0], [0.016, 0.15], [0.02, 0.39], [0.033, 0.815], [0.0436075, 0.787], [0.05, 0.59], [0.08, 0.48], [0.1, 0.3]];
var GH_FLOOR_CD = [[0, 0.97], [5e-3, 0.99], [0.01, 0.994], [0.016, 0.9967], [0.02, 0.998], [0.03, 1], [0.033, 1.0006], [0.04, 1.002], [0.045, 1.003], [0.05, 1.004], [0.06, 1.006], [0.08, 1.0085], [0.1, 1.01]];
var GH_DIFF_REAR_CL = [[0, 0.63], [6e-3, 0.79], [0.0124, 0.91], [0.02, 1], [0.035, 0.9929], [0.0479683, 0.972767], [0.0570862, 0.92495], [0.0717542, 0.7287], [0.0943508, 0.493], [0.12, 0.388], [0.14668, 0.327], [0.205, 0.274], [0.4, 0.14]];
var GH_DIFF_REAR_CD = [[0, 1], [0.012, 1], [0.0124, 1], [0.02, 0.7], [0.035, 0.6], [0.06, 0.6], [0.0688562, 0.53], [0.0737, 0.45], [0.08, 0.28], [0.0944, 0.18], [0.12, 0.09], [0.1467, 0.04], [0.205, 0.03], [0.4, 0.03]];
var LC26_WINGS = [
  { name: "BODY", chord: 1, span: 1.366, position: [0, 0.15, -0.08], aoaCl: AOA_BODY_CL, aoaCd: AOA_BODY_CD, clGain: 0.9, cdGain: 0.5, angleDeg: 3.5, xModeAngleDeg: 3.5, yawClGain: -0.2 },
  { name: "FRONT_L", chord: 1, span: 0.42, position: [-0.56, -0.09, 2.9], aoaCl: AOA_FRONT_CL, aoaCd: AOA_FRONT_CD, ghCl: GH_FRONTWING_CL, ghCd: GH_FRONTWING_CD, clGain: 3.3, cdGain: 1.25, angleDeg: 6, xModeAngleDeg: -2, yawClGain: -0.571 },
  { name: "FRONT_R", chord: 1, span: 0.42, position: [0.56, -0.09, 2.9], aoaCl: AOA_FRONT_CL, aoaCd: AOA_FRONT_CD, ghCl: GH_FRONTWING_CL, ghCd: GH_FRONTWING_CD, clGain: 3.3, cdGain: 1.25, angleDeg: 6, xModeAngleDeg: -2, yawClGain: -0.571 },
  { name: "REAR", chord: 0.45, span: 2, position: [0, 0.55, -1.7], aoaCl: AOA_REAR_CL, aoaCd: AOA_REAR_CD, clGain: 0.7, cdGain: 1.5, angleDeg: 12, xModeAngleDeg: 12, yawClGain: -1.5 },
  { name: "DRS", chord: 1, span: 1.366, position: [0, 0.59, -1.8], aoaCl: AOA_REAR2_CL, aoaCd: AOA_REAR2_CD, clGain: 0.98, cdGain: 1.7, angleDeg: 17, xModeAngleDeg: 0, yawClGain: -1 },
  { name: "DIFFUSER_RL", chord: 1, span: 0.683, position: [-0.3423, -0.226, -1.57], aoaCl: AOA_DIFF_CL, aoaCd: AOA_DIFF_CD, ghCl: GH_DIFF_REAR_CL, ghCd: GH_DIFF_REAR_CD, clGain: 0.54, cdGain: 0.55, angleDeg: 3.5, xModeAngleDeg: 3.5, yawClGain: -1 },
  { name: "DIFFUSER_RR", chord: 1, span: 0.683, position: [0.3423, -0.226, -1.57], aoaCl: AOA_DIFF_CL, aoaCd: AOA_DIFF_CD, ghCl: GH_DIFF_REAR_CL, ghCd: GH_DIFF_REAR_CD, clGain: 0.54, cdGain: 0.55, angleDeg: 3.5, xModeAngleDeg: 3.5, yawClGain: -1 },
  { name: "FLOOR_FL", chord: 2.5, span: 0.35, position: [0.31, -0.233, 0], aoaCl: AOA_DIFF_CL, aoaCd: AOA_DIFF_CD, ghCl: GH_FLOOR_CL, ghCd: GH_FLOOR_CD, clGain: 1.54, cdGain: 0.83, angleDeg: 3.5, xModeAngleDeg: 3.5, yawClGain: -0.07 },
  { name: "FLOOR_FLL", chord: 2.5, span: 0.35, position: [0.66, -0.233, 0], aoaCl: AOA_DIFF_CL, aoaCd: AOA_DIFF_CD, ghCl: GH_FLOOR_CL, ghCd: GH_FLOOR_CD, clGain: 0.77, cdGain: 0.83, angleDeg: 3.5, xModeAngleDeg: 3.5, yawClGain: -0.07 },
  { name: "FLOOR_FRR", chord: 2.5, span: 0.35, position: [-0.66, -0.233, 0], aoaCl: AOA_DIFF_CL, aoaCd: AOA_DIFF_CD, ghCl: GH_FLOOR_CL, ghCd: GH_FLOOR_CD, clGain: 0.77, cdGain: 0.83, angleDeg: 3.5, xModeAngleDeg: 3.5, yawClGain: -0.07 },
  { name: "FLOOR_FR", chord: 2.5, span: 0.35, position: [-0.31, -0.233, 0], aoaCl: AOA_DIFF_CL, aoaCd: AOA_DIFF_CD, ghCl: GH_FLOOR_CL, ghCd: GH_FLOOR_CD, clGain: 1.54, cdGain: 0.83, angleDeg: 3.5, xModeAngleDeg: 3.5, yawClGain: -0.07 }
];
var LC26_ENGINE = {
  /** Crank + flywheel inertia (kg·m²) [mod] */
  inertia: 0.05,
  /** Idle speed held by the anti-stall (rpm) [assumed — mod clutch engages 4000→5500 rpm] */
  idleRpm: 4e3,
  /** Rev limiter (rpm) [mod] */
  limiterRpm: 12500,
  /** Absolute maximum rpm (rpm) [mod] */
  maxRpm: 15500,
  /** Naturally-aspirated torque curve, multiplied by (1 + boost) (rpm → Nm) [mod: header_power.curve] */
  torqueCurve: [
    [0, 105.6],
    [1e3, 105.6],
    [1500, 105.6],
    [2e3, 105.6],
    [2743.31, 107.36],
    [3250.74, 109.12],
    [3742.32, 110.88],
    [4107.04, 110.88],
    [4500, 115.28],
    [4884.04, 120.56],
    [5296.33, 128.48],
    [5740.34, 129.36],
    [6358.77, 129.36],
    [6961.35, 132],
    [7452.92, 133.76],
    [8023.79, 134.64],
    [8499.5, 137.28],
    [9165.51, 139.04],
    [11528.2, 140.8],
    [11972.2, 139.92],
    [12500, 140.8],
    [13082.3, 136.4],
    [13558, 140.8],
    [14033.7, 127.6],
    [14500, 123.2],
    [15e3, 105.6],
    [15500, 52.8],
    [16e3, 0]
  ],
  /** Closed-throttle engine braking torque (rpm → Nm, negative = braking) [mod: coast_smooth.curve] */
  coastCurve: [
    [0, 0],
    [3e3, -0.539419],
    [15e3, -30]
  ],
  /** Turbo boost target vs rpm (bar, controller override) [mod: ctrl_turbo0controller_0.curve] */
  boostCurve: [
    [0, 0],
    [4e3, 0],
    [4500, 0.9],
    [5500, 1.6],
    [6e3, 1.8],
    [7e3, 2.2],
    [10500, 2.2],
    [12e3, 2],
    [13e3, 1.5],
    [17e3, 1]
  ],
  /** Turbo spool / decay time constants (s) [assumed — no MGU-H in 2026] */
  turboSpoolTauS: 0.32,
  turboDecayTauS: 0.18
};
var LC26_ERS = {
  /** MGU-K deploy torque at the crank (rpm → Nm) [mod: ers_kinetic_torque.curve] */
  kineticTorque: [
    [500, 654],
    [5730, 654],
    [6e3, 654],
    [6500, 610],
    [7e3, 543],
    [7500, 547],
    [8e3, 494],
    [8500, 445],
    [9e3, 448],
    [9500, 433],
    [1e4, 390],
    [10500, 385],
    [11e3, 370],
    [11500, 363],
    [12e3, 360],
    [12500, 358],
    [13e3, 348],
    [13500, 322],
    [14e3, 300],
    [14500, 285],
    [15e3, 272],
    [15500, 241],
    [16e3, 0]
  ],
  /** MGU-K maximum electrical power (W) — FIA 2026 [regulation] */
  maxPowerW: 35e4,
  /** Usable state-of-charge window (J) — FIA 2026 [regulation] */
  batteryJ: 4e6,
  /** Round-trip efficiency on harvest [assumed] */
  harvestEfficiency: 0.9,
  /**
   * Lift-off (no brake) harvest is limited at the rear axle like an engine-braking map, so a
   * full 350 kW coast harvest can't lock the rear wheels in low gears (≈0.3 g at the rear) [assumed]
   */
  coastHarvestMaxAxleTorqueNm: 900,
  /** Per-gear MGU-K torque clipping ceiling (1st = 33.3 %, 2nd = 66.6 %, 3rd = 90.0 %, 4th–8th = 100 %) [ref_ers_gear.lut] */
  deployVsGear: [
    [0, 0],
    [1, 0.333],
    [2, 0.666],
    [3, 0.9],
    [4, 1],
    [8, 1]
  ],
  /** Per-mode controller LUTs (throttle 0..1, speed km/h, gear, SoC 0..1) [mod: data/kers/<mode>/*.curve] */
  modes: {
    RAC: {
      throttle: [[0.02, 0], [0.2, 0], [1, 0.8]],
      speed: [[0, 0], [100, 0], [120, 0.75], [160, 1], [260, 1], [270, 1], [300, 0.75], [310, 0.2], [320, 0], [340, 0]],
      gear: [[0, 0], [1, 0.333], [2, 0.666], [3, 0.9], [4, 0.95], [5, 1], [6, 1], [7, 0.85], [8, 0.6]],
      soc: [[0.15, 0], [0.2, 0.5], [0.3, 1], [1, 1]],
      // The mod's RAC throttle_coast curve multiplies a zero throttle term, so RAC barely
      // harvests on lift-off (that is the LIC mode's job) [mod: race/ers_controller_throttle_coast_rac]
      coastHarvest: 0.1
    },
    BAL: {
      throttle: [[0, 0], [0.02, 0], [1, 2]],
      speed: [[0, 0], [100, 0], [120, 0.5], [160, 1], [340, 1]],
      gear: [[0, 0], [1, 0.333], [2, 0.666], [3, 0.9], [4, 1], [8, 1]],
      soc: [[0.4, 1], [1, 1]],
      coastHarvest: 0.035
    },
    PSH: {
      throttle: [[0, 0], [0.02, 0], [0.4, -1], [0.6, 1], [1, 1]],
      speed: [[0, 0], [100, 0], [120, 0.5], [160, 1], [290, 1], [310, 0.5], [320, 0.3], [330, 0.2], [340, 0.1]],
      gear: [[0, 0], [1, 0.333], [2, 0.666], [3, 0.9], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1]],
      soc: [[0.4, 1], [1, 1]],
      coastHarvest: 1
    },
    CHR: {
      throttle: [[0, 0], [0.02, 0], [0.8, -1.5], [1, -0.7]],
      speed: [[0, 0], [100, 0], [120, 0.5], [160, 1], [250, 1], [260, 0], [340, 0]],
      gear: [[0, 0], [1, 0.333], [2, 0.666], [3, 0.9], [4, 1], [8, 1]],
      soc: [[0.75, 1], [1, 1]],
      coastHarvest: 1
    }
  }
};
var LC26_DRIVETRAIN = {
  /** Forward gear ratios 1..8 [mod] */
  gearRatios: [2.9688, 2.3978, 2.0334, 1.7155, 1.48, 1.28, 1.1111, 0.9667],
  reverseRatio: -4.5,
  /** Final drive [mod] */
  finalDrive: 4.75,
  /** Seamless shift durations (s) [mod] */
  upshiftTimeS: 0.015,
  downshiftTimeS: 0.02,
  /** Auto-shifter thresholds (rpm) [mod] */
  autoUpshiftRpm: 12200,
  autoDownshiftRpm: 8e3,
  /** Gearbox + driveshaft inertia on the engine side (kg·m²) [mod] */
  gearboxInertia: 0.01,
  /** Driveline efficiency [assumed] */
  efficiency: 0.95,
  /** Clutch capacity (Nm) and launch auto-clutch rpm window [mod] */
  clutchMaxTorqueNm: 1600,
  autoClutchStartRpm: 4e3,
  autoClutchFullRpm: 5500,
  /** Engine speed the auto-clutch holds off the line at full pedal (rpm) [assumed: typical F1 launch] */
  launchRpm: 10500,
  /**
   * Seconds over which the auto-clutch lets the launch rpm down to its anti-stall window once the car rolls, as a
   * driver easing the paddle out: the engine dips to meet the road instead of sitting at the launch rpm with the clutch
   * slipping through all of first gear [assumed]
   */
  launchReleaseS: 1,
  /**
   * Limited-slip differential [setup: default setup power 0.20 / coast 0.10 / preload 45 Nm; field
   * order inferred from the setup limits 0–0.5 / 0–0.5 / 0–150 Nm. The drivetrain base is 0.15 / 0.3 / 150]
   */
  diffPreloadNm: 45,
  diffPowerLock: 0.2,
  diffCoastLock: 0.1
};
var LC26_BRAKES = {
  /** Max brake torque per wheel scaled by share (MAX_TORQUE) (Nm) [mod] */
  maxTorqueNm: 6500,
  /** Front brake share [setup: 56 %] */
  frontBias: 0.56,
  /** Brake power [setup] */
  powerMult: 1,
  /**
   * Brake migration: front-share shift at full pedal, linear in the pedal [brakesystem presets Mig0–Mig8 =
   * ebb_controller_migration_N.curve `0|0 1|N/100`; setup default Mig6]
   */
  migrationAtFullPedal: 0.06
};
function computeRollCentreHeight(axle3, tyreRadius) {
  const hp = axle3.hardpoints;
  const avg = (a, b) => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
  const upperCar = avg(hp[0], hp[1]);
  const lowerCar = avg(hp[2], hp[3]);
  const upperTyre = [hp[4][0], hp[4][1]];
  const lowerTyre = [hp[5][0], hp[5][1]];
  const su = (upperCar[1] - upperTyre[1]) / (upperCar[0] - upperTyre[0]);
  const sl = (lowerCar[1] - lowerTyre[1]) / (lowerCar[0] - lowerTyre[0]);
  if (Math.abs(su - sl) < 1e-6) {
    return Math.max(0, tyreRadius + lowerTyre[1] + sl * (axle3.track * 0.5 - lowerTyre[0]));
  }
  const icU = (lowerTyre[1] - sl * lowerTyre[0] - upperTyre[1] + su * upperTyre[0]) / (su - sl);
  const icV = upperTyre[1] + su * (icU - upperTyre[0]);
  const slope = (icV + tyreRadius) / icU;
  const v = -tyreRadius + slope * (axle3.track * 0.5);
  return Math.max(0, v + tyreRadius);
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/lc26-aero.ts
var AERO_PACKAGES = {
  low_downforce: { front: -1.5, rear: -3, flap: -4 },
  balanced: { front: 0, rear: 0, flap: 0 },
  high_downforce: { front: 2, rear: 3, flap: 0 }
};
var NO_TRIM = { front: 0, rear: 0 };
var LC26_CG_HEIGHT_M = 0.5 * (LC26_TYRES.soft.front.radius + LC26_CHASSIS.front.baseY + LC26_TYRES.soft.rear.radius + LC26_CHASSIS.rear.baseY);
function createWingRuntimes() {
  return LC26_WINGS.map((spec) => ({
    spec,
    area: spec.chord * spec.span,
    aoaCl: new Lut(spec.aoaCl),
    aoaCd: new Lut(spec.aoaCd),
    ghCl: spec.ghCl ? new Lut(spec.ghCl) : null,
    ghCd: spec.ghCd ? new Lut(spec.ghCd) : null
  }));
}
function wingAngleDeg(spec, preset, xModeBlend, trim = NO_TRIM) {
  const pkg = AERO_PACKAGES[preset];
  let offset = 0;
  if (spec.name.startsWith("FRONT")) offset = pkg.front + trim.front;
  else if (spec.name === "REAR") offset = pkg.rear + trim.rear;
  else if (spec.name === "DRS") offset = pkg.flap;
  const z = spec.angleDeg + offset;
  const x = spec.xModeAngleDeg === spec.angleDeg ? z : spec.xModeAngleDeg;
  return z + (x - z) * xModeBlend;
}
function estimateAeroCoefficients(preset, airDensity, heaveM, pitchRad, xModeBlend = 0, wings = createWingRuntimes(), trim = NO_TRIM) {
  let down = 0;
  let drag = 0;
  let front = 0;
  const L = LC26_CHASSIS.wheelbase;
  const b = L * LC26_CHASSIS.frontWeightFraction;
  for (const w of wings) {
    const s = w.spec;
    const angle = wingAngleDeg(s, preset, xModeBlend, trim);
    const h = Math.max(0, LC26_CG_HEIGHT_M + s.position[1] + heaveM + s.position[2] * pitchRad);
    const ghCl = w.ghCl ? w.ghCl.evaluate(h) : 1;
    const ghCd = w.ghCd ? w.ghCd.evaluate(h) : 1;
    const fd = w.area * w.aoaCl.evaluate(angle) * s.clGain * ghCl;
    down += fd;
    drag += w.area * w.aoaCd.evaluate(angle) * s.cdGain * ghCd;
    front += fd * Math.min(1.5, Math.max(-0.5, (s.position[2] + b) / L));
  }
  const q = 0.5 * airDensity;
  return { downforceCoef: q * down, dragCoef: q * drag, frontShare: down !== 0 ? front / down : 0.5 };
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/speed-profile.ts
var G = 9.81;
function plannedDownforceCoef(car, vMs) {
  return car.downforceCoefAt ? car.downforceCoefAt(vMs) : car.downforceCoef;
}
function plannedMu(car, mu, vMs) {
  const k = car.muLoadExp ?? 0;
  if (k === 0) return mu;
  const n = 1 + plannedDownforceCoef(car, vMs) * vMs * vMs / (car.massKg * G);
  return mu * Math.pow(n, -k);
}
var AI_LINE_WIDTH_SCALE = 0.3;
function aiLineOffsetM(sample, line = "f1") {
  const norm = line === "gt3" ? sample.racingLineOffsetGt3 ?? sample.racingLineOffset : sample.racingLineOffset;
  return norm * sample.width * AI_LINE_WIDTH_SCALE;
}
var NOMINAL_AIR_DENSITY = 1.06;
function lc26FullBrakeForceN() {
  const t = LC26_BRAKES.maxTorqueNm * LC26_BRAKES.powerMult;
  return 2 * (t * LC26_BRAKES.frontBias / LC26_TYRES.soft.front.radius) + 2 * (t * (1 - LC26_BRAKES.frontBias) / LC26_TYRES.soft.rear.radius);
}
function createLc26ProfileCarModel(preset = "balanced", airDensity = NOMINAL_AIR_DENSITY, wingTrimDeg) {
  const aero = estimateAeroCoefficients(preset, airDensity, -0.017, 15e-4, 0, void 0, wingTrimDeg);
  const downforceCoefAt = lc26DownforceCurve(preset, airDensity, wingTrimDeg);
  return {
    massKg: LC26_CHASSIS.totalMassKg + LC26_CHASSIS.fuelKg,
    downforceCoef: aero.downforceCoef,
    dragCoef: aero.dragCoef,
    rearDownforceShare: 1 - aero.frontShare,
    rearWeightFraction: 1 - LC26_CHASSIS.frontWeightFraction,
    muLat: 1.66,
    muLong: 1.65,
    maxBrakeForceN: lc26FullBrakeForceN() * 0.92,
    maxDrivePowerW: 65e4,
    vMaxMs: 95,
    // Fitted to the car's own steady cornering limit on the flat pad (2.03 / 3.33 / 4.27 g at 86 / 180 / 248 km/h, sea
    // level), 4–6 % under it: the tyres give less μ as the aero load grows, and the downforce follows the ride height
    muLoadExp: 0.1,
    downforceCoefAt
  };
}
function lc26DownforceCurve(preset, airDensity, wingTrimDeg) {
  const L = LC26_CHASSIS.wheelbase;
  const a = L * (1 - LC26_CHASSIS.frontWeightFraction);
  const b = L - a;
  const axleDrop = (ax, tyreRate, forceN) => {
    const sprung = 2 * ax.springRate + ax.heaveRate;
    let d = forceN / sprung;
    if (d > ax.heavePackerTravel) d = ax.heavePackerTravel + (forceN - ax.heavePackerTravel * sprung) / (sprung + ax.heavePackerRate);
    return d + forceN / (2 * tyreRate);
  };
  const table = [];
  for (let v = 0; v <= 100; v += 5) {
    let heave = 0;
    let pitch = 0;
    let coef = 0;
    for (let it = 0; it < 6; it++) {
      const e = estimateAeroCoefficients(preset, airDensity, heave, pitch, 0, void 0, wingTrimDeg);
      coef = e.downforceCoef;
      const df = coef * v * v;
      const dF = axleDrop(LC26_CHASSIS.front, LC26_TYRES.soft.front.rate, df * e.frontShare);
      const dR = axleDrop(LC26_CHASSIS.rear, LC26_TYRES.soft.rear.rate, df * (1 - e.frontShare));
      pitch = (dR - dF) / L;
      heave = -(dF * b + dR * a) / L;
    }
    table.push(coef);
  }
  return (vMs) => {
    const x = Math.min(table.length - 1.001, Math.max(0, vMs / 5));
    const i = Math.floor(x);
    return table[i] + (table[i + 1] - table[i]) * (x - i);
  };
}
function computeSpeedProfile(samples, car, line = "f1", opts = {}) {
  const n = samples.length;
  const m = car.massKg;
  const crest = new Float64Array(n);
  if (opts.crests) for (let i = 0; i < n; i++) crest[i] = Math.max(0, -samples[i].verticalCurvature);
  const lineOffsetM = new Float64Array(n);
  const px = new Float64Array(n);
  const pz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const sp = samples[i];
    const lat = aiLineOffsetM(sp, line);
    lineOffsetM[i] = lat;
    px[i] = sp.position.x + sp.binormal.x * lat;
    pz[i] = sp.position.z + sp.binormal.z * lat;
  }
  const segLenM = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    segLenM[i] = Math.max(0.1, Math.hypot(px[j] - px[i], pz[j] - pz[i]));
  }
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 2 + n) % n;
    const c = (i + 2) % n;
    const abx = px[i] - px[a];
    const abz = pz[i] - pz[a];
    const bcx = px[c] - px[i];
    const bcz = pz[c] - pz[i];
    const cross = abx * bcz - abz * bcx;
    const den = Math.hypot(abx, abz) * Math.hypot(bcx, bcz) * Math.hypot(px[c] - px[a], pz[c] - pz[a]);
    raw[i] = den > 1e-9 ? 2 * cross / den : 0;
  }
  const curvature = new Float64Array(n);
  const kernel = [1, 2, 3, 2, 1];
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -2; k <= 2; k++) acc += kernel[k + 2] * raw[(i + k + n) % n];
    curvature[i] = acc / 9;
  }
  const gN = new Float64Array(n);
  const gT = new Float64Array(n);
  const speedMs = new Float64Array(n);
  const constantGrip = !car.muLoadExp && !car.downforceCoefAt;
  const aeroLat = car.muLat * car.downforceCoef / m;
  const cl = (v) => plannedDownforceCoef(car, v);
  const muLatAt = (v) => plannedMu(car, car.muLat, v);
  const muLongAt = (v) => plannedMu(car, car.muLong, v);
  for (let i = 0; i < n; i++) {
    const k = Math.abs(curvature[i]);
    const bankInto = samples[i].bankingRad * Math.sign(curvature[i] || 1);
    gN[i] = G * Math.cos(bankInto);
    gT[i] = G * Math.sin(bankInto);
    if (constantGrip) {
      const den = k + car.muLat * crest[i] - aeroLat;
      const vLat = den > 1e-7 ? Math.sqrt(Math.max(0, (car.muLat * gN[i] + gT[i]) / den)) : car.vMaxMs;
      speedMs[i] = Math.min(car.vMaxMs, vLat);
    } else {
      const spare = (v) => muLatAt(v) * Math.max(0, gN[i] - crest[i] * v * v + cl(v) * v * v / m) + gT[i] - v * v * k;
      if (spare(car.vMaxMs) >= 0) speedMs[i] = car.vMaxMs;
      else {
        let lo = 0;
        let hi = car.vMaxMs;
        for (let it = 0; it < 28; it++) {
          const mid = 0.5 * (lo + hi);
          if (spare(mid) >= 0) lo = mid;
          else hi = mid;
        }
        speedMs[i] = lo;
      }
    }
  }
  if (opts.standingStartAt !== void 0) speedMs[opts.standingStartAt] = Math.min(speedMs[opts.standingStartAt], 0.5);
  const longShare = (i, v) => {
    const latMax = muLatAt(v) * Math.max(0, gN[i] - crest[i] * v * v + cl(v) * v * v / m);
    const latUsed = Math.max(0, v * v * Math.abs(curvature[i]) - gT[i]);
    const r = Math.min(1, latUsed / Math.max(1e-6, latMax));
    return Math.max(0, 1 - r * r) ** 0.75;
  };
  const backwardPass = (v) => {
    const decelAt = (i, u) => Math.min(muLongAt(u) * Math.max(0, G - crest[i] * u * u + cl(u) * u * u / m), car.maxBrakeForceN / m) * longShare(i, u) + car.dragCoef * u * u / m;
    for (let step = 0; step < n; step++) {
      const i = n - 1 - step;
      const j = (i + 1) % n;
      const vn = v[j];
      const vEst = Math.min(v[i], Math.sqrt(vn * vn + 2 * decelAt(i, vn) * segLenM[i]));
      const decel = decelAt(i, 0.5 * (vn + vEst));
      v[i] = Math.min(v[i], Math.sqrt(vn * vn + 2 * decel * segLenM[i]));
    }
  };
  const brakeEnvelopeMs = Float64Array.from(speedMs);
  backwardPass(brakeEnvelopeMs);
  backwardPass(brakeEnvelopeMs);
  for (let pass = 0; pass < 3; pass++) {
    backwardPass(speedMs);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const v = speedMs[i];
      const traction = muLongAt(v) * Math.max(0, car.rearWeightFraction * (G - crest[i] * v * v) + car.rearDownforceShare * cl(v) * v * v / m);
      const power = car.maxDrivePowerW / (m * Math.max(5, v));
      const accel = Math.min(traction, power) * longShare(i, v) - car.dragCoef * v * v / m;
      speedMs[j] = Math.min(speedMs[j], Math.sqrt(Math.max(0, v * v + 2 * accel * segLenM[i])));
    }
  }
  return { lineOffsetM, curvature, speedMs, brakeEnvelopeMs, segLenM, pointX: px, pointZ: pz };
}
function brakingZoneLevel(speedMs, i) {
  const n = speedMs.length;
  const drop = speedMs[i] - speedMs[(i + 3) % n];
  return drop > 4.2 ? 1 : drop > 1.6 ? 0.5 : 0;
}
var BRAKING_ZONE_RED = 0.52;
var BRAKING_ZONE_AMBER = 0.2;
var brakingGuides = /* @__PURE__ */ new WeakMap();
function brakingGuideFor(samples, carId, car, line = "f1") {
  let perCar = brakingGuides.get(samples);
  if (!perCar) brakingGuides.set(samples, perCar = /* @__PURE__ */ new Map());
  const key = `${carId}:${line}`;
  let guide = perCar.get(key);
  if (!guide) {
    const profile = computeSpeedProfile(samples, car, line, { crests: true });
    const n = samples.length;
    const brakingZone = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = profile.speedMs[i];
      const w = profile.speedMs[(i + 3) % n];
      const ds = profile.segLenM[i] + profile.segLenM[(i + 1) % n] + profile.segLenM[(i + 2) % n];
      const need = (v * v - w * w) / (2 * ds);
      const grip = plannedMu(car, car.muLong, v) * (G + plannedDownforceCoef(car, v) * v * v / car.massKg);
      const can = Math.min(grip, car.maxBrakeForceN / car.massKg) + car.dragCoef * v * v / car.massKg;
      brakingZone[i] = need > BRAKING_ZONE_RED * can ? 1 : need > BRAKING_ZONE_AMBER * can ? 0.5 : 0;
    }
    guide = { line, speedMs: profile.speedMs, brakeEnvelopeMs: profile.brakeEnvelopeMs, brakingZone };
    perCar.set(key, guide);
  }
  return guide;
}
function circuitBrakingGuide(samples, line = "f1") {
  return brakingGuideFor(samples, "lc26", createLc26ProfileCarModel("balanced"), line);
}
function sampleProfile(values, s, totalLengthM) {
  const n = values.length;
  const x = (s % totalLengthM + totalLengthM) % totalLengthM / totalLengthM * n;
  const i0 = Math.floor(x) % n;
  const t = x - Math.floor(x);
  return values[i0] + (values[(i0 + 1) % n] - values[i0]) * t;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/types/f1.ts
var pressureAt = (p, isFront, isLeft) => isFront ? isLeft ? p.fl : p.fr : isLeft ? p.rl : p.rr;
var axlePressures = (front, rear) => ({ fl: front, fr: front, rl: rear, rr: rear });
var VEHICLE_MODEL_ID_SET = {
  lc26: true,
  "f12026-car": true,
  "amg-gt3": true,
  liana: true,
  "mtr-496r": true,
  "lc-lmdh": true,
  "nissan-r33-jgtc": true,
  "nissan-r32-jtcc": true
};
var VEHICLE_MODEL_IDS = Object.keys(VEHICLE_MODEL_ID_SET);

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/car-setup.ts
var DEFAULT_CHASSIS_SETUP = {
  frontWingClicks: 0,
  rearWingClicks: 0,
  rideHeightFrontMm: 0,
  rideHeightRearMm: 0,
  springFrontPct: 0,
  springRearPct: 0,
  arbFrontPct: 0,
  arbRearPct: 0,
  bumpFrontPct: 0,
  bumpRearPct: 0,
  fastBumpFrontPct: 0,
  fastBumpRearPct: 0,
  reboundFrontPct: 0,
  reboundRearPct: 0,
  fastReboundFrontPct: 0,
  fastReboundRearPct: 0,
  toeFrontDeg: 0,
  toeRearDeg: 0,
  brakePowerPct: 0,
  engineBrakingPct: 0,
  steerRatioDelta: 0,
  bumpStopRateFrontPct: 0,
  bumpStopRateRearPct: 0,
  bumpStopRangeFrontMm: 0,
  bumpStopRangeRearMm: 0,
  diffPreloadNm: 0,
  brakeDuctFront: 0,
  brakeDuctRear: 0,
  fuelDeltaKg: 0
};
var CHASSIS_LIMITS = {
  frontWingClicks: { min: -25, max: 25, step: 1 },
  rearWingClicks: { min: -25, max: 25, step: 1 },
  rideHeightFrontMm: { min: -15, max: 15, step: 1 },
  rideHeightRearMm: { min: -15, max: 15, step: 1 },
  springFrontPct: { min: -30, max: 30, step: 1.5 },
  springRearPct: { min: -30, max: 30, step: 1.5 },
  arbFrontPct: { min: -50, max: 50, step: 5 },
  arbRearPct: { min: -50, max: 50, step: 5 },
  bumpFrontPct: { min: -40, max: 40, step: 5 },
  bumpRearPct: { min: -40, max: 40, step: 5 },
  fastBumpFrontPct: { min: -40, max: 40, step: 5 },
  fastBumpRearPct: { min: -40, max: 40, step: 5 },
  reboundFrontPct: { min: -40, max: 40, step: 5 },
  reboundRearPct: { min: -40, max: 40, step: 5 },
  fastReboundFrontPct: { min: -40, max: 40, step: 5 },
  fastReboundRearPct: { min: -40, max: 40, step: 5 },
  toeFrontDeg: { min: -0.6, max: 0.6, step: 0.01 },
  toeRearDeg: { min: -0.6, max: 0.6, step: 0.01 },
  brakePowerPct: { min: -20, max: 0, step: 1 },
  engineBrakingPct: { min: -50, max: 0, step: 5 },
  steerRatioDelta: { min: -2.6, max: 3.4, step: 0.1 },
  bumpStopRateFrontPct: { min: -60, max: 100, step: 10 },
  bumpStopRateRearPct: { min: -60, max: 100, step: 10 },
  bumpStopRangeFrontMm: { min: -15, max: 20, step: 1 },
  bumpStopRangeRearMm: { min: -15, max: 20, step: 1 },
  diffPreloadNm: { min: -80, max: 200, step: 10 },
  brakeDuctFront: { min: -3, max: 3, step: 1 },
  brakeDuctRear: { min: -3, max: 3, step: 1 },
  fuelDeltaKg: { min: -50, max: 80, step: 1 }
};
var WING_CLICK_DEG = {
  lc26: { front: 0.1, rear: 0.14 },
  "f12026-car": { front: 0.2, rear: 0.2 },
  "amg-gt3": { front: 0.4, rear: 0.6 },
  // No wings
  liana: { front: 0, rear: 0 },
  // A fixed splitter; the rear wing in its 1° setup clicks [spec setup.ini WING_2]
  "mtr-496r": { front: 0, rear: 1 },
  // A fixed splitter; the rear wing in half-degree steps over its 1–9° [est]
  "lc-lmdh": { front: 0, rear: 0.5 },
  // Splitter and rear wing in 1° clicks [spec setup.ini WING_0, WING_1]
  "nissan-r33-jgtc": { front: 1, rear: 1 },
  // No wing adjusters in its setup
  "nissan-r32-jtcc": { front: 0, rear: 0 }
};
var FUEL_LOAD = {
  lc26: { defaultKg: LC26_CHASSIS.fuelKg, minKg: 5, maxKg: LC26_CHASSIS.fuelTankKg },
  "f12026-car": { defaultKg: 35, minKg: 5, maxKg: 110 },
  "amg-gt3": { defaultKg: 50, minKg: 5, maxKg: 89 },
  // 30 l of a 50 l tank of petrol [spec car.ini FUEL / MAX_FUEL]
  liana: { defaultKg: 22, minKg: 4, maxKg: 37 },
  // 30 l of a 90 l tank [spec car.ini FUEL / MAX_FUEL]
  "mtr-496r": { defaultKg: 22, minKg: 4, maxKg: 67 },
  // Half of a 76 kg (≈ 101 l) fill [est]: the regulations ask for a cell of at least 110 l (Art. 13.14) [spec], and hold
  // the class to an energy per stint
  "lc-lmdh": { defaultKg: 38, minKg: 5, maxKg: 76 },
  // 40 l of a 100 l tank [spec car.ini FUEL / MAX_FUEL]
  "nissan-r33-jgtc": { defaultKg: 30, minKg: 4, maxKg: 74 },
  // 30 l of a 120 l tank [spec car.ini FUEL / MAX_FUEL]
  "nissan-r32-jtcc": { defaultKg: 22, minKg: 4, maxKg: 89 }
};
var FUEL_KG_PER_L = 0.74;
function startingFuelKg(vehicle, setup) {
  const f = FUEL_LOAD[vehicle];
  const delta = Number.isFinite(setup.fuelDeltaKg) ? setup.fuelDeltaKg : 0;
  return Math.max(f.minKg, Math.min(f.maxKg, f.defaultKg + delta));
}
var BRAKE_DUCT_STEP = 0.18;
var STEER_RATIO_BASE = {
  lc26: 11,
  "f12026-car": 11,
  "amg-gt3": 12.6,
  liana: 15,
  "mtr-496r": 14,
  // [est]
  "lc-lmdh": 12.5,
  // [spec car.ini STEER_RATIO]
  "nissan-r33-jgtc": 15,
  "nissan-r32-jtcc": 12.4
};
function clampChassisSetup(v) {
  const src = { ...v && typeof v === "object" ? v : {} };
  for (const [old, keys] of [
    ["bumpPct", ["bumpFrontPct", "bumpRearPct", "fastBumpFrontPct", "fastBumpRearPct"]],
    ["reboundPct", ["reboundFrontPct", "reboundRearPct", "fastReboundFrontPct", "fastReboundRearPct"]]
  ]) {
    if (typeof src[old] === "number") {
      for (const k of keys) if (src[k] === void 0) src[k] = src[old];
    }
  }
  const out = { ...DEFAULT_CHASSIS_SETUP };
  for (const k of Object.keys(CHASSIS_LIMITS)) {
    const n = src[k];
    if (typeof n !== "number" || !Number.isFinite(n)) continue;
    const r = CHASSIS_LIMITS[k];
    out[k] = Number(Math.max(r.min, Math.min(r.max, Math.round(n / r.step) * r.step)).toFixed(3));
  }
  return out;
}
var pctScale = (pct2) => 1 + pct2 / 100;

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/F12026CarSim.ts
import * as THREE6 from "three";

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/track-data.ts
import * as THREE from "three";

// no-circuit:../../public/tracks/rwanda_official_short/track_data.json
var track_data_default = { metadata: { lengthMeters: 400, baseAltitudeM: 0 }, drsZones: [], cameras: [], spawnGrid: [], turns: [], samples: [{ s: 0, p: [0, 0, 0], w: 12, b: 0, ro: 0, g: 1, v: 300, rL: 3, rR: 3, gL: 0, gR: 0, wL: 20, wR: 20, kL: 0, kR: 0, sec: 1, turn: 0, zone: "grass" }, { s: 100, p: [100, 0, 0], w: 12, b: 0, ro: 0, g: 1, v: 300, rL: 3, rR: 3, gL: 0, gR: 0, wL: 20, wR: 20, kL: 0, kR: 0, sec: 1, turn: 0, zone: "grass" }, { s: 200, p: [100, 0, 100], w: 12, b: 0, ro: 0, g: 1, v: 300, rL: 3, rR: 3, gL: 0, gR: 0, wL: 20, wR: 20, kL: 0, kR: 0, sec: 1, turn: 0, zone: "grass" }, { s: 300, p: [0, 0, 100], w: 12, b: 0, ro: 0, g: 1, v: 300, rL: 3, rR: 3, gL: 0, gR: 0, wL: 20, wR: 20, kL: 0, kR: 0, sec: 1, turn: 0, zone: "grass" }] };

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/track-surfaces.ts
var DEFAULT_SURFACE_TABLE = {
  road: { friction: 1, wetFriction: 1, rollingResistance: 0, bumpHeightM: 0, bumpLengthM: 0, bumpRise: 0, vibration: 0, validTrack: true, maxRiseM: Infinity },
  // Serrated painted concrete: a 2 mm ripple every 0.65 m, slippery when wet. The tyres feel the road over their
  // contact patch, but a 0.15-0.25 m patch barely smooths a 0.65 m wave (and at speed it comes far above the wheel-hop
  // frequency, so the tyre spring takes all of it): 4 mm still lifts an F1 wheel off for 13-20 % of its kerb time on
  // Sepang and Suzuka (12-18 % for the GT3), against 6-14 % at 2 mm and 5-13 % with no ripple at all. A circuit whose
  // kerbs are modelled block by block gives them as `bumpRise` blocks instead (RISE Motordrome: 16 mm every 0.8 m)
  kerb: { friction: 0.96, wetFriction: 0.72, rollingResistance: 2e-3, bumpHeightM: 2e-3, bumpLengthM: 0.65, bumpRise: 0, vibration: 1, validTrack: true, maxRiseM: Infinity },
  sausage: { friction: 0.85, wetFriction: 0.7, rollingResistance: 0.01, bumpHeightM: 0, bumpLengthM: 0, bumpRise: 0, vibration: 1, validTrack: false, maxRiseM: Infinity },
  // Painted asphalt run-off
  runoff: { friction: 0.75, wetFriction: 0.85, rollingResistance: 2e-3, bumpHeightM: 0, bumpLengthM: 0, bumpRise: 0, vibration: 0.15, validTrack: false, maxRiseM: Infinity },
  pitlane: { friction: 0.97, wetFriction: 0.95, rollingResistance: 0, bumpHeightM: 0, bumpLengthM: 0, bumpRise: 0, vibration: 0, validTrack: true, maxRiseM: Infinity },
  // Soft and uneven, and very slippery once wet
  grass: { friction: 0.6, wetFriction: 0.55, rollingResistance: 0.04, bumpHeightM: 0.01, bumpLengthM: 2.4, bumpRise: 0, vibration: 0.5, validTrack: false, maxRiseM: Infinity },
  // Loose stones: little grip, and the car ploughs in: about 0.5 g of drag at speed on top of what the tyres give
  gravel: { friction: 0.45, wetFriction: 0.9, rollingResistance: 0.5, bumpHeightM: 8e-3, bumpLengthM: 1.1, bumpRise: 0, vibration: 0.8, validTrack: false, maxRiseM: Infinity }
};
var SURFACE_DRAG_FULL_SPEED_MS = 20;
function surfaceDragN(rollingResistance, fzN, patchSpeedMs) {
  if (!(rollingResistance > 0) || !(fzN > 0) || !(patchSpeedMs > 0)) return 0;
  const x = Math.min(1, patchSpeedMs / SURFACE_DRAG_FULL_SPEED_MS);
  return rollingResistance * fzN * x * x * (3 - 2 * x);
}
function isTrackSurfaceKind(v) {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(DEFAULT_SURFACE_TABLE, v);
}
function resolveSurfaceTable(overrides) {
  const out = {};
  for (const kind of Object.keys(DEFAULT_SURFACE_TABLE)) {
    const base = DEFAULT_SURFACE_TABLE[kind];
    const o = overrides?.[kind];
    const props = { ...base };
    if (o) {
      for (const key of Object.keys(base)) {
        const v = o[key];
        if (typeof v === typeof base[key]) props[key] = v;
      }
    }
    out[kind] = props;
  }
  return out;
}
var KERB_PROFILE_L = [-0.3, 0.05, 0.45, 0.95, 1.35];
var KERB_PROFILE_Z = [0, 0.018, 0.032, 0.026, 0];
function kerbProfileM(outwardM) {
  const L = KERB_PROFILE_L;
  const Z = KERB_PROFILE_Z;
  if (outwardM <= L[0] || outwardM >= L[L.length - 1]) return 0;
  let i = 0;
  while (outwardM > L[i + 1]) i++;
  const f = (outwardM - L[i]) / (L[i + 1] - L[i]);
  return Z[i] + (Z[i + 1] - Z[i]) * f;
}
var MAX_BUMP_RISE = 0.95;
function surfaceRippleM(props, alongM, lateralFade = 1) {
  if (props.bumpHeightM <= 0 || props.bumpLengthM <= 0) return 0;
  if (props.bumpRise > 0) {
    const rise = Math.min(props.bumpRise, MAX_BUMP_RISE);
    const x = alongM / props.bumpLengthM;
    const f = x - Math.floor(x);
    return props.bumpHeightM * lateralFade * (f < rise ? f / rise : (1 - f) / (1 - rise));
  }
  return props.bumpHeightM * lateralFade * Math.sin(2 * Math.PI * alongM / props.bumpLengthM);
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/track-data.ts
var DEFAULT_TRACK_ID = "rwanda_official_short";
var activeRaw = track_data_default;
var ACTIVE_TRACK_ID = DEFAULT_TRACK_ID;
var BASE_ALTITUDE_M = track_data_default.metadata.baseAltitudeM;
var TRACK_TOTAL_LENGTH_M = track_data_default.metadata.lengthMeters;
var RWANDA_DRS_ZONES = [...track_data_default.drsZones];
var RWANDA_TV_CAMERAS = [...track_data_default.cameras];
var RWANDA_SPAWN_GRID = [...track_data_default.spawnGrid];
function turnsOf(raw) {
  return raw.turns.map((t) => ({ ...t, sector: t.sector }));
}
var TURN_METADATA = turnsOf(track_data_default);
function isInDrsZone(t) {
  const normT = (t % 1 + 1) % 1;
  for (const z of RWANDA_DRS_ZONES) {
    if (z.start <= z.end) {
      if (normT >= z.start && normT <= z.end) return true;
    } else {
      if (normT >= z.start || normT <= z.end) return true;
    }
  }
  return false;
}
var LEFT_HAND_TURNS = new Set(
  TURN_METADATA.filter((t) => t.direction === "left").map((t) => t.number)
);
var TURN_NAMES = new Map(TURN_METADATA.map((t) => [t.number, t.name]));
var RAW_DS = track_data_default.metadata.lengthMeters / track_data_default.samples.length;
function rawSampleAtS(s) {
  const n = activeRaw.samples.length;
  const i = (Math.round(s / RAW_DS) % n + n) % n;
  return activeRaw.samples[i];
}
function getActiveTrackMetadata() {
  return activeRaw.metadata;
}
var cachedSurfaceTable = null;
function getActiveSurfaceTable() {
  if (cachedSurfaceTable?.raw !== activeRaw) {
    cachedSurfaceTable = { raw: activeRaw, table: resolveSurfaceTable(getActiveTrackMetadata().surfaceTable) };
  }
  return cachedSurfaceTable.table;
}
function refill(target, items) {
  target.length = 0;
  target.push(...items);
}
function setActiveTrack(id, raw = track_data_default) {
  const meta = raw.metadata;
  const rawDs = meta.lengthMeters / raw.samples.length;
  const drsZones = [...raw.drsZones];
  const cameras = [...raw.cameras];
  const spawnGrid = [...raw.spawnGrid];
  const turns = turnsOf(raw);
  if (meta.baseAltitudeM === void 0) {
    console.warn(`Circuit "${id}" has no baseAltitudeM: air density as at sea level`);
  }
  activeRaw = raw;
  ACTIVE_TRACK_ID = id;
  TRACK_TOTAL_LENGTH_M = meta.lengthMeters;
  BASE_ALTITUDE_M = meta.baseAltitudeM ?? 0;
  refill(RWANDA_DRS_ZONES, drsZones);
  refill(RWANDA_TV_CAMERAS, cameras);
  refill(RWANDA_SPAWN_GRID, spawnGrid);
  refill(TURN_METADATA, turns);
  LEFT_HAND_TURNS = new Set(TURN_METADATA.filter((t) => t.direction === "left").map((t) => t.number));
  TURN_NAMES = new Map(TURN_METADATA.map((t) => [t.number, t.name]));
  RAW_DS = rawDs;
  cachedBuiltTrack = null;
  cachedSurfaceTable = null;
}
function getTurnInfoAtS(s, totalLen) {
  const wrapped = (s % totalLen + totalLen) % totalLen;
  const raw = rawSampleAtS(wrapped);
  const sector = raw.sec;
  const turnNumber = raw.turn;
  const turnName = TURN_NAMES.get(turnNumber) ?? (sector === 1 ? "Start / Finish Straight" : `Sector ${sector}`);
  return {
    sector,
    turnNumber,
    turnName,
    runoffStyle: raw.zone,
    minBankRad: (LEFT_HAND_TURNS.has(turnNumber) ? -1 : 1) * Math.abs(raw.b)
  };
}
var cachedBuiltTrack = null;
var LAT_PROFILE_OFFSETS = [-12, -8, -5, -2.5, 0, 2.5, 5, 8, 12];
function evaluateSampleLateralHeightM(sample, lateralOffsetM) {
  const yp = sample.yProf;
  if (!yp || yp.length !== LAT_PROFILE_OFFSETS.length) {
    return sample.position.y - Math.sin(sample.bankingRad) * lateralOffsetM;
  }
  const n = LAT_PROFILE_OFFSETS.length;
  if (lateralOffsetM <= LAT_PROFILE_OFFSETS[0]) {
    const slopeLeft = (yp[1] - yp[0]) / (LAT_PROFILE_OFFSETS[1] - LAT_PROFILE_OFFSETS[0]);
    return yp[0] + slopeLeft * (lateralOffsetM - LAT_PROFILE_OFFSETS[0]);
  }
  if (lateralOffsetM >= LAT_PROFILE_OFFSETS[n - 1]) {
    const slopeRight = (yp[n - 1] - yp[n - 2]) / (LAT_PROFILE_OFFSETS[n - 1] - LAT_PROFILE_OFFSETS[n - 2]);
    return yp[n - 1] + slopeRight * (lateralOffsetM - LAT_PROFILE_OFFSETS[n - 1]);
  }
  for (let k = 0; k < n - 1; k++) {
    const l0 = LAT_PROFILE_OFFSETS[k];
    const l1 = LAT_PROFILE_OFFSETS[k + 1];
    if (lateralOffsetM >= l0 && lateralOffsetM <= l1) {
      const alpha = (lateralOffsetM - l0) / (l1 - l0);
      return yp[k] + (yp[k + 1] - yp[k]) * alpha;
    }
  }
  return sample.position.y;
}
function catmullRomWeights(t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (-t3 + 2 * t2 - t),
    0.5 * (3 * t3 - 5 * t2 + 2),
    0.5 * (-3 * t3 + 4 * t2 + t),
    0.5 * (t3 - t2)
  ];
}
function getActiveTrackData(numSamples = 1200) {
  if (cachedBuiltTrack && cachedBuiltTrack.samples.length === numSamples && cachedBuiltTrack.id === ACTIVE_TRACK_ID) {
    return cachedBuiltTrack;
  }
  const rawSamples = activeRaw.samples;
  const rawCount = rawSamples.length;
  const totalLength = activeRaw.metadata.lengthMeters;
  const splinePts = rawSamples.map(
    (s) => new THREE.Vector3(s.p[0], s.p[1], s.p[2])
  );
  const spline = new THREE.CatmullRomCurve3(splinePts, true, "centripetal", 0.5);
  const NUM_SAMPLES = numSamples;
  const ds = totalLength / NUM_SAMPLES;
  const positions = [];
  const racingOffsetsM = [];
  const gt3OffsetsM = [];
  const yProfs = [];
  const widths = [];
  const bankings = [];
  const grips = [];
  const aiSpeedsKmh = [];
  const edges = [];
  let rawIdx = 0;
  for (let i = 0; i < NUM_SAMPLES; i++) {
    const targetS = i * ds;
    while (rawIdx < rawCount - 1 && rawSamples[(rawIdx + 1) % rawCount].s <= targetS) {
      rawIdx++;
    }
    const r0 = rawSamples[rawIdx];
    const r1 = rawSamples[(rawIdx + 1) % rawCount];
    const s0 = r0.s;
    const s1 = rawIdx + 1 < rawCount ? r1.s : totalLength;
    const span = Math.max(1e-3, s1 - s0);
    const alpha = THREE.MathUtils.clamp((targetS - s0) / span, 0, 1);
    const rm1 = rawSamples[(rawIdx - 1 + rawCount) % rawCount];
    const r2 = rawSamples[(rawIdx + 2) % rawCount];
    const [cw0, cw1, cw2, cw3] = catmullRomWeights(alpha);
    const cubic = (a, b, c, d) => cw0 * a + cw1 * b + cw2 * c + cw3 * d;
    const cx = cubic(rm1.p[0], r0.p[0], r1.p[0], r2.p[0]);
    const cy = cubic(rm1.p[1], r0.p[1], r1.p[1], r2.p[1]);
    const cz = cubic(rm1.p[2], r0.p[2], r1.p[2], r2.p[2]);
    positions.push(new THREE.Vector3(cx, cy, cz));
    racingOffsetsM.push(cubic(rm1.ro, r0.ro, r1.ro, r2.ro));
    const roGt3 = (r) => r.roGt3 ?? r.ro;
    gt3OffsetsM.push(cubic(roGt3(rm1), roGt3(r0), roGt3(r1), roGt3(r2)));
    widths.push(THREE.MathUtils.lerp(r0.w, r1.w, alpha));
    const meshBank = THREE.MathUtils.lerp(r0.b, r1.b, alpha);
    bankings.push(meshBank);
    const nLat = LAT_PROFILE_OFFSETS.length;
    if (rm1.yProf?.length === nLat && r0.yProf?.length === nLat && r1.yProf?.length === nLat && r2.yProf?.length === nLat) {
      const yp = new Array(nLat);
      for (let k = 0; k < nLat; k++) {
        yp[k] = cubic(rm1.yProf[k], r0.yProf[k], r1.yProf[k], r2.yProf[k]);
      }
      yProfs.push(yp);
    } else {
      yProfs.push(
        LAT_PROFILE_OFFSETS.map((lat) => cy - Math.sin(meshBank) * lat)
      );
    }
    grips.push(THREE.MathUtils.lerp(r0.g ?? 1, r1.g ?? 1, alpha));
    const v0 = r0.v ?? 315;
    const v1 = r1.v ?? 315;
    aiSpeedsKmh.push(THREE.MathUtils.lerp(v0, v1, alpha));
    const near = alpha < 0.5 ? r0 : r1;
    edges.push({
      rL: THREE.MathUtils.lerp(r0.rL, r1.rL, alpha),
      rR: THREE.MathUtils.lerp(r0.rR, r1.rR, alpha),
      gL: THREE.MathUtils.lerp(r0.gL, r1.gL, alpha),
      gR: THREE.MathUtils.lerp(r0.gR, r1.gR, alpha),
      wL: THREE.MathUtils.lerp(r0.wL, r1.wL, alpha),
      wR: THREE.MathUtils.lerp(r0.wR, r1.wR, alpha),
      kL: near.kL === 1,
      kR: near.kR === 1
    });
  }
  {
    const n = NUM_SAMPLES;
    const ys = positions.map((p) => p.y);
    const yp = yProfs.map((row) => row.slice());
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      positions[i].y = 0.25 * ys[a] + 0.5 * ys[i] + 0.25 * ys[b];
      for (let k = 0; k < yp[i].length; k++) {
        yProfs[i][k] = 0.25 * yp[a][k] + 0.5 * yp[i][k] + 0.25 * yp[b][k];
      }
    }
  }
  const idxStart = Math.round(15 / ds);
  const idxEnd = Math.round(195 / ds);
  const pStart = positions[idxStart].clone();
  const pEnd = positions[idxEnd].clone();
  const straightDirX = pEnd.x - pStart.x;
  const straightDirZ = pEnd.z - pStart.z;
  const straightLen = Math.hypot(straightDirX, straightDirZ) || 1;
  const ux = straightDirX / straightLen;
  const uz = straightDirZ / straightLen;
  let chordDeviationM = 0;
  for (let i = idxStart; i <= idxEnd; i++) {
    const dx = positions[i].x - pStart.x;
    const dz = positions[i].z - pStart.z;
    chordDeviationM = Math.max(chordDeviationM, Math.abs(dx * uz - dz * ux));
  }
  const snapStraight = chordDeviationM < 0.05;
  for (let i = 0; snapStraight && i < NUM_SAMPLES; i++) {
    const s = i * ds;
    if (s <= 230) {
      const blend = s < 15 ? THREE.MathUtils.smoothstep(s, 0, 15) : s <= 195 ? 1 : 1 - THREE.MathUtils.smoothstep(s, 195, 230);
      const dx = positions[i].x - pStart.x;
      const dz = positions[i].z - pStart.z;
      const projDist = dx * ux + dz * uz;
      const lineX = pStart.x + projDist * ux;
      const lineZ = pStart.z + projDist * uz;
      positions[i].x = THREE.MathUtils.lerp(positions[i].x, lineX, blend);
      positions[i].z = THREE.MathUtils.lerp(positions[i].z, lineZ, blend);
    }
  }
  const racingPositions = [];
  for (let i = 0; i < NUM_SAMPLES; i++) {
    const a = positions[(i - 2 + NUM_SAMPLES) % NUM_SAMPLES];
    const b = positions[(i + 2) % NUM_SAMPLES];
    const tx = b.x - a.x;
    const tz = b.z - a.z;
    const tl = Math.hypot(tx, tz) || 1;
    const e = racingOffsetsM[i];
    racingPositions.push(
      new THREE.Vector3(
        positions[i].x + -tz / tl * e,
        positions[i].y - Math.tan(bankings[i]) * e,
        positions[i].z + tx / tl * e
      )
    );
  }
  const tangents = [];
  const normals = [];
  const binormals = [];
  const curvatures = [];
  const verticalCurvatures = [];
  const slopeSins = [];
  const racingOffsetsNorm = [];
  const gt3OffsetsNorm = [];
  for (let i = 0; i < NUM_SAMPLES; i++) {
    const prev2 = positions[(i - 2 + NUM_SAMPLES) % NUM_SAMPLES];
    const next2 = positions[(i + 2) % NUM_SAMPLES];
    const curr = positions[i];
    const tangentRaw = next2.clone().sub(prev2);
    const segLen = Math.max(0.01, tangentRaw.length());
    const slopeSin = THREE.MathUtils.clamp(tangentRaw.y / segLen, -0.28, 0.28);
    slopeSins.push(slopeSin);
    const tangent = tangentRaw.clone().normalize();
    const rightFlat = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    const upFlat = new THREE.Vector3().crossVectors(rightFlat, tangent).normalize();
    const bankRad = bankings[i];
    const normal = upFlat.clone().applyAxisAngle(tangent, bankRad).normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, normal).normalize();
    tangents.push(tangent);
    normals.push(normal);
    binormals.push(binormal);
    const rPrev = racingPositions[(i - 4 + NUM_SAMPLES) % NUM_SAMPLES];
    const rCurr = racingPositions[i];
    const rNext = racingPositions[(i + 4) % NUM_SAMPLES];
    const vIn = new THREE.Vector2(
      rCurr.x - rPrev.x,
      rCurr.z - rPrev.z
    ).normalize();
    const vOut = new THREE.Vector2(
      rNext.x - rCurr.x,
      rNext.z - rCurr.z
    ).normalize();
    const cross = vIn.x * vOut.y - vIn.y * vOut.x;
    const dot = THREE.MathUtils.clamp(vIn.dot(vOut), -1, 1);
    const dThetaRace = Math.atan2(cross, dot);
    const chordLenRace = Math.max(
      1,
      Math.hypot(rNext.x - rPrev.x, rNext.z - rPrev.z)
    );
    const kRace = dThetaRace / (0.5 * chordLenRace);
    const cPrev = positions[(i - 4 + NUM_SAMPLES) % NUM_SAMPLES];
    const cNext = positions[(i + 4) % NUM_SAMPLES];
    const cIn = new THREE.Vector2(curr.x - cPrev.x, curr.z - cPrev.z).normalize();
    const cOut = new THREE.Vector2(cNext.x - curr.x, cNext.z - curr.z).normalize();
    const cCross = cIn.x * cOut.y - cIn.y * cOut.x;
    const cDot = THREE.MathUtils.clamp(cIn.dot(cOut), -1, 1);
    const dThetaCenter = Math.atan2(cCross, cDot);
    const chordLenCenter = Math.max(
      1,
      Math.hypot(cNext.x - cPrev.x, cNext.z - cPrev.z)
    );
    const kCenter = dThetaCenter / (0.5 * chordLenCenter);
    const kBlend = Math.abs(kCenter) > Math.abs(kRace) ? 0.55 * kCenter + 0.45 * kRace : 0.35 * kCenter + 0.65 * kRace;
    curvatures.push(kBlend);
    const prevSlope = (curr.y - prev2.y) / Math.max(0.5, prev2.distanceTo(curr));
    const nextSlope = (next2.y - curr.y) / Math.max(0.5, curr.distanceTo(next2));
    verticalCurvatures.push((nextSlope - prevSlope) / (2 * ds));
    racingOffsetsNorm.push(racingOffsetsM[i] / (widths[i] * AI_LINE_WIDTH_SCALE));
    gt3OffsetsNorm.push(gt3OffsetsM[i] / (widths[i] * AI_LINE_WIDTH_SCALE));
  }
  const samples = [];
  for (let i = 0; i < NUM_SAMPLES; i++) {
    const s = i * ds;
    const t = i / NUM_SAMPLES;
    const turnInfo = getTurnInfoAtS(s, totalLength);
    samples.push({
      index: i,
      s,
      t,
      position: positions[i],
      racingLinePos: racingPositions[i],
      yProf: yProfs[i],
      tangent: tangents[i],
      normal: normals[i],
      binormal: binormals[i],
      bankingRad: bankings[i],
      width: widths[i],
      curvature: curvatures[i],
      verticalCurvature: verticalCurvatures[i],
      slopeSin: slopeSins[i],
      sector: turnInfo.sector,
      turnNumber: turnInfo.turnNumber,
      turnName: turnInfo.turnName,
      runoffStyle: turnInfo.runoffStyle,
      kerbLeft: edges[i].kL,
      kerbRight: edges[i].kR,
      runoffLeftM: edges[i].rL,
      runoffRightM: edges[i].rR,
      gravelLeftM: edges[i].gL,
      gravelRightM: edges[i].gR,
      wallLeftM: edges[i].wL,
      wallRightM: edges[i].wR,
      drsZone: isInDrsZone(t),
      racingLineOffset: racingOffsetsNorm[i],
      racingLineOffsetGt3: gt3OffsetsNorm[i],
      optimalSpeedKmh: 0,
      brakingZone: 0,
      gripMultiplier: grips[i]
    });
  }
  const nominalProfile = computeSpeedProfile(samples, createLc26ProfileCarModel("balanced"));
  for (let i = 0; i < NUM_SAMPLES; i++) {
    samples[i].optimalSpeedKmh = nominalProfile.speedMs[i] * 3.6;
    samples[i].brakeLimitKmh = nominalProfile.brakeEnvelopeMs[i] * 3.6;
    samples[i].brakingZone = brakingZoneLevel(nominalProfile.speedMs, i);
  }
  const splineDX = new Float64Array(NUM_SAMPLES);
  const splineDZ = new Float64Array(NUM_SAMPLES);
  {
    const rhsX = new Float64Array(NUM_SAMPLES);
    const rhsZ = new Float64Array(NUM_SAMPLES);
    for (let i = 0; i < NUM_SAMPLES; i++) {
      const pn = positions[(i + 1) % NUM_SAMPLES];
      const pp = positions[(i - 1 + NUM_SAMPLES) % NUM_SAMPLES];
      rhsX[i] = 3 * (pn.x - pp.x);
      rhsZ[i] = 3 * (pn.z - pp.z);
      splineDX[i] = rhsX[i] / 6;
      splineDZ[i] = rhsZ[i] / 6;
    }
    for (let iter = 0; iter < 60; iter++) {
      for (let i = 0; i < NUM_SAMPLES; i++) {
        const ip = (i - 1 + NUM_SAMPLES) % NUM_SAMPLES;
        const inx = (i + 1) % NUM_SAMPLES;
        splineDX[i] = (rhsX[i] - splineDX[ip] - splineDX[inx]) / 4;
        splineDZ[i] = (rhsZ[i] - splineDZ[ip] - splineDZ[inx]) / 4;
      }
    }
  }
  const hTanX = new Float64Array(NUM_SAMPLES);
  const hTanZ = new Float64Array(NUM_SAMPLES);
  for (let i = 0; i < NUM_SAMPLES; i++) {
    const len = Math.hypot(splineDX[i], splineDZ[i]) || 1;
    hTanX[i] = splineDX[i] / len;
    hTanZ[i] = splineDZ[i] / len;
  }
  const hermiteXZ = (i0, t) => {
    const i1 = (i0 + 1) % NUM_SAMPLES;
    const p0 = samples[i0].position;
    const p1 = samples[i1].position;
    const m0x = splineDX[i0];
    const m0z = splineDZ[i0];
    const m1x = splineDX[i1];
    const m1z = splineDZ[i1];
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const d00 = 6 * t2 - 6 * t;
    const d10 = 3 * t2 - 4 * t + 1;
    const d01 = -6 * t2 + 6 * t;
    const d11 = 3 * t2 - 2 * t;
    const e00 = 12 * t - 6;
    const e10 = 6 * t - 4;
    const e01 = -12 * t + 6;
    const e11 = 6 * t - 2;
    return {
      x: h00 * p0.x + h10 * m0x + h01 * p1.x + h11 * m1x,
      z: h00 * p0.z + h10 * m0z + h01 * p1.z + h11 * m1z,
      dx: d00 * p0.x + d10 * m0x + d01 * p1.x + d11 * m1x,
      dz: d00 * p0.z + d10 * m0z + d01 * p1.z + d11 * m1z,
      ddx: e00 * p0.x + e10 * m0x + e01 * p1.x + e11 * m1x,
      ddz: e00 * p0.z + e10 * m0z + e01 * p1.z + e11 * m1z
    };
  };
  const getSampleAtDistance = (s) => {
    const n = samples.length;
    const wrappedS = Number.isFinite(s) ? (s % totalLength + totalLength) % totalLength : 0;
    const exactIdx = wrappedS / totalLength * n;
    const idx0 = Math.floor(exactIdx) % n;
    const idx1 = (idx0 + 1) % n;
    const alpha = exactIdx - Math.floor(exactIdx);
    const s0 = samples[idx0];
    const s1 = samples[idx1];
    const sPrev = samples[(idx0 - 1 + n) % n];
    const sNext = samples[(idx1 + 1) % n];
    let interpYProf;
    if (s0.yProf && s1.yProf && sPrev.yProf && sNext.yProf) {
      const [w0, w1, w2, w3] = catmullRomWeights(alpha);
      interpYProf = new Array(s0.yProf.length);
      for (let k = 0; k < s0.yProf.length; k++) {
        interpYProf[k] = w0 * sPrev.yProf[k] + w1 * s0.yProf[k] + w2 * s1.yProf[k] + w3 * sNext.yProf[k];
      }
    }
    return {
      ...s0,
      s: wrappedS,
      t: wrappedS / totalLength,
      position: (() => {
        const hp = hermiteXZ(idx0, alpha);
        const [w0, w1, w2, w3] = catmullRomWeights(alpha);
        const y = w0 * sPrev.position.y + w1 * s0.position.y + w2 * s1.position.y + w3 * sNext.position.y;
        return new THREE.Vector3(hp.x, y, hp.z);
      })(),
      racingLinePos: s0.racingLinePos && s1.racingLinePos ? s0.racingLinePos.clone().lerp(s1.racingLinePos, alpha) : void 0,
      yProf: interpYProf,
      tangent: s0.tangent.clone().lerp(s1.tangent, alpha).normalize(),
      normal: s0.normal.clone().lerp(s1.normal, alpha).normalize(),
      binormal: s0.binormal.clone().lerp(s1.binormal, alpha).normalize(),
      bankingRad: THREE.MathUtils.lerp(s0.bankingRad, s1.bankingRad, alpha),
      width: THREE.MathUtils.lerp(s0.width, s1.width, alpha),
      curvature: THREE.MathUtils.lerp(s0.curvature, s1.curvature, alpha),
      verticalCurvature: THREE.MathUtils.lerp(
        s0.verticalCurvature,
        s1.verticalCurvature,
        alpha
      ),
      slopeSin: THREE.MathUtils.lerp(s0.slopeSin, s1.slopeSin, alpha),
      racingLineOffset: THREE.MathUtils.lerp(
        s0.racingLineOffset,
        s1.racingLineOffset,
        alpha
      ),
      racingLineOffsetGt3: THREE.MathUtils.lerp(
        s0.racingLineOffsetGt3 ?? s0.racingLineOffset,
        s1.racingLineOffsetGt3 ?? s1.racingLineOffset,
        alpha
      ),
      optimalSpeedKmh: THREE.MathUtils.lerp(
        s0.optimalSpeedKmh,
        s1.optimalSpeedKmh,
        alpha
      ),
      brakeLimitKmh: THREE.MathUtils.lerp(
        s0.brakeLimitKmh ?? s0.optimalSpeedKmh,
        s1.brakeLimitKmh ?? s1.optimalSpeedKmh,
        alpha
      ),
      gripMultiplier: THREE.MathUtils.lerp(
        s0.gripMultiplier ?? 1,
        s1.gripMultiplier ?? 1,
        alpha
      )
    };
  };
  const solveSegment = (worldX, worldZ, i0) => {
    const i1 = (i0 + 1) % NUM_SAMPLES;
    const a0 = samples[i0].position;
    const a1 = samples[i1].position;
    const dx = a1.x - a0.x;
    const dz = a1.z - a0.z;
    const rx = worldX - a0.x;
    const rz = worldZ - a0.z;
    const t0x = hTanX[i0];
    const t0z = hTanZ[i0];
    const ex = hTanX[i1] - t0x;
    const ez = hTanZ[i1] - t0z;
    const c = rx * t0x + rz * t0z;
    const b = rx * ex + rz * ez - (dx * t0x + dz * t0z);
    const a = -(dx * ex + dz * ez);
    let t = Math.abs(b) > 1e-9 ? -c / b : 0;
    for (let k = 0; k < 3; k++) {
      const df = b + 2 * a * t;
      if (Math.abs(df) < 1e-9) break;
      t -= (c + b * t + a * t * t) / df;
    }
    let hp = hermiteXZ(i0, t);
    for (let k = 0; k < 4; k++) {
      const px = worldX - hp.x;
      const pz = worldZ - hp.z;
      const f = px * hp.dx + pz * hp.dz;
      const df = -(hp.dx * hp.dx + hp.dz * hp.dz) + px * hp.ddx + pz * hp.ddz;
      if (Math.abs(df) < 1e-9) break;
      const step = THREE.MathUtils.clamp(f / df, -0.5, 0.5);
      t -= step;
      hp = hermiteXZ(i0, t);
      if (Math.abs(step) < 1e-7) break;
    }
    const tLen = Math.hypot(hp.dx, hp.dz) || 1;
    const lateralH = ((worldX - hp.x) * -hp.dz + (worldZ - hp.z) * hp.dx) / tLen;
    return { i0, i1, t, lateralH };
  };
  const locateWorldPointFn = (worldX, worldZ, hintS) => {
    const n = NUM_SAMPLES;
    let bestIdx = 0;
    let bestDistSq = Infinity;
    if (hintS !== void 0 && Number.isFinite(hintS)) {
      const wrappedHint = (hintS % totalLength + totalLength) % totalLength;
      const centerIdx = Math.floor(wrappedHint / totalLength * n) % n;
      const searchRadius = 40;
      for (let offset = -searchRadius; offset <= searchRadius; offset++) {
        const idx = (centerIdx + offset + n) % n;
        const p = samples[idx].position;
        const dSq = (worldX - p.x) ** 2 + (worldZ - p.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
    }
    if (bestDistSq > 1225) {
      bestDistSq = Infinity;
      for (let i = 0; i < n; i++) {
        const p = samples[i].position;
        const dSq = (worldX - p.x) ** 2 + (worldZ - p.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }
    let chosen = null;
    let fallback = null;
    let fallbackOut = Infinity;
    for (const off of [-1, 0, -2, 1]) {
      const seg = solveSegment(worldX, worldZ, (bestIdx + off + n) % n);
      if (seg.t >= 0 && seg.t <= 1) {
        if (!chosen || Math.abs(seg.lateralH) < Math.abs(chosen.lateralH)) chosen = seg;
      } else {
        const out = seg.t < 0 ? -seg.t : seg.t - 1;
        if (out < fallbackOut) {
          fallbackOut = out;
          fallback = seg;
        }
      }
      if (chosen && off === 0) break;
    }
    if (!chosen) {
      chosen = solveSegment(worldX, worldZ, fallback?.i0 ?? bestIdx);
      chosen.t = Number.isFinite(chosen.t) ? THREE.MathUtils.clamp(chosen.t, 0, 1) : 0;
    }
    const s = ((chosen.i0 + chosen.t) * ds % totalLength + totalLength) % totalLength;
    return { ...chosen, s };
  };
  const projectWorldToTrackFn = (worldX, worldZ, hintS) => {
    const loc = locateWorldPointFn(worldX, worldZ, hintS);
    const sample = getSampleAtDistance(loc.s);
    const bHorizLen = Math.hypot(sample.binormal.x, sample.binormal.z) || 1;
    const cosBank = Math.max(0.85, bHorizLen);
    return {
      sample,
      s: loc.s,
      lateralOffset: loc.lateralH / cosBank,
      distSq: loc.lateralH * loc.lateralH
    };
  };
  const meshUrl = getActiveTrackMetadata().mesh?.url;
  if (!meshUrl) console.warn(`Circuit "${ACTIVE_TRACK_ID}" has no mesh url: drawing the procedural stand-in`);
  cachedBuiltTrack = {
    id: ACTIVE_TRACK_ID,
    pointToPoint: getActiveTrackMetadata().pointToPoint,
    meshUrl,
    roadMaterials: getActiveTrackMetadata().mesh?.roadMaterials,
    sceneryCuts: getActiveTrackMetadata().mesh?.cutBoxes,
    sceneryCutMaterials: getActiveTrackMetadata().mesh?.cutMaterials,
    sceneryUrls: getActiveTrackMetadata().mesh?.scenery,
    otherLayoutRoads: getActiveTrackMetadata().otherLayoutRoads,
    spawnGrid: [...RWANDA_SPAWN_GRID],
    samples,
    totalLengthM: totalLength,
    spline,
    getSampleAtDistance,
    projectWorldToTrack: projectWorldToTrackFn,
    locateWorldPoint: locateWorldPointFn
  };
  return cachedBuiltTrack;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/input/bindings.ts
var PAD_ACTIONS = [
  { id: "shiftUp", label: "Gear up" },
  { id: "shiftDown", label: "Gear down" },
  { id: "boost", label: "Boost" },
  { id: "aero", label: "Active aero X / Z" },
  { id: "camera", label: "Camera (hold: seat & camera)" },
  { id: "racingLine", label: "Racing line" },
  { id: "restart", label: "Restart" },
  { id: "flyingLap", label: "Restart lap (flying start)" },
  { id: "pause", label: "Pause menu" },
  { id: "mfd", label: "Open / close MFD" },
  { id: "mfdPage", label: "Next MFD page" },
  { id: "hud", label: "Show / hide HUD" },
  { id: "board", label: "Open / close lap board" }
];
var DEFAULT_PAD_BUTTONS = {
  boost: 0,
  // A
  aero: 2,
  // X
  camera: 3,
  // Y
  shiftDown: 4,
  // LB
  shiftUp: 5,
  // RB
  racingLine: null,
  restart: 8,
  // View
  flyingLap: null,
  pause: 9,
  // Menu
  mfd: 10,
  // LS click (L3)
  mfdPage: 1,
  // B
  hud: 11,
  // RS click (R3)
  // Every button has a job already: a player can give it one
  board: null
};
var PAD_LAYOUTS = {
  default: { label: "Default", buttons: DEFAULT_PAD_BUTTONS },
  // Gran Turismo 7: ✕ up, □ down, R1 change view, R3 nitro / overtake, Options pause
  gt: {
    label: "GT style",
    buttons: {
      shiftUp: 0,
      // A (✕)
      shiftDown: 2,
      // X (□)
      boost: 11,
      // RS (R3)
      camera: 5,
      // RB (R1)
      pause: 9,
      // Menu (Options)
      restart: 8,
      // View (Create)
      flyingLap: null,
      aero: 3,
      // Y (△)
      mfd: 10,
      // LS (L3)
      mfdPage: 1,
      // B (○)
      hud: 4,
      // LB (L1)
      racingLine: null,
      board: null
    }
  },
  // F1 24: A up, X down, B overtake, Y DRS, RB next camera, Menu pause
  f1: {
    label: "Formula style",
    buttons: {
      shiftUp: 0,
      // A (✕)
      shiftDown: 2,
      // X (□)
      boost: 1,
      // B (○)
      aero: 3,
      // Y (△)
      camera: 5,
      // RB (R1)
      pause: 9,
      // Menu (Options)
      restart: 8,
      // View (Create)
      flyingLap: null,
      mfd: 10,
      // LS (L3)
      mfdPage: 4,
      // LB (L1)
      hud: 11,
      // RS (R3)
      racingLine: null,
      board: null
    }
  },
  // Forza: B up, X down (manual layout), RB switch camera, LS toggle convertible, Menu pause
  forza: {
    label: "Forza style",
    buttons: {
      shiftUp: 1,
      // B (○)
      shiftDown: 2,
      // X (□)
      boost: 0,
      // A (✕)
      camera: 5,
      // RB (R1)
      aero: 10,
      // LS (L3)
      pause: 9,
      // Menu (Options)
      restart: 8,
      // View (Create)
      flyingLap: null,
      mfd: 4,
      // LB (L1)
      mfdPage: 3,
      // Y (△)
      hud: 11,
      // RS (R3)
      racingLine: null,
      board: null
    }
  }
};
var PAD_LAYOUT_IDS = Object.keys(PAD_LAYOUTS);

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/input/wheel-support.ts
var LOGITECH_CLASSIC_WHEELS = [
  { productId: 49817, name: "G25" },
  { productId: 49819, name: "G27", revLeds: true },
  { productId: 49818, name: "Driving Force GT" },
  { productId: 49743, name: "G29", revLeds: true }
];
var LOGITECH_HIDPP_WHEELS = [
  { productId: 49762, name: "G920" },
  { productId: 49774, name: "G923 for Xbox" }
];
var nameList = (names) => names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
var LOGITECH_CLASSIC_NAMES = nameList(LOGITECH_CLASSIC_WHEELS.map((m) => m.name));
var LOGITECH_HIDPP_NAMES = nameList(LOGITECH_HIDPP_WHEELS.map((m) => m.name));
var LOGITECH_WEBHID_NAMES = nameList([...LOGITECH_CLASSIC_WHEELS, ...LOGITECH_HIDPP_WHEELS].map((m) => m.name));
var THRUSTMASTER_NAMES = "T300RS, T-GT II, T248, TX, TS-XW and TS-PC";
var WHEEL_SUPPORT = [
  {
    wheel: "MOZA R9 V2 + KS",
    webHid: "tested",
    bridge: "expected",
    note: "Connects and steers over WebHID; force feedback not yet confirmed"
  },
  {
    wheel: "Other MOZA, Simucube 2, VRS, OpenFFBoard and other HID PID bases",
    webHid: "expected",
    bridge: "expected",
    note: "Untested; uses the same standard force-feedback reports"
  },
  {
    wheel: "Simagic, Cammus, Asetek, Fanatec DD (PC mode), Thrustmaster DD",
    webHid: "unknown",
    bridge: "expected",
    note: "Untested; without HID PID force feedback the page switches to the bridge"
  },
  {
    wheel: "PXN V99",
    webHid: "unknown",
    bridge: "expected",
    note: "Untested; HID PID with Set Effect values of its own, which no PXN wheel has confirmed"
  },
  {
    wheel: `Logitech ${LOGITECH_CLASSIC_NAMES}`,
    webHid: "expected",
    bridge: "expected",
    note: "Untested; starts on WebHID with the classic Logitech commands as Linux hid-lg4ff sends them, rev LEDs on the G27 and G29 included"
  },
  {
    wheel: `Logitech ${LOGITECH_HIDPP_NAMES}`,
    webHid: "expected",
    bridge: "expected",
    note: "Untested; starts on WebHID with HID++ force feedback as Linux hid-logitech-hidpp sends it, once Logitech G HUB has switched the wheel to PC mode"
  },
  {
    wheel: "Logitech G923 for PlayStation, G PRO, Driving Force Pro",
    webHid: "no",
    bridge: "expected",
    note: "Untested; bridge only: no mainline Linux driver drives the G923 for PlayStation or the G PRO, and the browser cannot rescale the DFP's steering axis"
  },
  {
    wheel: `Thrustmaster ${THRUSTMASTER_NAMES}`,
    webHid: "unknown",
    bridge: "expected",
    note: "Untested; the commands of Linux hid-tmff2, once a driver has switched the wheel out of its start-up mode. If it has not, or Windows refuses the commands, the bridge takes over"
  },
  {
    wheel: "Thrustmaster T150, TMX, T500RS",
    webHid: "no",
    bridge: "expected",
    note: "Untested; bridge only: the T150 and TMX take a different command set, and hid-tmff2 does not cover the T500RS"
  },
  {
    wheel: "Fanatec CSL Elite",
    webHid: "unknown",
    bridge: "expected",
    note: "Untested; without HID PID force feedback the page switches to the bridge"
  }
];
var WHEEL_SUPPORT_SUMMARY = (() => {
  const tested = WHEEL_SUPPORT.filter((r) => r.webHid === "tested" || r.bridge === "tested");
  if (tested.length === 0) return "No wheel has been tested yet.";
  return `Tested: ${tested.map((r) => `${r.wheel} (${r.note.charAt(0).toLowerCase()}${r.note.slice(1)})`).join("; ")}. Other wheels are untested.`;
})();

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/input/dualsense-protocol.ts
var SONY_VENDOR_ID = 1356;
var DUALSENSE_PRODUCT_ID = 3302;
var DUALSENSE_EDGE_PRODUCT_ID = 3570;
function isDualSenseIds(vendorId, productId) {
  return vendorId === SONY_VENDOR_ID && (productId === DUALSENSE_PRODUCT_ID || productId === DUALSENSE_EDGE_PRODUCT_ID);
}
function isDualSensePadId(id) {
  const m = /vendor:\s*([0-9a-f]{4})\b.*?product:\s*([0-9a-f]{4})\b/i.exec(id) ?? /^([0-9a-f]{4})-([0-9a-f]{4})-/i.exec(id);
  if (m) return isDualSenseIds(parseInt(m[1], 16), parseInt(m[2], 16));
  return /dualsense/i.test(id);
}
var DS_USB_OUTPUT_REPORT_ID = 2;
var DS_BT_OUTPUT_REPORT_ID = 49;
var DS_USB_OUTPUT_BYTES = 47;
var DS_BT_OUTPUT_BYTES = 77;
var DS_COMMON_BYTES = 47;
var BT_COMMON_OFFSET = 2;
var BT_TAG = 16;
var BT_OUTPUT_CRC_SEED = 162;
var FLAG0_COMPATIBLE_VIBRATION = 1 << 0;
var FLAG0_HAPTICS_SELECT = 1 << 1;
var FLAG0_RIGHT_TRIGGER = 1 << 2;
var FLAG0_LEFT_TRIGGER = 1 << 3;
var FLAG1_MIC_MUTE_LED = 1 << 0;
var FLAG1_LIGHTBAR = 1 << 2;
var FLAG1_PLAYER_LEDS = 1 << 4;
var FLAG2_LIGHTBAR_SETUP = 1 << 1;
var FLAG2_COMPATIBLE_VIBRATION2 = 1 << 2;
var LIGHTBAR_SETUP_LIGHT_OUT = 1 << 1;
var C_FLAG0 = 0;
var C_FLAG1 = 1;
var C_MOTOR_RIGHT = 2;
var C_MOTOR_LEFT = 3;
var C_MUTE_LED = 8;
var C_RIGHT_TRIGGER = 10;
var C_LEFT_TRIGGER = 21;
var C_FLAG2 = 38;
var C_LIGHTBAR_SETUP = 41;
var C_PLAYER_LEDS = 43;
var C_RGB = 44;
var TRIGGER_EFFECT_BYTES = 11;
var TRIGGER_OFF = { mode: "off" };
var MODE_OFF = 5;
var MODE_FEEDBACK = 33;
var MODE_VIBRATION = 38;
var clampInt = (v, lo, hi) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo;
function packZones(levels, out, offset) {
  let active = 0;
  let values = 0;
  for (let i = 0; i < 10; i++) {
    const level = clampInt(levels[i] ?? 0, 0, 8);
    if (level === 0) continue;
    active |= 1 << i;
    values += (level - 1 & 7) * 2 ** (3 * i);
  }
  if (active === 0) return false;
  out[offset + 1] = active & 255;
  out[offset + 2] = active >> 8 & 255;
  out[offset + 3] = values & 255;
  out[offset + 4] = Math.floor(values / 2 ** 8) & 255;
  out[offset + 5] = Math.floor(values / 2 ** 16) & 255;
  out[offset + 6] = Math.floor(values / 2 ** 24) & 255;
  return true;
}
function encodeTriggerEffect(effect, out, offset) {
  out.fill(0, offset, offset + TRIGGER_EFFECT_BYTES);
  switch (effect.mode) {
    case "feedback": {
      const position = clampInt(effect.position, 0, 9);
      const strength = clampInt(effect.strength, 0, 8);
      const levels = Array.from({ length: 10 }, (_, i) => i >= position ? strength : 0);
      if (packZones(levels, out, offset)) out[offset] = MODE_FEEDBACK;
      else out[offset] = MODE_OFF;
      return;
    }
    case "zones":
      out[offset] = packZones(effect.strengths, out, offset) ? MODE_FEEDBACK : MODE_OFF;
      return;
    case "vibration": {
      const position = clampInt(effect.position, 0, 9);
      const amplitude = clampInt(effect.amplitude, 0, 8);
      const frequency = clampInt(effect.frequencyHz, 0, 255);
      const levels = Array.from({ length: 10 }, (_, i) => i >= position ? amplitude : 0);
      if (frequency > 0 && packZones(levels, out, offset)) {
        out[offset] = MODE_VIBRATION;
        out[offset + 9] = frequency;
      } else {
        out.fill(0, offset, offset + TRIGGER_EFFECT_BYTES);
        out[offset] = MODE_OFF;
      }
      return;
    }
    default:
      out[offset] = MODE_OFF;
  }
}
var EMPTY_OUTPUT = {
  rumble: null,
  rightTrigger: null,
  leftTrigger: null,
  lightbar: null,
  playerLeds: null,
  micLed: null
};
var byte01 = (v) => clampInt((Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0) * 255, 0, 255);
function buildCommonBlock(output, options) {
  const c = new Uint8Array(DS_COMMON_BYTES);
  let f0 = 0;
  let f1 = 0;
  let f2 = 0;
  if (output.rumble) {
    f0 |= FLAG0_HAPTICS_SELECT;
    if (options.vibrationV2) f2 |= FLAG2_COMPATIBLE_VIBRATION2;
    else f0 |= FLAG0_COMPATIBLE_VIBRATION;
    c[C_MOTOR_LEFT] = byte01(output.rumble.low);
    c[C_MOTOR_RIGHT] = byte01(output.rumble.high);
  }
  if (output.rightTrigger) {
    f0 |= FLAG0_RIGHT_TRIGGER;
    encodeTriggerEffect(output.rightTrigger, c, C_RIGHT_TRIGGER);
  }
  if (output.leftTrigger) {
    f0 |= FLAG0_LEFT_TRIGGER;
    encodeTriggerEffect(output.leftTrigger, c, C_LEFT_TRIGGER);
  }
  if (output.micLed) {
    f1 |= FLAG1_MIC_MUTE_LED;
    c[C_MUTE_LED] = output.micLed === "on" ? 1 : output.micLed === "pulse" ? 2 : 0;
  }
  if (output.lightbar) {
    f1 |= FLAG1_LIGHTBAR;
    c[C_RGB] = clampInt(output.lightbar[0], 0, 255);
    c[C_RGB + 1] = clampInt(output.lightbar[1], 0, 255);
    c[C_RGB + 2] = clampInt(output.lightbar[2], 0, 255);
  }
  if (output.playerLeds !== null) {
    f1 |= FLAG1_PLAYER_LEDS;
    c[C_PLAYER_LEDS] = output.playerLeds & 31;
  }
  if (options.lightbarSetup) {
    f2 |= FLAG2_LIGHTBAR_SETUP;
    c[C_LIGHTBAR_SETUP] = LIGHTBAR_SETUP_LIGHT_OUT;
  }
  c[C_FLAG0] = f0;
  c[C_FLAG1] = f1;
  c[C_FLAG2] = f2;
  return c;
}
var CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes, crc = 4294967295) {
  let c = crc;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ c >>> 8;
  return c >>> 0;
}
function buildOutputReport(common, transport, seq, length) {
  if (transport === "usb") {
    const data2 = new Uint8Array(Math.max(DS_COMMON_BYTES, length ?? DS_USB_OUTPUT_BYTES));
    data2.set(common, 0);
    return { reportId: DS_USB_OUTPUT_REPORT_ID, data: data2 };
  }
  const data = new Uint8Array(Math.max(BT_COMMON_OFFSET + DS_COMMON_BYTES + 4, length ?? DS_BT_OUTPUT_BYTES));
  data[0] = (seq & 15) << 4;
  data[1] = BT_TAG;
  data.set(common, BT_COMMON_OFFSET);
  const body = data.subarray(0, data.length - 4);
  let c = crc32([BT_OUTPUT_CRC_SEED, DS_BT_OUTPUT_REPORT_ID]);
  c = crc32(body, c);
  const crc = ~c >>> 0;
  data[data.length - 4] = crc & 255;
  data[data.length - 3] = crc >>> 8 & 255;
  data[data.length - 2] = crc >>> 16 & 255;
  data[data.length - 1] = crc >>> 24 & 255;
  return { reportId: DS_BT_OUTPUT_REPORT_ID, data };
}
var DS_USB_INPUT_REPORT_ID = 1;
var DS_BT_INPUT_REPORT_ID = 49;
var stick = (v) => Math.max(-1, Math.min(1, (v - 127.5) / 127.5));
function hatToDpad(hat) {
  if (hat > 7) return [false, false, false, false];
  return [hat === 7 || hat <= 1, hat >= 3 && hat <= 5, hat >= 5 && hat <= 7, hat >= 1 && hat <= 3];
}
function buttonsFrom(b0, b1, b2, l2, r2) {
  const [up, down, left, right] = hatToDpad(b0 & 15);
  return [
    (b0 & 32) !== 0,
    // 0 Cross
    (b0 & 64) !== 0,
    // 1 Circle
    (b0 & 16) !== 0,
    // 2 Square
    (b0 & 128) !== 0,
    // 3 Triangle
    (b1 & 1) !== 0,
    // 4 L1
    (b1 & 2) !== 0,
    // 5 R1
    (b1 & 4) !== 0 || l2 > 0.5,
    // 6 L2
    (b1 & 8) !== 0 || r2 > 0.5,
    // 7 R2
    (b1 & 16) !== 0,
    // 8 Create
    (b1 & 32) !== 0,
    // 9 Options
    (b1 & 64) !== 0,
    // 10 L3
    (b1 & 128) !== 0,
    // 11 R3
    up,
    // 12
    down,
    // 13
    left,
    // 14
    right,
    // 15
    (b2 & 1) !== 0,
    // 16 PS
    (b2 & 2) !== 0
    // 17 touchpad click
  ];
}
function batteryFrom(status) {
  const state = status >> 4;
  const level = state === 2 ? 1 : Math.min(1, ((status & 15) * 10 + 5) / 100);
  return { level, charging: state === 1 };
}
function parseInputReport(reportId, data) {
  const n = data.byteLength;
  let base;
  if (reportId === DS_USB_INPUT_REPORT_ID && n >= 55) base = 0;
  else if (reportId === DS_BT_INPUT_REPORT_ID && n >= 56) base = 1;
  else if (reportId === DS_USB_INPUT_REPORT_ID && n >= 9) {
    const l22 = data.getUint8(7) / 255;
    const r22 = data.getUint8(8) / 255;
    return {
      axes: [stick(data.getUint8(0)), stick(data.getUint8(1)), stick(data.getUint8(2)), stick(data.getUint8(3))],
      l2: l22,
      r2: r22,
      buttons: buttonsFrom(data.getUint8(4), data.getUint8(5), data.getUint8(6), l22, r22),
      battery: null,
      full: false
    };
  } else return null;
  const u8 = (o) => data.getUint8(base + o);
  const l2 = u8(4) / 255;
  const r2 = u8(5) / 255;
  return {
    axes: [stick(u8(0)), stick(u8(1)), stick(u8(2)), stick(u8(3))],
    l2,
    r2,
    buttons: buttonsFrom(u8(7), u8(8), u8(9), l2, r2),
    battery: batteryFrom(u8(52)),
    full: true
  };
}
var DS_FIRMWARE_FEATURE_REPORT_ID = 32;
var DS_VIBRATION_V2_FEATURE_VERSION = 533;
function parseFeatureVersion(view) {
  const withId = view.byteLength >= 46 && view.getUint8(0) === DS_FIRMWARE_FEATURE_REPORT_ID;
  const offset = withId ? 44 : 43;
  if (view.byteLength < offset + 2) return null;
  const v = view.getUint16(offset, true);
  return v > 0 && v < 65535 ? v : null;
}
function usesVibrationV2(productId, featureVersion) {
  if (productId === DUALSENSE_EDGE_PRODUCT_ID) return true;
  return featureVersion === null || featureVersion >= DS_VIBRATION_V2_FEATURE_VERSION;
}
function outputReportLength(collections, reportId) {
  const visit = (list) => {
    for (const raw of list) {
      const c = raw;
      for (const r of c.outputReports ?? []) {
        if (r.reportId !== reportId) continue;
        const bits = (r.items ?? []).reduce((s, it) => s + (it.reportSize ?? 0) * (it.reportCount ?? 0), 0);
        if (bits > 0) return Math.ceil(bits / 8);
      }
      const inner = visit(c.children ?? []);
      if (inner !== null) return inner;
    }
    return null;
  };
  return visit(collections);
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/input/webhid-dualsense.ts
var FILTERS = [
  { vendorId: SONY_VENDOR_ID, productId: DUALSENSE_PRODUCT_ID },
  { vendorId: SONY_VENDOR_ID, productId: DUALSENSE_EDGE_PRODUCT_ID }
];
var MIN_WRITE_GAP_MS = 8;
var KEEPALIVE_MS = 1e3;
var WATCHDOG_MS = 300;
var BT_INPUT_FRESH_MS = 300;
var BATTERY_EMIT_MS = 5e3;
var FEATURE_READ_TIMEOUT_MS = 600;
var UNSUPPORTED = "Adaptive triggers and haptics need Chrome or Edge (WebHID) on https or localhost";
var nowMs = () => typeof performance !== "undefined" ? performance.now() : Date.now();
function errorMessage(e) {
  return e instanceof Error ? e.message : String(e);
}
function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timed out")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    );
  });
}
var sameBytes = (a, b) => a !== null && a.length === b.length && a.every((v, i) => v === b[i]);
var DEFAULT_PAD_ID = "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)";
var DualSenseHid = class {
  status = { state: "idle", transport: null, name: null, battery: null, message: null };
  listeners = /* @__PURE__ */ new Set();
  device = null;
  transport = null;
  reportLength = void 0;
  vibrationV2 = true;
  seq = 0;
  desired = { ...EMPTY_OUTPUT };
  sentBlock = null;
  /** The rumble emulation was last sent running: the next report without it stops the motors first */
  sentRumble = false;
  lightbarSetupPending = false;
  writing = false;
  dirty = false;
  lastWriteMs = -Infinity;
  flushTimer = null;
  keepaliveTimer = null;
  watchdog = null;
  input = null;
  inputMs = -Infinity;
  padCache = null;
  batteryEmitMs = -Infinity;
  listening = false;
  opening = null;
  /** A settings-screen test: shown in place of the game's output until it runs out */
  test = null;
  testTimer = null;
  subscribe = (fn) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getStatus = () => this.status;
  setStatus(patch) {
    this.status = { ...this.status, ...patch };
    for (const fn of this.listeners) fn();
  }
  hid() {
    if (typeof navigator === "undefined" || typeof window === "undefined" || !window.isSecureContext) return null;
    return navigator.hid ?? null;
  }
  supported() {
    return this.hid() !== null;
  }
  connected() {
    return this.device !== null && this.status.state === "connected";
  }
  /** True when this driver writes to that Gamepad API pad, so the Gamepad API rumble must leave it alone */
  ownsPad(padId) {
    return this.connected() && isDualSensePadId(padId);
  }
  transportNow() {
    return this.connected() ? this.transport : null;
  }
  /**
   * Opens the browser's device picker. Must run straight from a click handler: requestDevice needs the click's user
   * activation, so it is called before anything is awaited.
   */
  connect() {
    const hid = this.hid();
    if (!hid) {
      this.setStatus({ state: "unsupported", message: UNSUPPORTED });
      return Promise.resolve();
    }
    let picking;
    try {
      picking = hid.requestDevice({ filters: FILTERS });
    } catch (e) {
      this.setStatus({ state: "error", message: errorMessage(e) });
      return Promise.resolve();
    }
    this.listen(hid);
    return picking.then(
      (devices) => {
        const device = devices.find((d) => isDualSenseIds(d.vendorId, d.productId));
        if (device) return this.open(device);
        if (!this.device) this.setStatus({ state: "idle", message: null });
      },
      (e) => this.setStatus({ state: this.device ? "connected" : "error", message: errorMessage(e) })
    );
  }
  /** Reopens a pad this site was already given (no prompt), and keeps watching for it being plugged in */
  async restore() {
    const hid = this.hid();
    if (!hid) {
      this.setStatus({ state: "unsupported", message: UNSUPPORTED });
      return;
    }
    this.listen(hid);
    if (this.device) return;
    try {
      const devices = await hid.getDevices();
      const device = devices.find((d) => isDualSenseIds(d.vendorId, d.productId));
      if (device) await this.open(device);
    } catch (e) {
      this.setStatus({ state: "error", message: errorMessage(e) });
    }
  }
  listen(hid) {
    if (this.listening) return;
    this.listening = true;
    hid.addEventListener("connect", ({ device }) => {
      if (!this.device && isDualSenseIds(device.vendorId, device.productId)) void this.open(device);
    });
    hid.addEventListener("disconnect", ({ device }) => {
      if (device !== this.device) return;
      this.drop();
      this.setStatus({ state: "idle", transport: null, name: null, battery: null, message: "DualSense disconnected" });
    });
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", () => this.release());
    }
  }
  open(device) {
    if (this.opening) return this.opening;
    this.opening = this.doOpen(device).finally(() => {
      this.opening = null;
    });
    return this.opening;
  }
  async doOpen(device) {
    const name = device.productId === DUALSENSE_EDGE_PRODUCT_ID ? "DualSense Edge" : "DualSense";
    this.setStatus({ state: "connecting", name, message: null });
    try {
      if (!device.opened) await device.open();
    } catch (e) {
      this.setStatus({ state: "error", name, message: `Could not open the ${name}: ${errorMessage(e)}` });
      return;
    }
    const btLength = outputReportLength(device.collections, DS_BT_OUTPUT_REPORT_ID);
    const usbLength = outputReportLength(device.collections, DS_USB_OUTPUT_REPORT_ID);
    this.transport = btLength !== null ? "bluetooth" : "usb";
    this.reportLength = btLength ?? usbLength ?? void 0;
    let featureVersion = null;
    try {
      featureVersion = parseFeatureVersion(await withTimeout(device.receiveFeatureReport(DS_FIRMWARE_FEATURE_REPORT_ID), FEATURE_READ_TIMEOUT_MS));
    } catch {
    }
    this.vibrationV2 = usesVibrationV2(device.productId, featureVersion);
    this.device = device;
    this.seq = 0;
    this.sentBlock = null;
    this.sentRumble = false;
    this.lightbarSetupPending = true;
    this.input = null;
    this.padCache = null;
    device.addEventListener?.("inputreport", this.onInput);
    if (this.keepaliveTimer === null) this.keepaliveTimer = setInterval(() => this.flush(), KEEPALIVE_MS);
    this.setStatus({ state: "connected", transport: this.transport, name, message: null });
    this.flush();
  }
  drop() {
    this.device?.removeEventListener?.("inputreport", this.onInput);
    this.device = null;
    this.transport = null;
    this.input = null;
    this.padCache = null;
    if (this.keepaliveTimer !== null) clearInterval(this.keepaliveTimer);
    this.keepaliveTimer = null;
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
  }
  onInput = (e) => {
    const t = nowMs();
    if (this.transport === "usb" && t - this.batteryEmitMs < BATTERY_EMIT_MS) return;
    const input = parseInputReport(e.reportId, e.data);
    if (!input) return;
    this.input = input;
    this.inputMs = t;
    if (input.battery && t - this.batteryEmitMs >= BATTERY_EMIT_MS) {
      this.batteryEmitMs = t;
      const b = this.status.battery;
      if (!b || Math.abs(b.level - input.battery.level) > 0.01 || b.charging !== input.battery.charging) {
        this.setStatus({ battery: input.battery });
      }
    }
  };
  /**
   * Over Bluetooth, once the pad sends its extended report: a standard pad read from it, to stand in for the
   * Gamepad API one (which may stop updating). Null over USB, or with no fresh extended report.
   */
  bluetoothPad() {
    if (this.transport !== "bluetooth" || !this.input?.full || nowMs() - this.inputMs > BT_INPUT_FRESH_MS) return null;
    if (this.padCache?.input === this.input) return this.padCache.pad;
    const input = this.input;
    const pad = {
      id: DEFAULT_PAD_ID,
      index: 0,
      mapping: "standard",
      connected: true,
      axes: input.axes,
      buttons: input.buttons.map((pressed, i) => ({
        pressed,
        value: i === 6 ? input.l2 : i === 7 ? input.r2 : pressed ? 1 : 0
      }))
    };
    this.padCache = { input, pad };
    return pad;
  }
  /** Sets part of the pad's output; it goes out with the next report (at most one every 8 ms) */
  setOutput(patch) {
    this.desired = { ...this.desired, ...patch };
    const moving = this.desired.rumble !== null && (this.desired.rumble.low > 0 || this.desired.rumble.high > 0) || this.desired.leftTrigger !== null && this.desired.leftTrigger.mode !== "off" || this.desired.rightTrigger !== null && this.desired.rightTrigger.mode !== "off";
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = moving ? setTimeout(() => this.quiet(), WATCHDOG_MS) : null;
    this.flush();
  }
  /**
   * Plays `steps` one after another (the settings screen's Test), each laid over the game's output for its time: the
   * frame loop keeps setting the triggers free in the menus, which would cancel a test straight away
   */
  playTest(steps) {
    if (this.testTimer !== null) clearTimeout(this.testTimer);
    this.testTimer = null;
    const run = (i) => {
      const step = steps[i];
      if (!step) {
        this.test = null;
        this.flush();
        return;
      }
      this.test = { output: step.output, untilMs: nowMs() + step.ms + 250 };
      this.flush();
      this.testTimer = setTimeout(() => run(i + 1), step.ms);
    };
    run(0);
  }
  /** Motors still and triggers free; the lights stay as they are */
  quiet() {
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
    this.desired = {
      ...this.desired,
      rumble: this.desired.rumble ? { low: 0, high: 0 } : null,
      leftTrigger: TRIGGER_OFF,
      rightTrigger: TRIGGER_OFF
    };
    this.flush();
  }
  /** Everything back to rest, the player LEDs and mic LED off (leaving the car, closing the tab) */
  release() {
    this.desired = { ...this.desired, rumble: { low: 0, high: 0 }, leftTrigger: TRIGGER_OFF, rightTrigger: TRIGGER_OFF, playerLeds: 0, micLed: "off" };
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
    this.flush(true);
  }
  flush(force = false) {
    const device = this.device;
    if (!device || !this.transport) return;
    if (this.writing) {
      this.dirty = true;
      return;
    }
    const t = nowMs();
    const wait = MIN_WRITE_GAP_MS - (t - this.lastWriteMs);
    if (wait > 0 && !force) {
      if (this.flushTimer === null) {
        this.flushTimer = setTimeout(() => {
          this.flushTimer = null;
          this.flush();
        }, wait);
      }
      return;
    }
    const base = this.test && t < this.test.untilMs ? { ...this.desired, ...this.test.output } : this.desired;
    const motors = base.rumble !== null && (base.rumble.low > 0 || base.rumble.high > 0);
    const out = motors ? base : { ...base, rumble: this.sentRumble ? { low: 0, high: 0 } : null };
    const block = buildCommonBlock(out, { vibrationV2: this.vibrationV2, lightbarSetup: this.lightbarSetupPending });
    if (!force && sameBytes(this.sentBlock, block) && t - this.lastWriteMs < KEEPALIVE_MS * 0.9) return;
    const { reportId, data } = buildOutputReport(block, this.transport, this.seq, this.reportLength);
    this.seq = this.seq + 1 & 15;
    this.writing = true;
    this.dirty = false;
    this.lastWriteMs = t;
    this.sentBlock = block;
    const rumbleBefore = this.sentRumble;
    this.sentRumble = motors;
    const hadSetup = this.lightbarSetupPending;
    this.lightbarSetupPending = false;
    device.sendReport(reportId, data).catch((e) => {
      if (hadSetup) this.lightbarSetupPending = true;
      this.sentRumble = rumbleBefore;
      this.sentBlock = null;
      if (this.status.state === "connected") this.setStatus({ message: `Write failed: ${errorMessage(e)}` });
    }).finally(() => {
      this.writing = false;
      if (this.dirty) this.flush();
    });
  }
};
var dualSenseHid = new DualSenseHid();

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/input/device-input.ts
var WHEEL_TYPE_DEFAULTS = {
  direct_drive: { steerDeadzone: 0, steerSmoothingS: 0, rotationDeg: 1080 },
  belt_gear: { steerDeadzone: 0.01, steerSmoothingS: 0.025, rotationDeg: 900 }
};
var emptyWheelButtons = () => Object.fromEntries(PAD_ACTIONS.map((a) => [a.id, null]));
var DEFAULT_TELEMETRY_PORT = 20790;
var DEFAULT_WHEEL_SETTINGS = {
  type: "direct_drive",
  ...WHEEL_TYPE_DEFAULTS.direct_drive,
  steer: null,
  throttle: null,
  brake: null,
  brakeGamma: 1,
  ffbEnabled: false,
  ffbGain: 1,
  ffbMinForce: 0,
  ffbCurve: 1,
  ffbKerb: 0.35,
  ffbAbs: 0.2,
  ffbSlip: 1,
  ffbShift: 0,
  ffbInvert: false,
  ffbDamping: 0.1,
  ffbFilterS: 0,
  ffbFriction: 0,
  ffbInertia: 0,
  ffbDownforceComp: 0,
  ffbCollisionGuard: true,
  ffbPerCar: {},
  steerLockPerCar: {},
  hidFfb: true,
  revLeds: true,
  telemetryOut: false,
  telemetryPort: DEFAULT_TELEMETRY_PORT,
  buttons: emptyWheelButtons()
};
var PAD_SENSITIVITY = {
  smooth: { steeringRate: 0.35, deadzone: 0.07, label: "Smooth", detail: "Slower, calmer steering" },
  default: { steeringRate: 0.5, deadzone: 0.05, label: "Default", detail: "Balanced response" },
  sharp: { steeringRate: 0.75, deadzone: 0.04, label: "Sharp", detail: "Quick turn-in" }
};

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/input/keyboard-steer.ts
var KB_STEER_RISE_S = 0.22;
var KB_STEER_RETURN_S = 0.14;
function keyboardRampScales(riseS, returnS) {
  const scale2 = (def, s) => Number.isFinite(s) && s > 0 ? def / s : 1;
  return { riseScale: scale2(KB_STEER_RISE_S, riseS), returnScale: scale2(KB_STEER_RETURN_S, returnS) };
}
var NEUTRAL_KEYBOARD_STEER = { lowSpeedRate: 1, highSpeedRate: 1, returnRate: 1 };
var OPEN_WHEEL_KEYBOARD_STEER = { lowSpeedRate: 1.3, highSpeedRate: 0.8, returnRate: 1 };
var KB_LOW_SPEED_MS = 60 / 3.6;
var KB_HIGH_SPEED_MS = 200 / 3.6;
function keyboardSteerSpeedRate(profile, speedMs) {
  const { lowSpeedRate: lo, highSpeedRate: hi } = profile;
  if (lo === hi) return lo;
  const u = Math.min(1, Math.max(0, (speedMs - KB_LOW_SPEED_MS) / (KB_HIGH_SPEED_MS - KB_LOW_SPEED_MS)));
  const s = u * u * (3 - 2 * u);
  return lo * Math.pow(hi / lo, s);
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/steering-assist.ts
var pct = (v) => `${Math.round(v * 100)} %`;
var SLIDERS = {
  selfSteerStrength: {
    label: "Self-steer & countersteer",
    hint: "How strongly the wheels follow the car's travel direction and catch rear slides",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    format: pct
  },
  dampingStrength: {
    label: "Yaw damping",
    hint: "Calms snap-back and pendulum swings as a slide recovers",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    format: pct
  },
  speedSensitivity: {
    label: "High-speed calm",
    hint: "How much the steering slows down at speed, so small inputs stay gentle",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    format: pct
  },
  slipLimitMargin: {
    label: "Tyre slip margin",
    hint: "Negative: a safer understeer cushion \xB7 Positive: lets the fronts past their peak slip",
    min: -0.25,
    max: 0.25,
    step: 0.01,
    default: 0,
    format: (v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)} %`
  },
  maxSelfSteerAngleDeg: {
    label: "Max countersteer lock",
    hint: "Most road-wheel angle the assist turns to by itself to catch a slide",
    min: 5,
    max: 30,
    step: 1,
    default: 25,
    format: (v) => `${Math.round(v)}\xB0`
  }
};
var ASSIST_SLIDERS = Object.keys(SLIDERS).map(
  (key) => ({ key, ...SLIDERS[key] })
);
function fromSliders(value) {
  const out = {};
  for (const s of ASSIST_SLIDERS) out[s.key] = value(s);
  return out;
}
var DEFAULT_DEVICE_ASSIST_TUNING = fromSliders((s) => s.default);
function sanitizeAssistTuning(v) {
  return fromSliders((s) => {
    const x = v[s.key];
    return typeof x === "number" && Number.isFinite(x) ? Math.min(s.max, Math.max(s.min, x)) : s.default;
  });
}
var ASSIST_PRESETS = [
  { id: "balanced", label: "Balanced", tuning: { ...DEFAULT_DEVICE_ASSIST_TUNING } },
  {
    id: "stable",
    label: "Stable",
    tuning: { selfSteerStrength: 0.85, dampingStrength: 0.9, speedSensitivity: 0.65, slipLimitMargin: -0.04, maxSelfSteerAngleDeg: 30 }
  },
  {
    id: "loose",
    label: "Loose",
    tuning: { selfSteerStrength: 0.3, dampingStrength: 0.3, speedSensitivity: 0.25, slipLimitMargin: 0.05, maxSelfSteerAngleDeg: 8 }
  },
  {
    id: "drift",
    label: "Drift",
    tuning: { selfSteerStrength: 0.45, dampingStrength: 0.65, speedSensitivity: 0.2, slipLimitMargin: 0.05, maxSelfSteerAngleDeg: 30 }
  },
  {
    id: "calm",
    label: "Calm at speed",
    tuning: { selfSteerStrength: 0.48, dampingStrength: 0.58, speedSensitivity: 0.85, slipLimitMargin: 0, maxSelfSteerAngleDeg: 25 }
  }
];
function deviceAssistTuning(tuning, device) {
  const { selfSteerStrength: s, dampingStrength: d, speedSensitivity: spd, slipLimitMargin, maxSelfSteerAngleDeg } = sanitizeAssistTuning(tuning);
  return {
    // Lower for the keyboard: a key cannot steer by degrees, so at speed it steers in more slowly and a tap stays a
    // nudge, while it stays quick in slow corners
    rateIncreaseWithSpeed: (1 - spd) * 0.2 - (device === "keyboard" ? 0.35 : 0.1),
    selfSteerResponse: s * 0.5 + 0.12,
    dampingStrength: d * 0.5 + 0.12,
    maxSelfSteerAngleDeg,
    maxDynamicLimitReduction: 3 * s + 3.5,
    countersteerResponse: (1 - s) * 0.2 + 0.1,
    targetSlip: 0.95 - (s - 0.5) * 0.04 + slipLimitMargin
  };
}
function steeringAssistSettings(controller, keyboard) {
  return {
    controller: { ...deviceAssistTuning(controller, "controller"), steeringRate: controller.steeringRate },
    keyboard: { ...deviceAssistTuning(keyboard, "keyboard"), ...keyboardRampScales(keyboard.steerRiseS, keyboard.steerReturnS) }
  };
}
var DEFAULT_STEERING_ASSIST = steeringAssistSettings(
  { ...DEFAULT_DEVICE_ASSIST_TUNING, steeringRate: PAD_SENSITIVITY.default.steeringRate },
  { ...DEFAULT_DEVICE_ASSIST_TUNING, steerRiseS: KB_STEER_RISE_S, steerReturnS: KB_STEER_RETURN_S }
);
var KEYBOARD_RATE = 0.5;
var RAD2DEG = 180 / Math.PI;
var clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
var clamp01 = (v) => clamp(v, 0, 1);
var lerp = (a, b, t) => a + (b - a) * t;
var lerpInvSat = (v, a, b) => clamp01((v - a) / (b - a));
var signedPow = (x, y) => Math.sign(x) * Math.pow(Math.abs(x), y);
function clampEased(v, lo, hi, window2) {
  const w = window2 * (hi - lo);
  const half = w * 0.5;
  if (v < lo - half) return lo;
  if (v > hi + half) return hi;
  if (v < lo + half) {
    const t = (v - (lo - half)) / w;
    return lo + t * t * half;
  }
  if (v > hi - half) {
    const t = (v - (hi - half) - w) / w;
    return hi - t * t * half;
  }
  return v;
}
var SmoothTowards = class {
  constructor(rate, linearity, minValue, maxValue, start) {
    this.rate = rate;
    this.linearity = linearity;
    this.start = start;
    this.range = maxValue - minValue;
    this.state = start;
  }
  rate;
  linearity;
  start;
  state;
  range;
  get(target, dt, rateMult = 1) {
    const lin2 = this.linearity * this.linearity;
    const rate = this.rate * rateMult / (1 - 1 / (lin2 + 1 / 0.75)) * 0.5;
    const diff = Math.abs((target - this.state) / this.range);
    const adjusted = (diff * (1 - lin2) + lin2) * rate;
    this.state += Math.sign(target - this.state) * Math.min(diff, dt * adjusted) * this.range;
    return this.state;
  }
  reset() {
    this.state = this.start;
  }
};
var PeakSlipEstimator = class {
  smoother = new SmoothTowards(0.12, 0.05, 0, 15, 0);
  baseDeg = Number.NaN;
  fastLearningS = 0;
  update(baseDeg, slip, initialSteering, fwdVelMs, dt) {
    if (!(Math.abs(baseDeg - this.baseDeg) < 1e-6)) {
      this.baseDeg = baseDeg;
      this.smoother.state = baseDeg;
      this.fastLearningS = 0;
    }
    if (slip && slip.frontNdSlip > 0.25 && slip.frontNdSlip < 1.5 && fwdVelMs > 8 && slip.rearNdSlip > 0.1 && slip.rearNdSlip < 1.5 && slip.frontOnRoad && slip.frontGrounded && Math.abs(initialSteering) > 0.6 && slip.frontSlipRatioAbs < 0.03) {
      let rateMult = 1;
      if (this.fastLearningS < 1.5) {
        this.fastLearningS += dt;
        rateMult = 4;
      }
      const ideal = clamp(slip.frontSlipDeg / slip.frontNdSlip, 4, 14);
      this.smoother.get(ideal, dt, rateMult);
    }
    return this.smoother.state;
  }
};
function steeringRateMult(speedMs, lockDeg, rate, rateIncreaseWithSpeed) {
  const speedAdjusted = lockDeg / Math.min(65 / (Math.max(speedMs, 8) - 7.3) + 3.5, lockDeg);
  return Math.pow(speedAdjusted, rateIncreaseWithSpeed) * rate;
}
function selfSteerDeg(rearAngleDeg, tuning, lockDeg) {
  const exponent = 1 + (1 - Math.log10(10 * (tuning.selfSteerResponse * 0.9 + 0.1)));
  const correctionDeg = signedPow(clamp(rearAngleDeg / 72, -1, 1), exponent) * 72;
  const capDeg = Math.min(lockDeg, tuning.maxSelfSteerAngleDeg);
  return clampEased(correctionDeg, -capDeg, capDeg, 1);
}
var STICK_TAKEOVER = 0.05;
var SteeringAssist = class {
  settings;
  sourceNow = null;
  /** The assist steered the last step: it starts from a clean state when it takes over */
  engaged = false;
  keyboard = new SmoothTowards(7, 1, -1, 1, 0);
  steering = new SmoothTowards(7, 0.13, -1, 1, 0);
  absSteering = new SmoothTowards(7, 0.13, -1, 1, 0);
  selfSteer = new SmoothTowards(7, 0.13, -1, 1, 0);
  limit = new SmoothTowards(11, 0.01, 0, 32, 32);
  grounded = new SmoothTowards(4, 1, 0, 1, 1);
  counterIndicator = new SmoothTowards(12, 1, 0, 1, 0);
  slideCatch = new SmoothTowards(12, 1, 0, 1, 0);
  /** The fronts' peak slip angle, learned while cornering; kept across resets (it belongs to the tyres) */
  peakSlip = new PeakSlipEstimator();
  constructor(settings = DEFAULT_STEERING_ASSIST) {
    this.settings = { ...settings };
  }
  /** What steered the last step (null before the first) */
  get source() {
    return this.sourceNow;
  }
  /** Back to centre with no slide in progress; the learned peak slip and the steering device are kept */
  reset() {
    this.engaged = false;
    this.keyboard.reset();
    this.steering.reset();
    this.absSteering.reset();
    this.selfSteer.reset();
    this.limit.reset();
    this.grounded.reset();
    this.counterIndicator.reset();
    this.slideCatch.reset();
  }
  /**
   * The player's steering for one step (−1..1, + = right). A wheel, mouse or touch (`analogSteer`, or
   * `steerRight − steerLeft` when neither keys nor a stick are given) goes straight to the rack; the keys, and the
   * stick unless `controllerAssist` is off, go through the assist with the tuning of the device that steers. `car` is
   * only read while the assist steers.
   */
  steer(inputs, controllerAssist, car, dt) {
    const keys = Math.sign(inputs.kbSteer ?? 0);
    const source = this.pickSource(keys, inputs);
    this.sourceNow = source;
    if (source === "direct" || source === "controller" && !controllerAssist) {
      this.engaged = false;
      return source === "controller" ? inputs.padSteer ?? 0 : inputs.analogSteer ?? inputs.steerRight - inputs.steerLeft;
    }
    if (!this.engaged) this.reset();
    this.engaged = true;
    return this.update(inputs.padSteer ?? 0, keys, source, car(inputs.brake), dt);
  }
  /**
   * A pressed key takes the steering, and keeps it while its ramp returns to centre and while the stick stays centred
   * (a keyboard player with a pad plugged in keeps the keyboard's tuning); a moved stick takes it over, and so does a
   * wheel, mouse or touch once the keys' ramp is back at centre.
   */
  pickSource(keys, inputs) {
    if (keys !== 0) return "keyboard";
    const keyboardBefore = this.sourceNow === "keyboard" && inputs.kbSteer !== void 0;
    if (keyboardBefore && Math.abs(this.keyboard.state) > 1e-4) return "keyboard";
    if (inputs.analogSteer !== void 0) return "direct";
    if (inputs.padSteer !== void 0) {
      return keyboardBefore && Math.abs(inputs.padSteer) <= STICK_TAKEOVER ? "keyboard" : "controller";
    }
    return inputs.kbSteer !== void 0 ? "keyboard" : "direct";
  }
  /** Stick (−1..1) and keys (−1, 0, +1) → steering command (−1..1, + = right), with `source`'s tuning */
  update(stick2, keys, source, car, dt) {
    const { controller, keyboard } = this.settings;
    const keyboardSteers = source === "keyboard";
    const lockDeg = car.maxSteerAngleRad * RAD2DEG;
    const wbFactor = car.wheelbaseM / 2.5;
    const speed = Math.hypot(car.vxMs, car.vyMs);
    const kbDir = Math.sign(keys);
    const kbCar = car.keyboardSteer ?? NEUTRAL_KEYBOARD_STEER;
    const kbBaseMult = steeringRateMult(speed, lockDeg, KEYBOARD_RATE, keyboard.rateIncreaseWithSpeed);
    const kbInMult = kbBaseMult * keyboardSteerSpeedRate(kbCar, speed);
    const kbOutMult = kbBaseMult * kbCar.returnRate;
    const kbState = this.keyboard.state;
    const kbCentring = Math.abs(kbState) - Math.sign(kbState) * kbDir > 0;
    const kb = this.keyboard.get(kbDir, dt, kbCentring ? kbOutMult * (1.5 * keyboard.returnScale) : kbInMult * keyboard.riseScale);
    const raw = clamp(stick2 + kb, -1, 1);
    const st = this.steering.state;
    const towardCentre = Math.sign(raw) !== Math.sign(st) || Math.abs(raw) < Math.abs(st);
    const rateMult = keyboardSteers ? (
      // The player's return time reaches this stage too: on the first alone, a quicker return barely showed. Their
      // rise time stays on the first: here as well, its ends went from a key that snaps past the grip to one that
      // never reaches it
      towardCentre ? kbOutMult * keyboard.returnScale : kbInMult
    ) : steeringRateMult(speed, lockDeg, controller.steeringRate, controller.rateIncreaseWithSpeed);
    let centringRate = 1;
    if (rateMult > 0 && rateMult < 0.5 && towardCentre) centringRate = (rateMult * 0.5 + 0.25) / rateMult;
    const initial = this.steering.get(raw, dt, rateMult * centringRate);
    const absInitial = this.absSteering.get(Math.abs(raw), dt, rateMult * centringRate);
    const vx = Math.abs(car.vxMs);
    const vRightFront = -car.vyMs + car.yawRateRadS * car.cgToFrontAxleM;
    const vRightRear = -car.vyMs - car.yawRateRadS * car.cgToRearAxleM;
    const frontAngle = Math.atan2(vRightFront, vx) * RAD2DEG;
    const rearAngle = Math.atan2(vRightRear, vx) * RAD2DEG;
    const frontSpeed = Math.hypot(car.vxMs, vRightFront);
    const assistFadeIn = lerpInvSat(frontSpeed, 2 * wbFactor, 6 * wbFactor);
    const midSpeedFade = lerpInvSat(speed, 10 * wbFactor, 20 * wbFactor);
    const inputSign = Math.sign(initial);
    const peakDeg = this.peakSlip.update(car.frontPeakSlipRad * RAD2DEG, car.slip, initial, Math.max(0, car.vxMs), dt);
    const active = keyboardSteers ? keyboard : controller;
    const frontGrounded = this.grounded.get(car.slip?.frontGrounded === false ? 0 : 1, dt);
    const selfSteerStrength = Math.max(0.25, frontGrounded) * assistFadeIn;
    const damping = -car.yawRateRadS * active.dampingStrength * 0.15 * (30 / lockDeg);
    const rawSelfSteer = selfSteerDeg(rearAngle, active, lockDeg) / lockDeg + damping;
    const selfSteer = clamp(this.selfSteer.get(rawSelfSteer, dt), -2, 2) * selfSteerStrength;
    const targetSlipDeg = peakDeg * active.targetSlip;
    const maxLimitReduction = lerp(targetSlipDeg * 0.4, targetSlipDeg * 0.75, clamp01(active.maxDynamicLimitReduction / 10));
    const angleSubLimit = lerp(maxLimitReduction, maxLimitReduction * 0.9, car.brake);
    const frontAway = clampEased(
      -inputSign * frontAngle,
      -lockDeg - 15,
      angleSubLimit,
      angleSubLimit * 0.4 / (lockDeg + 15 + angleSubLimit)
    );
    const isCountersteering = Math.abs(initial) > 1e-6 && inputSign === Math.sign(vRightRear);
    const rawCounter = isCountersteering ? clampEased((Math.abs(rearAngle) - 4.5) / (10 - 4.5), 0, 1, 0.6) : 0;
    const returnRate = lerp(0.8, 0.3, lerpInvSat(Math.abs(frontAngle - rearAngle), 2, 10));
    const counter = this.counterIndicator.get(rawCounter, dt, rawCounter < this.counterIndicator.state ? returnRate : 1) * midSpeedFade;
    const rearToward = inputSign * rearAngle;
    const counterMult = lerp(lerpInvSat(rearToward, 0, 30) / 3 + 2 / 3, 1, active.countersteerResponse);
    const yawTowardSteer = inputSign * car.yawRateRadS;
    const maxYawRate = 1.1 * car.maxLateralAccel / Math.max(5, speed);
    const yawExcessDeg = Math.max(0, yawTowardSteer - maxYawRate) * car.wheelbaseM * RAD2DEG / Math.max(5, speed);
    const targetInward = targetSlipDeg - frontAway - 2.5 * yawExcessDeg;
    const targetCounter = Math.min(
      targetSlipDeg * (active.countersteerResponse * counterMult * 0.7 + 0.1) + rearToward,
      targetInward
    );
    const complianceDeg = -inputSign * (car.frontComplianceRad ?? 0) * RAD2DEG;
    const targetAngle = lerp(
      clamp(targetInward + complianceDeg, 0, lockDeg),
      clamp(targetCounter + complianceDeg, 0, lockDeg),
      counter
    );
    const travelDeg = Math.atan2(car.vyMs, car.vxMs) * RAD2DEG;
    const notForward = Math.pow(Math.sin(clamp(travelDeg * 2 / 3 * (Math.PI / 180), -Math.PI / 2, Math.PI / 2)), 16);
    const limit = lerp(this.limit.get(targetAngle, dt) / lockDeg, 1, notForward);
    const slidingOut = Math.abs(initial) > 1e-6 && inputSign !== Math.sign(vRightRear);
    const rawSlide = keyboardSteers && slidingOut ? clampEased((Math.abs(rearAngle) - peakDeg) / (0.5 * peakDeg), 0, 1, 0.6) : 0;
    const slide = this.slideCatch.get(rawSlide, dt, rawSlide < this.slideCatch.state ? 0.5 : 1) * midSpeedFade;
    const processed = clamp(
      initial * limit * (1 - slide) + selfSteer - absInitial * selfSteer * (1 - slide),
      -1,
      1
    );
    return clamp(lerp(initial, processed, assistFadeIn), -1, 1);
  }
};

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/overtaking-rules.ts
var OVERTAKE_EXTRA_DEPLOY_J = 5e5;
var forwardStep = (prev, p) => {
  let d = p - prev;
  if (d > 0.5) d -= 1;
  else if (d < -0.5) d += 1;
  return d;
};
function crossedForward(prev, p, at2) {
  if (!Number.isFinite(prev) || !Number.isFinite(p)) return false;
  const d = forwardStep(prev, p);
  if (!(d > 0 && d < 0.05)) return false;
  const ahead = ((at2 - prev) % 1 + 1) % 1;
  return ahead > 0 && ahead <= d;
}
function overtakeDetectionZone(zones) {
  let best;
  for (const z of zones) if (!best || z.detection > best.detection) best = z;
  return best;
}
var OvertakeGrant = class {
  /** Earned at the last detection point crossed */
  earned = false;
  reset() {
    this.earned = false;
  }
  /** Call once per step with the lap progress before and after it */
  observe(prev, p, zones, control) {
    const zone = overtakeDetectionZone(zones);
    if (!zone || !crossedForward(prev, p, zone.detection)) return;
    this.earned = control?.racing ? control.earnedAtDetection(zone.id) : false;
  }
  /** The override may be used: always in practice, in a race only once earned */
  available(control) {
    return !control?.racing || this.earned;
  }
  /** Extra deploy allowance this lap (J): only an Overtake earned in a race */
  extraDeployJ(control) {
    return control?.racing && this.earned ? OVERTAKE_EXTRA_DEPLOY_J : 0;
  }
};

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/straight-mode-zones.ts
var STRAIGHT_MAX_CURVATURE = 1 / 800;
var STRAIGHT_MIN_M = 250;
var inLapWindow = (p, start, end) => start <= end ? p >= start && p <= end : p >= start || p <= end;
var cache = /* @__PURE__ */ new WeakMap();
function straightModeWindows(track) {
  const known = cache.get(track);
  if (known) return known;
  const samples = track.samples;
  const n = samples.length;
  const lap = track.totalLengthM;
  const straight = samples.map((s) => Math.abs(s.curvature) <= STRAIGHT_MAX_CURVATURE);
  const out = [];
  const first = straight.indexOf(false);
  if (first < 0) {
    if (n > 0) out.push({ start: 0, end: 1 });
  } else {
    for (let q = 1; q <= n; ) {
      if (!straight[(first + q) % n]) {
        q++;
        continue;
      }
      const from = q;
      while (q <= n && straight[(first + q) % n]) q++;
      const a = samples[(first + from) % n].s;
      const b = samples[(first + q - 1) % n].s;
      const length = b >= a ? b - a : b - a + lap;
      if (length >= STRAIGHT_MIN_M) out.push({ start: a / lap, end: b / lap });
    }
  }
  cache.set(track, out);
  return out;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/tyre-slip.ts
var RAD2DEG2 = 180 / Math.PI;
var PEAK_ANGLE_OVER_RATIO = 1.2;
var createWheelSlip = () => ({ loadN: 0, slipAngleRad: 0, ndSlip: 0, slipRatio: 0, onRoad: true });
var createAxleSlipSample = () => ({
  frontSlipDeg: 0,
  frontNdSlip: 0,
  rearNdSlip: 0,
  totalNdSlip: 0,
  brakeNdSlip: 0,
  frontSlipRatioAbs: 0,
  frontOnRoad: true,
  frontGrounded: true
});
function weighted(a, b, wa, wb) {
  const w = wa + wb;
  return w > 1e-6 ? (a * wa + b * wb) / w : 0.5 * (a + b);
}
function brakingNdSlip(w) {
  const lateral = Math.tan(w.slipAngleRad) / PEAK_ANGLE_OVER_RATIO;
  const len = Math.hypot(w.slipRatio, lateral);
  if (!(len > 1e-9)) return w.ndSlip;
  return w.ndSlip * Math.max(0, -w.slipRatio) / len;
}
function axleSlip(fl, fr, rl, rr, out = createAxleSlipSample()) {
  const lfl = Math.max(0, fl.loadN);
  const lfr = Math.max(0, fr.loadN);
  const lrl = Math.max(0, rl.loadN);
  const lrr = Math.max(0, rr.loadN);
  const total = lfl + lfr + lrl + lrr;
  out.frontSlipDeg = weighted(Math.abs(fl.slipAngleRad), Math.abs(fr.slipAngleRad), lfl, lfr) * RAD2DEG2;
  out.frontNdSlip = weighted(fl.ndSlip, fr.ndSlip, lfl, lfr);
  out.rearNdSlip = weighted(rl.ndSlip, rr.ndSlip, lrl, lrr);
  out.totalNdSlip = total > 1e-6 ? (fl.ndSlip * lfl + fr.ndSlip * lfr + rl.ndSlip * lrl + rr.ndSlip * lrr) / total : 0.25 * (fl.ndSlip + fr.ndSlip + rl.ndSlip + rr.ndSlip);
  const bfl = brakingNdSlip(fl);
  const bfr = brakingNdSlip(fr);
  const brl = brakingNdSlip(rl);
  const brr = brakingNdSlip(rr);
  out.brakeNdSlip = total > 1e-6 ? (bfl * lfl + bfr * lfr + brl * lrl + brr * lrr) / total : 0.25 * (bfl + bfr + brl + brr);
  out.frontSlipRatioAbs = Math.max(Math.abs(fl.slipRatio), Math.abs(fr.slipRatio));
  out.frontOnRoad = fl.onRoad && fr.onRoad;
  out.frontGrounded = lfl > 1 || lfr > 1;
  return out;
}
var AxleSlipScratch = class {
  wheels = [createWheelSlip(), createWheelSlip(), createWheelSlip(), createWheelSlip()];
  out = createAxleSlipSample();
  /** The axle sample of `wheels` as they are now (the same object every call) */
  sample() {
    const [fl, fr, rl, rr] = this.wheels;
    return axleSlip(fl, fr, rl, rr, this.out);
  }
};
var _telemetryWheels = [createWheelSlip(), createWheelSlip(), createWheelSlip(), createWheelSlip()];

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/aero-wake.ts
var CLEAN_AIR_WAKE_STATE = Object.freeze({
  dragMultiplier: 1,
  frontDownforceMultiplier: 1,
  rearDownforceMultiplier: 1,
  totalDownforceMultiplier: 1,
  copFrontShiftPct: 0,
  wakeIntensity: 0,
  sprayIntensity: 0
});
var DEFAULT_AERO_WAKE = CLEAN_AIR_WAKE_STATE;
function evaluateAeroWakeDeficit(myS, myLatOffsetM, mySpeedMs, emitters, trackLengthM, _localCurvature = 0, skipIndex = -1, roadWetness = 0) {
  if (emitters.length === 0 || mySpeedMs < 8 || !(trackLengthM > 0)) {
    return CLEAN_AIR_WAKE_STATE;
  }
  let totalDragLoss = 0;
  let totalFrontDfLoss = 0;
  let totalRearDfLoss = 0;
  let peakIntensity = 0;
  let totalSpraySq = 0;
  for (let i = 0; i < emitters.length; i++) {
    if (i === skipIndex) continue;
    const lead = emitters[i];
    if (!(lead.speedMs >= 10)) continue;
    let ds = (lead.sMeters - myS) % trackLengthM;
    if (ds < 0) ds += trackLengthM;
    if (ds < 2.2 || ds > 130) continue;
    const dLat = myLatOffsetM - lead.lateralOffsetM;
    const wakeHalfWidthM = 1.05 + 0.026 * ds;
    const latGaussian = Math.exp(-(dLat * dLat) / (2 * wakeHalfWidthM * wakeHalfWidthM));
    if (latGaussian < 0.02) continue;
    const speedScale = Math.min(1.15, Math.max(0, (lead.speedMs - 10) / 50));
    const nearEnvelope = Math.min(1, (ds - 1.5) / 4.5);
    const dragDecay = Math.exp(-Math.max(0, ds - 8) / 46);
    const dfDecay = Math.exp(-Math.max(0, ds - 8) / 56);
    const sprayDecay = Math.exp(-Math.max(0, ds - 6) / 68);
    const dragIntensity = nearEnvelope * dragDecay * latGaussian * speedScale;
    const dfIntensity = nearEnvelope * dfDecay * latGaussian * speedScale;
    const sprayPlume = nearEnvelope * sprayDecay * latGaussian * Math.min(1.2, Math.max(0, (lead.speedMs - 12) / 42));
    totalDragLoss += (0.22 * dragIntensity) ** 2;
    totalFrontDfLoss += (0.28 * dfIntensity) ** 2;
    totalRearDfLoss += (0.16 * dfIntensity) ** 2;
    totalSpraySq += sprayPlume * sprayPlume;
    if (dfIntensity > peakIntensity) peakIntensity = dfIntensity;
  }
  const dragDeficit = Math.min(0.26, Math.sqrt(totalDragLoss));
  const frontDfDeficit = Math.min(0.32, Math.sqrt(totalFrontDfLoss));
  const rearDfDeficit = Math.min(0.2, Math.sqrt(totalRearDfLoss));
  const wet = Math.min(1, Math.max(0, Number.isFinite(roadWetness) ? roadWetness : 0));
  const sprayIntensity = wet > 0 ? Math.min(1, Math.sqrt(totalSpraySq) * wet) : 0;
  const dragMultiplier = 1 - dragDeficit;
  const frontDownforceMultiplier = 1 - frontDfDeficit;
  const rearDownforceMultiplier = 1 - rearDfDeficit;
  const totalDownforceMultiplier = 0.46 * frontDownforceMultiplier + 0.54 * rearDownforceMultiplier;
  const copFrontShiftPct = -100 * (frontDfDeficit - rearDfDeficit) * 0.25;
  return {
    dragMultiplier,
    frontDownforceMultiplier,
    rearDownforceMultiplier,
    totalDownforceMultiplier,
    copFrontShiftPct,
    wakeIntensity: Math.min(1, peakIntensity),
    sprayIntensity
  };
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/car-damage.ts
var NO_DAMAGE_EFFECTS = Object.freeze({
  frontDownforceMult: 1,
  rearDownforceMult: 1,
  dragMult: 1,
  wheelGripMult: [1, 1, 1, 1],
  wheelToeRad: [0, 0, 0, 0],
  powerMult: 1
});
function withDamage(wake, damage) {
  if (!damage || damage.frontDownforceMult === 1 && damage.rearDownforceMult === 1 && damage.dragMult === 1) return wake;
  const w = wake ?? CLEAN_AIR_WAKE_STATE;
  const front = w.frontDownforceMultiplier * damage.frontDownforceMult;
  const rear = w.rearDownforceMultiplier * damage.rearDownforceMult;
  return {
    ...w,
    dragMultiplier: w.dragMultiplier * damage.dragMult,
    frontDownforceMultiplier: front,
    rearDownforceMultiplier: rear,
    totalDownforceMultiplier: 0.5 * (front + rear)
  };
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/tyre-pressure.ts
var ATMOSPHERIC_PRESSURE_PSI = 14.6959;
var KELVIN = 273.15;
function tyreGaugePressureAtTemperature(pressurePsi, fromTempC, toTempC) {
  return (pressurePsi + ATMOSPHERIC_PRESSURE_PSI) * (toTempC + KELVIN) / (fromTempC + KELVIN) - ATMOSPHERIC_PRESSURE_PSI;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/sim-realism.ts
var SIM_REALISM_FLAGS = {
  casual: { tyreWearScale: 0, thermalGripScale: 0.25, fuelUse: false, wetSeverity: 0.5 },
  standard: { tyreWearScale: 1, thermalGripScale: 0.5, fuelUse: true, wetSeverity: 0.75 },
  full: { tyreWearScale: 1, thermalGripScale: 1, fuelUse: true, wetSeverity: 1 }
};
var FULL_REALISM = SIM_REALISM_FLAGS.full;
function realismThermalGrip(thermal, flags) {
  return 1 - (1 - thermal) * flags.thermalGripScale;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/TrackColliderQuery.ts
import * as THREE2 from "three";
var DEFAULT_SURFACE_GRIP = Object.fromEntries(
  Object.entries(DEFAULT_SURFACE_TABLE).map(([k, v]) => [k, v.friction])
);
var DEFAULT_UV_SCALE_M = 6;
var RAISED_SURFACES = /* @__PURE__ */ new Set(["kerb", "sausage"]);
var DRIVABLE_SURFACES = /* @__PURE__ */ new Set(["road", "runoff", "pitlane", "gravel"]);
var SURFACE_MATCH_M = 0.05;
var CELL_SIZE_M = 4;
var TRI_BOX_MARGIN_M = 1e-3;
var GROUND_QUERY_MANY_MAX = 8;
var MAX_TAGS = 32;
var CAND_ROAD = 0;
var CAND_RAISED = 1;
var CAND_ANY = 2;
var CAND_DRIVE = 3;
function asSurface(v) {
  return isTrackSurfaceKind(v) ? v : null;
}
function gridCell(v, min, n) {
  return Math.min(n - 1, Math.max(0, Math.floor((v - min) / CELL_SIZE_M)));
}
function buildCsrGrid(minX, minZ, maxX, maxZ, count, boxOf) {
  const nx = Math.max(1, Math.ceil((maxX - minX) / CELL_SIZE_M));
  const nz = Math.max(1, Math.ceil((maxZ - minZ) / CELL_SIZE_M));
  const cellCount = nx * nz;
  const box2 = new Float64Array(4);
  const forEachCell = (i, fn) => {
    if (!boxOf(i, box2)) return;
    const cx0 = gridCell(box2[0], minX, nx);
    const cx1 = gridCell(box2[2], minX, nx);
    const cz0 = gridCell(box2[1], minZ, nz);
    const cz1 = gridCell(box2[3], minZ, nz);
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) fn(cz * nx + cx);
  };
  const cellStart = new Uint32Array(cellCount + 1);
  for (let i = 0; i < count; i++) forEachCell(i, (cell) => cellStart[cell + 1]++);
  for (let c = 0; c < cellCount; c++) cellStart[c + 1] += cellStart[c];
  const items = new Uint32Array(cellStart[cellCount]);
  const fill = cellStart.slice(0, cellCount);
  for (let i = 0; i < count; i++) forEachCell(i, (cell) => items[fill[cell]++] = i);
  return { nx, nz, cellStart, items };
}
function closestPointOnTriXZ(px, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
  const abx = bx - ax;
  const abz = bz - az;
  const acx = cx - ax;
  const acz = cz - az;
  const apx = px - ax;
  const apz = pz - az;
  const d1 = abx * apx + abz * apz;
  const d2 = acx * apx + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    out.x = ax;
    out.y = ay;
    out.z = az;
    out.d2 = apx * apx + apz * apz;
    return;
  }
  const bpx = px - bx;
  const bpz = pz - bz;
  const d3 = abx * bpx + abz * bpz;
  const d4 = acx * bpx + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    out.x = bx;
    out.y = by;
    out.z = bz;
    out.d2 = bpx * bpx + bpz * bpz;
    return;
  }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v2 = d1 / (d1 - d3);
    out.x = ax + v2 * abx;
    out.y = ay + v2 * (by - ay);
    out.z = az + v2 * abz;
    const dx2 = px - out.x;
    const dz2 = pz - out.z;
    out.d2 = dx2 * dx2 + dz2 * dz2;
    return;
  }
  const cpx = px - cx;
  const cpz = pz - cz;
  const d5 = abx * cpx + abz * cpz;
  const d6 = acx * cpx + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    out.x = cx;
    out.y = cy;
    out.z = cz;
    out.d2 = cpx * cpx + cpz * cpz;
    return;
  }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w2 = d2 / (d2 - d6);
    out.x = ax + w2 * acx;
    out.y = ay + w2 * (cy - ay);
    out.z = az + w2 * acz;
    const dx2 = px - out.x;
    const dz2 = pz - out.z;
    out.d2 = dx2 * dx2 + dz2 * dz2;
    return;
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w2 = (d4 - d3) / (d4 - d3 + (d5 - d6));
    out.x = bx + w2 * (cx - bx);
    out.y = by + w2 * (cy - by);
    out.z = bz + w2 * (cz - bz);
    const dx2 = px - out.x;
    const dz2 = pz - out.z;
    out.d2 = dx2 * dx2 + dz2 * dz2;
    return;
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  out.x = ax + abx * v + acx * w;
  out.y = ay + (by - ay) * v + (cy - ay) * w;
  out.z = az + abz * v + acz * w;
  const dx = px - out.x;
  const dz = pz - out.z;
  out.d2 = dx * dx + dz * dz;
}
function conformTrackSurfaceColliders(root) {
  root.updateMatrixWorld(true);
  const roadMeshes = [];
  const offroadMeshes = [];
  root.traverse((o) => {
    if (!(o instanceof THREE2.Mesh)) return;
    if (o.name === "Track_Surface_Road" || o.name === "Track_Surface_Apron") {
      roadMeshes.push(o);
    } else if (o.name === "Track_Collider_Road" || o.name === "Track_Surface_Runoff" || o.name === "Track_Surface_Gravel" || o.name === "Track_Surface_Grass") {
      offroadMeshes.push({ mesh: o, kind: o.name });
    }
  });
  if (roadMeshes.length === 0 || offroadMeshes.length === 0) {
    return;
  }
  const rTris = [];
  const rNorms = [];
  const vA = new THREE2.Vector3();
  const vB = new THREE2.Vector3();
  const vC = new THREE2.Vector3();
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const rm of roadMeshes) {
    const geom = rm.geometry;
    const pos = geom.getAttribute("position");
    if (!pos) continue;
    const idx = geom.getIndex();
    const n = idx ? idx.count : pos.count;
    const m = rm.matrixWorld;
    for (let i = 0; i + 2 < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      vA.fromBufferAttribute(pos, i0).applyMatrix4(m);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(m);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(m);
      const e1x = vB.x - vA.x;
      const e1y = vB.y - vA.y;
      const e1z = vB.z - vA.z;
      const e2x = vC.x - vA.x;
      const e2y = vC.y - vA.y;
      const e2z = vC.z - vA.z;
      let nx2 = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz2 = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx2, ny, nz2);
      if (len < 1e-6) continue;
      if (ny < 0) {
        nx2 = -nx2;
        ny = -ny;
        nz2 = -nz2;
      }
      nx2 /= len;
      ny /= len;
      nz2 /= len;
      if (ny < 0.5) continue;
      rTris.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
      rNorms.push(nx2, ny, nz2);
      minX = Math.min(minX, vA.x, vB.x, vC.x);
      maxX = Math.max(maxX, vA.x, vB.x, vC.x);
      minZ = Math.min(minZ, vA.z, vB.z, vC.z);
      maxZ = Math.max(maxZ, vA.z, vB.z, vC.z);
    }
  }
  const numT = rTris.length / 9;
  if (numT === 0) {
    return;
  }
  const CELL = 12;
  const nx = Math.max(1, Math.ceil((maxX - minX) / CELL));
  const nz = Math.max(1, Math.ceil((maxZ - minZ) / CELL));
  const buckets = Array.from({ length: nx * nz }, () => []);
  for (let t = 0; t < numT; t++) {
    const o = t * 9;
    const x0 = Math.max(0, Math.floor((Math.min(rTris[o], rTris[o + 3], rTris[o + 6]) - minX) / CELL));
    const x1 = Math.min(nx - 1, Math.floor((Math.max(rTris[o], rTris[o + 3], rTris[o + 6]) - minX) / CELL));
    const z0 = Math.max(0, Math.floor((Math.min(rTris[o + 2], rTris[o + 5], rTris[o + 8]) - minZ) / CELL));
    const z1 = Math.min(nz - 1, Math.floor((Math.max(rTris[o + 2], rTris[o + 5], rTris[o + 8]) - minZ) / CELL));
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) buckets[cz * nx + cx].push(t);
    }
  }
  const vNormMap = /* @__PURE__ */ new Map();
  for (let t = 0; t < numT; t++) {
    const o = t * 9;
    const no = t * 3;
    const tnx = rNorms[no];
    const tny = rNorms[no + 1];
    const tnz = rNorms[no + 2];
    for (let k = 0; k < 3; k++) {
      const key = `${Math.round(rTris[o + k * 3] * 10)},${Math.round(rTris[o + k * 3 + 1] * 5)},${Math.round(rTris[o + k * 3 + 2] * 10)}`;
      const acc = vNormMap.get(key);
      if (acc) {
        acc[0] += tnx;
        acc[1] += tny;
        acc[2] += tnz;
      } else {
        vNormMap.set(key, [tnx, tny, tnz]);
      }
    }
  }
  for (let t = 0; t < numT; t++) {
    const o = t * 9;
    const no = t * 3;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let k = 0; k < 3; k++) {
      const key = `${Math.round(rTris[o + k * 3] * 10)},${Math.round(rTris[o + k * 3 + 1] * 5)},${Math.round(rTris[o + k * 3 + 2] * 10)}`;
      const acc = vNormMap.get(key);
      sx += acc[0];
      sy += acc[1];
      sz += acc[2];
    }
    const l = Math.hypot(sx, sy, sz) || 1;
    rNorms[no] = sx / l;
    rNorms[no + 1] = sy / l;
    rNorms[no + 2] = sz / l;
  }
  const cp = { x: 0, y: 0, z: 0, d2: 0 };
  const evalRoad = (x, y, z) => {
    const cx0 = Math.floor((x - minX) / CELL);
    const cz0 = Math.floor((z - minZ) / CELL);
    let bestD2 = Infinity;
    let bestX = 0;
    let bestY = 0;
    let bestZ = 0;
    let bestT = -1;
    for (let dz = -1; dz <= 1; dz++) {
      const cz = cz0 + dz;
      if (cz < 0 || cz >= nz) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const cx = cx0 + dx;
        if (cx < 0 || cx >= nx) continue;
        const b = buckets[cz * nx + cx];
        for (let k = 0; k < b.length; k++) {
          const t = b[k];
          const o = t * 9;
          if (Math.abs(rTris[o + 1] - y) > 4) continue;
          closestPointOnTriXZ(
            x,
            z,
            rTris[o],
            rTris[o + 1],
            rTris[o + 2],
            rTris[o + 3],
            rTris[o + 4],
            rTris[o + 5],
            rTris[o + 6],
            rTris[o + 7],
            rTris[o + 8],
            cp
          );
          if (cp.d2 < bestD2 && Math.abs(cp.y - y) < 3.5) {
            bestD2 = cp.d2;
            bestX = cp.x;
            bestY = cp.y;
            bestZ = cp.z;
            bestT = t;
          }
        }
      }
    }
    if (bestT < 0) return null;
    const dOut = Math.sqrt(bestD2);
    const no = bestT * 3;
    const bnx = rNorms[no];
    const bny = rNorms[no + 1];
    const bnz = rNorms[no + 2];
    const dySlope = THREE2.MathUtils.clamp(-(bnx * (x - bestX) + bnz * (z - bestZ)) / Math.max(0.5, bny), -0.65 * dOut, 0.65 * dOut);
    return { yPlane: bestY + dySlope, dOut, edgeX: bestX, edgeY: bestY, edgeZ: bestZ, bnx, bny, bnz };
  };
  const cache3 = /* @__PURE__ */ new Map();
  const world = new THREE2.Vector3();
  const toLocal = new THREE2.Matrix4();
  for (const { mesh, kind } of offroadMeshes) {
    const geom = mesh.geometry;
    const pos = geom.getAttribute("position");
    if (!pos) continue;
    toLocal.copy(mesh.matrixWorld).invert();
    const put = (i, wx, wy, wz) => {
      world.set(wx, wy, wz).applyMatrix4(toLocal);
      pos.setXYZ(i, world.x, world.y, world.z);
    };
    for (let i = 0; i < pos.count; i++) {
      world.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const x = world.x;
      const y = world.y;
      const z = world.z;
      const key = `${Math.round(x * 20)},${Math.round(y * 5)},${Math.round(z * 20)}`;
      let r = cache3.get(key);
      if (r === void 0) {
        r = evalRoad(x, y, z);
        cache3.set(key, r);
      }
      if (!r || r.dOut > 10 || Math.abs(y - r.yPlane) > 3.5) continue;
      if (kind === "Track_Collider_Road") {
        if (r.dOut > 0.8 && r.dOut < 2.2) {
          const scale2 = 1.95;
          const nx2 = r.edgeX + (x - r.edgeX) * scale2;
          const nz2 = r.edgeZ + (z - r.edgeZ) * scale2;
          const dOutExt = r.dOut * scale2;
          const dyExt = THREE2.MathUtils.clamp(
            -(r.bnx * (nx2 - r.edgeX) + r.bnz * (nz2 - r.edgeZ)) / Math.max(0.5, r.bny),
            -0.65 * dOutExt,
            0.65 * dOutExt
          );
          put(i, nx2, r.edgeY + dyExt, nz2);
        } else {
          put(i, x, r.yPlane, z);
        }
      } else {
        const maxDev = r.dOut <= 0.35 ? 2e-3 : Math.min(0.08, 0.015 * (r.dOut - 0.35));
        put(i, x, THREE2.MathUtils.clamp(y, r.yPlane - maxDev, r.yPlane + maxDev), z);
      }
    }
    pos.needsUpdate = true;
  }
}
var OFFROAD_BANDS = /* @__PURE__ */ new Set(["Track_Surface_Runoff", "Track_Surface_Gravel", "Track_Surface_Grass"]);
var OVER_ROAD_HEIGHT_M = 1;
var OVER_ROAD_PIECE_M = 0.25;
function clearOffroadOverRoad(root) {
  root.updateMatrixWorld(true);
  const bands = [];
  const road = [];
  const a = new THREE2.Vector3();
  const b = new THREE2.Vector3();
  const c = new THREE2.Vector3();
  const forEachTri = (mesh, fn) => {
    const geom = mesh.geometry;
    const pos = geom.getAttribute("position");
    if (!pos) return;
    const idx = geom.getIndex();
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      fn(
        a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld),
        b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld),
        c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld),
        i0,
        i1,
        i2
      );
    }
  };
  root.traverse((o) => {
    if (!(o instanceof THREE2.Mesh)) return;
    let node = o;
    while (node && node !== root && !OFFROAD_BANDS.has(node.name) && node.name !== "Track_Surface_Road") node = node.parent;
    if (!node || node === root) return;
    if (OFFROAD_BANDS.has(node.name)) {
      bands.push(o);
      return;
    }
    forEachTri(o, (p, q, r) => {
      const ny = (q.z - p.z) * (r.x - p.x) - (q.x - p.x) * (r.z - p.z);
      const len = Math.hypot((q.y - p.y) * (r.z - p.z) - (q.z - p.z) * (r.y - p.y), ny, (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
      if (len < 1e-9 || Math.abs(ny) / len < 0.5) return;
      road.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
    });
  });
  const dropped = {};
  if (road.length === 0 || bands.length === 0) return dropped;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < road.length; i += 3) {
    minX = Math.min(minX, road[i]);
    maxX = Math.max(maxX, road[i]);
    minZ = Math.min(minZ, road[i + 2]);
    maxZ = Math.max(maxZ, road[i + 2]);
  }
  const grid = buildCsrGrid(minX, minZ, maxX, maxZ, road.length / 9, (t, box2) => {
    const o = t * 9;
    box2[0] = Math.min(road[o], road[o + 3], road[o + 6]);
    box2[1] = Math.min(road[o + 2], road[o + 5], road[o + 8]);
    box2[2] = Math.max(road[o], road[o + 3], road[o + 6]);
    box2[3] = Math.max(road[o + 2], road[o + 5], road[o + 8]);
    return true;
  });
  const onRoad = (x, y, z) => {
    const fx = (x - minX) / CELL_SIZE_M;
    const fz = (z - minZ) / CELL_SIZE_M;
    if (fx < 0 || fz < 0 || fx >= grid.nx || fz >= grid.nz) return false;
    const cell = Math.floor(fz) * grid.nx + Math.floor(fx);
    for (let k = grid.cellStart[cell], end = grid.cellStart[cell + 1]; k < end; k++) {
      const o = grid.items[k] * 9;
      const v0x = road[o + 3] - road[o];
      const v0z = road[o + 5] - road[o + 2];
      const v1x = road[o + 6] - road[o];
      const v1z = road[o + 8] - road[o + 2];
      const den = v0x * v1z - v1x * v0z;
      if (Math.abs(den) < 1e-12) continue;
      const px = x - road[o];
      const pz = z - road[o + 2];
      const u = (px * v1z - v1x * pz) / den;
      const v = (v0x * pz - px * v0z) / den;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const h = road[o + 1] + u * (road[o + 4] - road[o + 1]) + v * (road[o + 7] - road[o + 1]);
      if (Math.abs(h - y) <= OVER_ROAD_HEIGHT_M) return true;
    }
    return false;
  };
  const votesOnRoad = (f) => {
    const mx = (f[0][0] + f[1][0] + f[2][0]) / 3;
    const my = (f[0][1] + f[1][1] + f[2][1]) / 3;
    const mz = (f[0][2] + f[1][2] + f[2][2]) / 3;
    const middle = onRoad(mx, my, mz);
    let n = middle ? 1 : 0;
    for (let k = 0; k < 3; k++) {
      const p = f[k];
      const q = f[(k + 1) % 3];
      if (onRoad(p[0] + 0.1 * (mx - p[0]), p[1] + 0.1 * (my - p[1]), p[2] + 0.1 * (mz - p[2]))) n++;
      const sx = (p[0] + q[0]) / 2;
      const sy = (p[1] + q[1]) / 2;
      const sz = (p[2] + q[2]) / 2;
      if (onRoad(sx + 0.1 * (mx - sx), sy + 0.1 * (my - sy), sz + 0.1 * (mz - sz))) n++;
    }
    return { all: n === 7, none: n === 0, middle };
  };
  const mid = (p, q) => p.map((v, k) => (v + q[k]) / 2);
  const areaXZ = (f) => Math.abs((f[1][0] - f[0][0]) * (f[2][2] - f[0][2]) - (f[2][0] - f[0][0]) * (f[1][2] - f[0][2])) / 2;
  const longestSide = (f) => Math.max(Math.hypot(f[1][0] - f[0][0], f[1][2] - f[0][2]), Math.hypot(f[2][0] - f[1][0], f[2][2] - f[1][2]), Math.hypot(f[0][0] - f[2][0], f[0][2] - f[2][2]));
  for (const mesh of bands) {
    const geom = mesh.geometry;
    const uv = geom.getAttribute("uv");
    const kept = [];
    let droppedM2 = 0;
    forEachTri(mesh, (p, q, r, i0, i1, i2) => {
      const corner = (v2, i) => [v2.x, v2.y, v2.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0];
      let todo = [[corner(p, i0), corner(q, i1), corner(r, i2)]];
      for (let depth = 0; depth <= 12 && todo.length; depth++) {
        const next = [];
        for (const f of todo) {
          const vote = votesOnRoad(f);
          const last = depth === 12 || longestSide(f) < OVER_ROAD_PIECE_M;
          if (vote.none || last && !vote.all && !vote.middle) kept.push(f);
          else if (vote.all || last) droppedM2 += areaXZ(f);
          else {
            const ab = mid(f[0], f[1]);
            const bc = mid(f[1], f[2]);
            const ca = mid(f[2], f[0]);
            next.push([f[0], ab, ca], [ab, f[1], bc], [ca, bc, f[2]], [ab, bc, ca]);
          }
        }
        todo = next;
      }
    });
    if (droppedM2 === 0) continue;
    const toLocal = new THREE2.Matrix4().copy(mesh.matrixWorld).invert();
    const positions = new Float32Array(kept.length * 9);
    const uvs = uv ? new Float32Array(kept.length * 6) : null;
    const v = new THREE2.Vector3();
    kept.forEach((f, i) => {
      f.forEach((p, k) => {
        v.set(p[0], p[1], p[2]).applyMatrix4(toLocal);
        positions.set([v.x, v.y, v.z], i * 9 + k * 3);
        uvs?.set([p[3], p[4]], i * 6 + k * 2);
      });
    });
    const out = new THREE2.BufferGeometry();
    out.setAttribute("position", new THREE2.BufferAttribute(positions, 3));
    if (uvs) out.setAttribute("uv", new THREE2.BufferAttribute(uvs, 2));
    mesh.geometry = out;
    let name = mesh.name;
    for (let o = mesh; o && o !== root; o = o.parent) if (OFFROAD_BANDS.has(o.name)) name = o.name;
    dropped[name] = (dropped[name] ?? 0) + droppedM2;
  }
  return dropped;
}
var TrackColliderQuery = class _TrackColliderQuery {
  /** Each query starts from cleared scratch buffers: nothing carries over from the last */
  stateless = true;
  /** Triangles: 9 floats each (a, b, c world positions) */
  tris;
  triLayer;
  /** Per triangle, its offset into `triUV` (6 floats: u, v of a, b, c), or −1 when its layer has no ripple or no UVs */
  triUVAt;
  triUV;
  /** Precomputed unit normals (3 floats each) */
  triNormal;
  /** Precomputed smooth vertex normals per triangle (9 floats each: n0, n1, n2) */
  triVertNormal;
  layers;
  minX;
  minZ;
  nx;
  nz;
  /** CSR grid: cell → [cellStart[c], cellStart[c+1]) into cellTris */
  cellStart;
  cellTris;
  triangleCount;
  /**
   * Build from the loaded track root: `Track_Collider_Road` plus every node tagged `userData.surface`.
   * Throws when the road collider is missing.
   */
  static fromTrackRoot(root, table = DEFAULT_SURFACE_TABLE, options = {}) {
    if (options.conformSurfaces) {
      conformTrackSurfaceColliders(root);
      clearOffroadOverRoad(root);
    }
    root.updateMatrixWorld(true);
    const sources = [];
    const found = {};
    root.traverse((obj) => {
      if (obj.name === "Track_Collider_Road") found.road = obj;
      else if (asSurface(obj.userData?.surface) && !obj.userData?.collider) sources.push({ object: obj });
    });
    if (!found.road) throw new Error("TrackColliderQuery: Track_Collider_Road not found under the track root");
    sources.unshift({ object: found.road, isRoadCollider: true });
    return new _TrackColliderQuery(sources, table, options);
  }
  /**
   * The surfaces were fitted to the road (`conformSurfaces`): every tagged mesh is ground the tyres can follow, and a
   * kerb fitted a touch under the road (within `SURFACE_MATCH_M`) still carries the wheel and names the surface.
   * Unfitted, the road collider's band is the ground next to the road and the top-most surface names it.
   */
  fitted;
  /** The collider rebuilt from its data (`toBuffers`), e.g. in a worker: no mesh, no rebuild, the same answers */
  static fromBuffers(buffers) {
    return new _TrackColliderQuery(buffers);
  }
  /** This collider's data, sharing its arrays (not copies): see `TrackColliderBuffers` */
  toBuffers() {
    return {
      tris: this.tris,
      triLayer: this.triLayer,
      triUVAt: this.triUVAt,
      triUV: this.triUV,
      triNormal: this.triNormal,
      triVertNormal: this.triVertNormal,
      layers: this.layers,
      minX: this.minX,
      minZ: this.minZ,
      nx: this.nx,
      nz: this.nz,
      cellStart: this.cellStart,
      cellTris: this.cellTris,
      fitted: this.fitted
    };
  }
  constructor(sources, table = DEFAULT_SURFACE_TABLE, options = {}) {
    if (!Array.isArray(sources)) {
      this.fitted = sources.fitted;
      this.layers = sources.layers;
      this.tris = sources.tris;
      this.triLayer = sources.triLayer;
      this.triUVAt = sources.triUVAt;
      this.triUV = sources.triUV;
      this.triNormal = sources.triNormal;
      this.triVertNormal = sources.triVertNormal;
      this.triangleCount = sources.tris.length / 9;
      this.minX = sources.minX;
      this.minZ = sources.minZ;
      this.nx = sources.nx;
      this.nz = sources.nz;
      this.cellStart = sources.cellStart;
      this.cellTris = sources.cellTris;
      return;
    }
    const fitted = options.conformSurfaces === true;
    this.fitted = fitted;
    this.layers = [];
    const tri = [];
    const layerOf = [];
    const uvAt = [];
    const uvs = [];
    const a = new THREE2.Vector3();
    const b = new THREE2.Vector3();
    const c = new THREE2.Vector3();
    for (const src of sources) {
      const ud = src.object.userData ?? {};
      const isRoadCollider = src.isRoadCollider ?? ud.collider === "road";
      const tagged = asSurface(ud.surface);
      const surface = src.surface ?? tagged ?? "road";
      const props = table[surface];
      const grip = src.grip ?? (typeof ud.grip === "number" ? ud.grip : props.friction);
      const ripple = !isRoadCollider && props.bumpHeightM > 0 && props.bumpLengthM > 0;
      const uvScaleM = ripple ? typeof ud.uvScaleM === "number" ? ud.uvScaleM : DEFAULT_UV_SCALE_M : 0;
      if (this.layers.length >= 255) throw new Error("TrackColliderQuery: too many layers");
      const li = this.layers.length;
      const isTagged = !!(src.surface ?? tagged);
      const drivable = isTagged && (DRIVABLE_SURFACES.has(surface) || fitted && surface === "grass");
      this.layers.push({ name: src.object.name, isRoadCollider, surface, grip, props, tagged: isTagged, drivable, uvScaleM });
      src.object.updateWorldMatrix(true, true);
      src.object.traverse((o) => {
        if (!(o instanceof THREE2.Mesh)) return;
        const geom = o.geometry;
        const pos = geom.getAttribute("position");
        if (!pos) return;
        const index = geom.getIndex();
        const n = index ? index.count : pos.count;
        const m = o.matrixWorld;
        const uv = uvScaleM > 0 ? geom.getAttribute("uv") : void 0;
        for (let i = 0; i + 2 < n; i += 3) {
          const i0 = index ? index.getX(i) : i;
          const i1 = index ? index.getX(i + 1) : i + 1;
          const i2 = index ? index.getX(i + 2) : i + 2;
          a.fromBufferAttribute(pos, i0).applyMatrix4(m);
          b.fromBufferAttribute(pos, i1).applyMatrix4(m);
          c.fromBufferAttribute(pos, i2).applyMatrix4(m);
          tri.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
          layerOf.push(li);
          if (uv) {
            uvAt.push(uvs.length);
            uvs.push(uv.getX(i0), uv.getY(i0), uv.getX(i1), uv.getY(i1), uv.getX(i2), uv.getY(i2));
          } else {
            uvAt.push(-1);
          }
        }
      });
    }
    this.tris = Float32Array.from(tri);
    this.triLayer = Uint8Array.from(layerOf);
    this.triUVAt = Int32Array.from(uvAt);
    this.triUV = Float32Array.from(uvs);
    this.triangleCount = layerOf.length;
    this.triNormal = new Float32Array(this.triangleCount * 3);
    this.triVertNormal = new Float32Array(this.triangleCount * 9);
    const keep = new Array(this.triangleCount);
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let t = 0; t < this.triangleCount; t++) {
      const o = t * 9;
      const e1x = tri[o + 3] - tri[o];
      const e1y = tri[o + 4] - tri[o + 1];
      const e1z = tri[o + 5] - tri[o + 2];
      const e2x = tri[o + 6] - tri[o];
      const e2y = tri[o + 7] - tri[o + 1];
      const e2z = tri[o + 8] - tri[o + 2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-9) {
        keep[t] = false;
        continue;
      }
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      nx /= len;
      ny /= len;
      nz /= len;
      this.triNormal[t * 3] = nx;
      this.triNormal[t * 3 + 1] = ny;
      this.triNormal[t * 3 + 2] = nz;
      keep[t] = ny > 0.2;
      if (!keep[t]) continue;
      for (let k = 0; k < 3; k++) {
        minX = Math.min(minX, tri[o + k * 3]);
        maxX = Math.max(maxX, tri[o + k * 3]);
        minZ = Math.min(minZ, tri[o + k * 3 + 2]);
        maxZ = Math.max(maxZ, tri[o + k * 3 + 2]);
      }
    }
    if (!Number.isFinite(minX)) {
      minX = minZ = 0;
      maxX = maxZ = 1;
    }
    {
      const vertMap = /* @__PURE__ */ new Map();
      const keyNX = Math.round((maxX - minX) * 100) + 1;
      const keyNZ = Math.round((maxZ - minZ) * 100) + 1;
      const vNormPool = new Float64Array(this.triangleCount * 9);
      const triVertIdx = new Int32Array(this.triangleCount * 3);
      let poolCount = 0;
      for (let t = 0; t < this.triangleCount; t++) {
        if (!keep[t]) continue;
        const o = t * 9;
        const li = this.triLayer[t];
        const fnx = this.triNormal[t * 3];
        const fny = this.triNormal[t * 3 + 1];
        const fnz = this.triNormal[t * 3 + 2];
        for (let k = 0; k < 3; k++) {
          const vx = Math.round((tri[o + k * 3] - minX) * 100);
          const vz = Math.round((tri[o + k * 3 + 2] - minZ) * 100);
          const key = (li * keyNX + vx) * keyNZ + vz;
          let vi = vertMap.get(key);
          if (vi === void 0) {
            vi = poolCount++;
            vertMap.set(key, vi);
          }
          triVertIdx[t * 3 + k] = vi;
          const po = vi * 3;
          vNormPool[po] += fnx;
          vNormPool[po + 1] += fny;
          vNormPool[po + 2] += fnz;
        }
      }
      for (let vi = 0; vi < poolCount; vi++) {
        const po = vi * 3;
        const l = Math.hypot(vNormPool[po], vNormPool[po + 1], vNormPool[po + 2]) || 1;
        vNormPool[po] /= l;
        vNormPool[po + 1] /= l;
        vNormPool[po + 2] /= l;
      }
      for (let t = 0; t < this.triangleCount; t++) {
        if (!keep[t]) continue;
        const fnx = this.triNormal[t * 3];
        const fny = this.triNormal[t * 3 + 1];
        const fnz = this.triNormal[t * 3 + 2];
        const vo = t * 9;
        for (let k = 0; k < 3; k++) {
          const po = triVertIdx[t * 3 + k] * 3;
          const vnx = vNormPool[po];
          const vny = vNormPool[po + 1];
          const vnz = vNormPool[po + 2];
          const dot = fnx * vnx + fny * vny + fnz * vnz;
          if (dot > 0.86) {
            this.triVertNormal[vo + k * 3] = vnx;
            this.triVertNormal[vo + k * 3 + 1] = vny;
            this.triVertNormal[vo + k * 3 + 2] = vnz;
          } else {
            this.triVertNormal[vo + k * 3] = fnx;
            this.triVertNormal[vo + k * 3 + 1] = fny;
            this.triVertNormal[vo + k * 3 + 2] = fnz;
          }
        }
      }
    }
    const grid = buildCsrGrid(minX, minZ, maxX, maxZ, this.triangleCount, (t, box2) => {
      if (!keep[t]) return false;
      const o = t * 9;
      box2[0] = Math.min(tri[o], tri[o + 3], tri[o + 6]);
      box2[1] = Math.min(tri[o + 2], tri[o + 5], tri[o + 8]);
      box2[2] = Math.max(tri[o], tri[o + 3], tri[o + 6]);
      box2[3] = Math.max(tri[o + 2], tri[o + 5], tri[o + 8]);
      return true;
    });
    this.minX = minX;
    this.minZ = minZ;
    this.nx = grid.nx;
    this.nz = grid.nz;
    this.cellStart = grid.cellStart;
    this.cellTris = grid.items;
  }
  /**
   * Ground under (x, z), considering only surfaces at or below `probeY`.
   * Returns false when nothing is underneath (the wheel is off the mesh: airborne).
   */
  query(x, z, probeY, out) {
    const cell = this.cellAt(x, z);
    if (cell < 0) return false;
    this.clearCandidates(0);
    const tris = this.tris;
    for (let k = this.cellStart[cell], end = this.cellStart[cell + 1]; k < end; k++) {
      const t = this.cellTris[k];
      const o = t * 9;
      const ax = tris[o];
      const az = tris[o + 2];
      const v0x = tris[o + 3] - ax;
      const v0z = tris[o + 5] - az;
      const v1x = tris[o + 6] - ax;
      const v1z = tris[o + 8] - az;
      const px = x - ax;
      const pz = z - az;
      const den = v0x * v1z - v1x * v0z;
      if (Math.abs(den) < 1e-12) continue;
      const u = (px * v1z - v1x * pz) / den;
      const v = (v0x * pz - px * v0z) / den;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const ay = tris[o + 1];
      const h = ay + u * (tris[o + 4] - ay) + v * (tris[o + 7] - ay);
      if (h > probeY) continue;
      this.addCandidate(0, t, u, v, h);
    }
    return this.resolve(0, out);
  }
  /**
   * `query` for up to `GROUND_QUERY_MANY_MAX` nearby points at once (a tyre's contact patch), each answered exactly as
   * `query` would: points in the same grid cell share one pass over its triangles, the bulk of a query's cost.
   * Returns a bit mask, bit i set when point i has ground (written to `outs[i]`); points from `fullCount` on get only
   * their height.
   */
  queryMany(xs, zs, count, probeY, outs, fullCount = count) {
    const n = Math.min(count, GROUND_QUERY_MANY_MAX);
    const cells = this.manyCells;
    let pending = 0;
    for (let i = 0; i < n; i++) {
      cells[i] = this.cellAt(xs[i], zs[i]);
      if (cells[i] >= 0) pending |= 1 << i;
    }
    const gx = this.groupX;
    const gz = this.groupZ;
    const slots = this.groupSlots;
    const tris = this.tris;
    let found = 0;
    while (pending !== 0) {
      const cell = cells[31 - Math.clz32(pending & -pending)];
      let m = 0;
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      for (let i = 0; i < n; i++) {
        if (pending >> i & 1 && cells[i] === cell) {
          slots[m] = i;
          gx[m] = xs[i];
          gz[m] = zs[i];
          x0 = Math.min(x0, xs[i]);
          x1 = Math.max(x1, xs[i]);
          z0 = Math.min(z0, zs[i]);
          z1 = Math.max(z1, zs[i]);
          m++;
          pending &= ~(1 << i);
          this.clearCandidates(i);
        }
      }
      x0 -= TRI_BOX_MARGIN_M;
      x1 += TRI_BOX_MARGIN_M;
      z0 -= TRI_BOX_MARGIN_M;
      z1 += TRI_BOX_MARGIN_M;
      for (let k = this.cellStart[cell], end = this.cellStart[cell + 1]; k < end; k++) {
        const t = this.cellTris[k];
        const o = t * 9;
        const ax = tris[o];
        const az = tris[o + 2];
        const bx = tris[o + 3];
        const bz = tris[o + 5];
        const cx = tris[o + 6];
        const cz = tris[o + 8];
        if ((+(ax > x1) & +(bx > x1) & +(cx > x1) | +(ax < x0) & +(bx < x0) & +(cx < x0) | +(az > z1) & +(bz > z1) & +(cz > z1) | +(az < z0) & +(bz < z0) & +(cz < z0)) !== 0)
          continue;
        const v0x = bx - ax;
        const v0z = bz - az;
        const v1x = cx - ax;
        const v1z = cz - az;
        const den = v0x * v1z - v1x * v0z;
        if (Math.abs(den) < 1e-12) continue;
        for (let j = 0; j < m; j++) {
          const px = gx[j] - ax;
          const pz = gz[j] - az;
          const u = (px * v1z - v1x * pz) / den;
          const v = (v0x * pz - px * v0z) / den;
          if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
          const ay = tris[o + 1];
          const h = ay + u * (tris[o + 4] - ay) + v * (tris[o + 7] - ay);
          if (h > probeY) continue;
          this.addCandidate(slots[j], t, u, v, h);
        }
      }
      for (let j = 0; j < m; j++) {
        const p = slots[j];
        if (this.resolve(p, outs[p], p < fullCount)) found |= 1 << p;
      }
    }
    return found;
  }
  /** Grid cell of (x, z), or -1 off the grid */
  cellAt(x, z) {
    const fx = (x - this.minX) / CELL_SIZE_M;
    const fz = (z - this.minZ) / CELL_SIZE_M;
    if (fx < 0 || fz < 0 || fx >= this.nx || fz >= this.nz) return -1;
    return Math.floor(fz) * this.nx + Math.floor(fx);
  }
  /** Point `p` starts a scan with no candidates */
  clearCandidates(p) {
    for (let c = p * 4, e = c + 4; c < e; c++) {
      this.candH[c] = -Infinity;
      this.candT[c] = -1;
      this.candU[c] = 0;
      this.candV[c] = 0;
    }
    this.tagCount[p] = 0;
  }
  /**
   * Point `p` lies over triangle `t` (barycentric u, v) at height `h`: it keeps its highest road-collider, raised, any
   * and drivable surface, and its tagged surfaces (in the cell's order, so ties keep the first)
   */
  addCandidate(p, t, u, v, h) {
    const cH = this.candH;
    const c = p * 4;
    const layer = this.layers[this.triLayer[t]];
    if (layer.isRoadCollider) {
      if (h > cH[c + CAND_ROAD]) this.setCandidate(c + CAND_ROAD, t, u, v, h);
      return;
    }
    if (RAISED_SURFACES.has(layer.surface) && h > cH[c + CAND_RAISED]) this.setCandidate(c + CAND_RAISED, t, u, v, h);
    if (h > cH[c + CAND_ANY]) this.setCandidate(c + CAND_ANY, t, u, v, h);
    if (layer.drivable && h > cH[c + CAND_DRIVE]) this.setCandidate(c + CAND_DRIVE, t, u, v, h);
    if (layer.tagged && this.tagCount[p] < MAX_TAGS) {
      const ti = p * MAX_TAGS + this.tagCount[p]++;
      this.scratchH[ti] = h;
      this.scratchT[ti] = t;
    }
  }
  setCandidate(c, t, u, v, h) {
    this.candH[c] = h;
    this.candT[c] = t;
    this.candU[c] = u;
    this.candV[c] = v;
  }
  /** Ripple of the surface triangle `t` belongs to at barycentric (u, v) (kerb serrations, grass and gravel bumps), m */
  rippleAt(t, bu, bv) {
    const layer = this.layers[this.triLayer[t]];
    const uo = this.triUVAt[t];
    if (!(layer.uvScaleM > 0) || uo < 0) return 0;
    const uv = this.triUV;
    const bw = 1 - bu - bv;
    const u = bw * uv[uo] + bu * uv[uo + 2] + bv * uv[uo + 4];
    const v = bw * uv[uo + 1] + bu * uv[uo + 3] + bv * uv[uo + 5];
    return surfaceRippleM(layer.props, u * layer.uvScaleM, Math.sin(Math.PI * Math.min(1, Math.max(0, v))));
  }
  /**
   * Point `p`'s ground from its scanned candidates (see the class notes), into `out`; false when it has none. Unless
   * `full`, only its height is written (no normal or surface tags).
   */
  resolve(p, out, full = true) {
    const c = p * 4;
    const roadH = this.candH[c + CAND_ROAD];
    const roadT = this.candT[c + CAND_ROAD];
    const roadU = this.candU[c + CAND_ROAD];
    const roadV = this.candV[c + CAND_ROAD];
    const raisedH = this.candH[c + CAND_RAISED];
    const raisedT = this.candT[c + CAND_RAISED];
    const raisedU = this.candU[c + CAND_RAISED];
    const raisedV = this.candV[c + CAND_RAISED];
    const anyH = this.candH[c + CAND_ANY];
    const anyT = this.candT[c + CAND_ANY];
    const anyU = this.candU[c + CAND_ANY];
    const anyV = this.candV[c + CAND_ANY];
    const driveH = this.candH[c + CAND_DRIVE];
    const driveT = this.candT[c + CAND_DRIVE];
    const driveU = this.candU[c + CAND_DRIVE];
    const driveV = this.candV[c + CAND_DRIVE];
    const tagCount = this.tagCount[p];
    const tagAt = p * MAX_TAGS;
    const tagH = this.scratchH;
    const tagT = this.scratchT;
    let baseT = -1;
    let baseH = -Infinity;
    let baseU = 0;
    let baseV = 0;
    if (driveT >= 0 && (roadT < 0 || driveH >= roadH - 0.5)) {
      baseT = driveT;
      baseH = driveH;
      baseU = driveU;
      baseV = driveV;
    } else if (roadT >= 0) {
      baseT = roadT;
      baseH = roadH;
      baseU = roadU;
      baseV = roadV;
    }
    let contactT;
    let contactH;
    let contactU;
    let contactV;
    let normalT;
    let normalU;
    let normalV;
    if (baseT >= 0) {
      if (raisedT >= 0 && raisedH >= baseH - (this.fitted ? SURFACE_MATCH_M : 0) && raisedH <= baseH + 0.6) {
        const maxRise = this.layers[this.triLayer[raisedT]].props.maxRiseM;
        contactT = raisedT;
        contactH = Math.min(Math.max(baseH, raisedH), baseH + maxRise);
        contactU = raisedU;
        contactV = raisedV;
        if (raisedH > baseH + maxRise + 0.01) {
          normalT = baseT;
          normalU = baseU;
          normalV = baseV;
        } else {
          normalT = raisedT;
          normalU = raisedU;
          normalV = raisedV;
        }
      } else {
        contactT = baseT;
        contactH = baseH;
        contactU = baseU;
        contactV = baseV;
        normalT = baseT;
        normalU = baseU;
        normalV = baseV;
      }
    } else if (raisedT >= 0) {
      contactT = raisedT;
      contactH = raisedH;
      contactU = raisedU;
      contactV = raisedV;
      normalT = raisedT;
      normalU = raisedU;
      normalV = raisedV;
    } else if (anyT >= 0) {
      contactT = anyT;
      contactH = anyH;
      contactU = anyU;
      contactV = anyV;
      normalT = anyT;
      normalU = anyU;
      normalV = anyV;
    } else {
      return false;
    }
    if (!full) {
      out.height = contactH + this.rippleAt(contactT, contactU, contactV);
      return true;
    }
    let bestTagT = -1;
    let bestTagH = -Infinity;
    let bestTagRaised = false;
    if (RAISED_SURFACES.has(this.layers[this.triLayer[contactT]].surface)) {
      bestTagT = contactT;
      bestTagH = contactH;
      bestTagRaised = true;
    } else {
      for (let i = tagAt; i < tagAt + tagCount; i++) {
        if (Math.abs(tagH[i] - contactH) <= SURFACE_MATCH_M) {
          const isRaised = this.fitted && RAISED_SURFACES.has(this.layers[this.triLayer[tagT[i]]].surface);
          if (isRaised && !bestTagRaised || isRaised === bestTagRaised && tagH[i] > bestTagH) {
            bestTagH = tagH[i];
            bestTagT = tagT[i];
            bestTagRaised = isRaised;
          }
        }
      }
    }
    const tagLayer = this.layers[this.triLayer[bestTagT >= 0 ? bestTagT : contactT]];
    contactH += this.rippleAt(contactT, contactU, contactV);
    const vo = normalT * 9;
    const vn = this.triVertNormal;
    const w = 1 - normalU - normalV;
    const nx = w * vn[vo] + normalU * vn[vo + 3] + normalV * vn[vo + 6];
    const ny = w * vn[vo + 1] + normalU * vn[vo + 4] + normalV * vn[vo + 7];
    const nz = w * vn[vo + 2] + normalU * vn[vo + 5] + normalV * vn[vo + 8];
    const invLen = 1 / (Math.hypot(nx, ny, nz) || 1);
    out.height = contactH;
    out.nx = nx * invLen;
    out.ny = ny * invLen;
    out.nz = nz * invLen;
    out.surface = tagLayer.surface;
    out.grip = tagLayer.grip;
    out.props = tagLayer.props;
    out.source = tagLayer.name;
    return true;
  }
  /** `queryMany`: each point's grid cell, and the points of the cell being scanned (coordinates, index) */
  manyCells = new Int32Array(GROUND_QUERY_MANY_MAX);
  groupX = new Float64Array(GROUND_QUERY_MANY_MAX);
  groupZ = new Float64Array(GROUND_QUERY_MANY_MAX);
  groupSlots = new Int32Array(GROUND_QUERY_MANY_MAX);
  /** Per point, its highest road-collider / raised / any / drivable candidate (`CAND_*`): height, triangle, u, v */
  candH = new Float64Array(GROUND_QUERY_MANY_MAX * 4);
  candT = new Int32Array(GROUND_QUERY_MANY_MAX * 4);
  candU = new Float64Array(GROUND_QUERY_MANY_MAX * 4);
  candV = new Float64Array(GROUND_QUERY_MANY_MAX * 4);
  /** Per point, up to `MAX_TAGS` tagged surfaces (height, triangle) */
  tagCount = new Int32Array(GROUND_QUERY_MANY_MAX);
  scratchH = new Float64Array(GROUND_QUERY_MANY_MAX * MAX_TAGS);
  scratchT = new Int32Array(GROUND_QUERY_MANY_MAX * MAX_TAGS);
};
function createGroundHit() {
  return { height: 0, nx: 0, ny: 1, nz: 0, surface: "road", grip: 1, props: DEFAULT_SURFACE_TABLE.road, source: "" };
}
var WALL_SEGMENT_STRIDE = 6;
var DRAWN_BARRIER_MAX_NORMAL_Y = 0.5;
var DRAWN_BARRIER_MIN_FACE_M = 0.5;
var TrackWallQuery = class _TrackWallQuery {
  /** The stamps only stop a segment being listed twice in one query: no answer depends on an earlier one */
  stateless = true;
  segments;
  segmentCount;
  minX;
  minZ;
  nx;
  nz;
  cellStart;
  cellSegs;
  /** Per-segment query stamp, so a segment spanning several cells is reported once */
  stamp;
  queryId = 0;
  /**
   * Every node with `userData.collider === 'wall'` (or named `Track_Collider_Wall_*`) under the track root, and the
   * drawn barriers named in `barrierMeshes` (a mesh `name` or its exported `name_chunkN` parts)
   */
  static fromTrackRoot(root, barrierMeshes = [], facesRoad) {
    root.updateMatrixWorld(true);
    const walls = [];
    const drawn = /* @__PURE__ */ new Set();
    const barrier = (name) => barrierMeshes.some((b) => name === b || name.startsWith(`${b}_chunk`) && /^\d+$/.test(name.slice(b.length + 6)));
    root.traverse((obj) => {
      if (obj.userData?.collider === "wall" || obj.name.startsWith("Track_Collider_Wall")) walls.push(obj);
      else if (barrierMeshes.length && obj instanceof THREE2.Mesh && barrier(obj.name)) {
        walls.push(obj);
        drawn.add(obj);
      }
    });
    return new _TrackWallQuery(walls, { drawn, facesRoad });
  }
  /** The walls rebuilt from their data (`toBuffers`), e.g. in a worker */
  static fromBuffers(buffers) {
    return new _TrackWallQuery(buffers);
  }
  /** The walls' data, sharing its arrays (not copies) */
  toBuffers() {
    return { segments: this.segments, minX: this.minX, minZ: this.minZ, nx: this.nx, nz: this.nz, cellStart: this.cellStart, cellSegs: this.cellSegs };
  }
  /**
   * `drawn`: barriers drawn for the eye, not built as colliders. A solid one (a rail with a back, a top and end caps)
   * keeps only its upright faces at least DRAWN_BARRIER_MIN_FACE_M long, and of those (with `facesRoad`) the ones
   * facing the road, as a collider wall is built: one face, along the road
   */
  constructor(objects, drawnBarriers) {
    if (!Array.isArray(objects)) {
      this.segments = objects.segments;
      this.segmentCount = objects.segments.length / WALL_SEGMENT_STRIDE;
      this.stamp = new Uint32Array(this.segmentCount);
      this.minX = objects.minX;
      this.minZ = objects.minZ;
      this.nx = objects.nx;
      this.nz = objects.nz;
      this.cellStart = objects.cellStart;
      this.cellSegs = objects.cellSegs;
      return;
    }
    const segs = [];
    const seen = /* @__PURE__ */ new Set();
    const p = [new THREE2.Vector3(), new THREE2.Vector3(), new THREE2.Vector3()];
    const e1 = new THREE2.Vector3();
    const e2 = new THREE2.Vector3();
    for (const obj of objects) {
      obj.updateWorldMatrix(true, true);
      const drawn = drawnBarriers?.drawn.has(obj) === true;
      obj.traverse((o) => {
        if (!(o instanceof THREE2.Mesh)) return;
        const geom = o.geometry;
        const pos = geom.getAttribute("position");
        if (!pos) return;
        const index = geom.getIndex();
        const n = index ? index.count : pos.count;
        for (let i = 0; i + 2 < n; i += 3) {
          for (let k = 0; k < 3; k++) p[k].fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
          if (drawn) {
            e1.subVectors(p[1], p[0]).cross(e2.subVectors(p[2], p[0]));
            const len = e1.length();
            if (!(len > 0) || Math.abs(e1.y) / len > DRAWN_BARRIER_MAX_NORMAL_Y) continue;
            const facing = drawnBarriers?.facesRoad;
            if (facing && !facing((p[0].x + p[1].x + p[2].x) / 3, (p[0].z + p[1].z + p[2].z) / 3, e1.x / len, e1.z / len)) continue;
          }
          let best = -1;
          let ia = 0;
          let ib = 1;
          for (const [u, v] of [
            [0, 1],
            [1, 2],
            [0, 2]
          ]) {
            const d = Math.hypot(p[u].x - p[v].x, p[u].z - p[v].z);
            if (d > best) {
              best = d;
              ia = u;
              ib = v;
            }
          }
          if (best < (drawn ? DRAWN_BARRIER_MIN_FACE_M : 0.05)) continue;
          const a = p[ia];
          const b = p[ib];
          const yMin = Math.min(p[0].y, p[1].y, p[2].y);
          const yMax = Math.max(p[0].y, p[1].y, p[2].y);
          const swap = a.x > b.x || a.x === b.x && a.z > b.z;
          const [s, e] = swap ? [b, a] : [a, b];
          const key = `${Math.round(s.x * 50)},${Math.round(s.z * 50)},${Math.round(e.x * 50)},${Math.round(e.z * 50)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          segs.push(s.x, s.z, e.x, e.z, yMin, yMax);
        }
      });
    }
    this.segments = Float32Array.from(segs);
    this.segmentCount = segs.length / WALL_SEGMENT_STRIDE;
    this.stamp = new Uint32Array(this.segmentCount);
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < this.segmentCount; i++) {
      const o = i * WALL_SEGMENT_STRIDE;
      minX = Math.min(minX, segs[o], segs[o + 2]);
      maxX = Math.max(maxX, segs[o], segs[o + 2]);
      minZ = Math.min(minZ, segs[o + 1], segs[o + 3]);
      maxZ = Math.max(maxZ, segs[o + 1], segs[o + 3]);
    }
    if (!Number.isFinite(minX)) {
      minX = minZ = 0;
      maxX = maxZ = 1;
    }
    const grid = buildCsrGrid(minX, minZ, maxX, maxZ, this.segmentCount, (i, box2) => {
      const o = i * WALL_SEGMENT_STRIDE;
      box2[0] = Math.min(segs[o], segs[o + 2]);
      box2[1] = Math.min(segs[o + 1], segs[o + 3]);
      box2[2] = Math.max(segs[o], segs[o + 2]);
      box2[3] = Math.max(segs[o + 1], segs[o + 3]);
      return true;
    });
    this.minX = minX;
    this.minZ = minZ;
    this.nx = grid.nx;
    this.nz = grid.nz;
    this.cellStart = grid.cellStart;
    this.cellSegs = grid.items;
  }
  cellX(x) {
    return gridCell(x, this.minX, this.nx);
  }
  cellZ(z) {
    return gridCell(z, this.minZ, this.nz);
  }
  near(x, z, radius, out) {
    if (this.segmentCount === 0) return 0;
    if (++this.queryId === 4294967295) {
      this.stamp.fill(0);
      this.queryId = 1;
    }
    const id = this.queryId;
    const s = this.segments;
    const r2 = radius * radius;
    let count = 0;
    const cx0 = this.cellX(x - radius);
    const cx1 = this.cellX(x + radius);
    const cz0 = this.cellZ(z - radius);
    const cz1 = this.cellZ(z + radius);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = cz * this.nx + cx;
        for (let k = this.cellStart[cell], end = this.cellStart[cell + 1]; k < end; k++) {
          const i = this.cellSegs[k];
          if (this.stamp[i] === id) continue;
          this.stamp[i] = id;
          const o = i * WALL_SEGMENT_STRIDE;
          const ax = s[o];
          const az = s[o + 1];
          const dx = s[o + 2] - ax;
          const dz = s[o + 3] - az;
          const len2 = dx * dx + dz * dz;
          const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
          const ex = ax + t * dx - x;
          const ez = az + t * dz - z;
          if (ex * ex + ez * ez > r2) continue;
          if (count >= out.length) return count;
          out[count++] = i;
        }
      }
    }
    return count;
  }
};
function createWallHit() {
  return { depth: 0, nx: 0, nz: 0 };
}
function wallPenetration(walls, ids, count, px, py, pz, refX, refZ, maxDepth, ySlack, out) {
  const seg = walls.segments;
  out.depth = 0;
  for (let k = 0; k < count; k++) {
    const o = ids[k] * WALL_SEGMENT_STRIDE;
    if (py < seg[o + 4] - ySlack || py > seg[o + 5] + ySlack) continue;
    const ax = seg[o];
    const az = seg[o + 1];
    const dx = seg[o + 2] - ax;
    const dz = seg[o + 3] - az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-6) continue;
    const t = ((px - ax) * dx + (pz - az) * dz) / len2;
    if (t < 0 || t > 1) continue;
    const len = Math.sqrt(len2);
    let nx = -dz / len;
    let nz = dx / len;
    const sr = (refX - ax) * nx + (refZ - az) * nz;
    if (Math.abs(sr) < 1e-4) continue;
    if (sr < 0) {
      nx = -nx;
      nz = -nz;
    }
    const depth = -((px - ax) * nx + (pz - az) * nz);
    if (depth <= 0 || depth > maxDepth || depth <= out.depth) continue;
    out.depth = depth;
    out.nx = nx;
    out.nz = nz;
  }
  return out.depth;
}
function wallSweep(walls, ids, count, ax, az, bx, bz, py, ySlack, out) {
  const seg = walls.segments;
  const rx = bx - ax;
  const rz = bz - az;
  let best = -1;
  for (let k = 0; k < count; k++) {
    const o = ids[k] * WALL_SEGMENT_STRIDE;
    if (py < seg[o + 4] - ySlack || py > seg[o + 5] + ySlack) continue;
    const cx = seg[o];
    const cz = seg[o + 1];
    const sx = seg[o + 2] - cx;
    const sz = seg[o + 3] - cz;
    const den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-12) continue;
    const qx = cx - ax;
    const qz = cz - az;
    const u = (qx * sz - qz * sx) / den;
    const v = (qx * rz - qz * rx) / den;
    if (u < 0 || u > 1 || v < 0 || v > 1 || best >= 0 && u >= best) continue;
    const len = Math.hypot(sx, sz);
    let nx = -sz / len;
    let nz = sx / len;
    if ((ax - cx) * nx + (az - cz) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    best = u;
    out.nx = nx;
    out.nz = nz;
    out.depth = Math.max(0, -((bx - cx) * nx + (bz - cz) * nz));
  }
  return best;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/simulator-car.ts
var FLYING_RUN_UP_M = 450;
var FLYING_CORNER_KMH = 200;
var FLYING_EXIT_ACCEL = 0.5 * 9.81;
function flyingStartPoint(track) {
  const L = track.totalLengthM;
  let straight = 0;
  for (let d = 5; d <= FLYING_RUN_UP_M; d += 5) {
    if (track.getSampleAtDistance(L - d).optimalSpeedKmh < FLYING_CORNER_KMH) break;
    straight = d;
  }
  if (straight >= FLYING_RUN_UP_M) return { s: L - FLYING_RUN_UP_M, cornerS: null };
  return { s: L - Math.max(40, straight - 20), cornerS: L - straight - 5 };
}
function flyingExitSpeedMs(exitMs, distanceM) {
  return Math.sqrt(exitMs * exitMs + 2 * FLYING_EXIT_ACCEL * Math.max(0, distanceM));
}
var START_HANDS_OFF_S = 1;
var START_SURFACES = /* @__PURE__ */ new Set(["road", "kerb"]);
var START_RUN_STEP_M = 2;
var START_LATERAL_STEP_M = 0.25;
var START_MAX_TURN_RAD = 10 * Math.PI / 180;
var START_MAX_SHIFT_M = 2;
function pointAcross(track, s, lateral) {
  const smp = track.getSampleAtDistance(s);
  const b = smp.binormal;
  const bl = Math.hypot(b.x, b.z) || 1;
  return [smp.position.x + b.x / bl * lateral, smp.position.z + b.z / bl * lateral];
}
function straightRunOnAsphaltM(track, ground, hit, s, pose, fp, runM) {
  const fx = Math.sin(pose.yawRad);
  const fz = Math.cos(pose.yawRad);
  let clean = 0;
  for (let d = 0; d <= runM + 1e-6; d += START_RUN_STEP_M) {
    const probeY = track.getSampleAtDistance(s + d).position.y + 3;
    for (const along of [fp.frontM, -fp.rearM]) {
      for (const across of [-fp.halfWidthM, fp.halfWidthM]) {
        const x = pose.x + fx * (d + along) - fz * across;
        const z = pose.z + fz * (d + along) + fx * across;
        if (!ground.query(x, z, probeY, hit) || !START_SURFACES.has(hit.surface)) return clean;
      }
    }
    clean = Math.min(runM, d);
  }
  return runM;
}
function startPose(track, ground, s, lateral, aimLateral, lo, hi, footprint, runM) {
  const tangent = track.getSampleAtDistance(s).tangent;
  const [x0, z0] = pointAcross(track, s, lateral);
  const alongRoad = { x: x0, z: z0, yawRad: Math.atan2(tangent.x, tangent.z), lateral };
  if (!ground || !(runM > 0)) return alongRoad;
  const hit = createGroundHit();
  const run = (pose) => straightRunOnAsphaltM(track, ground, hit, s, pose, footprint, runM);
  if (run(alongRoad) >= runM) return alongRoad;
  const [ax, az] = pointAcross(track, s + runM, aimLateral(s + runM));
  const toCentre = lateral > 0 ? -1 : 1;
  for (let k = 0; k * START_LATERAL_STEP_M <= START_MAX_SHIFT_M + 1e-9; k++) {
    for (const side of k === 0 ? [0] : [toCentre, -toCentre]) {
      const lat = lateral + side * k * START_LATERAL_STEP_M;
      if (k > 0 && (lat < lo || lat > hi)) continue;
      const [x, z] = pointAcross(track, s, lat);
      const pose = { x, z, yawRad: Math.atan2(ax - x, az - z), lateral: lat };
      const turn = pose.yawRad - alongRoad.yawRad;
      if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > START_MAX_TURN_RAD) continue;
      if (run(pose) >= runM) return pose;
    }
  }
  return alongRoad;
}
var FLYING_SLOT_SPACING_M = 28;
var ROLLING_START_PACE_MS = 160 / 3.6;
var ROLLING_SLOT_MAX_CURVATURE = 0.03;
var ROLLING_START_LAT_G = 1;
function rollingStartSlots(track, start, count) {
  const L = track.totalLengthM;
  const wrap2 = (s2) => (s2 % L + L) % L;
  const curved = (s2) => {
    for (let d = -10; d <= 10; d += 5) if (Math.abs(track.getSampleAtDistance(wrap2(s2 + d)).curvature) > ROLLING_SLOT_MAX_CURVATURE) return true;
    return false;
  };
  const slots = [];
  let s = start.s;
  for (let slot = 0; slot < count; slot++) {
    if (slot > 0) {
      s -= FLYING_SLOT_SPACING_M;
      for (let back = 0; back < 120 && start.s - s < L / 2 && curved(s); back += 5) s -= 5;
    }
    slots.push(wrap2(s));
  }
  return slots;
}
function rollingStartSpeedMs(track, start, fieldSize, spotSpeedMs, cornerExitMs) {
  const L = track.totalLengthM;
  let speed = ROLLING_START_PACE_MS;
  for (const s of rollingStartSlots(track, start, fieldSize)) {
    const sample = track.getSampleAtDistance(s);
    speed = Math.min(speed, spotSpeedMs(s), 0.9 * sample.optimalSpeedKmh / 3.6);
    speed = Math.min(speed, Math.sqrt(ROLLING_START_LAT_G * 9.81 / Math.max(1e-4, Math.abs(sample.curvature))));
    if (start.cornerS !== null) {
      const d = ((s - start.cornerS + L / 2) % L + L) % L - L / 2;
      speed = Math.min(speed, flyingExitSpeedMs(cornerExitMs, d));
    }
  }
  return speed;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/track-occupancy.ts
import * as THREE3 from "three";
var KERB_INNER_M = KERB_PROFILE_L[0];
var KERB_OUTER_M = KERB_PROFILE_L[KERB_PROFILE_L.length - 1];
var BRAKE_REACTION_S = 0.1;
var BRAKE_WARNING_S = 0.6;
function evaluateDynamicBrakingUrgency(track, carS, carSpeedMs, markerS, guide) {
  const totalLen = track.totalLengthM;
  const deltaS = (markerS - carS + totalLen) % totalLen;
  if (deltaS > 260) {
    if (guide) {
      const n = guide.brakingZone.length;
      return guide.brakingZone[Math.round((markerS % totalLen + totalLen) % totalLen / (totalLen / n)) % n];
    }
    return THREE3.MathUtils.clamp(track.getSampleAtDistance(markerS).brakingZone, 0, 1);
  }
  const envelopeAt2 = (s) => {
    if (guide) return sampleProfile(guide.brakeEnvelopeMs, s, totalLen);
    const sp = track.getSampleAtDistance((s % totalLen + totalLen) % totalLen);
    return (sp.brakeLimitKmh ?? sp.optimalSpeedKmh) / 3.6;
  };
  const v = carSpeedMs;
  const sRed = markerS + v * BRAKE_REACTION_S;
  if (v > envelopeAt2(sRed) + 0.5) return 1;
  const warnDist = v * BRAKE_WARNING_S;
  for (let d = 5; d <= warnDist; d += 5) {
    if (v > envelopeAt2(sRed + d) + 0.5) return 0.35 + 0.6 * (1 - d / warnDist);
  }
  return 0;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/F12026CarConfig.ts
function suspensionSupportsHeave(type) {
  return type === "SuspensionType_DoubleWishbone" || type === "SuspensionType_DoubleWishboneCoilover";
}
function turboSteadyBoost(turbo, rpm) {
  return Math.min(turbo.maxBoost, turbo.maxBoost * Math.max(0, rpm / turbo.referenceRpm) ** turbo.gamma);
}
var DEFAULT_FRICTION_LIMIT_ANGLE_DEG = 7.5;
function compoundData(config, compound2) {
  const data = config.tyreCompounds[compound2];
  if (!data) throw new Error(`${config.screenName} has no ${compound2}`);
  return data;
}
function deriveRainCompound(base, kind, tyre_compound, name, f1Pack = false) {
  const th = base.thermalData;
  const peakC = 0.5 * (th.optimalTempC[0] + th.optimalTempC[1]);
  const traits = f1Pack ? f1RainTraits(kind, peakC) : WET_TYRE_TRAITS[kind];
  const k = traits.dryGrip;
  const tread = kind === "wet" ? 1.1 : 1.05;
  const angle = kind === "wet" ? 1.12 : 1.06;
  const slipRatioScale = kind === "wet" ? 1.12 : 1.06;
  const scaleLut = (lut) => lut?.map(([fz, mu]) => [fz, Number((mu * k).toFixed(4))]);
  const scaleModel = (m) => {
    if (!m) return {};
    const out = { ...m };
    if (m.Dy0 !== void 0) out.Dy0 = m.Dy0 * k;
    if (m.Dx0 !== void 0) out.Dx0 = m.Dx0 * k;
    if (m.dyCurve) out.dyCurve = scaleLut(m.dyCurve);
    if (m.dxCurve) out.dxCurve = scaleLut(m.dxCurve);
    if (m.relaxationLengthX !== void 0) out.relaxationLengthX = m.relaxationLengthX * tread;
    if (m.relaxationLengthY !== void 0) out.relaxationLengthY = m.relaxationLengthY * tread;
    if (m.friction_limit_angle) out.friction_limit_angle = m.friction_limit_angle * angle;
    if (m.slip_ratio_limit) out.slip_ratio_limit = m.slip_ratio_limit * slipRatioScale;
    return out;
  };
  const thermalPerformanceCurve = f1Pack ? F1_RAIN_TYRE_PACK[kind].thermalCurve : th.thermalPerformanceCurve.map(([t, g]) => {
    const over = Math.max(0, t - peakC);
    const loss = (1 - g) * (1 + 2 * Math.min(1, over / 40));
    return [t + traits.tempShiftC, Number(Math.max(0.5, 1 - loss).toFixed(4))];
  });
  const model = { ...base.modelData, ...scaleModel(base.modelData) };
  model.falloff_level = Math.min(0.95, base.modelData.falloff_level + (kind === "wet" ? 0.06 : 0.04));
  model.falloff_slope = kind === "wet" ? 1.5 : 1.8;
  return {
    ...base,
    name,
    shortName: kind === "wet" ? "W" : "I",
    tyre_compound,
    wetTraits: traits,
    modelData: model,
    thermalData: {
      ...th,
      thermalPerformanceCurve,
      optimalTempC: [th.optimalTempC[0] + traits.tempShiftC, th.optimalTempC[1] + traits.tempShiftC]
    },
    pressureData: { ...base.pressureData, coldRefC: base.pressureData.coldRefC + 0.55 * traits.tempShiftC },
    rearOverride: base.rearOverride ? { ...base.rearOverride, modelData: scaleModel(base.rearOverride.modelData) } : void 0
  };
}
var F12026_DRIVELINE_EFFICIENCY = 0.93;
var REF_WHEEL_TORQUE = [
  [0, 46.681],
  [870, 46.681],
  [1740, 82.725],
  [2610, 106.647],
  [3480, 117.457],
  [4350, 133.481],
  [5220, 145.937],
  [6090, 152.378],
  [6960, 156.473],
  [7830, 161.383],
  [8700, 166.622],
  [9570, 170.113],
  [10440, 168.304],
  [11310, 158.036],
  [12180, 143.065],
  [13050, 125.964]
];
var F12026_TURBO = {
  maxBoost: 1.12,
  referenceRpm: 3700,
  gamma: 1.5,
  spoolUpS: 0.25,
  spoolRefRpm: 1e4,
  spoolDownS: 1.5,
  displayMaxBoostBar: 2.5
};
var refBoost = (rpm) => turboSteadyBoost(F12026_TURBO, rpm);
var ICE_POWER_CURVE = REF_WHEEL_TORQUE.filter(([rpm]) => rpm > 0).map(([rpm, nm]) => [
  rpm,
  nm * (1 + refBoost(rpm)) / F12026_DRIVELINE_EFFICIENCY * rpm * (Math.PI / 30) / 1e3
]);
var F12026_ENGINE = {
  powerCurve: ICE_POWER_CURVE,
  // COAST_REF 120 Nm at 11 000 rpm, linear [ref_engine.ini]
  coastCurve: [
    [0, 0],
    [11e3, 120],
    [13050, 142.4]
  ],
  // Linear pedal [ref_throttle.lut]
  throttleResponseCurve: [
    [0, 0],
    [1, 1]
  ],
  // Drive-by-wire barrels at the trumpets: actuator ≈ 20 ms and a small plenum, so ≈ 30 ms opening; with the crank
  // revolution that is 90 % of a torque step in ≈ 85 ms at 9000 rpm. Closing 20 ms: the overrun fuel cut takes the torque
  // off before the plenum empties [est]
  torqueResponseS: { rise: 0.03, fall: 0.02 },
  wetPedalMap: true,
  turbo: F12026_TURBO,
  // MINIMUM / INERTIA [ref_engine.ini]
  idleRpm: 3700,
  inertia: 0.0729,
  // LIMITER_HZ 25: half a 40 ms cycle cut [derived]
  limiterCutS: 0.02
};
function mgukCrankTorqueLut(maxW, maxCrankNm) {
  const pts = [[0, maxCrankNm]];
  const kneeRpm = maxW / maxCrankNm * (60 / (2 * Math.PI));
  pts.push([kneeRpm, maxCrankNm]);
  for (let rpm = 2500; rpm <= 15e3; rpm += 1250) {
    if (rpm <= kneeRpm) continue;
    pts.push([rpm, maxW / (rpm * (2 * Math.PI / 60))]);
  }
  return pts;
}
var ERS_MAX_DEPLOY_W = 35e4;
var F12026_ERS = {
  // 495 Nm at the crank to 6000 rpm, then ≈346.5 kW [ref_kers_torque.lut]
  torqueLut: [
    [0, 0],
    [1e3, 495],
    [6e3, 495],
    [7e3, 472.68],
    [8e3, 413.6],
    [9e3, 367.64],
    [1e4, 330.88],
    [11500, 287.72],
    [12500, 264.7],
    [13500, 245.1],
    [15e3, 220.59]
  ],
  // Harvest as strong as the deploy: 350 kW on the same 495 Nm [spec]
  coastLut: mgukCrankTorqueLut(ERS_MAX_DEPLOY_W, 495),
  ERS_MAX_DEPLOY: ERS_MAX_DEPLOY_W,
  maxHarvestW: 35e4,
  ERS_MAX_CHARGE: 4e6,
  // MAX_KJ_PER_LAP 9000 [ref_ers.ini]; 8.5 MJ harvest a lap [spec]
  deployPerLapJ: 9e6,
  harvestPerLapJ: 85e5,
  deployEfficiency: 0.95,
  harvestEfficiency: 0.92,
  liftThrottle: 0.15,
  topGearLiftHarvestW: 9e4,
  // Every delivery map scales 1st–3rd down [ref_ers*_gear.lut]
  deployVsGear: [
    [0, 0],
    [1, 0.333],
    [2, 0.666],
    [3, 0.9],
    [4, 1],
    [8, 1]
  ]
};
var REF_DEPLOY_BALANCED = [
  [0, 0],
  [75, 0],
  [170, 0.285],
  [275, 0.25],
  [285, 0]
];
var REF_DEPLOY_LOW_SPEED = [
  [0, 0],
  [75, 0],
  [170, 0.285],
  [260, 0.25],
  [270, 0]
];
var REF_DEPLOY_OVERRIDE = [
  [0, 0],
  [50, 1],
  [300, 1],
  [320, 0.7143],
  [340, 0.4286]
];
var F12026_PERFORMANCE_MODES = {
  // Override (the push button / boost) [ref_ctrl_ers_5.ini]
  PSH: {
    performance_mode_name: "PSH",
    deployFraction: 1,
    deployVsSpeed: REF_DEPLOY_OVERRIDE,
    socFloor: 0,
    brakeHarvestScale: 1,
    liftHarvestScale: 1,
    topGearClipHarvestW: 0,
    partThrottleHarvestW: 0,
    coastTorqueScale: 1,
    ebbOffset: 0
  },
  // Balanced, the mod's default delivery [ref_ctrl_ers_2.ini, ers.ini DEFAULT_CONTROLLER=2]
  RAC: {
    performance_mode_name: "RAC",
    deployFraction: 1,
    deployVsSpeed: REF_DEPLOY_BALANCED,
    socFloor: 0.2,
    brakeHarvestScale: 1,
    liftHarvestScale: 1,
    topGearClipHarvestW: 0,
    partThrottleHarvestW: 0,
    coastTorqueScale: 1,
    ebbOffset: 1
  },
  // Low speed [ref_ctrl_ers_1.ini]
  BAL: {
    performance_mode_name: "BAL",
    deployFraction: 1,
    deployVsSpeed: REF_DEPLOY_LOW_SPEED,
    socFloor: 0.4,
    brakeHarvestScale: 1,
    liftHarvestScale: 1,
    topGearClipHarvestW: 6e4,
    partThrottleHarvestW: 2e4,
    coastTorqueScale: 1,
    ebbOffset: 0
  },
  LIC: {
    performance_mode_name: "LIC",
    deployFraction: 1,
    deployVsSpeed: REF_DEPLOY_LOW_SPEED,
    socFloor: 0.2,
    brakeHarvestScale: 1,
    liftHarvestScale: 0.3,
    topGearClipHarvestW: 0,
    partThrottleHarvestW: 0,
    coastTorqueScale: 0.35,
    ebbOffset: 0
  },
  // No deploy [ref_ctrl_ers_0.ini]
  CHR: {
    performance_mode_name: "CHR",
    deployFraction: 0,
    deployVsSpeed: REF_DEPLOY_BALANCED,
    socFloor: 0,
    brakeHarvestScale: 1,
    liftHarvestScale: 1,
    topGearClipHarvestW: 12e4,
    partThrottleHarvestW: 8e4,
    coastTorqueScale: 1.15,
    ebbOffset: 0
  }
};
var F12026_GEARBOX = {
  ratios: [16.4, 11.86, 10.15, 8.63, 7.26, 6.25, 5.46, 4.76],
  reverse: 16.4,
  finalDrive: 1,
  // CHANGE_UP_TIME 5 ms / CHANGE_DN_TIME 16 ms [ref_drivetrain.ini]: one torque dip in between [derived]
  shiftTimeS: 0.01,
  shiftTorqueFraction: 0.85,
  // The control unit manages the up-shift: the drive is away for 20 ms and the engine meets the new gear at the wheels'
  // speed [est]
  upshiftCutS: 0.02,
  efficiency: F12026_DRIVELINE_EFFICIENCY,
  gears: {
    // LIMITER [ref_engine.ini], AUTO_SHIFTER UP / DOWN [ref_drivetrain.ini]
    redline_rpm: 13050,
    upshift_rpm: 11700,
    downshift_rpm: 9360
  }
};
var F12026_CLUTCH = {
  // The mod's 631 Nm carries only the ICE; ours also carries the crank-mounted MGU-K (388 + 495 Nm) [est]
  maxTorqueNm: 900,
  // Auto-clutch MIN_RPM / MAX_RPM [ref_drivetrain.ini]
  biteRpm: 2800,
  lockRpm: 4e3
};
var F12026_DIFFERENTIAL = {
  type: "LSD_Ramp",
  settings: {
    power: 4 / 11,
    coast: 4 / 11,
    preload: 15,
    friction_faces: 1,
    power_ramp_deg: 45,
    coast_ramp_deg: 45
  },
  // Titanium tube ≈ 40 / 30 mm × 0.45 m between the CV joints (G 44 GPa): GJ/L ≈ 17 kNm/rad, ≈ 13 kNm/rad with the two
  // joints in series, ≈ 11° of twist at the ≈ 2.5 kNm a rear tyre takes at low speed; shuffle 5.8 Hz in 1st, 20 Hz in 8th.
  // Damping: 10 % of critical for a wheel on its own shaft (√(k/I_w) ≈ 13 Hz; CV-joint and bearing friction) [est]
  halfshaft: { stiffnessNmPerRad: 13e3, dampingNmsPerRad: 33 },
  coastBraking: 2 / 11,
  threePhase: true,
  diffEntryLevel: 3,
  diffMidLevel: 5,
  diffExitLevel: 5,
  hiSpdSwitchKmh: 250
};
var F12026_BRAKES = {
  maxTorqueNm: 5200,
  front_bias: 0.55,
  ebbStep: 5e-3,
  migration: { amount: 0.02, rampStart: 0.5 }
};
var damper = (slow_bump, fast_bump, slow_rebound, fast_rebound) => ({
  slow_bump,
  fast_bump,
  slow_rebound,
  fast_rebound
});
var NO_DAMPER = damper(0, 0, 0, 0);
var F12026_SUSPENSIONS = {
  front: {
    type: "SuspensionType_DoubleWishbone",
    actuation: "pull_rod",
    staticCamber: -3.6,
    camberGainKinematic: -18,
    springs: { wheel_rate: 16e4, helper_rate: 0, helper_range: 0 },
    // Stiffer packer: the extra downforce held off the plank at 320 km/h [est]
    heave: { rate: 25e4, gap: 0, packerGap: 5e-3, packerRate: 3e5 },
    bumpStop: { range: 0.031, rate: 5e4, progression: 11e6 },
    droopTravel: 0.03,
    rollCentreHeight: 0.045,
    arb: 12e4,
    // Inner pickup heights (each wishbone and the rack moved as a whole) set so the solved geometry gives the RC and
    // camber gain above; the side view (≈ 22 % anti-dive) and the uprights are as before [derived]
    hardpoints: [
      [0.7198, 0.1286, 0],
      [0.7198, 0.1256, -0.375],
      [0.75, -0.052, 0.05],
      [0.75, -0.0476, -0.4],
      [0.1749, 0.1925, -0.0356],
      [0.135, -0.0225, -83e-4],
      [0.7198, 0.1317, 0.08],
      [0.1749, 0.1925, 0.06]
    ]
  },
  rear: {
    type: "SuspensionType_DoubleWishbone",
    actuation: "pull_rod",
    staticCamber: -1.4,
    camberGainKinematic: -14,
    springs: { wheel_rate: 14e4, helper_rate: 0, helper_range: 0 },
    heave: { rate: 12e4, gap: 0, packerGap: 0.05, packerRate: 15e4 },
    bumpStop: { range: 0.053, rate: 5e4, progression: 11e6 },
    droopTravel: 0.04,
    rollCentreHeight: 0.08,
    arb: 45e3,
    // As the front: inner pickup heights for the RC and camber gain above, side view and uprights as before [derived]
    hardpoints: [
      [0.6847, 0.1729, 0.42],
      [0.6847, 0.185, -0.05],
      [0.6887, 0.0227, 0.45],
      [0.6887, 0.0286, -0.05],
      [0.2483, 0.1925, 0],
      [0.2299, 0.0175, 0],
      [0.6847, 0.1851, -0.125],
      [0.2483, 0.1925, -0.125]
    ]
  },
  // Corner and heave dampers, 0.05 m/s knees
  dampers_controller: {
    front: {
      base: damper(5e3, 2500, 6e3, 3e3),
      heave: damper(2e3, 1e3, 2200, 1100),
      roll: NO_DAMPER,
      pitch: NO_DAMPER,
      fastThresholdMs: 0.05
    },
    rear: {
      base: damper(7e3, 4500, 9e3, 6500),
      heave: damper(2500, 1500, 3500, 2500),
      roll: NO_DAMPER,
      pitch: NO_DAMPER,
      fastThresholdMs: 0.05
    }
  }
};
var F12026_AERO = {
  front_lift: 0,
  rear_lift: 0,
  drag: 0,
  // No dragCentreY: the map's drag stays through the CG. Its balance table is a front/rear axle split, the way tunnel
  // and CFD balances are quoted, and an axle split already holds the drag's pitching moment (the drag acts ≈ 0.45 m up,
  // 0.18 m above the CG, which unloads the front by ≈ 1.1 points of the downforce at any speed); the source map applies
  // its drag at the reference point, and this table (with its −1.5 pt) is tuned that way. Raising the drag here would
  // count that moment twice
  wings: [
    {
      // Offset vs the 30° reference angle, set at 25° [ref_aero.ini WING_0, CL_FW_AOA.lut / CD_FW_AOA.lut]
      name: "FRONT_WING",
      area: 1,
      positionZ: 2.543,
      angleDeg: 25,
      heightRef: "front",
      lutAOA_CL: [
        [10, -0.354],
        [20, -0.177],
        [30, 0]
      ],
      lutAOA_CD: [
        [10, -0.078],
        [20, -0.039],
        [30, 0]
      ],
      lutGH_CL_mult: [[0, 1]],
      lutGH_CD_mult: [[0, 1]]
    },
    {
      // Offset vs the 20° reference angle, set at 15° [ref_aero.ini WING_1, CL_RW_AOA.lut / CD_RW_AOA.lut]
      name: "REAR_WING",
      area: 1,
      positionZ: -1.739,
      angleDeg: 15,
      heightRef: "rear",
      lutAOA_CL: [
        [0, -0.456],
        [10, -0.228],
        [20, 0]
      ],
      lutAOA_CD: [
        [0, -0.21],
        [10, -0.105],
        [20, 0]
      ],
      lutGH_CL_mult: [[0, 1]],
      lutGH_CD_mult: [[0, 1]]
    }
  ],
  rhMap: {
    // ×1.10 on the reference map: in-corner CL·A 4.5–5.05 m², a 2026 car's level [est]
    clA: 5.7,
    cdA: 1.216,
    frontPickupY: -0.243,
    rearPickupY: -0.219,
    rearRh: [-0.05, 0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07],
    frontRh: [-0.05, 0, 5e-3, 0.01, 0.015, 0.02, 0.025, 0.03],
    // [ref_MAP_CL_RH.2Dlut]
    cl: [
      [0.923, 0.923, 0.894, 0.867, 0.84, 0.812, 0.784, 0.757],
      [0.923, 0.923, 0.894, 0.867, 0.84, 0.812, 0.784, 0.757],
      [0.963, 0.963, 0.935, 0.908, 0.88, 0.853, 0.825, 0.797],
      [0.989, 0.989, 0.961, 0.934, 0.906, 0.878, 0.851, 0.823],
      [1, 1, 0.971, 0.945, 0.917, 0.889, 0.862, 0.834],
      [0.996, 0.996, 0.967, 0.941, 0.913, 0.885, 0.858, 0.83],
      [0.977, 0.977, 0.948, 0.922, 0.894, 0.866, 0.839, 0.811],
      [0.943, 0.943, 0.915, 0.888, 0.86, 0.832, 0.805, 0.777],
      [0.894, 0.894, 0.866, 0.839, 0.811, 0.784, 0.756, 0.728]
    ],
    // [ref_MAP_CD_RH.2Dlut]
    cd: [
      [0.923, 0.923, 0.934, 0.945, 0.956, 0.967, 0.978, 0.989],
      [0.923, 0.923, 0.934, 0.945, 0.956, 0.967, 0.978, 0.989],
      [0.932, 0.932, 0.941, 0.951, 0.96, 0.97, 0.979, 0.989],
      [0.942, 0.942, 0.949, 0.957, 0.965, 0.973, 0.981, 0.989],
      [0.952, 0.952, 0.958, 0.965, 0.971, 0.977, 0.984, 0.99],
      [0.963, 0.963, 0.968, 0.973, 0.977, 0.982, 0.987, 0.992],
      [0.975, 0.975, 0.978, 0.981, 0.984, 0.987, 0.991, 0.994],
      [0.987, 0.987, 0.989, 0.99, 0.992, 0.993, 0.995, 0.997],
      [1, 1, 1, 1, 1, 1, 1, 1]
    ],
    // [ref_MAP_BALANCE_RH.2Dlut] − 1.5 pt everywhere: ≈ 44.5 % front at 250 km/h, just behind the 45.5 % weight, so a
    // quick turn-in at the limit at speed no longer spins the car (step steer to 100 % of the limit at 250 km/h) [est]
    balance: [
      [0.45, 0.45, 0.435, 0.42, 0.405, 0.39, 0.375, 0.36],
      [0.45, 0.45, 0.435, 0.42, 0.405, 0.39, 0.375, 0.36],
      [0.456, 0.456, 0.441, 0.426, 0.412, 0.397, 0.382, 0.367],
      [0.465, 0.465, 0.45, 0.436, 0.421, 0.406, 0.392, 0.377],
      [0.477, 0.477, 0.463, 0.448, 0.434, 0.419, 0.405, 0.39],
      [0.492, 0.492, 0.478, 0.463, 0.449, 0.435, 0.42, 0.406],
      [0.51, 0.51, 0.496, 0.482, 0.468, 0.453, 0.439, 0.425],
      [0.531, 0.531, 0.517, 0.503, 0.489, 0.475, 0.461, 0.447],
      [0.555, 0.555, 0.541, 0.527, 0.514, 0.5, 0.486, 0.472]
    ],
    // [ref_MAP_ROLL_* / MAP_YAW_*.lut]
    rollCl: [
      [-3, 0.94],
      [0, 1],
      [3, 0.94]
    ],
    rollCd: [
      [-3, 0.972],
      [0, 1],
      [3, 0.972]
    ],
    rollBalance: [
      [-3, 2e-3],
      [0, 0],
      [3, 2e-3]
    ],
    yawCl: [
      [-30, 0.69],
      [-25, 0.93],
      [-5, 0.996],
      [0, 1],
      [5, 0.996],
      [25, 0.93],
      [30, 0.69]
    ],
    yawCd: [
      [-30, 1.11],
      [-25, 1.08],
      [-5, 1.005],
      [0, 1],
      [5, 1.005],
      [25, 1.08],
      [30, 1.11]
    ],
    yawBalance: [
      [-30, 0.025],
      [-25, 0.02],
      [-5, 1e-3],
      [0, 0],
      [5, 1e-3],
      [25, 0.02],
      [30, 0.025]
    ],
    // FRONT_FORCE_DELAY / REAR_FORCE_DELAY / DRAG_FORCE_DELAY [ref_aero.ini MAP_1]
    frontDelayS: 0.045,
    rearDelayS: 0.03,
    dragDelayS: 0.03,
    // Straight-line mode: both wings' flaps fully open [ref_aero.ini WING_9 / WING_10, CL_DRS / CD_DRS / CL_DRS2 / CD_DRS2.lut]
    activeAero: { dClAFront: -0.25, dClARear: -0.35, dCdA: -0.28 }
  },
  front_target_height: 0.027,
  rear_target_height: 0.051,
  // The plank at the front pickup's level
  floorOffsetY: -0.243,
  // The skid collider: 0.21 m below the CG, 1.6 m ahead to 1.4 m behind it, 28 mm above the front pickup
  // [ref_colliders.ini COLLIDER_0]
  plank: { y: -0.215, frontZ: 1.6, rearZ: -1.4 },
  drsTransitionS: 0.25,
  drsCloseThrottle: 0.5,
  airDensity: 1.225
};
var F1_FRONT = { width: 0.28, radius: 0.3625, rimRadius: 0.2413, verticalRateScale: 1 };
var F1_REAR = { width: 0.375, radius: 0.3625, rimRadius: 0.2413, verticalRateScale: 1 };
var rateCurve = (rate, staticPsi, perPsi) => [staticPsi, 20, 25, 28, 32].map((p) => [p, rate + perPsi * (p - staticPsi)]);
function f1Compound(tyre_compound, name, shortName, front, rear, thermalCurve, window2) {
  return {
    name,
    shortName,
    tyre_compound,
    front: F1_FRONT,
    rear: F1_REAR,
    modelData: {
      Dy0: front.dyRef,
      Dx0: front.dxRef,
      dyCurve: front.dy,
      dxCurve: front.dx,
      lsExpY: 0.72,
      lsExpX: 0.756,
      Fz0: 3460,
      // A brush tyre on the tyre data's own shape: the peak slip angle (FRICTION_LIMIT_ANGLE), its growth with load,
      // 6.9 % per Fz0 (FLEX_GAIN), and with a softer tyre (PRESSURE_FLEX_GAIN), the combined-slip exponent
      // (COMBINED_FACTOR), the longitudinal stiffness (CX_MULT) and the grip lost to sliding speed (SPEED_SENSITIVITY)
      // [ref_tyres.ini]
      curve: "brush",
      friction_limit_angle: 6.137,
      peakSlipLoadGain: 0.069,
      peakSlipPressureGain: 0.1,
      combinedExponent: 2.2,
      longStiffnessMult: 1.15,
      speedSensitivity: 1795e-6,
      // Unused by a brush tyre (the magic-formula family's stiffness law)
      pKy2: 3.2,
      // The slip the driver aids are scaled to; the drive force peaks at tan(6.137°) / 1.15 of theoretical slip, 10.3 %
      // [derived]. The source's ABS / TC limits are 0.10 [ref_electronics.ini]
      slip_ratio_limit: 0.1,
      new_combined: false,
      fx_shift_SA: 0,
      fx_scale_SA: 0,
      fy_shift_SR: 0,
      fy_scale_SR: 0,
      // FALLOFF_LEVEL / FALLOFF_SPEED [ref_tyres.ini]: 97.9 % of the grip at 1.5 × the peak slip angle, 96.3 % at 2 ×
      use_slip_falloff: true,
      falloff_level: 0.85,
      falloff_slope: 3,
      relaxationLengthX: 0.1025,
      relaxationLengthY: 0.1025,
      rollingResistance: 0.012,
      // Speed term in the proportion of a radial tyre's, f = 0.0136 + 0.40e-7·V² (V km/h; Wong, Theory of Ground
      // Vehicles): 3.8e-5 of the static value per (m/s)², so +26 % at 300 km/h [derived]
      rollingResistanceSpeedSq: 46e-8,
      verticalDamping: 396.40625,
      brakeDxMod: 0.05
    },
    thermalData: {
      thermalPerformanceCurve: thermalCurve,
      optimalTempC: window2,
      // The mod's thermal model is not this one: these are ours [est]. The carcass heats by most of the tyre's rolling
      // loss (0.012 of the load): on a race stint all four settle near 100 °C, in the compounds' windows, with the
      // pressures within a psi of their optimum (scripts/verify-tyre-thermal.ts)
      surfaceHeatCapacity: 1500,
      coreHeatCapacity: 9500,
      slipHeatShare: 0.35,
      hysteresis: 0.0107,
      surfaceToCore: 40,
      surfaceCooling: [5, 0.6],
      coreCooling: [8, 0.2],
      thermalVerticalK: -12e-4,
      thermalVerticalRefC: 100,
      // GRAIN_GAIN / GRAIN_GAMMA, BLISTER_GAIN / BLISTER_GAMMA [ref_tyres.ini]; the graining wears off as the tread slides
      tread: { grainGain: 0.125, grainGamma: 0.5, blisterGain: 0.125, blisterGamma: 0.5, wearOffWithSlip: true }
    },
    pressureData: {
      optimalPsi: 25,
      pressureSpringCurve: rateCurve(213175, 16, 11550),
      pressureGripSensitivity: 1.6,
      // 0.25 % of grip per psi off the ideal (PRESSURE_D_GAIN) [ref_tyres.ini]
      pressureGripLossPerPsi: 25e-4,
      // BLANKETS_TEMP 80 °C
      coldRefC: 80
    },
    camberData: {
      camberGain: 0.136,
      contact_camber_c1: 1,
      contact_camber_c2: 45,
      dcamber0: 1.042,
      dcamber1: -6.861,
      dcamber0_x: 0,
      dcamber1_x: -6
    },
    rearOverride: {
      modelData: {
        Dy0: rear.dyRef,
        Dx0: rear.dxRef,
        dyCurve: rear.dy,
        dxCurve: rear.dx,
        lsExpY: 0.75,
        lsExpX: 0.7875,
        Fz0: 3460,
        friction_limit_angle: 5.411,
        // The rear's own load gain and sliding-speed loss [ref_tyres.ini REAR]
        peakSlipLoadGain: 0.07,
        speedSensitivity: 1665e-6,
        pKy2: 5.2,
        relaxationLengthX: 0.1044,
        relaxationLengthY: 0.1044,
        verticalDamping: 480.925
      },
      camberData: { camberGain: 0.159, dcamber0: 1.211, dcamber1: -11.584 },
      pressureData: { optimalPsi: 24, pressureSpringCurve: rateCurve(274490, 15, 12250) }
    }
  };
}
var C3_FRONT = {
  dyRef: 1.9012,
  dxRef: 1.8816,
  dy: [[0, 2.295], [1e3, 2.18], [2e3, 2.065], [3e3, 1.949], [4e3, 1.833], [5e3, 1.7692], [6e3, 1.7082], [7e3, 1.65], [8e3, 1.5964], [9e3, 1.548], [1e4, 1.5052], [11e3, 1.4688], [12e3, 1.438], [13e3, 1.4106], [14e3, 1.3867], [15e4, 1.3633]],
  dx: [[0, 2.205], [1e3, 2.109], [2e3, 2.009], [3e3, 1.903], [4e3, 1.793], [5e3, 1.686], [6e3, 1.583], [7e3, 1.487], [8e3, 1.398], [9e3, 1.32], [1e4, 1.254], [11e3, 1.202], [12e3, 1.161], [13e3, 1.129], [14e3, 1.102], [15e4, 1.078]]
};
var C3_REAR = {
  dyRef: 1.9698,
  dxRef: 1.9502,
  dy: [[0, 2.352], [1e3, 2.24], [2e3, 2.127], [3e3, 2.013], [4e3, 1.901], [5e3, 1.8394], [6e3, 1.7802], [7e3, 1.7249], [8e3, 1.6741], [9e3, 1.628], [1e4, 1.5881], [11e3, 1.5544], [12e3, 1.5265], [13e3, 1.502], [14e3, 1.4803], [15e4, 1.4598]],
  dx: [[0, 2.254], [1e3, 2.17], [2e3, 2.078], [3e3, 1.972], [4e3, 1.862], [5e3, 1.756], [6e3, 1.657], [7e3, 1.566], [8e3, 1.484], [9e3, 1.413], [1e4, 1.352], [11e3, 1.304], [12e3, 1.266], [13e3, 1.235], [14e3, 1.209], [15e4, 1.186]]
};
var C2_FRONT = {
  dyRef: 1.8818,
  dxRef: 1.8624,
  dy: [[0, 2.271], [1e3, 2.158], [2e3, 2.044], [3e3, 1.929], [4e3, 1.815], [5e3, 1.7517], [6e3, 1.6907], [7e3, 1.6337], [8e3, 1.5807], [9e3, 1.5323], [1e4, 1.4901], [11e3, 1.4542], [12e3, 1.4234], [13e3, 1.3966], [14e3, 1.3727], [15e4, 1.3499]],
  dx: [[0, 2.183], [1e3, 2.087], [2e3, 1.988], [3e3, 1.883], [4e3, 1.775], [5e3, 1.669], [6e3, 1.567], [7e3, 1.471], [8e3, 1.384], [9e3, 1.307], [1e4, 1.242], [11e3, 1.19], [12e3, 1.149], [13e3, 1.117], [14e3, 1.091], [15e4, 1.067]]
};
var C2_REAR = {
  dyRef: 1.9497,
  dxRef: 1.9303,
  dy: [[0, 2.328], [1e3, 2.217], [2e3, 2.105], [3e3, 1.993], [4e3, 1.882], [5e3, 1.8204], [6e3, 1.7623], [7e3, 1.7076], [8e3, 1.6574], [9e3, 1.6118], [1e4, 1.5725], [11e3, 1.5389], [12e3, 1.5109], [13e3, 1.487], [14e3, 1.4653], [15e4, 1.4448]],
  dx: [[0, 2.231], [1e3, 2.148], [2e3, 2.056], [3e3, 1.952], [4e3, 1.843], [5e3, 1.738], [6e3, 1.64], [7e3, 1.55], [8e3, 1.469], [9e3, 1.398], [1e4, 1.339], [11e3, 1.291], [12e3, 1.253], [13e3, 1.222], [14e3, 1.197], [15e4, 1.174]]
};
var C1_FRONT = {
  dyRef: 1.8624,
  dxRef: 1.8432,
  dy: [[0, 2.248], [1e3, 2.135], [2e3, 2.023], [3e3, 1.909], [4e3, 1.796], [5e3, 1.7333], [6e3, 1.6735], [7e3, 1.6165], [8e3, 1.564], [9e3, 1.5167], [1e4, 1.4745], [11e3, 1.4392], [12e3, 1.409], [13e3, 1.3822], [14e3, 1.3582], [15e4, 1.336]],
  dx: [[0, 2.16], [1e3, 2.066], [2e3, 1.968], [3e3, 1.864], [4e3, 1.757], [5e3, 1.652], [6e3, 1.551], [7e3, 1.456], [8e3, 1.37], [9e3, 1.293], [1e4, 1.229], [11e3, 1.178], [12e3, 1.137], [13e3, 1.106], [14e3, 1.079], [15e4, 1.056]]
};
var C1_REAR = {
  dyRef: 1.9296,
  dxRef: 1.9104,
  dy: [[0, 2.304], [1e3, 2.194], [2e3, 2.083], [3e3, 1.972], [4e3, 1.862], [5e3, 1.8016], [6e3, 1.744], [7e3, 1.6899], [8e3, 1.6397], [9e3, 1.5947], [1e4, 1.5559], [11e3, 1.5229], [12e3, 1.4949], [13e3, 1.471], [14e3, 1.4499], [15e4, 1.4299]],
  dx: [[0, 2.208], [1e3, 2.126], [2e3, 2.035], [3e3, 1.932], [4e3, 1.824], [5e3, 1.72], [6e3, 1.623], [7e3, 1.534], [8e3, 1.454], [9e3, 1.384], [1e4, 1.325], [11e3, 1.278], [12e3, 1.24], [13e3, 1.21], [14e3, 1.184], [15e4, 1.162]]
};
var C3_TEMP = [[0, 0.905], [55, 0.9506], [75, 0.9783], [85, 0.9897], [95, 0.9973], [100, 0.9993], [105, 1], [110, 0.9993], [115, 0.9973], [125, 0.9897], [135, 0.9783], [155, 0.9506]];
var C2_TEMP = [[0, 0.9067], [60, 0.9571], [80, 0.9817], [90, 0.9914], [100, 0.9978], [105, 0.9994], [110, 1], [115, 0.9994], [120, 0.9978], [130, 0.9914], [140, 0.9817], [160, 0.9571]];
var C1_TEMP = [[0, 0.9098], [65, 0.9645], [85, 0.9854], [95, 0.9932], [105, 0.9983], [110, 0.9996], [115, 1], [120, 0.9996], [125, 0.9983], [135, 0.9932], [145, 0.9854], [165, 0.9645]];
var F1_MEDIUM = f1Compound("PhysicsTyreCompound_F1_Medium", "Medium", "M", C2_FRONT, C2_REAR, C2_TEMP, [100, 120]);
var F12026_TYRES = {
  PhysicsTyreCompound_F1_Soft: f1Compound("PhysicsTyreCompound_F1_Soft", "Soft", "S", C3_FRONT, C3_REAR, C3_TEMP, [95, 115]),
  PhysicsTyreCompound_F1_Medium: F1_MEDIUM,
  PhysicsTyreCompound_F1_Hard: f1Compound("PhysicsTyreCompound_F1_Hard", "Hard", "H", C1_FRONT, C1_REAR, C1_TEMP, [105, 125]),
  // Rain tyres on the medium's carcass [est], with the 2026 Pirelli pack's temperature curves and wear ratio
  PhysicsTyreCompound_F1_Intermediate: deriveRainCompound(F1_MEDIUM, "intermediate", "PhysicsTyreCompound_F1_Intermediate", "Intermediate", true),
  PhysicsTyreCompound_F1_Wet: deriveRainCompound(F1_MEDIUM, "wet", "PhysicsTyreCompound_F1_Wet", "Full Wet", true)
};
var F12026_MASS = 769;
var f1Box = (a, b) => F12026_MASS / 12 * (a * a + b * b);
var F12026_CAR_CONFIG = {
  screenName: "f12026-car",
  chassis: {
    // TOTALMASS (with driver, no fuel) [ref_car.ini], CG_LOCATION / WHEELBASE / TRACK [ref_suspensions.ini]
    totalMassKg: F12026_MASS,
    frontWeightFraction: 0.455,
    wheelbase: 3.382,
    trackWidthFront: 1.56,
    trackWidthRear: 1.461,
    // GRAPHICS_OFFSET puts the ground 0.27 m under the CG [ref_car.ini, derived]
    cgHeight: 0.27,
    // Equivalent box for the mass as it sits (tub, power unit, wheels), not the outside size: yaw ≈ 884 kg·m² [ref_car.ini INERTIA]
    inertia: { pitch: f1Box(0.63, 3.608), roll: f1Box(0.88, 0.63), yaw: f1Box(0.88, 3.608) },
    // HUB_MASS, ANGULAR_INERTIA [ref_suspensions.ini, tyres.ini]
    unsprungMassFront: 29,
    unsprungMassRear: 33,
    wheelInertiaFront: 1.802,
    wheelInertiaRear: 2.063,
    // STEER_LOCK 250° / STEER_RATIO 12.6 [ref_car.ini]
    maxRoadWheelDeg: 250 / 12.6,
    // A kN of lateral force puts ≈ 45 Nm on the kingpin (12 mm caster + ≈ 33 mm pneumatic trail). The all-spherical-joint
    // chain gives way to it: the rack held by the power steering (≈ 1.3 kNm/deg at the kingpin: valve torsion bar
    // times the assist) in series with a carbon / titanium tie-rod (≈ 5 kNm/deg) is ≈ 0.04 °/kN, the upright and
    // wishbones ≈ 0.01 more: 0.05 °/kN, a fifth of the bushed GT3's [est]
    steerComplianceDegPerKN: 0.05,
    // The rules allow only hydraulic assist, neither electronically controlled nor electrically powered: an engine-driven
    // pump, the same boost at any speed. Teams size it to keep the fast corners' weight with the driver: the valve opens
    // at ≈ 26 Nm at the rim (above the ≈ 24 Nm of a 2.5 g corner at 200 km/h) and reaches a light 0.45 ratio 6 Nm
    // later, so the slow hairpins and parking get the help [est]
    powerSteering: { steeringRatio: 12.6, deadbandNm: 26, rampNm: 6, maxRatio: 0.45 }
  },
  engine: F12026_ENGINE,
  ers: F12026_ERS,
  performanceModes: F12026_PERFORMANCE_MODES,
  gearbox: F12026_GEARBOX,
  clutch: F12026_CLUTCH,
  differential: F12026_DIFFERENTIAL,
  brakes: F12026_BRAKES,
  suspensions: F12026_SUSPENSIONS,
  aero: F12026_AERO,
  tyreCompounds: F12026_TYRES,
  compoundSlots: {
    soft: "PhysicsTyreCompound_F1_Soft",
    medium: "PhysicsTyreCompound_F1_Medium",
    hard: "PhysicsTyreCompound_F1_Hard",
    intermediate: "PhysicsTyreCompound_F1_Intermediate",
    wet: "PhysicsTyreCompound_F1_Wet"
  }
};

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/track-colliders.ts
import * as THREE4 from "three";
var cache2 = /* @__PURE__ */ new WeakMap();
var roadFacing = (x, z, nx, nz) => {
  const { sample, lateralOffset } = getActiveTrackData(1200).projectWorldToTrack(x, z);
  const b = sample.binormal;
  const bl = Math.hypot(b.x, b.z) || 1;
  return -Math.sign(lateralOffset) * (nx * b.x + nz * b.z) / bl > 0.5;
};
function trackColliders(root) {
  let colliders = cache2.get(root);
  if (!colliders) {
    const mesh = getActiveTrackMetadata().mesh;
    const conformSurfaces = mesh?.conformSurfaces === true;
    const ground = root.getObjectByName("Track_Collider_Road") ? TrackColliderQuery.fromTrackRoot(root, getActiveSurfaceTable(), { conformSurfaces }) : null;
    colliders = { ground, walls: TrackWallQuery.fromTrackRoot(root, mesh?.barrierMeshes, roadFacing), conformSurfaces };
    cache2.set(root, colliders);
  }
  return colliders;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/VehiclePhysics.ts
import * as THREE5 from "three";

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/ac-tyre.ts
var TYRE_CENTRIFUGAL_RADIUS_K = 86e-7;
var DEG2RAD = Math.PI / 180;
var TWO_PI = Math.PI * 2;
var WEAR_GRIP_LINEAR = 0.06;
var WEAR_GRIP_KNEE = 0.5;
var WEAR_GRIP_QUAD = 0.5;
function wearGripMultiplier(wear) {
  const w = Math.min(1, Math.max(0, wear));
  return 1 - WEAR_GRIP_LINEAR * w - WEAR_GRIP_QUAD * Math.max(0, w - WEAR_GRIP_KNEE) ** 2;
}
function tyreCentrifugalGrowthM(omegaRadS) {
  return Math.min(45e-4, TYRE_CENTRIFUGAL_RADIUS_K * Math.abs(omegaRadS));
}
function flatSpotVibrationNm(flatSpotSeverity, wheelAngleRad, omegaRadS, fz, fz0 = 3500) {
  const absVx = Math.abs(omegaRadS) * 0.36;
  if (flatSpotSeverity <= 5e-3 || absVx <= 2 || fz <= 1) return 0;
  return flatSpotSeverity * (fz / Math.max(500, fz0)) * Math.min(1, absVx / 35) * 16 * Math.sin(wheelAngleRad * 2);
}
var C_SURFACE = 2600 / 3;
var C_BULK = 14e3 / 3;
var C_CARCASS = 7e3 / 3;
var DIRT_PICKUP_PER_M = { grass: 9e-3, gravel: 0.0135, runoff: 3e-3 };
var DIRT_CLEAN_PER_M = 1 / 350;
function advanceTreadDirt(level, surface, rollSpeedMs, dt, marbleLevel = 0) {
  const v = Math.abs(rollSpeedMs);
  const lv = Number.isFinite(level) ? level : 0;
  const metres = v * dt;
  const pickup = surface === "grass" || surface === "gravel" || surface === "runoff" ? DIRT_PICKUP_PER_M[surface] : 0;
  if (pickup > 0) return Math.min(1, lv + pickup * metres);
  const target = 0.6 * Math.max(0, Math.min(1, Number.isFinite(marbleLevel) ? marbleLevel : 0));
  if (lv < target) {
    const marbles = (0.02 + v / 35 * 0.25) * target;
    return Math.min(target, lv + marbles * dt);
  }
  return Math.max(target, lv - DIRT_CLEAN_PER_M * metres);
}
var G_SURFACE_BULK = 95 / 3;
var G_BULK_CARCASS = 60 / 3;
var heatFlow = new Float64Array(9);

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/suspension-kinematics.ts
var DEG2RAD2 = Math.PI / 180;
var F1_FRONT_HARDPOINTS = LC26_CHASSIS.front.hardpoints;
var F1_REAR_HARDPOINTS = LC26_CHASSIS.rear.hardpoints;
var GT3_FRONT_HARDPOINTS = [
  [0.44, 0.098, 0.197],
  [0.44, 0.072, -0.145],
  [0.487, -0.122, 0.215],
  [0.487, -0.155, -0.155],
  [0.128, 0.135, -0.025],
  [0.098, -0.128, 0.017],
  [0.447, -0.12, 0.16],
  [0.11, -0.112, 0.14]
];
var GT3_REAR_HARDPOINTS = [
  [0.44, 0.092, 0.251],
  [0.44, 0.092, -0.123],
  [0.52, -0.125, 0.16],
  [0.52, -0.112, -0.221],
  [0.128, 0.148, 0.052],
  [0.11, -0.112, -0.055],
  [0.505, -0.109, -0.25],
  [0.11, -0.1, -0.165]
];
function buildDoubleWishboneHardpoints(rawHardpoints, isFront = true, actuation = isFront ? "pull_rod" : "push_rod", options = {}) {
  const gt3 = options.geometry === "gt3";
  const hp = rawHardpoints && rawHardpoints.length >= 6 ? rawHardpoints : gt3 ? isFront ? GT3_FRONT_HARDPOINTS : GT3_REAR_HARDPOINTS : isFront ? F1_FRONT_HARDPOINTS : F1_REAR_HARDPOINTS;
  const carSteer = hp.length >= 8 ? hp[6] : isFront ? [0.666, 0.014, -0.082] : [0.718, 8e-3, -0.075];
  const tyreSteer = hp.length >= 8 ? hp[7] : isFront ? [0.096, -9e-3, -0.074] : [0.104, 0.014, -0.072];
  const out = {
    carTopFront: hp[0],
    carTopRear: hp[1],
    carBottomFront: hp[2],
    carBottomRear: hp[3],
    tyreTop: hp[4],
    tyreBottom: hp[5],
    carSteer,
    tyreSteer,
    tieRodLengthM: Math.hypot(tyreSteer[0] - carSteer[0], tyreSteer[1] - carSteer[1], tyreSteer[2] - carSteer[2]),
    rackTravelPerSteerRad: 1,
    actuation,
    rockerProgressivityPerM: actuation === "pull_rod" ? 1.35 : 1.15,
    staticCasterTrailM: options.staticCasterTrailM ?? (gt3 ? 0.025 : 0.012)
  };
  const nudgeM = 1e-3;
  const nudged = solveCornerKinematics3D(out, 0, nudgeM, true, 0.33).wheelSteerRad;
  out.rackTravelPerSteerRad = Math.abs(nudged) > 1e-6 ? nudgeM / nudged : 0;
  return out;
}
function rotateAroundAxis(vx, vy, vz, kx, ky, kz, angleRad, out, dOut) {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const dot = kx * vx + ky * vy + kz * vz;
  const cx = ky * vz - kz * vy;
  const cy = kz * vx - kx * vz;
  const cz = kx * vy - ky * vx;
  out[0] = vx * c + cx * s + kx * dot * (1 - c);
  out[1] = vy * c + cy * s + ky * dot * (1 - c);
  out[2] = vz * c + cz * s + kz * dot * (1 - c);
  if (dOut) {
    dOut[0] = -vx * s + cx * c + kx * dot * s;
    dOut[1] = -vy * s + cy * c + ky * dot * s;
    dOut[2] = -vz * s + cz * c + kz * dot * s;
  }
}
var _rotU = [0, 0, 0];
var _rotL = [0, 0, 0];
var _dRot = [0, 0, 0];
var _dRotL = [0, 0, 0];
var _dRotU = [0, 0, 0];
var _armA = [0, 0, 0];
var _axisA = [0, 0, 0];
var _hubA = [0, 0, 0];
var _armS = [0, 0, 0];
var _spin = [0, 0, 0];
var _hub = [0, 0, 0];
function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
function rotateCosSin(vx, vy, vz, kx, ky, kz, c, s, out) {
  const dot = kx * vx + ky * vy + kz * vz;
  out[0] = vx * c + (ky * vz - kz * vy) * s + kx * dot * (1 - c);
  out[1] = vy * c + (kz * vx - kx * vz) * s + ky * dot * (1 - c);
  out[2] = vz * c + (kx * vy - ky * vx) * s + kz * dot * (1 - c);
}
function kingpinGroundTrail(botY, botZ, ky, kz, wheelCentreY, wheelCentreZ, radius) {
  const s = (wheelCentreY - radius - botY) / Math.max(0.05, ky);
  return botZ + s * kz - wheelCentreZ;
}
function createCornerKinematicsState() {
  return {
    tyreTop: [0, 0, 0],
    tyreBottom: [0, 0, 0],
    dynamicCamberDeltaRad: 0,
    uprightCamberRad: 0,
    bumpSteerToeInRad: 0,
    roadSteerRad: 0,
    wheelSteerRad: 0,
    kpiRad: 0,
    casterRad: 0,
    casterTrailM: 0,
    scrubRadiusM: 0,
    kingpinScrubM: 0,
    kingpinTrailM: 0,
    motionRatioNorm: 1,
    contactInboardPerBump: 0,
    contactForwardPerBump: 0,
    hubInboardPerBump: 0,
    hubForwardPerBump: 0,
    fvic: [1.6, 0.05],
    svicPitchSlope: 0
  };
}
function createAxleKinematicsState() {
  return {
    left: createCornerKinematicsState(),
    right: createCornerKinematicsState(),
    rollCentreHeightM: 0,
    rollCentreLatOffsetM: 0,
    antiPitchFraction: 0
  };
}
function solveCornerKinematics3D(hp, zBumpM, nominalSteerRad, isLeft, loadedRadiusM, out = createCornerKinematicsState()) {
  const z = Math.max(-0.08, Math.min(0.08, Number.isFinite(zBumpM) ? zBumpM : 0));
  const radius = Math.max(0.2, Number.isFinite(loadedRadiusM) ? loadedRadiusM : 0.33);
  const lAxX = hp.carBottomRear[0] - hp.carBottomFront[0];
  const lAxY = hp.carBottomRear[1] - hp.carBottomFront[1];
  const lAxZ = hp.carBottomRear[2] - hp.carBottomFront[2];
  const lAxLen = Math.hypot(lAxX, lAxY, lAxZ) || 1;
  const klX = lAxX / lAxLen;
  const klY = lAxY / lAxLen;
  const klZ = lAxZ / lAxLen;
  const rL0x = hp.tyreBottom[0] - hp.carBottomFront[0];
  const rL0y = hp.tyreBottom[1] - hp.carBottomFront[1];
  const rL0z = hp.tyreBottom[2] - hp.carBottomFront[2];
  const liftL = klZ * rL0x - klX * rL0z;
  const armLenL = Math.max(0.2, Math.abs(liftL));
  let thetaL = Math.sign(liftL || 1) * Math.asin(Math.max(-0.45, Math.min(0.45, z / armLenL)));
  for (let it = 0; it < 3; it++) {
    rotateAroundAxis(rL0x, rL0y, rL0z, klX, klY, klZ, thetaL, _rotL, _dRot);
    const errY = _rotL[1] - rL0y - z;
    if (Math.abs(_dRot[1]) < 1e-4) break;
    thetaL = Math.max(-0.5, Math.min(0.5, thetaL - errY / _dRot[1]));
  }
  rotateAroundAxis(rL0x, rL0y, rL0z, klX, klY, klZ, thetaL, _rotL, _dRotL);
  const botX = hp.carBottomFront[0] + _rotL[0];
  const botY = hp.carBottomFront[1] + _rotL[1];
  const botZ = hp.carBottomFront[2] + _rotL[2];
  const uAxX = hp.carTopRear[0] - hp.carTopFront[0];
  const uAxY = hp.carTopRear[1] - hp.carTopFront[1];
  const uAxZ = hp.carTopRear[2] - hp.carTopFront[2];
  const uAxLen = Math.hypot(uAxX, uAxY, uAxZ) || 1;
  const kuX = uAxX / uAxLen;
  const kuY = uAxY / uAxLen;
  const kuZ = uAxZ / uAxLen;
  const rU0x = hp.tyreTop[0] - hp.carTopFront[0];
  const rU0y = hp.tyreTop[1] - hp.carTopFront[1];
  const rU0z = hp.tyreTop[2] - hp.carTopFront[2];
  const liftU = kuZ * rU0x - kuX * rU0z;
  const armLenU = Math.max(0.18, Math.abs(liftU));
  const uprightDx0 = hp.tyreTop[0] - hp.tyreBottom[0];
  const uprightDy0 = hp.tyreTop[1] - hp.tyreBottom[1];
  const uprightDz0 = hp.tyreTop[2] - hp.tyreBottom[2];
  const uprightLenSq = uprightDx0 * uprightDx0 + uprightDy0 * uprightDy0 + uprightDz0 * uprightDz0;
  let thetaU = Math.sign(liftU || 1) * Math.asin(Math.max(-0.45, Math.min(0.45, z / armLenU)));
  for (let it = 0; it < 4; it++) {
    rotateAroundAxis(rU0x, rU0y, rU0z, kuX, kuY, kuZ, thetaU, _rotU, _dRot);
    const tx = hp.carTopFront[0] + _rotU[0] - botX;
    const ty = hp.carTopFront[1] + _rotU[1] - botY;
    const tz = hp.carTopFront[2] + _rotU[2] - botZ;
    const err = tx * tx + ty * ty + tz * tz - uprightLenSq;
    const deriv = 2 * (tx * _dRot[0] + ty * _dRot[1] + tz * _dRot[2]);
    if (Math.abs(deriv) < 1e-6) break;
    thetaU = Math.max(-0.5, Math.min(0.5, thetaU - err / deriv));
  }
  rotateAroundAxis(rU0x, rU0y, rU0z, kuX, kuY, kuZ, thetaU, _rotU, _dRotU);
  const topX = hp.carTopFront[0] + _rotU[0];
  const topY = hp.carTopFront[1] + _rotU[1];
  const topZ = hp.carTopFront[2] + _rotU[2];
  const kpi0 = Math.atan2(uprightDx0, uprightDy0);
  const kx = topX - botX;
  const ky = topY - botY;
  const kz = topZ - botZ;
  const kpiRad = Math.atan2(kx, Math.max(0.05, ky));
  const casterRad = Math.atan2(-kz, Math.max(0.05, ky));
  const wheelCenterY = botY - hp.tyreBottom[1];
  const wheelCenterZ = botZ - hp.tyreBottom[2];
  const sGround = (wheelCenterY - radius - botY) / Math.max(0.05, ky);
  const kpGroundX = botX + sGround * kx;
  const scrubRadiusM = Math.max(8e-3, Math.min(0.042, 0.022 + kpGroundX * 0.35));
  const trail = kingpinGroundTrail(botY, botZ, ky, kz, wheelCenterY, wheelCenterZ, radius);
  const trail0 = kingpinGroundTrail(hp.tyreBottom[1], hp.tyreBottom[2], uprightDy0, uprightDz0, 0, 0, radius);
  const casterTrailM = Math.max(2e-3, hp.staticCasterTrailM + Math.max(-0.015, Math.min(0.015, trail - trail0)));
  const ackermannCoeff = 0.14;
  const signedAckermann = isLeft ? nominalSteerRad * (1 + ackermannCoeff * Math.sin(nominalSteerRad)) : nominalSteerRad * (1 - ackermannCoeff * Math.sin(nominalSteerRad));
  const arcDiffX = topX - hp.tyreTop[0] - (botX - hp.tyreBottom[0]);
  const bumpSteerToeInRad = Math.max(-6e-3, Math.min(6e-3, arcDiffX * 0.12 - z * z * 0.18));
  const bumpSteerLeftRad = isLeft ? -bumpSteerToeInRad : bumpSteerToeInRad;
  const roadSteerRad = signedAckermann + bumpSteerLeftRad;
  const wishboneCamberInwardRad = -(kpiRad - kpi0);
  const casterCamberSign = isLeft ? Math.sin(roadSteerRad) : -Math.sin(roadSteerRad);
  const steerCamberInwardRad = casterRad * casterCamberSign * 0.35 + kpiRad * (1 - Math.cos(roadSteerRad)) * 0.5;
  const dynamicCamberDeltaRad = wishboneCamberInwardRad + steerCamberInwardRad;
  const uCarX = 0.5 * (hp.carTopFront[0] + hp.carTopRear[0]);
  const uCarY = 0.5 * (hp.carTopFront[1] + hp.carTopRear[1]);
  const lCarX = 0.5 * (hp.carBottomFront[0] + hp.carBottomRear[0]);
  const lCarY = 0.5 * (hp.carBottomFront[1] + hp.carBottomRear[1]);
  const slopeU = (uCarY - topY) / Math.max(0.1, uCarX - topX);
  const slopeL = (lCarY - botY) / Math.max(0.1, lCarX - botX);
  let icU = 1.6;
  let icV = 0.05;
  if (Math.abs(slopeU - slopeL) > 1e-4) {
    icU = (botY - slopeL * botX - topY + slopeU * topX) / (slopeU - slopeL);
    icV = topY + slopeU * (icU - topX);
  }
  const svSlopeU = uAxY / Math.max(0.1, Math.abs(uAxZ));
  const svSlopeL = lAxY / Math.max(0.1, Math.abs(lAxZ));
  const svicPitchSlope = 0.5 * (Math.abs(svSlopeU) + Math.abs(svSlopeL));
  const motionRatioNorm = Math.max(0.85, Math.min(1.28, 1 + hp.rockerProgressivityPerM * z));
  const k0Len = Math.sqrt(uprightLenSq) || 1;
  const k0x = uprightDx0 / k0Len;
  const k0y = uprightDy0 / k0Len;
  const k0z = uprightDz0 / k0Len;
  const kLen = Math.hypot(kx, ky, kz) || 1;
  const k1x = kx / kLen;
  const k1y = ky / kLen;
  const k1z = kz / kLen;
  let alX = k0y * k1z - k0z * k1y;
  let alY = k0z * k1x - k0x * k1z;
  let alZ = k0x * k1y - k0y * k1x;
  const alSin = Math.hypot(alX, alY, alZ);
  const alCos = k0x * k1x + k0y * k1y + k0z * k1z;
  if (alSin > 1e-12) {
    alX /= alSin;
    alY /= alSin;
    alZ /= alSin;
  } else {
    alX = 1;
    alY = 0;
    alZ = 0;
  }
  rotateCosSin(
    hp.tyreSteer[0] - hp.tyreBottom[0],
    hp.tyreSteer[1] - hp.tyreBottom[1],
    hp.tyreSteer[2] - hp.tyreBottom[2],
    alX,
    alY,
    alZ,
    alCos,
    alSin,
    _armA
  );
  const rackM = nominalSteerRad * hp.rackTravelPerSteerRad;
  const csX = hp.carSteer[0] + (isLeft ? -rackM : rackM);
  const csY = hp.carSteer[1];
  const csZ = hp.carSteer[2];
  const bcX = botX - csX;
  const bcY = botY - csY;
  const bcZ = botZ - csZ;
  const kArm = k1x * _armA[0] + k1y * _armA[1] + k1z * _armA[2];
  const kBc = k1x * bcX + k1y * bcY + k1z * bcZ;
  const pCos = bcX * _armA[0] + bcY * _armA[1] + bcZ * _armA[2] - kBc * kArm;
  const qSin = bcX * (k1y * _armA[2] - k1z * _armA[1]) + bcY * (k1z * _armA[0] - k1x * _armA[2]) + bcZ * (k1x * _armA[1] - k1y * _armA[0]);
  const armSq = _armA[0] * _armA[0] + _armA[1] * _armA[1] + _armA[2] * _armA[2];
  const rhs = 0.5 * (hp.tieRodLengthM * hp.tieRodLengthM - (bcX * bcX + bcY * bcY + bcZ * bcZ) - armSq) - kBc * kArm;
  const pq = Math.hypot(pCos, qSin);
  let psi = 0;
  if (pq > 1e-9) {
    const phase = Math.atan2(qSin, pCos);
    const spread = Math.acos(Math.max(-1, Math.min(1, rhs / pq)));
    const psiA = wrapAngle(phase + spread);
    const psiB = wrapAngle(phase - spread);
    psi = Math.abs(psiA) < Math.abs(psiB) ? psiA : psiB;
  }
  const psiCos = Math.cos(psi);
  const psiSin = Math.sin(psi);
  rotateCosSin(_armA[0], _armA[1], _armA[2], k1x, k1y, k1z, psiCos, psiSin, _armS);
  const sX = botX + _armS[0];
  const sY = botY + _armS[1];
  const sZ = botZ + _armS[2];
  rotateCosSin(1, 0, 0, alX, alY, alZ, alCos, alSin, _axisA);
  rotateCosSin(_axisA[0], _axisA[1], _axisA[2], k1x, k1y, k1z, psiCos, psiSin, _spin);
  rotateCosSin(-hp.tyreBottom[0], -hp.tyreBottom[1], -hp.tyreBottom[2], alX, alY, alZ, alCos, alSin, _hubA);
  rotateCosSin(_hubA[0], _hubA[1], _hubA[2], k1x, k1y, k1z, psiCos, psiSin, _hub);
  const wX = botX + _hub[0];
  const wY = botY + _hub[1];
  const wZ = botZ + _hub[2];
  const aX = _spin[0];
  const aY = _spin[1];
  const aZ = _spin[2];
  const uprightCamberRad = Math.asin(Math.max(-1, Math.min(1, aY)));
  const toeInRad = Math.atan2(-aZ, aX);
  const wheelSteerRad = isLeft ? -toeInRad : toeInRad;
  const gx = aY * aX;
  const gy = aY * aY - 1;
  const gz = aY * aZ;
  const gLen = Math.sqrt(Math.max(1e-9, 1 - aY * aY));
  const cpX = wX + radius * gx / gLen;
  const cpY = wY + radius * gy / gLen;
  const cpZ = wZ + radius * gz / gLen;
  const sKp = (cpY - botY) / Math.max(0.05, ky);
  const kingpinScrubM = botX + sKp * kx - cpX;
  const kingpinTrailM = botZ + sKp * kz - cpZ;
  const dBy = Math.abs(_dRotL[1]) > 1e-6 ? _dRotL[1] : 1e-6;
  const vBx = _dRotL[0] / dBy;
  const vBy = _dRotL[1] / dBy;
  const vBz = _dRotL[2] / dBy;
  const dUe = kx * _dRotU[0] + ky * _dRotU[1] + kz * _dRotU[2];
  const thetaURate = Math.abs(dUe) > 1e-9 ? (kx * vBx + ky * vBy + kz * vBz) / dUe : 0;
  const dvX = _dRotU[0] * thetaURate - vBx;
  const dvY = _dRotU[1] * thetaURate - vBy;
  const dvZ = _dRotU[2] * thetaURate - vBz;
  const kSq = kx * kx + ky * ky + kz * kz;
  let omX = (ky * dvZ - kz * dvY) / kSq;
  let omY = (kz * dvX - kx * dvZ) / kSq;
  let omZ = (kx * dvY - ky * dvX) / kSq;
  const rsX = sX - botX;
  const rsY = sY - botY;
  const rsZ = sZ - botZ;
  const tcX = sX - csX;
  const tcY = sY - csY;
  const tcZ = sZ - csZ;
  const vsX = vBx + omY * rsZ - omZ * rsY;
  const vsY = vBy + omZ * rsX - omX * rsZ;
  const vsZ = vBz + omX * rsY - omY * rsX;
  const turnDen = tcX * (k1y * rsZ - k1z * rsY) + tcY * (k1z * rsX - k1x * rsZ) + tcZ * (k1x * rsY - k1y * rsX);
  const turnRate = Math.abs(turnDen) > 1e-9 ? -(tcX * vsX + tcY * vsY + tcZ * vsZ) / turnDen : 0;
  omX += turnRate * k1x;
  omY += turnRate * k1y;
  omZ += turnRate * k1z;
  const vWx = vBx + omY * _hub[2] - omZ * _hub[1];
  const vWy = vBy + omZ * _hub[0] - omX * _hub[2];
  const vWz = vBz + omX * _hub[1] - omY * _hub[0];
  const rcX = cpX - wX;
  const rcY = cpY - wY;
  const rcZ = cpZ - wZ;
  const vCx = vWx + omY * rcZ - omZ * rcY;
  const vCz = vWz + omX * rcY - omY * rcX;
  const perHub = 1 / (Math.abs(vWy) > 0.2 ? vWy : 1);
  out.tyreTop[0] = topX;
  out.tyreTop[1] = topY;
  out.tyreTop[2] = topZ;
  out.tyreBottom[0] = botX;
  out.tyreBottom[1] = botY;
  out.tyreBottom[2] = botZ;
  out.dynamicCamberDeltaRad = dynamicCamberDeltaRad;
  out.uprightCamberRad = uprightCamberRad;
  out.bumpSteerToeInRad = bumpSteerToeInRad;
  out.roadSteerRad = roadSteerRad;
  out.wheelSteerRad = wheelSteerRad;
  out.kpiRad = kpiRad;
  out.casterRad = casterRad;
  out.casterTrailM = casterTrailM;
  out.scrubRadiusM = scrubRadiusM;
  out.kingpinScrubM = kingpinScrubM;
  out.kingpinTrailM = kingpinTrailM;
  out.motionRatioNorm = motionRatioNorm;
  out.contactInboardPerBump = vCx * perHub;
  out.contactForwardPerBump = vCz * perHub;
  out.hubInboardPerBump = vWx * perHub;
  out.hubForwardPerBump = vWz * perHub;
  out.fvic[0] = icU;
  out.fvic[1] = icV;
  out.svicPitchSlope = svicPitchSlope;
  return out;
}
function solveAxleKinematics3D(hp, zBumpLeftM, zBumpRightM, nominalSteerRad, trackWidthM, loadedRadiusLeftM, loadedRadiusRightM, out = createAxleKinematicsState()) {
  const left = solveCornerKinematics3D(hp, zBumpLeftM, nominalSteerRad, true, loadedRadiusLeftM, out.left);
  const right = solveCornerKinematics3D(hp, zBumpRightM, nominalSteerRad, false, loadedRadiusRightM, out.right);
  const halfTrack = 0.5 * trackWidthM;
  const rMean = 0.5 * (loadedRadiusLeftM + loadedRadiusRightM);
  const slopeL = (left.fvic[1] + loadedRadiusLeftM) / Math.max(0.25, left.fvic[0]);
  const slopeR = (right.fvic[1] + loadedRadiusRightM) / Math.max(0.25, right.fvic[0]);
  const denom = Math.max(0.1, slopeL + slopeR);
  const rawLatOffset = halfTrack * ((slopeR - slopeL) / denom);
  out.rollCentreLatOffsetM = Math.max(-0.18, Math.min(0.18, rawLatOffset));
  const rawHeight = 2 * halfTrack * slopeL * slopeR / denom;
  out.rollCentreHeightM = Math.max(-0.02, Math.min(rMean * 0.65, rawHeight));
  out.antiPitchFraction = 0.5 * (left.contactForwardPerBump + right.contactForwardPerBump);
  return out;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/brake-physics.ts
function padCurveAt(curve, tempC) {
  const n = curve.length;
  if (tempC <= curve[0][0]) return curve[0][1];
  if (tempC >= curve[n - 1][0]) return curve[n - 1][1];
  let i = 1;
  while (curve[i][0] < tempC) i++;
  const [x0, y0] = curve[i - 1];
  const [x1, y1] = curve[i];
  return y0 + (y1 - y0) * (tempC - x0) / (x1 - x0);
}
var STEFAN_BOLTZMANN = 5670374419e-17;
var KELVIN2 = 273.15;
function createBrakeDiscState(initialTempC = 350, compound2 = "carbon-ceramic", padCurve) {
  const s = {
    surfaceTempC: initialTempC,
    coreTempC: initialTempC,
    padGlazingFactor: 0,
    muFactor: 1
  };
  s.muFactor = evaluateBrakePadMuFactor(initialTempC, compound2, 0, padCurve);
  return s;
}
function resetBrakeDiscState(state, tempC, compound2 = "carbon-ceramic", padCurve) {
  state.surfaceTempC = tempC;
  state.coreTempC = tempC;
  state.padGlazingFactor = 0;
  state.muFactor = evaluateBrakePadMuFactor(tempC, compound2, 0, padCurve);
}
function sigmoid(x) {
  if (x >= 12) return 1;
  if (x <= -12) return 0;
  return 1 / (1 + Math.exp(-x));
}
function evaluateBrakePadMuFactor(surfaceTempC, compound2 = "carbon-ceramic", padGlazingFactor = 0, padCurve) {
  const glazePenalty = 1 - 0.15 * Math.max(0, Math.min(1, padGlazingFactor));
  if (padCurve && padCurve.length > 0) return padCurveAt(padCurve, surfaceTempC) * glazePenalty;
  if (compound2 === "carbon-ceramic") {
    const coldRamp = 0.78 + 0.22 * sigmoid((surfaceTempC - 90) / 22);
    const hotFade = 1 - 0.4 * sigmoid((surfaceTempC - 1030) / 42);
    const raw = Math.min(1, coldRamp * hotFade * 1.004);
    return Math.max(0.55, raw * glazePenalty);
  } else {
    const coldRamp = 0.78 + 0.22 * sigmoid((surfaceTempC - 48) / 14);
    const hotFade = 1 - 0.42 * sigmoid((surfaceTempC - 790) / 36);
    const raw = Math.min(1, coldRamp * hotFade * 1.003);
    return Math.max(0.55, raw * glazePenalty);
  }
}
function stepBrakeDiscThermal(state, frictionTorqueNm, wheelOmegaRadS, carSpeedMs, ambientC, dt, compound2 = "carbon-ceramic", coolingScale = 1, wetness = 0, padCurve) {
  const isCarbon = compound2 === "carbon-ceramic";
  const cSurface = isCarbon ? 1150 : 2100;
  const cCore = isCarbon ? 1450 : 3600;
  const gSurfCore = isCarbon ? 160 : 220;
  const brakePowerW = Math.max(0, frictionTorqueNm) * Math.abs(wheelOmegaRadS);
  const v = Math.abs(carSpeedMs);
  const wetSprayMult = 1 + 0.38 * Math.min(1, Math.max(0, wetness));
  const hSurf = (isCarbon ? 6 + 0.55 * v : 10 + 1.35 * v) * coolingScale * wetSprayMult;
  const hCore = (isCarbon ? 8 + 0.7 * v : 14 + 1.65 * v) * coolingScale * wetSprayMult;
  const emissivity = isCarbon ? 0.88 : 0.78;
  const discAreaM2 = isCarbon ? 0.135 : 0.165;
  const tSurfK = Math.max(250, state.surfaceTempC + KELVIN2);
  const tAmbK = Math.max(250, ambientC + KELVIN2);
  const qRadW = emissivity * STEFAN_BOLTZMANN * discAreaM2 * (tSurfK * tSurfK * tSurfK * tSurfK - tAmbK * tAmbK * tAmbK * tAmbK);
  const qCondW = gSurfCore * (state.surfaceTempC - state.coreTempC);
  const qConvSurfW = hSurf * (state.surfaceTempC - ambientC);
  const qConvCoreW = hCore * (state.coreTempC - ambientC);
  const dSurf = (0.62 * brakePowerW - qCondW - qConvSurfW - qRadW) / cSurface * dt;
  const dCore = (0.38 * brakePowerW + qCondW - qConvCoreW) / cCore * dt;
  const maxTemp = isCarbon ? 1280 : 1020;
  state.surfaceTempC = Math.max(ambientC, Math.min(maxTemp, state.surfaceTempC + dSurf));
  state.coreTempC = Math.max(ambientC, Math.min(maxTemp, state.coreTempC + dCore));
  const glazeThresholdC = isCarbon ? 980 : 750;
  if (state.surfaceTempC > glazeThresholdC && brakePowerW > 15e3) {
    const excess = (state.surfaceTempC - glazeThresholdC) / 200;
    state.padGlazingFactor = Math.min(1, state.padGlazingFactor + excess * 0.025 * dt);
  }
  state.muFactor = evaluateBrakePadMuFactor(state.surfaceTempC, compound2, state.padGlazingFactor, padCurve);
}
function computeDynamicBrakeMigration(baseFrontBias, brakePedal, migrationRange = 0.06, rampStart = 0) {
  const pedal = Math.max(0, Math.min(1, brakePedal));
  const p = rampStart > 0 ? Math.max(0, (pedal - rampStart) / Math.max(1e-6, 1 - rampStart)) : pedal;
  return Math.max(0.35, Math.min(0.75, baseFrontBias + migrationRange * p));
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/track-evolution.ts
var BASELINE_RUBBER = 0.65;
var TRACK_EVOLUTION_BASE_C = 41;
var WASH_RATE_PER_S = 1 / 1200;
var DEFAULT_TRACK_EVOLUTION_SAMPLE = {
  gripMultiplier: 1,
  marbleLevel: 0,
  rubberLevel: BASELINE_RUBBER,
  trackTempC: TRACK_EVOLUTION_BASE_C,
  trackSurfaceTempC: TRACK_EVOLUTION_BASE_C,
  grooveWetPenalty: 0
};
var OBB_MAX_SEPARATION_M = 0.25;
var NO_COLLISION = {
  collided: false,
  penetrationM: 0,
  nx: 0,
  nz: 0,
  impactSpeedMs: 0,
  contactX: 0,
  contactZ: 0,
  posDeltaA: [0, 0],
  posDeltaB: [0, 0],
  velDeltaA: [0, 0],
  velDeltaB: [0, 0],
  yawDeltaA: 0,
  yawDeltaB: 0
};
function resolveCarToCarObbCollision(A, B2, restitution = 0.22, friction = 0.28) {
  if (!(Math.abs(A.y - B2.y) <= 1.4)) return NO_COLLISION;
  const dx = B2.x - A.x;
  const dz = B2.z - A.z;
  const maxRad = A.halfLengthM + B2.halfLengthM + 0.5;
  if (!(dx * dx + dz * dz <= maxRad * maxRad)) return NO_COLLISION;
  const aFx = A.fwdX;
  const aFz = A.fwdZ;
  const aLx = A.fwdZ;
  const aLz = -A.fwdX;
  const bFx = B2.fwdX;
  const bFz = B2.fwdZ;
  const bLx = B2.fwdZ;
  const bLz = -B2.fwdX;
  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNz = 0;
  for (let i = 0; i < 4; i++) {
    let ux = i === 0 ? aFx : i === 1 ? aLx : i === 2 ? bFx : bLx;
    let uz = i === 0 ? aFz : i === 1 ? aLz : i === 2 ? bFz : bLz;
    const len = Math.hypot(ux, uz);
    if (len < 1e-6) continue;
    ux /= len;
    uz /= len;
    const projA = A.halfLengthM * Math.abs(ux * aFx + uz * aFz) + A.halfWidthM * Math.abs(ux * aLx + uz * aLz);
    const projB = B2.halfLengthM * Math.abs(ux * bFx + uz * bFz) + B2.halfWidthM * Math.abs(ux * bLx + uz * bLz);
    const centerDist = dx * ux + dz * uz;
    const overlap = projA + projB - Math.abs(centerDist);
    if (overlap <= 0) {
      return NO_COLLISION;
    }
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = centerDist >= 0 ? 1 : -1;
      bestNx = ux * sign;
      bestNz = uz * sign;
    }
  }
  const contactDistA = A.halfLengthM * Math.abs(bestNx * aFx + bestNz * aFz) + A.halfWidthM * Math.abs(bestNx * aLx + bestNz * aLz) - 0.5 * minOverlap;
  const perpX = -bestNz;
  const perpZ = bestNx;
  const extAt = A.halfLengthM * Math.abs(perpX * aFx + perpZ * aFz) + A.halfWidthM * Math.abs(perpX * aLx + perpZ * aLz);
  const extBt = B2.halfLengthM * Math.abs(perpX * bFx + perpZ * bFz) + B2.halfWidthM * Math.abs(perpX * bLx + perpZ * bLz);
  const dtCenter = dx * perpX + dz * perpZ;
  const tMin = Math.max(-extAt, dtCenter - extBt);
  const tMax = Math.min(extAt, dtCenter + extBt);
  const contactTangentA = 0.5 * (tMin + tMax);
  const cx = A.x + bestNx * contactDistA + perpX * contactTangentA;
  const cz = A.z + bestNz * contactDistA + perpZ * contactTangentA;
  const rAx = cx - A.x;
  const rAz = cz - A.z;
  const rBx = cx - B2.x;
  const rBz = cz - B2.z;
  const vpAx = A.vx + A.yawRateRadS * rAz;
  const vpAz = A.vz - A.yawRateRadS * rAx;
  const vpBx = B2.vx + B2.yawRateRadS * rBz;
  const vpBz = B2.vz - B2.yawRateRadS * rBx;
  const rvx = vpBx - vpAx;
  const rvz = vpBz - vpAz;
  const vn = rvx * bestNx + rvz * bestNz;
  const sep = Math.min(OBB_MAX_SEPARATION_M, 0.5 * minOverlap + 0.012);
  const posDeltaA = [-bestNx * sep, -bestNz * sep];
  const posDeltaB = [bestNx * sep, bestNz * sep];
  if (vn >= 0) {
    return {
      collided: true,
      penetrationM: minOverlap,
      nx: bestNx,
      nz: bestNz,
      impactSpeedMs: 0,
      contactX: cx,
      contactZ: cz,
      posDeltaA,
      posDeltaB,
      velDeltaA: [0, 0],
      velDeltaB: [0, 0],
      yawDeltaA: 0,
      yawDeltaB: 0
    };
  }
  const rnA = rAz * bestNx - rAx * bestNz;
  const rnB = rBz * bestNx - rBx * bestNz;
  const invMassA = 1 / Math.max(100, A.massKg);
  const invMassB = 1 / Math.max(100, B2.massKg);
  const invIa = 1 / Math.max(100, A.yawInertiaKgM2);
  const invIb = 1 / Math.max(100, B2.yawInertiaKgM2);
  const invEffMassN = invMassA + invMassB + rnA * rnA * invIa + rnB * rnB * invIb;
  const jn = -(1 + restitution) * vn / invEffMassN;
  let tx = rvx - vn * bestNx;
  let tz = rvz - vn * bestNz;
  const vt = Math.hypot(tx, tz);
  let jt = 0;
  if (vt > 1e-4) {
    tx /= vt;
    tz /= vt;
    const rtA = rAz * tx - rAx * tz;
    const rtB = rBz * tx - rBx * tz;
    const invEffMassT = invMassA + invMassB + rtA * rtA * invIa + rtB * rtB * invIb;
    jt = Math.max(-friction * jn, Math.min(friction * jn, -vt / invEffMassT));
  }
  const jx = jn * bestNx + jt * tx;
  const jz = jn * bestNz + jt * tz;
  const torqueYa = -(rAz * jx - rAx * jz);
  const torqueYb = rBz * jx - rBx * jz;
  return {
    collided: true,
    penetrationM: minOverlap,
    nx: bestNx,
    nz: bestNz,
    impactSpeedMs: -vn,
    contactX: cx,
    contactZ: cz,
    posDeltaA,
    posDeltaB,
    velDeltaA: [-jx * invMassA, -jz * invMassA],
    velDeltaB: [jx * invMassB, jz * invMassB],
    yawDeltaA: torqueYa * invIa,
    yawDeltaB: torqueYb * invIb
  };
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/ContactPatch.ts
var _xs = new Float64Array(5);
var _zs = new Float64Array(5);
var _hits = [createGroundHit(), createGroundHit(), createGroundHit(), createGroundHit(), createGroundHit()];
function gentler(a, b) {
  if (a > 0 && b > 0) return a < b ? a : b;
  if (a < 0 && b < 0) return a > b ? a : b;
  return 0;
}
function queryContactPatch(ground, x, z, probeY, fwdX, fwdZ, halfLength, halfWidth, tyreRadius, maxSlope, out) {
  if (ground.smooth || !(halfLength > 0) || !(halfWidth > 0)) return ground.query(x, z, probeY, out);
  const leftX = fwdZ;
  const leftZ = -fwdX;
  _xs[0] = x;
  _zs[0] = z;
  _xs[1] = x + fwdX * halfLength;
  _zs[1] = z + fwdZ * halfLength;
  _xs[2] = x - fwdX * halfLength;
  _zs[2] = z - fwdZ * halfLength;
  _xs[3] = x + leftX * halfWidth;
  _zs[3] = z + leftZ * halfWidth;
  _xs[4] = x - leftX * halfWidth;
  _zs[4] = z - leftZ * halfWidth;
  _hits[0] = out;
  let found;
  if (ground.queryMany) {
    found = ground.queryMany(_xs, _zs, 5, probeY, _hits, 1);
  } else {
    found = 0;
    for (let i = 0; i < 5; i++) if (ground.query(_xs[i], _zs[i], probeY, _hits[i])) found |= 1 << i;
  }
  if (!(found & 1)) return false;
  const hC = out.height;
  const lead = found & 2 ? _hits[1].height : NaN;
  const trail = found & 4 ? _hits[2].height : NaN;
  const left = found & 8 ? _hits[3].height : NaN;
  const right = found & 16 ? _hits[4].height : NaN;
  const dLead = lead === lead ? lead - hC : trail === trail ? hC - trail : 0;
  const dTrail = trail === trail ? trail - hC : -dLead;
  const dLeft = left === left ? left - hC : right === right ? hC - right : 0;
  const dRight = right === right ? right - hC : -dLeft;
  const sAlong0 = gentler(dLead / halfLength, -dTrail / halfLength);
  const sAcross0 = gentler(dLeft / halfWidth, -dRight / halfWidth);
  const L = Math.min(halfLength, tyreRadius);
  const cam = tyreRadius - Math.sqrt(tyreRadius * tyreRadius - L * L);
  const rLead = Math.max(-cam, dLead - sAlong0 * halfLength);
  const rTrail = Math.max(-cam, dTrail + sAlong0 * halfLength);
  const rLeft = Math.max(-cam, dLeft - sAcross0 * halfWidth);
  const rRight = Math.max(-cam, dRight + sAcross0 * halfWidth);
  out.height = hC + Math.max(0, 0.5 * (rLead + rTrail), 0.5 * (rLeft + rRight), Math.max(rLead, rTrail) - cam);
  const sAlong = sAlong0 + (rLead - rTrail) / (2 * halfLength);
  const sAcross = sAcross0 + (rLeft - rRight) / (2 * halfWidth);
  let gx = sAlong * fwdX + sAcross * leftX;
  let gz = sAlong * fwdZ + sAcross * leftZ;
  const g = Math.sqrt(gx * gx + gz * gz);
  if (g > maxSlope) {
    gx *= maxSlope / g;
    gz *= maxSlope / g;
  }
  const inv = 1 / Math.sqrt(1 + gx * gx + gz * gz);
  out.nx = -gx * inv;
  out.ny = inv;
  out.nz = -gz * inv;
  return true;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/auto-gearbox.ts
var createAutoShiftInput = () => ({
  gear: 1,
  topGear: 1,
  engineRpm: 0,
  roadRpm: 0,
  lowerGearRpm: 0,
  clutchClosed: true,
  throttle: 0,
  brake: 0,
  sinceUpshiftS: Infinity,
  sinceDownshiftS: Infinity,
  drivenGrounded: true,
  drivenSpinning: false
});
var MANUAL_OVERRIDE_S = 1;
var LIFT_THROTTLE = 0.02;
var BRAKING = 0.05;
var LIMITER_BAND_RPM = 200;
var ManualShiftOverride = class {
  dir = 0;
  gear = 0;
  timerS = 0;
  /** A manual shift in `dir` landed in `gear` */
  shifted(dir, gear) {
    this.dir = dir;
    this.gear = gear;
    this.timerS = MANUAL_OVERRIDE_S;
  }
  tick(dt) {
    this.timerS = Math.max(0, this.timerS - dt);
  }
  /** Placement, teleport, restart: no shift to honour */
  clear() {
    this.dir = 0;
    this.gear = 0;
    this.timerS = 0;
  }
  /** Whether it holds back an auto shift in `dir` this step (`needed`: one the engine needs, never held) */
  holds(dir, car, needed) {
    this.settle(car);
    if (needed || this.dir === 0 || dir === this.dir) return false;
    return dir < 0 || this.timerS > 0;
  }
  /** Ends once the gear has moved since, and for an upshift once the driver brakes or (past its second) lifts */
  settle(car) {
    if (this.dir === 0) return;
    const ended = car.gear !== this.gear || (this.dir > 0 ? car.brake > BRAKING || this.timerS <= 0 && car.throttle < LIFT_THROTTLE : this.timerS <= 0);
    if (ended) this.clear();
  }
};
function autoShift(car, schedule, override) {
  if (car.gear < 1) return 0;
  if (wantsUpshift(car, schedule)) {
    return override.holds(1, car, car.engineRpm >= schedule.limiterRpm - LIMITER_BAND_RPM) ? 0 : 1;
  }
  const down = downshiftWanted(car, schedule);
  if (down === null) return 0;
  return override.holds(-1, car, down.needed) ? 0 : -1;
}
function wantsUpshift(car, s) {
  return car.gear < car.topGear && car.engineRpm >= s.upshiftRpm && car.clutchClosed && car.brake < s.upshiftMaxBrake && // Not with the driven wheels in the air or spinning up, unless the road speed itself is at the upshift point (or
  // the box shifts through wheelspin, see `upshiftWhileSpinning`)
  car.drivenGrounded && (!car.drivenSpinning || car.roadRpm >= s.upshiftRpm || s.upshiftWhileSpinning === true);
}
function downshiftWanted(car, s) {
  if (car.gear <= 1) return null;
  const bd = s.brakeDownshift;
  if (bd && car.brake > bd.pedal && car.sinceDownshiftS > bd.gapS && car.lowerGearRpm < bd.rpm) return { needed: true };
  const braking = car.brake > BRAKING;
  const lugging = car.roadRpm < s.lugRpm;
  const offPower = braking || car.throttle < s.liftThrottle || s.downshiftHoldS !== void 0 && car.sinceUpshiftS > s.downshiftHoldS;
  if (!(lugging || car.roadRpm < s.downshiftRpm && offPower)) return null;
  if (car.lowerGearRpm >= s.upshiftRpm - s.downshiftMarginRpm) return null;
  return { needed: braking || lugging };
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/steering-torque.ts
var PATCH_HALF_WIDTH_SHARE = 0.42;
var MIN_PATCH_HALF_LENGTH_M = 5e-3;
var PATCH_TWIST_DAMPING_S = 0.03;
function contactHalfLengthM(radiusM, deflectionM) {
  const d = Math.min(Math.max(0, deflectionM), radiusM);
  return Math.sqrt(2 * radiusM * d - d * d);
}
function spinFrictionArmM(a, b) {
  const A = Math.max(MIN_PATCH_HALF_LENGTH_M, a);
  const B2 = Math.max(MIN_PATCH_HALF_LENGTH_M, b);
  const d = Math.sqrt(A * A + B2 * B2);
  return (2 * A * B2 * d + A * A * A * Math.log((B2 + d) / A) + B2 * B2 * B2 * Math.log((A + d) / B2)) / (6 * A * B2);
}
function patchTwistStiffness(cfa, cfk, sigmaY, sigmaX, a, b) {
  const A = Math.max(MIN_PATCH_HALF_LENGTH_M, a);
  const tread = cfa * (A * A + b * b) / (3 * A);
  const carcass = (cfa * A * A / Math.max(1e-3, sigmaY) + cfk * b * b / Math.max(1e-3, sigmaX)) / 3;
  return tread > 0 && carcass > 0 ? tread * carcass / (tread + carcass) : 0;
}
function stepPatchTwist(twistRad, dPsiRad, rollDistM, a, maxTwistRad) {
  const t = (twistRad + dPsiRad) / (1 + rollDistM / Math.max(MIN_PATCH_HALF_LENGTH_M, a));
  return t > maxTwistRad ? maxTwistRad : t < -maxTwistRad ? -maxTwistRad : t;
}
function kingpinMomentNm(ex, ey, ez, n, fw, lw, inboardSign, steerRad, loadedRadiusM, kin, fx, fy, fz, mz, mx) {
  const nx = n.x * ex.x + n.y * ex.y + n.z * ex.z;
  const ny = n.x * ey.x + n.y * ey.y + n.z * ey.z;
  const nz = n.x * ez.x + n.y * ez.y + n.z * ez.z;
  const fwx = fw.x * ex.x + fw.y * ex.y + fw.z * ex.z;
  const fwy = fw.x * ey.x + fw.y * ey.y + fw.z * ey.z;
  const fwz = fw.x * ez.x + fw.y * ez.y + fw.z * ez.z;
  const lwx = lw.x * ex.x + lw.y * ex.y + lw.z * ex.z;
  const lwy = lw.x * ey.x + lw.y * ey.y + lw.z * ey.z;
  const lwz = lw.x * ez.x + lw.y * ez.y + lw.z * ez.z;
  const Fx = fx * fwx + fy * lwx + fz * nx;
  const Fy = fx * fwy + fy * lwy + fz * ny;
  const Fz = fx * fwz + fy * lwz + fz * nz;
  let kx = inboardSign * Math.tan(kin.kpiRad);
  let ky = 1;
  let kz = -Math.tan(kin.casterRad);
  const kl = Math.sqrt(kx * kx + ky * ky + kz * kz);
  kx /= kl;
  ky /= kl;
  kz /= kl;
  const R = loadedRadiusM;
  const c0x = -inboardSign * kin.scrubRadiusM;
  const c0y = R;
  const c0z = -kin.casterTrailM;
  const co = Math.cos(steerRad);
  const si = Math.sin(steerRad);
  const kc = kx * c0x + ky * c0y + kz * c0z;
  const cx = c0x * co + (ky * c0z - kz * c0y) * si + kx * kc * (1 - co);
  const cy = c0y * co + (kz * c0x - kx * c0z) * si + ky * kc * (1 - co);
  const cz = c0z * co + (kx * c0y - ky * c0x) * si + kz * kc * (1 - co);
  const ks = kx;
  const sx = co + kx * ks * (1 - co);
  const sy = kz * si + ky * ks * (1 - co);
  const sz = -ky * si + kz * ks * (1 - co);
  const ns = nx * sx + ny * sy + nz * sz;
  let gx = -nx + ns * sx;
  let gy = -ny + ns * sy;
  let gz = -nz + ns * sz;
  const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  gx /= gl;
  gy /= gl;
  gz /= gl;
  const px = cx + R * gx;
  const py = cy + R * gy;
  const pz = cz + R * gz;
  const mFx = py * Fz - pz * Fy;
  const mFy = pz * Fx - px * Fz;
  const mFz = px * Fy - py * Fx;
  return mFx * kx + mFy * ky + mFz * kz + mz * (nx * kx + ny * ky + nz * kz) + mx * (fwx * kx + fwy * ky + fwz * kz);
}
function boostRatio(ps, driverNm) {
  const u = (driverNm - ps.deadbandNm) / Math.max(1e-6, ps.rampNm);
  if (u <= 0) return 0;
  return u >= 1 ? ps.maxRatio : ps.maxRatio * u * u * (3 - 2 * u);
}
function driverRackTorqueNm(rackKingpinNm, speedMs, ps) {
  if (!ps || ps.maxRatio <= 0 || rackKingpinNm === 0) return rackKingpinNm;
  let fade = 1;
  if (ps.speedFadeMs) {
    const [v0, v1] = ps.speedFadeMs;
    const u = Math.min(1, Math.max(0, (Math.abs(speedMs) - v0) / Math.max(1e-6, v1 - v0)));
    fade = 1 - u * u * (3 - 2 * u);
    if (fade <= 0) return rackKingpinNm;
  }
  const column = Math.abs(rackKingpinNm) / ps.steeringRatio;
  if (column <= ps.deadbandNm) return rackKingpinNm;
  let lo = ps.deadbandNm;
  let hi = column;
  for (let i = 0; i < 24; i++) {
    const mid = 0.5 * (lo + hi);
    if (mid * (1 + fade * boostRatio(ps, mid)) > column) hi = mid;
    else lo = mid;
  }
  return Math.sign(rackKingpinNm) * 0.5 * (lo + hi) * ps.steeringRatio;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/brush-tyre.ts
var PEAK_SLIP_GRIP_SHARE = 0.75;
var MIN_PEAK_SLIP_SHARE = 0.25;
var RELAXATION_SMALL_SLIP_FACTOR = 2;
var RELAXATION_LOAD_GAIN = 0.3;
var RELAXATION_LOAD_REF_N = 2e3;
var MIN_ROLLING_SHARE = 1e-3;
function createBrushTyre(model, tanPeakAngle, fz0) {
  const peakAngle = Math.atan(tanPeakAngle);
  const gain = model.peakSlipLoadGain ?? 0;
  return {
    tanPeak0: tanPeakAngle,
    tanPeakPerRefLoad: Math.tan((1 + gain) * peakAngle) - tanPeakAngle,
    peakLoadRefN: model.peakSlipLoadRefN ?? fz0,
    peakPressureGain: model.peakSlipPressureGain ?? 0,
    longStiffnessMult: model.longStiffnessMult ?? tanPeakAngle / Math.max(1e-3, model.slip_ratio_limit),
    exponent: model.combinedExponent && model.combinedExponent > 0 ? model.combinedExponent : 2,
    fullness: model.curveFullness ?? 0,
    falloffLevel: model.falloff_level,
    falloffSpeed: model.use_slip_falloff ? Math.max(0, model.falloff_slope) : 0,
    speedSensitivity: model.speedSensitivity ?? 0,
    relaxationLength: model.relaxationLengthY
  };
}
function brushPeakSlipTan(t, fz, grip, pressureRatio) {
  const loaded = t.tanPeak0 + (fz - t.peakLoadRefN) / t.peakLoadRefN * t.tanPeakPerRefLoad;
  const peak = loaded * (1 + PEAK_SLIP_GRIP_SHARE * (grip - 1)) / (1 + t.peakPressureGain * (pressureRatio - 1));
  return Math.max(MIN_PEAK_SLIP_SHARE * t.tanPeak0, peak);
}
function brushCurve(t, slip, peak) {
  if (slip <= peak) {
    const s = slip / peak;
    const free = 1 - s;
    return 1 - free * free * free + t.fullness * 3 * s * free * free;
  }
  if (t.falloffSpeed <= 0) return 1;
  return t.falloffLevel + (1 - t.falloffLevel) / (1 + t.falloffSpeed * (slip - peak));
}
function brushSlipStiffness(t, peak) {
  return 3 * (1 + t.fullness) / peak;
}
function brushForces(t, kappa, tanAlpha, peak, out) {
  const rolling = Math.max(MIN_ROLLING_SHARE, 1 + kappa);
  const sx = kappa / rolling;
  const sy = tanAlpha / rolling;
  const ax = Math.abs(sx);
  const ay = Math.abs(sy);
  const slip = t.exponent === 2 ? Math.hypot(ax, ay) : Math.pow(Math.pow(ax, t.exponent) + Math.pow(ay, t.exponent), 1 / t.exponent);
  out.slipNorm = slip / peak;
  if (slip < 1e-9) {
    out.fx = 0;
    out.fy = 0;
    return;
  }
  out.fx = brushCurve(t, slip, peak / t.longStiffnessMult) * sx / slip;
  out.fy = brushCurve(t, slip, peak) * sy / slip;
}
function brushRelaxationLength(t, fz, slipNorm) {
  const small = RELAXATION_SMALL_SLIP_FACTOR * t.relaxationLength * (1 + RELAXATION_LOAD_GAIN * (fz / RELAXATION_LOAD_REF_N - 1));
  const k = Math.min(1, Math.max(0, slipNorm));
  return Math.max(0.25 * t.relaxationLength, small + (t.relaxationLength - small) * k);
}
function brushSpeedGrip(t, slideMs) {
  return 1 / (1 + t.speedSensitivity * slideMs);
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/road-texture.ts
var ISO8608_N0 = 0.1;
var ROAD_GD0 = 4e-6;
var LONGEST_WAVELENGTH_M = 5;
var SHORTEST_WAVELENGTH_M = 0.2;
var BANDS = 6;
var GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
var SINC_MAX = 12;
var SINC_STEPS = 1024;
var sincTable = new Float64Array(SINC_STEPS + 2);
for (let i = 0; i <= SINC_STEPS + 1; i++) {
  const x = i * SINC_MAX / SINC_STEPS;
  sincTable[i] = x > 0 ? Math.sin(x) / x : 1;
}
function sinc(x) {
  if (x >= SINC_MAX) return Math.sin(x) / x;
  const u = x * SINC_STEPS / SINC_MAX;
  const i = u | 0;
  return sincTable[i] + (sincTable[i + 1] - sincTable[i]) * (u - i);
}
var bandK = new Float64Array(BANDS);
var bandKx = new Float64Array(BANDS);
var bandKz = new Float64Array(BANDS);
var bandAmp = new Float64Array(BANDS);
var bandPhase = new Float64Array(BANDS);
{
  const ratio = Math.pow(LONGEST_WAVELENGTH_M / SHORTEST_WAVELENGTH_M, 1 / (BANDS - 1));
  const halfBand = Math.sqrt(ratio);
  for (let i = 0; i < BANDS; i++) {
    const n = 1 / (LONGEST_WAVELENGTH_M / Math.pow(ratio, i));
    const dn = n * (halfBand - 1 / halfBand);
    const gd = ROAD_GD0 * (ISO8608_N0 / n) ** 2;
    const k = 2 * Math.PI * n;
    const heading = (i + 0.5) * GOLDEN_ANGLE;
    bandK[i] = k;
    bandKx[i] = k * Math.cos(heading);
    bandKz[i] = k * Math.sin(heading);
    bandAmp[i] = Math.sqrt(2 * gd * dn);
    bandPhase[i] = 2 * Math.PI * (i * Math.SQRT2 % 1);
  }
}
function roadTextureHeightM(worldX, worldZ, patchHalfLengthM = 0, slope) {
  let h = 0;
  let dx = 0;
  let dz = 0;
  for (let i = 0; i < BANDS; i++) {
    const amp = bandAmp[i] * sinc(bandK[i] * Math.max(0, patchHalfLengthM));
    const arg = bandKx[i] * worldX + bandKz[i] * worldZ + bandPhase[i];
    h += amp * Math.sin(arg);
    if (slope) {
      const c = amp * Math.cos(arg);
      dx += c * bandKx[i];
      dz += c * bandKz[i];
    }
  }
  if (slope) {
    slope.dhdx = dx;
    slope.dhdz = dz;
  }
  return h;
}
var ROAD_TEXTURE_RMS_M = Math.sqrt(bandAmp.reduce((s, a) => s + 0.5 * a * a, 0));

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/settle-memo.ts
var MAX_ENTRIES = 32;
var memo = /* @__PURE__ */ new Map();
var enabled = true;
var stats = { hits: 0, misses: 0, stored: 0, refused: 0 };
var TOKEN = "\0";
var identities = /* @__PURE__ */ new WeakMap();
var nextIdentity = 1;
var identity = (o) => {
  let id = identities.get(o);
  if (id === void 0) identities.set(o, id = nextIdentity++);
  return id;
};
var Unsupported = class extends Error {
};
var f64 = new Float64Array(1);
var u32 = new Uint32Array(f64.buffer);
var Hasher = class {
  a = 2166136261;
  b = 2654435769;
  shape = 2166136261;
  word(x) {
    this.a = Math.imul(this.a ^ x, 16777619);
    this.b = Math.imul(this.b ^ x >>> 16, 2246822507) ^ Math.imul(x & 65535, 3266489909);
  }
  shapeWord(x) {
    this.shape = Math.imul(this.shape ^ x, 16777619);
  }
  shapeString(s) {
    for (let i = 0; i < s.length; i++) this.shapeWord(s.charCodeAt(i));
    this.shapeWord(44);
  }
  number(v) {
    f64[0] = v;
    this.word(u32[0]);
    this.word(u32[1]);
  }
  string(s) {
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
    this.word(s.length);
  }
};
var Walker = class {
  constructor(opaque, source) {
    this.opaque = opaque;
    this.source = source;
  }
  opaque;
  source;
  seen = /* @__PURE__ */ new Map();
  n = 0;
  o = 0;
  nums = [];
  others = [];
  ids = [];
  hash = new Hasher();
  /** Numbers that lead the walk (the settle's own inputs): read like the graph's, stepped over in write mode */
  leading(values) {
    for (const v of values) {
      this.hash.shapeWord(1);
      if (this.source) this.n++;
      else {
        this.nums.push(v);
        this.hash.number(v);
      }
    }
  }
  /** Visits `parent[key]` */
  visit(parent, key) {
    const v = parent[key];
    const t = typeof v;
    if (t === "function" || t === "symbol") return;
    if (t === "number") {
      this.hash.shapeWord(1);
      if (this.source) this.put(parent, key, this.source.nums[this.n++]);
      else {
        this.nums.push(v);
        this.hash.number(v);
      }
      return;
    }
    if (t === "bigint") throw new Unsupported();
    if (v === null || t !== "object") {
      this.hash.shapeWord(2);
      if (this.source) this.put(parent, key, this.source.others[this.o++]);
      else this.leaf(v);
      return;
    }
    this.object(v);
  }
  /** Writes only what differs: most of the state (the config) is the same, and a frozen object would throw */
  put(parent, key, v) {
    if (!Object.is(parent[key], v)) parent[key] = v;
  }
  leaf(v) {
    this.others.push(v);
    if (typeof v === "string") this.hash.string(v);
    else this.hash.word(v === void 0 ? 3 : v === null ? 4 : v ? 5 : 6);
  }
  /**
   * A token in `others` for an object met before or an opaque one. Write mode only steps over it: the graph written to
   * was read first and matched the source's shape, tokens included
   */
  token(tok) {
    this.hash.shapeWord(3);
    if (this.source) this.o++;
    else this.leaf(tok);
  }
  object(v) {
    if (this.opaque.has(v)) return this.token(`${TOKEN}o${identity(v)}`);
    const at2 = this.seen.get(v);
    if (at2 !== void 0) return this.token(`${TOKEN}r${at2}`);
    this.seen.set(v, this.seen.size);
    if (!this.source) this.ids.push(identity(v));
    if (ArrayBuffer.isView(v)) {
      if (v instanceof DataView || v instanceof BigInt64Array || v instanceof BigUint64Array) throw new Unsupported();
      const a = v;
      this.hash.shapeString(Object.prototype.toString.call(v));
      this.hash.shapeWord(a.length);
      if (this.source)
        for (let i = 0; i < a.length; i++) {
          const x = this.source.nums[this.n++];
          if (!Object.is(a[i], x)) a[i] = x;
        }
      else
        for (let i = 0; i < a.length; i++) {
          this.nums.push(a[i]);
          this.hash.number(a[i]);
        }
      return;
    }
    if (Array.isArray(v)) {
      this.hash.shapeWord(91);
      this.hash.shapeWord(v.length);
      for (let i = 0; i < v.length; i++) this.visit(v, i);
      return;
    }
    if (v instanceof Map) {
      this.hash.shapeWord(77);
      this.hash.shapeWord(v.size);
      for (const [k, x] of v) {
        if (typeof k === "object" && k !== null) throw new Unsupported();
        this.hash.shapeString(String(k));
        if (x !== null && typeof x === "object") this.object(x);
        else if (typeof x !== "function") {
          throw new Unsupported();
        }
      }
      return;
    }
    const proto = Object.getPrototypeOf(v);
    if (v instanceof Set || v instanceof WeakMap || v instanceof WeakSet || v instanceof Promise || v instanceof Date || v instanceof ArrayBuffer) {
      throw new Unsupported();
    }
    this.hash.shapeString(proto?.constructor?.name ?? "");
    const rec = v;
    for (const k in rec) {
      if (!Object.prototype.hasOwnProperty.call(rec, k)) continue;
      this.hash.shapeString(k);
      this.visit(rec, k);
    }
  }
  result() {
    return {
      nums: Float64Array.from(this.nums),
      ids: Uint32Array.from(this.ids),
      others: this.others,
      shape: this.hash.shape >>> 0,
      hashA: this.hash.a >>> 0,
      hashB: this.hash.b >>> 0
    };
  }
};
var keyOf = (w) => `${w.shape}:${w.hashA}:${w.hashB}:${w.nums.length}:${w.others.length}`;
function sameWalk(a, b) {
  if (a.shape !== b.shape || a.nums.length !== b.nums.length || a.others.length !== b.others.length) return false;
  const ua = new Uint32Array(a.nums.buffer, a.nums.byteOffset, a.nums.length * 2);
  const ub = new Uint32Array(b.nums.buffer, b.nums.byteOffset, b.nums.length * 2);
  for (let i = 0; i < ua.length; i++) if (ua[i] !== ub[i]) return false;
  for (let i = 0; i < a.others.length; i++) if (!Object.is(a.others[i], b.others[i])) return false;
  return true;
}
var NO_IDS = new Uint32Array(0);
var sameIds = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
function sameTokens(a, b) {
  for (let i = 0; i < a.others.length; i++) {
    const x = a.others[i];
    const y = b.others[i];
    const tx = typeof x === "string" && x.startsWith(TOKEN);
    const ty = typeof y === "string" && y.startsWith(TOKEN);
    if ((tx || ty) && x !== y) return false;
  }
  return true;
}
function read(root, opaque, inputs) {
  try {
    const w = new Walker(opaque, null);
    w.leading(inputs);
    w.object(root);
    return w.result();
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
}
function beginSettle(car, opaque, inputs) {
  const none = { applied: false, store: () => {
  } };
  if (!enabled) return none;
  const before = read(car, opaque, inputs);
  if (!before) {
    stats.refused++;
    return none;
  }
  const key = keyOf(before);
  const hit = memo.get(key);
  if (hit && sameWalk(hit.before, before)) {
    const w = new Walker(opaque, hit.after);
    w.leading(inputs);
    w.object(car);
    memo.delete(key);
    memo.set(key, hit);
    hit.uses++;
    stats.hits++;
    return { applied: true, store: () => {
    } };
  }
  stats.misses++;
  return {
    applied: false,
    store(eventsFired) {
      if (eventsFired) {
        stats.refused++;
        return;
      }
      const after = read(car, opaque, inputs);
      if (!after || after.shape !== before.shape || after.nums.length !== before.nums.length || after.others.length !== before.others.length || !sameTokens(before, after) || !sameIds(before.ids, after.ids)) {
        stats.refused++;
        return;
      }
      memo.set(key, { before: { ...before, ids: NO_IDS }, after: { ...after, ids: NO_IDS }, uses: 0 });
      stats.stored++;
      while (memo.size > MAX_ENTRIES) {
        let drop;
        for (const [k, e] of memo) {
          if (k !== key && e.uses === 0) {
            drop = k;
            break;
          }
        }
        memo.delete(drop ?? memo.keys().next().value);
      }
    }
  };
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/VehiclePhysics.ts
var G2 = 9.81;
var DEG2RAD3 = Math.PI / 180;
var RAD2DEG3 = 180 / Math.PI;
var RPM2RADS = Math.PI / 30;
var RADS2RPM = 30 / Math.PI;
var SOLVER_ITERATIONS = 8;
var AUTO_DOWNSHIFT_HOLD_S = 1;
var AUTO_LUG_SHARE = 0.65;
var AUTO_BRAKE_DOWNSHIFT_PEDAL = 0.3;
var AUTO_BRAKE_DOWNSHIFT_GAP_S = 0.25;
var GROUND_PROBE_UP_M = 0.6;
var CONTACT_PATCH_MIN_HALF_LENGTH_M = 0.075;
var TREAD_HALF_WIDTH_SHARE = 0.42;
var ROAD_ATTITUDE_PROBE_UP_M = 1.5;
var ROAD_ATTITUDE_MAX_RAD = 0.6;
var CONTACT_MAX_SLOPE = Math.tan(ROAD_ATTITUDE_MAX_RAD);
var BLOWN_UP_SPEED_MS = 200;
var BLOWN_UP_SPIN_RADS = 40;
var STEP_CLIMB_MIN_M = 5e-4;
var DROOP_STOP_RATE = 1e6;
var DROOP_STOP_DAMP = 3e3;
var LOW_SPEED_DAMPING = 0.3;
var LOW_SPEED_FADE_MS = 4;
var ROAD_CONDUCTANCE = 30;
var BAND_TREAD_CONDUCTANCE = 2;
var BAND_CARCASS_CONDUCTANCE = 10;
var TREAD_CONDITION_RATE = 1e-6;
var GRAIN_WEAR_OFF_RATE = 5e-7;
var CAMBER_THRUST_FULL_MS = 3;
function flatSpotThumpNm(severity, rotationRad, omega, fz, sectorWear) {
  if (severity <= 5e-3) return 0;
  const n = sectorWear.length;
  let flat2 = 0;
  for (let i = 1; i < n; i++) if (sectorWear[i] > sectorWear[flat2]) flat2 = i;
  const flatRad = (flat2 + 0.5) / n * 2 * Math.PI;
  return flatSpotVibrationNm(severity, Math.PI / 4, omega, fz) * Math.cos(rotationRad - flatRad);
}
var FFB_REFERENCE_NM = 600;
var DIFF_BRAKE_PHASE = [0.02, 0.2];
var DIFF_POWER_PHASE = [0.1, 0.4];
var DIFF_TURNED_IN_DEG = [1, 6];
var DIFF_HISPD_BLEND_KMH = 20;
var AWD_THROTTLE_ENGAGE = 0.05;
var AWD_BRAKE_RELEASE = 0.1;
var FFB_SUBFRAME_MAX = 8;
var DEFAULT_FFB_MECHANICAL_TRAIL_M = 0.012;
var STEER_COMPLIANCE_TAU_S = 0.015;
var PLANK_RATE = 2e6;
var PLANK_DAMP = 2e4;
var PLANK_FRICTION = 0.35;
var PLANK_PROBE_UP_M = 0.05;
var WALL_RESTITUTION = 0.2;
var WALL_MAX_REBOUND_MS = 5;
var WALL_FRICTION = 0.5;
var WALL_MAX_DEPTH_M = 1.2;
var WALL_SKIN_M = 1e-3;
var WALL_Y_SLACK_M = 0.3;
var WALL_IMPACT_EVENT_MS = 2;
var WALL_IMPACT_HARDER_MS = 4;
var WHEEL_NAMES = ["LF", "RF", "LR", "RR"];
function springForce(deflection, s) {
  if (deflection <= 0) return 0;
  const km = s.wheel_rate;
  const kh = s.helper_rate;
  if (kh <= 0 || s.helper_range <= 0) return km * deflection;
  const ks = km * kh / (km + kh);
  const bound = s.helper_range * kh / ks;
  return deflection <= bound ? ks * deflection : ks * bound + km * (deflection - bound);
}
function springDeflectionFor(force, s) {
  if (force <= 0) return 0;
  const km = s.wheel_rate;
  const kh = s.helper_rate;
  if (kh <= 0 || s.helper_range <= 0) return force / km;
  const ks = km * kh / (km + kh);
  const bound = s.helper_range * kh / ks;
  return force <= ks * bound ? force / ks : bound + (force - ks * bound) / km;
}
function damperForce(d, v, knee, reboundKnee = knee) {
  if (v >= 0) return d.slow_bump * Math.min(v, knee) + d.fast_bump * Math.max(0, v - knee);
  return -(d.slow_rebound * Math.min(-v, reboundKnee) + d.fast_rebound * Math.max(0, -v - reboundKnee));
}
function fitMagicFormula(falloff) {
  const at3 = (C2) => Math.sin(C2 * Math.atan(3 * Math.tan(Math.PI / (2 * C2))));
  let lo = 1.0001;
  let hi = 1.99;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    if (at3(mid) > falloff) lo = mid;
    else hi = mid;
  }
  const C = 0.5 * (lo + hi);
  return { B: Math.tan(Math.PI / (2 * C)), C };
}
function rhTable(map, table, front, rear) {
  const seg = (axis, x) => {
    const n = axis.length;
    if (x <= axis[0]) return [0, 0, 0];
    if (x >= axis[n - 1]) return [n - 1, n - 1, 0];
    let i = 0;
    while (i < n - 2 && x > axis[i + 1]) i++;
    const span = axis[i + 1] - axis[i];
    return [i, i + 1, span > 0 ? (x - axis[i]) / span : 0];
  };
  const [r0, r1, tr] = seg(map.rearRh, rear);
  const [c0, c1, tc] = seg(map.frontRh, front);
  const top = table[r0][c0] + (table[r0][c1] - table[r0][c0]) * tc;
  const bot = table[r1][c0] + (table[r1][c1] - table[r1][c0]) * tc;
  return top + (bot - top) * tr;
}
function inLapWindow2(p, start, end) {
  return start <= end ? p >= start && p <= end : p >= start || p <= end;
}
function createTyreRuntime(compound2, rear = false) {
  const o = rear ? compound2.rearOverride : void 0;
  const data = o ? {
    ...compound2,
    modelData: { ...compound2.modelData, ...o.modelData },
    camberData: { ...compound2.camberData, ...o.camberData },
    pressureData: { ...compound2.pressureData, ...o.pressureData }
  } : compound2;
  const model = data.modelData;
  const fz0 = rear && o?.modelData?.Fz0 === void 0 ? model.Fz0 * (data.rear.width / data.front.width) : model.Fz0;
  const { B: B2, C } = fitMagicFormula(model.falloff_level);
  const cam = data.camberData;
  const fla = model.friction_limit_angle && model.friction_limit_angle > 0 ? model.friction_limit_angle : DEFAULT_FRICTION_LIMIT_ANGLE_DEG;
  const dyCurve = model.dyCurve ? new Lut(model.dyCurve) : null;
  return {
    data,
    thermal: new Lut(data.thermalData.thermalPerformanceCurve),
    pressureSpring: new Lut(data.pressureData.pressureSpringCurve),
    tanPeakAngle: Math.tan(fla * DEG2RAD3),
    pKy2: model.pKy2,
    peakForceY0: (dyCurve ? dyCurve.evaluate(fz0) : model.Dy0) * fz0,
    peakSlipRatio: model.slip_ratio_limit,
    B: B2,
    C,
    useFalloff: model.use_slip_falloff,
    falloffLevel: model.falloff_level,
    falloffSlope: Math.max(0, model.falloff_slope),
    camberThrustLimit: cam.contact_camber_c2 > 0 ? Math.sqrt(cam.contact_camber_c1 / (3 * cam.contact_camber_c2)) : Infinity,
    fz0,
    dyCurve,
    dxCurve: model.dxCurve ? new Lut(model.dxCurve) : null,
    brakeDxMod: model.brakeDxMod ?? 0,
    grain: tyreGrainThresholdsC(data.thermalData.optimalTempC),
    brush: model.curve === "brush" ? createBrushTyre(model, Math.tan(fla * DEG2RAD3), fz0) : null,
    peakWindowC: gripCurvePeakWindowC(data.thermalData.thermalPerformanceCurve),
    thermalSize: rear ? compound2.rear.width * compound2.rear.radius / (compound2.front.width * compound2.front.radius) : 1,
    wearCurve: data.wear ? new Lut(data.wear.curve.map(([km, pct2]) => [km, pct2 / 100])) : null,
    wearOutKm: data.wear ? data.wear.curve[data.wear.curve.length - 1][0] : 0
  };
}
function gripCurvePeakWindowC(curve) {
  let peak = 0;
  for (const [, grip] of curve) peak = Math.max(peak, grip);
  const at2 = curve.filter(([, grip]) => grip >= peak - 1e-6);
  return [at2[0][0], at2[at2.length - 1][0]];
}
var MIN_LOAD_RATIO = 0.05;
function tyrePeakMu(t, fz, axis) {
  const curve = axis === "y" ? t.dyCurve : t.dxCurve;
  if (curve) return curve.evaluate(fz);
  const m = t.data.modelData;
  const loadRef = Math.max(MIN_LOAD_RATIO, fz / t.fz0);
  return axis === "y" ? m.Dy0 * Math.pow(loadRef, m.lsExpY - 1) : m.Dx0 * Math.pow(loadRef, m.lsExpX - 1);
}
function tyreCorneringStiffnessLoadFactor(t, fz) {
  const x = Math.max(MIN_LOAD_RATIO, fz / t.fz0);
  const p2 = t.pKy2 * t.pKy2;
  return x * (p2 + 1) / (p2 + x * x);
}
function tyrePeakSlipTan(t, fz) {
  const fzL = Math.max(fz, MIN_LOAD_RATIO * t.fz0);
  return t.tanPeakAngle * tyrePeakMu(t, fzL, "y") * fzL / (t.peakForceY0 * tyreCorneringStiffnessLoadFactor(t, fzL));
}
function tyreCarcassStiffnessFactor(th, carcassC) {
  return Math.max(0.7, 1 + th.thermalVerticalK * (carcassC - th.thermalVerticalRefC));
}
function tyreGrainThresholdsC(optimalTempC) {
  const [low, high] = optimalTempC;
  return { grainBelow: low - 17, healFrom: low - 17, healTo: high + 5, blisterAbove: high + 13 };
}
function tyrePressureGrip(p, psi) {
  if (p.pressureGripLossPerPsi !== void 0) return Math.max(0.5, 1 / (1 + p.pressureGripLossPerPsi * Math.abs(psi - p.optimalPsi)));
  const dp = (psi - p.optimalPsi) / p.optimalPsi;
  return Math.max(0.5, 1 - p.pressureGripSensitivity * dp * dp);
}
function tyreSlipCurve(t, s) {
  if (t.useFalloff && s > 1) {
    const d = s - 1;
    return t.falloffLevel + (1 - t.falloffLevel) * Math.exp(-t.falloffSlope * d * d);
  }
  return Math.sin(t.C * Math.atan(t.B * s));
}
function slipCurveOverS(t, s) {
  return s > 1e-6 ? tyreSlipCurve(t, s) / s : t.B * t.C;
}
function combinedSlipForces(t, model, sx, sy, out) {
  let sxm = sx;
  let sym = sy;
  if (model.new_combined) {
    sxm = sx * (1 - model.fx_scale_SA * Math.min(1, Math.abs(sy))) + model.fx_shift_SA * sy;
    sym = sy * (1 - model.fy_scale_SR * Math.min(1, Math.abs(sx))) + model.fy_shift_SR * sx;
  }
  const fOverS = slipCurveOverS(t, Math.hypot(sxm, sym));
  out.fx = sxm * fOverS;
  out.fy = sym * fOverS;
  out.sx = sxm;
  out.sy = sym;
}
var _comb = { fx: 0, fy: 0, sx: 0, sy: 0 };
var _brush = { fx: 0, fy: 0, slipNorm: 0 };
var GRIP_TEMP_SURFACE_SHARE = 0.25;
function defaultColdPressurePsi(t) {
  const p = t.pressureData;
  if (p.setPsi !== void 0) return p.setPsi;
  const targetCoreC = 0.5 * (t.thermalData.optimalTempC[0] + t.thermalData.optimalTempC[1]);
  return Math.round(tyreGaugePressureAtTemperature(p.optimalPsi, targetCoreC, p.coldRefC) * 10) / 10;
}
var MAX_GROWTH_SPIN_RADS = 350;
var SCRUB_MAX_SLIP = 3;
var SCRUB_FULL_SPIN_RADS = 20;
var _roadSlope = { dhdx: 0, dhdz: 0 };
var _m = new THREE5.Matrix4();
var _tyreTorque = new Float64Array(4);
var _wheelInertia = new Float64Array(4);
var _wheelOmega = new Float64Array(4);
var _heatShares = new Float64Array(3);
var _brakeImpulse = new Float64Array(4);
var _ex = new THREE5.Vector3();
var _ey = new THREE5.Vector3();
var _ez = new THREE5.Vector3();
var _r = new THREE5.Vector3();
var _v = new THREE5.Vector3();
var _f = new THREE5.Vector3();
var _kpGeo = { kpiRad: 0, casterRad: 0, scrubRadiusM: 0, casterTrailM: 0 };
var _p = new THREE5.Vector3();
var _plankHit = createGroundHit();
var _wallHit = createWallHit();
var _n = new THREE5.Vector3();
var _fw = new THREE5.Vector3();
var _lw = new THREE5.Vector3();
var _w = new THREE5.Vector3();
var _tmp = new THREE5.Vector3();
var _qd = new THREE5.Quaternion();
var _qi = new THREE5.Quaternion();
var _w2 = new THREE5.Vector3();
var _rxd = new THREE5.Vector3();
var _air = new THREE5.Vector3();
var VehiclePhysics = class _VehiclePhysics {
  static FIXED_DT = 2e-3;
  static SUBSTEPS = 4;
  config;
  /** Car, driver and fuel (kg): see setFuelMass */
  totalMassKg;
  sprungMassKg;
  /** CG → front / rear axle (m) */
  cgToFrontM;
  cgToRearM;
  wheelbaseM;
  /** The wheels the engine drives (left, right): 0/1 the front pair, 2/3 the rear (`CarPhysicsConfig.drivenAxle`) */
  drivenWheels;
  /**
   * Four-wheel drive (`CarPhysicsConfig.awd`): the other axle's wheels (left, right), driven through the centre coupling
   * off `drivenWheels`' drive. null on a two-wheel-drive car
   */
  coupledWheels;
  /** Every wheel the engine drives: `drivenWheels`, then `coupledWheels` on a four-wheel-drive car */
  allDrivenWheels;
  /** The driven axles' wheel pairs: `drivenWheels`, then `coupledWheels` */
  drivenPairs;
  /** Torque the centre coupling hands the coupled axle (Nm at the axle, + forward: backwards in reverse); 0 without AWD */
  centreCouplingTorqueNm = 0;
  /** Locking torque of the coupled axle's differential (Nm); 0 without AWD */
  coupledLockTorqueNm = 0;
  /** Road-wheel angle at full lock (rad); the garage's steering ratio changes it */
  maxSteerRad;
  /** Garage: static toe per axle (rad, + = toe-in), engine braking and brake duct cooling relative to the baseline */
  staticToeRad = { front: 0, rear: 0 };
  engineBrakingScale = 1;
  brakeDuctScale = { front: 1, rear: 1 };
  /** Steering compliance (rad of road-wheel angle per N of lateral force) */
  steerComplianceRadPerN;
  ffbMechanicalTrailM;
  powerSteering;
  /** Sum / count of the per-step FFB torque since the last takeFfbAverage() */
  ffbSum = 0;
  ffbSamples = 0;
  /** 500 Hz outer-step FFB samples accumulated during step() */
  ffbSubframeSamples = [];
  /** The torque of the substeps of the outer step under way, summed, and their count: its sample is their mean */
  ffbStepSum = 0;
  ffbStepSamples = 0;
  /**
   * Commanded road-wheel angle at the last step() and its rate over that step (rad, rad/s): how fast the wheel is
   * really being turned, which the once-per-frame input otherwise only shows as steps
   */
  lastCmdSteerRad = Number.NaN;
  cmdSteerRateRadS = 0;
  // ---- body state (world)
  /** CG position */
  position = new THREE5.Vector3();
  quaternion = new THREE5.Quaternion();
  velocity = new THREE5.Vector3();
  angularVelocity = new THREE5.Vector3();
  /** Ground-level origin of the car model (body point straight below the CG at static height) */
  modelPosition = new THREE5.Vector3();
  wheels;
  telemetry;
  // ---- power unit & drivetrain
  gear = 1;
  engineOmega;
  autoShift = true;
  ersEnergyJ;
  lapDeployJ = 0;
  lapHarvestJ = 0;
  performanceMode;
  /** Driver EBB offset in steps (+ = forward), on top of the performance mode's */
  ebbUser = 0;
  compound;
  /** Live turbo boost pressure for the gauge and the sound (bar absolute, 1.0 = atmospheric; `TurboData.displayMaxBoostBar`) */
  turboBoostBar = 1;
  /** Boost the turbo has spooled to (`TurboData` units: torque ∝ 1 + boost) */
  turboBoost = 0;
  /**
   * The turbo's spool lag shapes the ICE torque: on by default when the engine has `turbo` data; the adapter sets it
   * from its car profile
   */
  turbocharged;
  /** Disc / pad material of the brakes (`BrakesData.discMaterial`) */
  brakeCompound;
  /** The car's own pad friction against disc temperature (`BrakesData.padMuCurve`), else the material's */
  brakePadCurve;
  /** Disc temperature at the start and every reset (°C, `BrakesData.discStartTempC`) */
  brakeStartTempC;
  /** The rear discs' cooling air against the front's (`BrakesData.rearDuctShare`) */
  brakeRearDuctShare;
  /** Dynamic brake bias after pressure-sensitive brake migration */
  dynamicBrakeBias = 0.56;
  /** Live-tunable dynamic brake migration ramp amount (0..0.06) */
  liveBrakeMigrationAmount = 0.02;
  /** Live-tunable 3-Phase Electronic Differential dials (1..12) and active phase */
  diffEntryLevel = 3;
  diffMidLevel = 5;
  diffExitLevel = 5;
  /** The car's own entry / exit dial positions: a plain ramp diff has its data's lock there (the dials scale about them) */
  diffEntryDefault;
  diffExitDefault;
  diffActivePhase = "MID";
  /** Live-tunable engine torque/throttle map (1 = Quali 100%, 2 = Race 98.5%, 3 = Smooth 96%, 4 = Lean 92.5%, 5 = Save 87%) */
  engineMap = 1;
  // ---- aero & track environment
  airDensity;
  ambientC;
  trackTempC;
  baseTrackTempC;
  drsOpen = false;
  drsBlend = 0;
  /**
   * Which flaps the DRS button opens: both wings' (2026 Straight Mode) or the rear wing's alone (DRS up to 2025).
   * Rear only drops the front flap's downforce change and keeps the rear's share of the drag reduction.
   */
  drsFlaps = "front-rear";
  /**
   * A zone opens only after its detection point was crossed eligibly (`drsEligibleAtDetection`, DRS up to 2025).
   * Off: every zone opens for every car (2026 Straight Mode); the detection points are still reported.
   */
  drsGatedByDetection = true;
  /** The car has a DRS flap at all (off: a car from before 2011, whose flaps never open) */
  drsFitted = true;
  /** Extra MGU-K deploy allowance this lap on top of `deployPerLapJ` (J): 2026 Overtake Mode */
  extraDeployJ = 0;
  /** Lap progress from `locateProgress` (NaN without it) */
  trackProgress = Number.NaN;
  aeroWake = { ...DEFAULT_AERO_WAKE };
  /** Damage (car-damage.ts), per wheel LF, RF, LR, RR: grip multiplier and extra toe (rad, + in); engine torque multiplier */
  damageGrip = new Float64Array([1, 1, 1, 1]);
  damageToeRad = new Float64Array(4);
  damagePowerMult = 1;
  trackEvolution = { ...DEFAULT_TRACK_EVOLUTION_SAMPLE };
  /** Water film under the car (mm), per-wheel water film [LF, RF, LR, RR] (mm), and how wet the road acts (0..1) */
  waterMm = 0;
  wheelWaterMm = [0, 0, 0, 0];
  wetness = 0;
  /** Wind over the ground, world frame (m/s): the aero sees the velocity through the air */
  windWorld = new THREE5.Vector3();
  /** Simulation realism (tyre wear, temperature grip, wet severity) */
  realism = { ...FULL_REALISM };
  ground;
  axles;
  frontSuspHardpoints;
  rearSuspHardpoints;
  /** Wishbone kinematics solved in place each sub-step */
  frontKin = createAxleKinematicsState();
  rearKin = createAxleKinematicsState();
  wings;
  tyres;
  tyreByCompound = /* @__PURE__ */ new Map();
  inertiaBody;
  /** Body inertia without fuel (the config's, for its fuel-less mass) */
  dryInertiaBody;
  fuelKg = 0;
  floorOffsetY;
  staticRakeDeg;
  luts;
  /** Roll / yaw tables of the ride-height aero map */
  mapLuts;
  drsZones;
  straightZones;
  locateProgress;
  drsEligibleAtDetection;
  onEvent;
  walls;
  wallIds = new Int32Array(256);
  /** Body-frame points probed against the barriers (floor level, around the outline) */
  wallProbePoints;
  /** Wall search radius around the CG: the farthest probe plus a margin (m) */
  wallQueryRadius;
  /** CG at the start of the substep, for the swept barrier test */
  wallPrevCg = new THREE5.Vector3();
  /** Zone whose detection point was crossed eligibly and not yet left */
  drsArmedZone = null;
  lastDrsZoneId = null;
  wallContactNow = false;
  wallContactStep = false;
  wallImpactStep = 0;
  /** Hardest hit of the contact going on now (m/s); 0 once off the barrier */
  wallContactPeakMs = 0;
  timeAccumulator = 0;
  prevInputs = { shiftUp: false, shiftDown: false, drs: false };
  drsRequested = false;
  shiftTimer = 0;
  /** A paddle press that came while a shift was still under way: it is made once that shift is done */
  pendingShift = 0;
  /** The driver's last paddle shift with the auto box on, the auto box's schedule and its reading of the car */
  manualShift = new ManualShiftOverride();
  autoShiftSchedule;
  autoShiftIn = createAutoShiftInput();
  /** Time since the last upshift (s): the auto box holds the gear a moment after one so wheelspin can't hunt it */
  sinceUpshiftS = Infinity;
  sinceDownshiftS = Infinity;
  limiterTimer = 0;
  clutchEngagement = 1;
  /** Throttle plate the cylinders see, after the air path's lag (`EngineData.torqueResponseS`) */
  icePlate = 0;
  lsdLockTorque = 0;
  /**
   * Rear halfshaft twist (rad, + = the diff side ahead of the hub): the mean of the two (it carries the drive torque) and
   * half their left-minus-right difference (it carries the diff's locking torque)
   */
  shaftTwistMeanRad = 0;
  shaftTwistHalfDiffRad = 0;
  mgukTorque = 0;
  aeroFrontN = 0;
  aeroDownN = 0;
  aeroDragN = 0;
  /** Air slip angle the aero last saw (|deg|), wing-element or map path */
  aeroYawDeg = 0;
  rideFront = 0;
  rideRear = 0;
  /** Lagged map-aero forces (N): front and rear downforce, drag */
  mapAeroFrontN = 0;
  mapAeroRearN = 0;
  mapAeroDragN = 0;
  /** The wing elements carry their own drag heights (`WingData.dragY`): the drag acts where its parts put it */
  dragAtElements;
  prevVelocity = new THREE5.Vector3();
  /** The body's acceleration less gravity at the last sub-step (m/s², world): what the unsprung masses ride with */
  bodySpecificForce = new THREE5.Vector3();
  force = new THREE5.Vector3();
  torque = new THREE5.Vector3();
  lastInputs = { throttle: 0, brake: 0, steer: 0 };
  constructor(options) {
    const cfg = options.config ?? F12026_CAR_CONFIG;
    this.config = cfg;
    this.ground = options.ground;
    this.compound = options.compound ?? cfg.compoundSlots.soft;
    this.performanceMode = options.performanceMode ?? "RAC";
    this.airDensity = options.airDensity ?? cfg.aero.airDensity;
    this.ambientC = options.ambientC ?? 27;
    this.trackTempC = options.trackTempC ?? 41;
    this.baseTrackTempC = this.trackTempC;
    this.drsZones = options.drsZones ?? [];
    this.straightZones = options.straightZones ?? [];
    this.locateProgress = options.locateProgress;
    this.drsEligibleAtDetection = options.drsEligibleAtDetection;
    this.walls = options.walls;
    this.onEvent = options.onEvent;
    const ch = cfg.chassis;
    this.totalMassKg = ch.totalMassKg;
    this.sprungMassKg = ch.totalMassKg - 2 * ch.unsprungMassFront - 2 * ch.unsprungMassRear;
    this.wheelbaseM = ch.wheelbase;
    this.cgToFrontM = ch.wheelbase * (1 - ch.frontWeightFraction);
    this.cgToRearM = ch.wheelbase * ch.frontWeightFraction;
    this.maxSteerRad = ch.maxRoadWheelDeg * DEG2RAD3;
    const gears = cfg.gearbox.gears;
    this.autoShiftSchedule = {
      upshiftRpm: gears.upshift_rpm,
      limiterRpm: gears.redline_rpm,
      downshiftRpm: gears.downshift_rpm,
      lugRpm: AUTO_LUG_SHARE * gears.downshift_rpm,
      downshiftMarginRpm: 300,
      upshiftMaxBrake: Infinity,
      liftThrottle: 0,
      downshiftHoldS: AUTO_DOWNSHIFT_HOLD_S,
      brakeDownshift: gears.brake_downshift_rpm === void 0 ? void 0 : { rpm: gears.brake_downshift_rpm, pedal: AUTO_BRAKE_DOWNSHIFT_PEDAL, gapS: AUTO_BRAKE_DOWNSHIFT_GAP_S },
      upshiftWhileSpinning: gears.spin_upshift
    };
    this.steerComplianceRadPerN = (ch.steerComplianceDegPerKN ?? 0) * DEG2RAD3 / 1e3;
    this.powerSteering = ch.powerSteering;
    this.ffbMechanicalTrailM = ch.ffbMechanicalTrailM ?? DEFAULT_FFB_MECHANICAL_TRAIL_M;
    this.brakeCompound = cfg.brakes.discMaterial ?? "carbon-ceramic";
    this.brakePadCurve = cfg.brakes.padMuCurve;
    this.brakeStartTempC = cfg.brakes.discStartTempC ?? 380;
    this.brakeRearDuctShare = cfg.brakes.rearDuctShare ?? 1;
    this.drivenWheels = cfg.drivenAxle === "front" ? [0, 1] : [2, 3];
    this.coupledWheels = cfg.awd ? cfg.drivenAxle === "front" ? [2, 3] : [0, 1] : null;
    this.drivenPairs = this.coupledWheels ? [this.drivenWheels, this.coupledWheels] : [this.drivenWheels];
    this.allDrivenWheels = this.drivenPairs.flat();
    this.dryInertiaBody = new THREE5.Vector3(ch.inertia.pitch, ch.inertia.yaw, ch.inertia.roll);
    this.inertiaBody = this.dryInertiaBody.clone();
    this.floorOffsetY = cfg.aero.floorOffsetY;
    this.staticRakeDeg = Math.asin((cfg.aero.rear_target_height - cfg.aero.front_target_height) / ch.wheelbase) * RAD2DEG3;
    const mkAxle = (spec, dampers, name, mass, inertia) => {
      const heaveActive = suspensionSupportsHeave(spec.type);
      if (!heaveActive && spec.heave.rate > 0) console.warn(`IGNORING HEAVE SPRING BECAUSE SUSPENSION ${name} IS NOT DOUBLE WISHBONE`);
      return { spec, dampers, heaveActive, heaveFreeM: spec.heave.gap, unsprungMass: mass, wheelInertia: inertia };
    };
    const susp = cfg.suspensions;
    this.axles = [
      mkAxle(susp.front, susp.dampers_controller.front, "FRONT", ch.unsprungMassFront, ch.wheelInertiaFront),
      mkAxle(susp.rear, susp.dampers_controller.rear, "REAR", ch.unsprungMassRear, ch.wheelInertiaRear)
    ];
    this.wings = cfg.aero.wings.map((spec) => ({
      spec,
      aoaCl: new Lut(spec.lutAOA_CL),
      aoaCd: new Lut(spec.lutAOA_CD),
      ghCl: new Lut(spec.lutGH_CL_mult),
      ghCd: new Lut(spec.lutGH_CD_mult),
      yawCl: spec.lutYaw_CL_mult ? new Lut(spec.lutYaw_CL_mult) : null,
      yawCd: spec.lutYaw_CD_mult ? new Lut(spec.lutYaw_CD_mult) : null
    }));
    this.dragAtElements = cfg.aero.wings.some((w) => w.dragY !== void 0);
    const modes = cfg.performanceModes;
    this.luts = {
      power: new Lut(cfg.engine.powerCurve),
      coast: new Lut(cfg.engine.coastCurve),
      throttle: new Lut(cfg.engine.throttleResponseCurve),
      mgukDeploy: new Lut(cfg.ers.torqueLut),
      mgukHarvest: new Lut(cfg.ers.coastLut),
      deployVsGear: new Lut(cfg.ers.deployVsGear ?? [[0, 1], [1, 1]]),
      powerCap: cfg.engine.outputPowerCap ? new Lut(cfg.engine.outputPowerCap.curve) : null,
      powerCapVsSpeed: cfg.engine.outputPowerCap?.vsSpeedKmh ? new Lut(cfg.engine.outputPowerCap.vsSpeedKmh) : null,
      deployVsSpeed: {
        PSH: new Lut(modes.PSH.deployVsSpeed),
        RAC: new Lut(modes.RAC.deployVsSpeed),
        BAL: new Lut(modes.BAL.deployVsSpeed),
        LIC: new Lut(modes.LIC.deployVsSpeed),
        CHR: new Lut(modes.CHR.deployVsSpeed)
      }
    };
    const rh = cfg.aero.rhMap;
    this.mapLuts = rh ? {
      rollCl: new Lut(rh.rollCl),
      rollCd: new Lut(rh.rollCd),
      rollBalance: new Lut(rh.rollBalance),
      yawCl: new Lut(rh.yawCl),
      yawCd: new Lut(rh.yawCd),
      yawBalance: new Lut(rh.yawBalance)
    } : null;
    this.tyres = this.tyreRuntimes(this.compound);
    this.liveBrakeMigrationAmount = (cfg.brakes.migration ?? { amount: 0.015, rampStart: 0 }).amount;
    this.diffEntryLevel = cfg.differential.diffEntryLevel ?? 4;
    this.diffMidLevel = cfg.differential.diffMidLevel ?? 5;
    this.diffExitLevel = cfg.differential.diffExitLevel ?? 6;
    this.diffEntryDefault = this.diffEntryLevel;
    this.diffExitDefault = this.diffExitLevel;
    const kinOptions = {
      geometry: susp.front.actuation === "pull_rod" ? "f1" : "gt3",
      staticCasterTrailM: this.ffbMechanicalTrailM
    };
    this.frontSuspHardpoints = buildDoubleWishboneHardpoints(susp.front.hardpoints, true, susp.front.actuation, kinOptions);
    this.rearSuspHardpoints = buildDoubleWishboneHardpoints(susp.rear.hardpoints, false, susp.rear.actuation, kinOptions);
    const a = this.cgToFrontM;
    const b = this.cgToRearM;
    const tf = ch.trackWidthFront * 0.5;
    const tr = ch.trackWidthRear * 0.5;
    const mkWheel = (i) => {
      const isFront = i < 2;
      const isLeft = i % 2 === 0;
      const x = (isLeft ? 1 : -1) * (isFront ? tf : tr);
      const circTemps = new Float32Array(16);
      circTemps.fill(70);
      return {
        name: WHEEL_NAMES[i],
        isFront,
        isLeft,
        hardpoint: new THREE5.Vector3(x, 0, isFront ? a : -b),
        hardpointWorld: new THREE5.Vector3(),
        hardpointVel: new THREE5.Vector3(),
        ground: createGroundHit(),
        grounded: false,
        contactY: Number.NaN,
        hubY: 0,
        hubVy: 0,
        staticHubDist: 0,
        springPreload: 0,
        compression: 0,
        compressionVel: 0,
        suspensionForce: 0,
        bumpStopTravel: (isFront ? susp.front : susp.rear).bumpStop.range,
        deflection: 0,
        loadedRadius: 0,
        rollingRadius: 0,
        patchHalfLengthM: 0,
        verticalRate: 0,
        fz: 0,
        fx: 0,
        fy: 0,
        mz: 0,
        mzTwist: 0,
        gyroSteerNm: 0,
        twistRad: 0,
        twistSteerRad: Number.NaN,
        mx: 0,
        omega: 0,
        rotationRad: 0,
        steerRad: 0,
        toeRad: 0,
        complianceRad: 0,
        casterTrailM: this.ffbMechanicalTrailM,
        scrubRadiusM: isFront ? 0.014 : 0.01,
        slipRatio: 0,
        tanSlipAngle: 0,
        slipAngleRad: 0,
        peakSlipAngleRad: 0,
        corneringStiffness: 0,
        combinedSlip: 0,
        circleFraction: 0,
        camberLeftRad: 0,
        muY: 0,
        muX: 0,
        thermalGrip: 1,
        vx: 0,
        vy: 0,
        slipVelX: 0,
        surfaceTempC: 70,
        coreTempC: 70,
        bandTempsC: [70, 70, 70],
        bandCarcassTempsC: [70, 70, 70],
        bandCoreTempsC: [70, 70, 70],
        bandLoadShares: [1 / 3, 1 / 3, 1 / 3],
        circumferentialTempsC: circTemps,
        circumferentialWear: new Float32Array(16),
        wear: 0,
        flatSpotSeverity: 0,
        grainLevel: 0,
        blisterLevel: 0,
        dirtyLevel: 0,
        brakeDisc: createBrakeDiscState(this.brakeStartTempC, this.brakeCompound, this.brakePadCurve),
        coldPressurePsi: 0,
        pressurePsi: 0,
        brakeTorqueNm: 0,
        driveTorqueNm: 0
      };
    };
    this.wheels = [mkWheel(0), mkWheel(1), mkWheel(2), mkWheel(3)];
    const geo = this.tyres[0].data;
    const halfF = tf + 0.5 * geo.front.width;
    const halfR = tr + 0.5 * geo.rear.width;
    const wingZ = cfg.aero.wings.map((wg) => wg.positionZ);
    const noseZ = Math.max(a, ...wingZ) + 0.3;
    const tailZ = Math.min(-b, ...wingZ) - 0.3;
    const py = cfg.aero.floorOffsetY + 0.2;
    this.wallProbePoints = [];
    for (const side of [1, -1]) {
      for (const [x, z] of [
        [halfF, noseZ],
        [halfF, a],
        [0.85, 0],
        [halfR, -b],
        [0.5, tailZ]
      ]) {
        this.wallProbePoints.push(new THREE5.Vector3(side * x, py, z));
      }
    }
    this.wallQueryRadius = Math.max(...this.wallProbePoints.map((p) => Math.hypot(p.x, p.z))) + 0.5;
    this.setTyreBlanketState();
    this.computeStaticGeometry();
    this.engineOmega = cfg.engine.idleRpm * RPM2RADS;
    this.turbocharged = cfg.engine.turbo !== void 0;
    this.ersEnergyJ = cfg.ers.ERS_MAX_CHARGE;
    this.dynamicBrakeBias = this.brakeBias;
    this.telemetry = this.createTelemetry();
  }
  // ===========================================================================
  // Public API
  // ===========================================================================
  setGround(ground) {
    this.ground = ground;
  }
  setWalls(walls) {
    this.walls = walls;
  }
  /** Optimum hot pressure (psi gauge) and working tread window (°C) of the front (0) or rear (1) tyres */
  tyreOptimum(axle3) {
    const d = this.tyres[axle3].data;
    return { psi: d.pressureData.optimalPsi, tempC: d.thermalData.optimalTempC };
  }
  setCompound(compound2) {
    this.compound = compound2;
    this.tyres = this.tyreRuntimes(compound2);
    this.setTyreBlanketState();
  }
  setAeroWakeState(wake) {
    this.aeroWake = wake ?? { ...DEFAULT_AERO_WAKE };
  }
  setTrackEvolutionSample(sample) {
    this.trackEvolution = sample ?? { ...DEFAULT_TRACK_EVOLUTION_SAMPLE };
    const t = this.trackEvolution.trackTempC;
    this.trackTempC = Number.isFinite(t) ? t : this.baseTrackTempC;
  }
  /**
   * Mean FFB torque (telemetry convention, +-1) over the steps since the last call: a box filter, so a frame-rate
   * reader does not alias the 2 kHz tyre signal into noise. Falls back to the latest value when nothing was stepped.
   */
  takeFfbAverage() {
    const mean = this.ffbSamples > 0 ? this.ffbSum / this.ffbSamples : this.telemetry.ffbTorqueNorm;
    this.ffbSum = 0;
    this.ffbSamples = 0;
    return mean;
  }
  /**
   * Drain the outer-step FFB samples collected since the last call (the newest FFB_SUBFRAME_MAX), in the telemetry
   * convention (torque on the rim, + = right) like `-takeFfbAverage()`. Falls back to the latest value.
   */
  takeFfbSubframeSamples() {
    if (this.ffbSubframeSamples.length === 0) return [-this.telemetry.ffbTorqueNorm];
    const out = this.ffbSubframeSamples.slice();
    this.ffbSubframeSamples.length = 0;
    return out;
  }
  setPerformanceMode(mode2) {
    if (mode2 === this.performanceMode) return;
    this.performanceMode = mode2;
    this.onEvent?.({ type: "CHANGED_PERFORMANCE_MODE", mode: mode2 });
  }
  /** Reset the ERS per-lap deploy / harvest allowances (called automatically on a lap wrap) */
  resetLapEnergy() {
    this.lapDeployJ = 0;
    this.lapHarvestJ = 0;
  }
  /** Front brake bias including the performance mode's and the driver's EBB offsets */
  get brakeBias() {
    const br = this.config.brakes;
    const steps = this.config.performanceModes[this.performanceMode].ebbOffset + this.ebbUser;
    return THREE5.MathUtils.clamp(br.front_bias + br.ebbStep * steps, 0.3, 0.8);
  }
  /**
   * The driver dials the bias they want now: it is kept as their EBB offset (`ebbUser`, fractional steps) on top of
   * the running performance mode's, so a later mode change still moves the bias by that mode's offset
   */
  set brakeBias(val) {
    const br = this.config.brakes;
    const want = THREE5.MathUtils.clamp(val, 0.3, 0.8);
    this.ebbUser = (want - br.front_bias) / br.ebbStep - this.config.performanceModes[this.performanceMode].ebbOffset;
  }
  get rpm() {
    return this.engineOmega * RADS2RPM;
  }
  get speedMs() {
    return this.velocity.length();
  }
  /** Per-gear MGU-K torque clipping ceiling fraction (e.g. 0.333 in 1st, 0.666 in 2nd, 0.90 in 3rd, 1.0 in 4th+) */
  getMgukGearClipFraction() {
    return this.luts.deployVsGear.evaluate(Math.max(1, this.gear));
  }
  /**
   * Place the car at rest on the ground under (x, z), heading along `yawRad` (atan2(forward.x, forward.z)),
   * then let the suspension settle. `speedMs` > 0 gives a rolling start.
   */
  /** Places the car at rest (or rolling at `speedMs`) on the ground at x, z; `keepTyres` keeps tyre and brake heat and wear (a car put back at a pose) */
  reset(x, z, yawRad, speedMs = 0, keepTyres = false) {
    const ch = this.config.chassis;
    const aero = this.config.aero;
    const probeY = 1e4;
    const hit = createGroundHit();
    const groundY = this.ground.query(x, z, probeY, hit) ? hit.height : 0;
    const pitch = Math.asin(this.staticPitchSin());
    const road = this.roadAttitude(x, z, yawRad, groundY, hit);
    this.quaternion.setFromEuler(new THREE5.Euler(pitch - road.gradeRad, yawRad, road.bankRad, "YXZ"));
    this.position.set(x, groundY + ch.cgHeight + this.rideHeightOffsetM, z);
    this.clearDynamicState();
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0);
    this.prevVelocity.set(0, 0, 0);
    this.timeAccumulator = 0;
    this.gear = 1;
    this.shiftTimer = 0;
    this.pendingShift = 0;
    this.manualShift.clear();
    this.sinceUpshiftS = Infinity;
    this.sinceDownshiftS = Infinity;
    this.limiterTimer = 0;
    this.engineOmega = this.config.engine.idleRpm * RPM2RADS;
    this.turboBoostBar = 1;
    this.turboBoost = 0;
    this.drsOpen = false;
    this.drsBlend = 0;
    this.drsRequested = false;
    this.drsArmedZone = null;
    this.lastDrsZoneId = null;
    this.trackProgress = Number.NaN;
    this.wallContactNow = false;
    this.mapAeroFrontN = 0;
    this.mapAeroRearN = 0;
    this.mapAeroDragN = 0;
    this.wallPrevCg.copy(this.position);
    if (!keepTyres || !this.tyreStateFinite()) this.setTyreBlanketState();
    this.updateBasis();
    for (const w of this.wheels) {
      _p.copy(w.hardpoint).applyQuaternion(this.quaternion).add(this.position);
      const gy = this.ground.query(_p.x, _p.z, _p.y + GROUND_PROBE_UP_M, w.ground) ? w.ground.height : groundY;
      const tyre2 = this.tyres[w.isFront ? 0 : 1];
      const R0 = (w.isFront ? tyre2.data.front : tyre2.data.rear).radius;
      const fz0 = this.staticCornerLoad(w.isFront);
      w.hubY = gy + R0 - fz0 / this.tyreVerticalRate(w);
      w.hubVy = 0;
      w.contactY = gy;
      w.slipRatio = 0;
      w.tanSlipAngle = 0;
      w.omega = 0;
      w.complianceRad = 0;
      w.twistRad = 0;
      w.twistSteerRad = Number.NaN;
    }
    let dy = 0;
    for (const w of this.wheels) {
      _p.copy(w.hardpoint).applyQuaternion(this.quaternion).add(this.position);
      dy += w.hubY + w.staticHubDist * _ey.y - _p.y;
    }
    this.position.y += dy / 4;
    const h = _VehiclePhysics.FIXED_DT / _VehiclePhysics.SUBSTEPS;
    const rolling = speedMs > 0;
    const hold = { throttle: 0, brake: rolling ? 0 : 1, steer: 0 };
    if (rolling) this.gear = this.gearForSpeed(speedMs);
    const opaque = /* @__PURE__ */ new Set([this.ground]);
    if (this.walls) opaque.add(this.walls);
    const memo2 = !keepTyres && this.ground.stateless === true && (this.walls === void 0 || this.walls.stateless === true) ? beginSettle(this, opaque, [x, z, speedMs, _VehiclePhysics.FIXED_DT, _VehiclePhysics.SUBSTEPS]) : null;
    if (!memo2?.applied) {
      let events = 0;
      const onEvent = this.onEvent;
      this.onEvent = (e) => {
        events++;
        onEvent?.(e);
      };
      try {
        const settle = this.settleSubsteps || 300 * _VehiclePhysics.SUBSTEPS; // Browser GP: a far AI car coming back to the physics settles in fewer (src/libreCar.js)
        for (let k = 0; k < settle; k++) {
          this.updateBasis();
          this.velocity.x = speedMs * _ez.x;
          this.velocity.z = speedMs * _ez.z;
          for (const w of this.wheels) w.omega = (k === 0 ? speedMs : Math.max(0, w.vx)) / Math.max(0.2, w.rollingRadius || 0.35);
          if (rolling) this.engineOmega = this.drivenOmega() * this.totalRatio();
          this.substep(h, hold);
          this.position.x = x;
          this.position.z = z;
          this.angularVelocity.y = 0;
        }
        if (!rolling) for (let k = 0; k < 600 * _VehiclePhysics.SUBSTEPS; k++) this.substep(h, hold);
      } finally {
        this.onEvent = onEvent;
      }
      memo2?.store(events > 0);
    }
    if (!rolling) {
      this.velocity.set(0, 0, 0);
      this.angularVelocity.set(0, 0, 0);
    } else {
      this.updateBasis();
      const hx = _ez.x;
      const hz = _ez.z;
      const hl = Math.hypot(hx, hz) || 1;
      const W = this.wheels;
      const slope = (0.5 * (W[0].contactY + W[1].contactY) - 0.5 * (W[2].contactY + W[3].contactY)) / this.wheelbaseM;
      const n = Math.hypot(1, slope);
      this.velocity.set(speedMs * hx / hl / n, speedMs * slope / n, speedMs * hz / hl / n);
      this.angularVelocity.set(0, 0, 0);
      for (const w of this.wheels) {
        w.omega = speedMs / Math.max(0.2, w.rollingRadius || 0.35);
        w.slipRatio = 0;
        w.tanSlipAngle = 0;
      }
      const turbo = this.config.engine.turbo;
      this.turboBoost = turbo ? turboSteadyBoost(turbo, this.rpm) : 0;
    }
    this.prevVelocity.copy(this.velocity);
    this.ffbSubframeSamples.length = 0;
    this.ffbStepSum = 0;
    this.ffbStepSamples = 0;
    this.lastCmdSteerRad = Number.NaN;
    this.cmdSteerRateRadS = 0;
    this.updateOutputs(0);
  }
  /**
   * Grade along the heading (rad, + = uphill) and camber across it (rad, + = left side higher) of the ground under
   * the four tyres of a car placed at (x, z) heading `yawRad`, for seating it on the road. A corner with no ground
   * under it reads as `groundY`; a cliff edge or a wall face under one corner is clamped to a believable road.
   */
  roadAttitude(x, z, yawRad, groundY, hit) {
    const fx = Math.sin(yawRad);
    const fz = Math.cos(yawRad);
    const a = this.cgToFrontM;
    const b = this.cgToRearM;
    const tf = 0.5 * this.config.chassis.trackWidthFront;
    const tr = 0.5 * this.config.chassis.trackWidthRear;
    const at2 = (along, left) => {
      const px = x + fx * along + fz * left;
      const pz = z + fz * along - fx * left;
      return this.ground.query(px, pz, groundY + ROAD_ATTITUDE_PROBE_UP_M, hit) ? hit.height : groundY;
    };
    const fl = at2(a, tf);
    const fr = at2(a, -tf);
    const rl = at2(-b, tr);
    const rr = at2(-b, -tr);
    const gradeRad = Math.atan2(0.5 * (fl + fr) - 0.5 * (rl + rr), a + b);
    const bankRad = Math.atan2(0.5 * (fl + rl) - 0.5 * (fr + rr), tf + tr);
    const lim = ROAD_ATTITUDE_MAX_RAD;
    return { gradeRad: THREE5.MathUtils.clamp(gradeRad, -lim, lim), bankRad: THREE5.MathUtils.clamp(bankRad, -lim, lim) };
  }
  /**
   * Zero what the last run left in the body, wheels and drivetrain that `reset` does not set itself. After the state
   * blew up (a non-finite number anywhere), any of these would carry the NaN straight into the settle and the car
   * could never be put back on the track.
   */
  clearDynamicState() {
    for (const w of this.wheels) {
      w.compression = 0;
      w.compressionVel = 0;
      w.suspensionForce = 0;
      w.deflection = 0;
      w.loadedRadius = 0;
      w.rollingRadius = 0;
      w.fz = 0;
      w.fx = 0;
      w.fy = 0;
      w.mz = 0;
      w.mzTwist = 0;
      w.gyroSteerNm = 0;
      w.twistRad = 0;
      w.twistSteerRad = Number.NaN;
      w.patchHalfLengthM = 0;
      w.mx = 0;
      w.vx = 0;
      w.vy = 0;
      w.slipVelX = 0;
      w.slipAngleRad = 0;
      w.corneringStiffness = 0;
      w.combinedSlip = 0;
      w.circleFraction = 0;
      w.camberLeftRad = 0;
      w.steerRad = 0;
      w.toeRad = 0;
      w.muX = 0;
      w.muY = 0;
      w.brakeTorqueNm = 0;
      w.driveTorqueNm = 0;
      if (!Number.isFinite(w.rotationRad)) w.rotationRad = 0;
      if (!w.bandLoadShares.every(Number.isFinite)) w.bandLoadShares = [1 / 3, 1 / 3, 1 / 3];
    }
    this.clutchEngagement = 1;
    this.icePlate = 0;
    this.lsdLockTorque = 0;
    this.centreCouplingTorqueNm = 0;
    this.coupledLockTorqueNm = 0;
    this.shaftTwistMeanRad = 0;
    this.shaftTwistHalfDiffRad = 0;
    this.mgukTorque = 0;
    this.aeroFrontN = 0;
    this.aeroDownN = 0;
    this.aeroDragN = 0;
    this.rideFront = 0;
    this.rideRear = 0;
    this.bodySpecificForce.set(0, 0, 0);
    this.turboBoost = 0;
    this.ffbSum = 0;
    this.ffbSamples = 0;
    this.telemetry.ffbTorqueNorm = 0;
    if (!Number.isFinite(this.ersEnergyJ)) this.ersEnergyJ = this.config.ers.ERS_MAX_CHARGE;
  }
  /** Tyre temperatures, wear and pressures, and the brake discs, are all finite */
  tyreStateFinite() {
    const fin = Number.isFinite;
    return this.wheels.every(
      (w) => fin(w.surfaceTempC) && fin(w.coreTempC) && w.bandTempsC.every(fin) && w.bandCarcassTempsC.every(fin) && w.bandCoreTempsC.every(fin) && w.circumferentialTempsC.every(fin) && w.circumferentialWear.every(fin) && fin(w.wear) && fin(w.flatSpotSeverity) && fin(w.grainLevel) && fin(w.blisterLevel) && fin(w.dirtyLevel) && fin(w.pressurePsi) && fin(w.brakeDisc.surfaceTempC) && fin(w.brakeDisc.coreTempC) && fin(w.brakeDisc.muFactor)
    );
  }
  /**
   * The rigid body, wheels and engine hold numbers a car can have: all finite, under BLOWN_UP_SPEED_MS and spinning
   * slower than BLOWN_UP_SPIN_RADS. False once the integration has blown up; the owner puts the car back with `reset`.
   */
  stateIsSane() {
    const p = this.position;
    const v = this.velocity;
    const w = this.angularVelocity;
    const q = this.quaternion;
    if (!Number.isFinite(p.x + p.y + p.z + v.x + v.y + v.z + w.x + w.y + w.z + q.x + q.y + q.z + q.w + this.engineOmega)) return false;
    if (v.lengthSq() > BLOWN_UP_SPEED_MS * BLOWN_UP_SPEED_MS || w.lengthSq() > BLOWN_UP_SPIN_RADS * BLOWN_UP_SPIN_RADS) return false;
    for (const wh of this.wheels) {
      if (!Number.isFinite(wh.omega + wh.hubY + wh.hubVy + wh.slipRatio + wh.tanSlipAngle + wh.complianceRad + wh.twistRad)) return false;
    }
    return true;
  }
  /** Simulated time the last step() call actually advanced (whole fixed steps; s) */
  lastStepTimeS = 0;
  /** Time handed to step() but not yet simulated (s, under one fixed step): the pose is that far behind the frame */
  get unsteppedS() {
    return this.timeAccumulator;
  }
  /** Advance by a render frame (any dt); runs fixed 500 Hz steps */
  step(dtSeconds, inputs) {
    const inp = this.sanitizeInputs(inputs);
    this.handleEdges(inp);
    this.timeAccumulator = Math.min(this.timeAccumulator + dtSeconds, 0.1);
    let fixedSteps = 0;
    for (let a = this.timeAccumulator; a >= _VehiclePhysics.FIXED_DT; a -= _VehiclePhysics.FIXED_DT) fixedSteps++;
    if (fixedSteps > 0) {
      const cmdSteerRad = -inp.steer * this.maxSteerRad;
      this.cmdSteerRateRadS = Number.isFinite(this.lastCmdSteerRad) ? (cmdSteerRad - this.lastCmdSteerRad) / (fixedSteps * _VehiclePhysics.FIXED_DT) : 0;
      this.lastCmdSteerRad = cmdSteerRad;
    }
    let steps = 0;
    while (this.timeAccumulator >= _VehiclePhysics.FIXED_DT) {
      this.timeAccumulator -= _VehiclePhysics.FIXED_DT;
      this.outerStep(inp);
      steps++;
    }
    this.lastStepTimeS = steps * _VehiclePhysics.FIXED_DT;
  }
  /**
   * Ground height under a wheel for the ride-height reads. A wheel in the air keeps its last contact in `ground`
   * (the probe only reaches 0.6 m), which after a crest is above the real road: the road is at least as low as the
   * bottom of the tyre, so the aero sees its ride height grow instead of the take-off value.
   */
  groundYUnder(w) {
    if (w.grounded) return w.ground.height;
    return Math.min(w.ground.height, w.hubY - this.tyreRadiusOf(w));
  }
  /**
   * World height of the bottom of a wheel's tyre: the road (the climbed contact height) under a loaded tyre, the hub
   * less the unloaded radius for one off the ground (in the air, or above a road the probe still reaches)
   */
  tyreBottomY(w) {
    const R0 = this.tyreRadiusOf(w);
    return w.grounded && (w.hubY - w.ground.height) * w.ground.ny < R0 ? w.ground.height : w.hubY - R0;
  }
  /** Unloaded radius of a wheel's tyre (m) */
  tyreRadiusOf(w) {
    const tyre2 = this.tyres[w.isFront ? 0 : 1];
    return (w.isFront ? tyre2.data.front : tyre2.data.rear).radius;
  }
  // ===========================================================================
  // Setup
  // ===========================================================================
  /** Front and rear runtimes of a compound */
  tyreRuntimes(compound2) {
    let t = this.tyreByCompound.get(compound2);
    if (!t) {
      const data = compoundData(this.config, compound2);
      t = [createTyreRuntime(data), createTyreRuntime(data, true)];
      this.tyreByCompound.set(compound2, t);
    }
    return t;
  }
  /** Blanket temperature, cold pressure that reaches the optimum with the core at the window centre */
  setTyreBlanketState() {
    for (const w of this.wheels) {
      const t = this.tyres[w.isFront ? 0 : 1].data;
      const p = t.pressureData;
      w.coldPressurePsi = defaultColdPressurePsi(t);
      w.surfaceTempC = p.coldRefC;
      w.coreTempC = p.coldRefC;
      w.bandTempsC = [p.coldRefC, p.coldRefC, p.coldRefC];
      w.bandCarcassTempsC = [p.coldRefC, p.coldRefC, p.coldRefC];
      w.bandCoreTempsC = [p.coldRefC, p.coldRefC, p.coldRefC];
      w.circumferentialTempsC.fill(p.coldRefC);
      w.circumferentialWear.fill(0);
      w.wear = 0;
      w.flatSpotSeverity = 0;
      w.grainLevel = 0;
      w.blisterLevel = 0;
      w.dirtyLevel = 0;
      resetBrakeDiscState(w.brakeDisc, this.brakeStartTempC, this.brakeCompound, this.brakePadCurve);
      w.pressurePsi = w.coldPressurePsi;
    }
  }
  /** Fuel on board (kg) */
  get fuelMassKg() {
    return this.fuelKg;
  }
  /**
   * Fuel on board (kg): its mass rides with the body and the moments of inertia grow with the mass, as the LC26's
   * uniform-box body does. Its weight acts at the tank (`ChassisData.fuelTank`; at the CG without one), so a tank
   * behind the CG moves the weight split rearward. The spring preloads keep the load they were last set for
   * (`refreshStaticGeometry` sets them for this load), so a car that burns fuel rises on its springs.
   */
  setFuelMass(kg) {
    const fuel = Number.isFinite(kg) ? Math.max(0, kg) : 0;
    if (fuel === this.fuelKg) return;
    const ch = this.config.chassis;
    this.fuelKg = fuel;
    this.totalMassKg = ch.totalMassKg + fuel;
    this.sprungMassKg = this.totalMassKg - 2 * ch.unsprungMassFront - 2 * ch.unsprungMassRear;
    this.inertiaBody.copy(this.dryInertiaBody).multiplyScalar(this.totalMassKg / ch.totalMassKg);
  }
  staticCornerLoad(front) {
    const ch = this.config.chassis;
    const tankShiftN = this.fuelKg * G2 * (ch.fuelTank?.z ?? 0) / ch.wheelbase;
    return 0.5 * (this.totalMassKg * G2 * (front ? ch.frontWeightFraction : 1 - ch.frontWeightFraction) + (front ? tankShiftN : -tankShiftN));
  }
  /**
   * Sine of the body's static nose-down pitch that puts the floor (or, with a ride-height map, its pickups, whose
   * own height difference is rake built into the body) at the target ride heights
   */
  staticPitchSin() {
    const aero = this.config.aero;
    const built = aero.rhMap ? aero.rhMap.rearPickupY - aero.rhMap.frontPickupY : 0;
    return (aero.rear_target_height - aero.front_target_height - built) / this.config.chassis.wheelbase;
  }
  /**
   * Garage ride-height change common to both axles (m): the body rests this much higher than the configured CG
   * height (the rake comes from the target ride heights)
   */
  rideHeightOffsetM = 0;
  /** Re-derives the static geometry after a garage change to the spring rates or ride heights */
  refreshStaticGeometry() {
    this.computeStaticGeometry();
  }
  /**
   * Static hub distances and spring preloads, on flat ground at the target ride heights. A heave element in contact at
   * static (`gap` 0) is a preloaded coilover in parallel with the corner springs: from a common free ride height every
   * element is compressed alike, so it carries its rate's share of the weight and the corner springs the rest (the
   * static ride height is unchanged; VRC's preloaded heave coilovers, AC's heave springs). With a gap it only meets
   * the car after that much heave, as before.
   */
  computeStaticGeometry() {
    const ch = this.config.chassis;
    const sinT = this.staticPitchSin();
    const cosT = Math.sqrt(1 - sinT * sinT);
    const cgY = ch.cgHeight + this.rideHeightOffsetM;
    for (const w of this.wheels) {
      const axle3 = this.axles[w.isFront ? 0 : 1];
      const tyre2 = this.tyres[w.isFront ? 0 : 1];
      const R0 = (w.isFront ? tyre2.data.front : tyre2.data.rear).radius;
      const fz = this.staticCornerLoad(w.isFront);
      const hpY = cgY + w.hardpoint.y * cosT - w.hardpoint.z * sinT;
      const hubY = R0 - fz / this.tyreVerticalRate(w);
      w.staticHubDist = (hpY - hubY) / cosT;
      const load = fz - axle3.unsprungMass * G2;
      const springs = axle3.spec.springs;
      const heave = axle3.spec.heave;
      const preloaded = axle3.heaveActive && heave.rate > 0 && heave.gap <= 0;
      let lo = 0;
      let hi = springDeflectionFor(load, springs);
      for (let k = 0; preloaded && k < 50; k++) {
        const mid = 0.5 * (lo + hi);
        if (springForce(mid, springs) + 0.5 * heave.rate * mid > load) hi = mid;
        else lo = mid;
      }
      w.springPreload = hi;
      axle3.heaveFreeM = preloaded ? -hi : heave.gap;
    }
  }
  tyreVerticalRate(w) {
    const t = this.tyres[w.isFront ? 0 : 1];
    const geo = w.isFront ? t.data.front : t.data.rear;
    const thermal = tyreCarcassStiffnessFactor(t.data.thermalData, w.coreTempC);
    return t.pressureSpring.evaluate(w.pressurePsi) * geo.verticalRateScale * thermal;
  }
  totalRatio() {
    const gb = this.config.gearbox;
    if (this.gear > 0) return gb.ratios[this.gear - 1] * gb.finalDrive;
    if (this.gear < 0) return -gb.reverse * gb.finalDrive;
    return 0;
  }
  /** Engine rpm the road speed implies in `gear` (driven wheels' rolling radius, no wheelspin); needs `updateBasis` */
  roadRpm(gear, speedMs = Math.abs(this.velocity.dot(_ez))) {
    const gb = this.config.gearbox;
    if (gear < 1) return 0;
    const [dl, dr] = this.drivenWheels;
    const r = Math.max(0.2, 0.5 * (this.wheels[dl].rollingRadius + this.wheels[dr].rollingRadius) || 0.35);
    return speedMs / r * gb.ratios[gear - 1] * gb.finalDrive * RADS2RPM;
  }
  /** Mean spin of the driven wheels (rad/s) */
  drivenOmega() {
    const [dl, dr] = this.drivenWheels;
    return 0.5 * (this.wheels[dl].omega + this.wheels[dr].omega);
  }
  /** Lowest gear that keeps the road rpm under the upshift point */
  gearForSpeed(speedMs) {
    const n = this.config.gearbox.ratios.length;
    for (let g = 1; g <= n; g++) if (this.roadRpm(g, speedMs) < this.config.gearbox.gears.upshift_rpm) return g;
    return n;
  }
  // ===========================================================================
  // Inputs, shifting, DRS
  // ===========================================================================
  sanitizeInputs(i) {
    const c = THREE5.MathUtils.clamp;
    const fin = (v) => Number.isFinite(v) ? v : 0;
    return {
      throttle: c(fin(i.throttle), 0, 1),
      brake: c(fin(i.brake), 0, 1),
      ignitionCut: i.ignitionCut === void 0 ? void 0 : c(fin(i.ignitionCut), 0, 1),
      steer: c(fin(i.steer), -1, 1),
      brakeWheelScale: i.brakeWheelScale ? [c(fin(i.brakeWheelScale[0]), 0, 1), c(fin(i.brakeWheelScale[1]), 0, 1), c(fin(i.brakeWheelScale[2]), 0, 1), c(fin(i.brakeWheelScale[3]), 0, 1)] : void 0,
      clutch: i.clutch === void 0 ? void 0 : c(fin(i.clutch), 0, 1),
      handbrake: i.handbrake === void 0 ? void 0 : c(fin(i.handbrake), 0, 1),
      shiftUp: !!i.shiftUp,
      shiftDown: !!i.shiftDown,
      drs: !!i.drs
    };
  }
  handleEdges(inp) {
    if (inp.shiftUp && !this.prevInputs.shiftUp) this.paddleShift(1);
    if (inp.shiftDown && !this.prevInputs.shiftDown) this.paddleShift(-1);
    if (inp.drs && !this.prevInputs.drs) this.drsRequested = !this.drsOpen;
    this.prevInputs.shiftUp = !!inp.shiftUp;
    this.prevInputs.shiftDown = !!inp.shiftDown;
    this.prevInputs.drs = !!inp.drs;
  }
  /** The driver's paddle: shifts now, or once the shift under way is done (one press is kept), as the auto box waits */
  paddleShift(dir) {
    if (this.shiftTimer > 0) {
      this.pendingShift = dir;
      return;
    }
    if (this.requestShift(this.gear + dir)) this.manualShift.shifted(dir, this.gear);
  }
  requestShift(target) {
    const gb = this.config.gearbox;
    let g = THREE5.MathUtils.clamp(target, -1, gb.ratios.length);
    if (g === 0) g = target < this.gear ? -1 : 1;
    if (g === this.gear) return false;
    if (g > 0 && g < this.gear) {
      this.updateBasis();
      const margin = gb.downshift?.overRevRpm ?? -200;
      if (this.roadRpm(g) > gb.gears.redline_rpm + margin) return false;
    }
    if (g < 0 && this.velocity.length() > 2) return false;
    const down = g > 0 && g < this.gear;
    if (g > this.gear) this.sinceUpshiftS = 0;
    if (down) this.sinceDownshiftS = 0;
    if (gb.upshiftCutS && gb.upshiftNeutralS === void 0 && this.gear > 0 && g > this.gear && this.clutchEngagement > 0.5) {
      this.engineOmega *= gb.ratios[g - 1] / gb.ratios[this.gear - 1];
    }
    this.gear = g;
    this.shiftTimer = down ? gb.downshiftTimeS ?? gb.shiftTimeS : gb.shiftTimeS;
    if (down && !gb.downshift && this.clutchEngagement > 0.5) {
      const target2 = Math.min(this.roadRpm(g), gb.gears.redline_rpm) * RPM2RADS;
      this.engineOmega = Math.max(this.engineOmega, target2);
    }
    this.onEvent?.({ type: "GEAR", gear: g });
    return true;
  }
  autoShiftFor(throttle, brake) {
    if (!this.autoShift || this.shiftTimer > 0) return;
    if (this.gear === 0 && throttle > 0.1) {
      this.requestShift(1);
      return;
    }
    if (this.gear < 1) return;
    this.updateBasis();
    const a = this.autoShiftIn;
    const road = this.roadRpm(this.gear);
    a.gear = this.gear;
    a.topGear = this.config.gearbox.ratios.length;
    const sched = this.autoShiftSchedule;
    const bySpin = sched.upshiftWhileSpinning === true && this.gear < a.topGear && this.roadRpm(this.gear + 1) >= sched.lugRpm + sched.downshiftMarginRpm;
    a.engineRpm = this.clutchEngagement >= 0.99 ? Math.min(this.rpm, bySpin ? Infinity : road * 1.3) : road;
    a.roadRpm = road;
    a.lowerGearRpm = this.roadRpm(this.gear - 1);
    a.throttle = throttle;
    a.brake = brake;
    a.sinceUpshiftS = this.sinceUpshiftS;
    a.sinceDownshiftS = this.sinceDownshiftS;
    let grounded = false;
    let spin = -Infinity;
    for (const i of this.allDrivenWheels) {
      grounded ||= this.wheels[i].fz > 1;
      spin = Math.max(spin, this.wheels[i].slipRatio);
    }
    a.drivenGrounded = grounded;
    a.drivenSpinning = spin > 0.14;
    const shift = autoShift(a, sched, this.manualShift);
    if (shift === 0) return;
    const throughSpin = shift > 0 && a.drivenSpinning && road < sched.upshiftRpm;
    if (this.requestShift(this.gear + shift) && throughSpin) this.manualShift.shifted(1, this.gear);
  }
  updateDrs(inp, dt) {
    let inZone = true;
    let armed = true;
    if (this.locateProgress && Number.isFinite(this.position.x) && Number.isFinite(this.position.z)) {
      const p = this.locateProgress(this.position.x, this.position.z);
      const prev = this.trackProgress;
      if (Number.isFinite(prev) && Number.isFinite(p)) {
        if (prev > 0.9 && p < 0.1) this.resetLapEnergy();
        let d = p - prev;
        if (d > 0.5) d -= 1;
        else if (d < -0.5) d += 1;
        if (d > 0 && d < 0.05 && this.drsFitted) {
          for (const zone2 of this.drsZones) {
            const ahead = ((zone2.detection - prev) % 1 + 1) % 1;
            if (ahead > 0 && ahead <= d) {
              const eligible = this.drsEligibleAtDetection ? this.drsEligibleAtDetection(zone2) : true;
              this.drsArmedZone = eligible ? zone2.id : null;
              this.onEvent?.({ type: "DRS_DETECTION", zone: zone2.id, eligible });
            }
          }
        }
      }
      this.trackProgress = p;
      const zone = Number.isFinite(p) ? this.drsZones.find((z) => inLapWindow2(p, z.start, z.end)) : void 0;
      if (!zone && this.lastDrsZoneId !== null && this.drsArmedZone === this.lastDrsZoneId) this.drsArmedZone = null;
      this.lastDrsZoneId = zone?.id ?? null;
      const straight = zone === void 0 && !this.drsGatedByDetection && Number.isFinite(p) && this.straightZones.some((z) => inLapWindow2(p, z.start, z.end));
      inZone = zone !== void 0 || straight;
      armed = straight || zone !== void 0 && (!this.drsGatedByDetection || this.drsArmedZone === zone.id);
    }
    if (!this.drsFitted) inZone = armed = false;
    const dryEnoughForDrs = isRearFlapAllowedInWet(this.wetness);
    this.telemetry.drsZone = inZone;
    this.telemetry.drsAvailable = inZone && armed && dryEnoughForDrs;
    const lifted = inp.brake > 0.05 || inp.throttle < this.config.aero.drsCloseThrottle;
    const open = this.drsRequested && inZone && armed && dryEnoughForDrs && !lifted;
    if (!open) this.drsRequested = false;
    if (open !== this.drsOpen) {
      this.drsOpen = open;
      this.onEvent?.({ type: "CHANGED_DRS_OPEN", open });
    }
    const rate = dt / Math.max(1e-3, this.config.aero.drsTransitionS);
    this.drsBlend = THREE5.MathUtils.clamp(this.drsBlend + (open ? rate : -rate), 0, 1);
  }
  // ===========================================================================
  // Simulation
  // ===========================================================================
  outerStep(inp) {
    const dt = _VehiclePhysics.FIXED_DT;
    this.lastInputs = inp;
    this.wallContactStep = false;
    this.wallImpactStep = 0;
    this.updateDrs(inp, dt);
    if (this.pendingShift !== 0 && this.shiftTimer <= 0) {
      const dir = this.pendingShift;
      this.pendingShift = 0;
      this.paddleShift(dir);
    }
    this.autoShiftFor(inp.throttle, inp.brake);
    this.prevVelocity.copy(this.velocity);
    const n = this.substeps || _VehiclePhysics.SUBSTEPS, h = dt / n; // Browser GP: AI cars may take fewer, longer steps (src/libreCar.js)
    for (let k = 0; k < n; k++) this.substep(h, inp);
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.manualShift.tick(dt);
    this.sinceUpshiftS += dt;
    this.sinceDownshiftS += dt;
    this.limiterTimer = Math.max(0, this.limiterTimer - dt);
    const turbo = this.config.engine.turbo;
    if (turbo && this.turbocharged) {
      const target = turboSteadyBoost(turbo, this.rpm) * this.icePlate;
      const tau = target > this.turboBoost ? turbo.spoolUpS * turbo.spoolRefRpm / Math.max(this.rpm, this.config.engine.idleRpm) : turbo.spoolDownS;
      this.turboBoost += (target - this.turboBoost) * Math.min(1, dt / tau);
      this.turboBoostBar = 1 + turbo.displayMaxBoostBar * this.turboBoost / turbo.maxBoost;
    } else {
      this.turboBoostBar = 1;
    }
    this.updateThermal(dt);
    this.updateOutputs(dt);
    if (this.ffbSubframeSamples.length >= FFB_SUBFRAME_MAX) this.ffbSubframeSamples.shift();
    this.ffbSubframeSamples.push(-(this.ffbStepSamples > 0 ? this.ffbStepSum / this.ffbStepSamples : this.telemetry.ffbTorqueNorm));
    this.ffbStepSum = 0;
    this.ffbStepSamples = 0;
  }
  updateBasis() {
    _m.makeRotationFromQuaternion(this.quaternion);
    _ex.setFromMatrixColumn(_m, 0);
    _ey.setFromMatrixColumn(_m, 1);
    _ez.setFromMatrixColumn(_m, 2);
  }
  /** Apply a world force at a world point on the body */
  addForceAt(f, point) {
    this.force.add(f);
    _r.subVectors(point, this.position);
    this.torque.add(_tmp.crossVectors(_r, f));
  }
  /**
   * Aero drag −`perMs`·air (N) at the drag's centre of pressure, `centreY` above the CG (`AeroData.dragCentreY` unless
   * given): above the CG it pitches the nose up and loads the rear axle, as the rear wing's and wheels' drag do on the
   * real car
   */
  addDragAtCentre(air, perMs, centreY = this.config.aero.dragCentreY ?? 0) {
    _f.copy(air).multiplyScalar(-perMs);
    _p.set(0, centreY, 0).applyQuaternion(this.quaternion).add(this.position);
    this.addForceAt(_f, _p);
  }
  /**
   * Gyroscopic torque a front wheel puts on the steering (Nm, + = toward left lock, as the rack sum). Its spin momentum
   * I·ω lies along the axle; turning the wheel about its rolling axis `fw` at rate p (body roll, plus the camber the
   * suspension gives it over a bump: the axle's kinematic camber gain × bump rate) precesses it, and the steering arm
   * takes the part about the steering axis, −I·ω·p. Lean the top right and the wheel steers right, as a bicycle wheel
   * does. The camber the steering itself adds (caster, kingpin inclination) is left out: that turn is about the
   * steering axis, and a precession about an axis puts no torque about that same axis.
   */
  wheelGyroSteerNm(w, fw) {
    const axle3 = this.axles[w.isFront ? 0 : 1];
    const camberRate = (w.isLeft ? 1 : -1) * axle3.spec.camberGainKinematic * DEG2RAD3 * w.compressionVel;
    const p = this.angularVelocity.dot(fw) - camberRate;
    return -axle3.wheelInertia * w.omega * p;
  }
  substep(h, inp) {
    this.updateBasis();
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
    const upY = Math.max(0.3, _ey.y);
    for (const w of this.wheels) {
      w.hardpointWorld.copy(w.hardpoint).applyQuaternion(this.quaternion).add(this.position);
      _r.subVectors(w.hardpointWorld, this.position);
      w.hardpointVel.crossVectors(this.angularVelocity, _r).add(this.velocity);
      w.grounded = this.queryContactPatch(w);
      if (w.grounded) this.climbStep(w, h);
      else w.contactY = Number.NaN;
      w.compression = w.staticHubDist - (w.hardpointWorld.y - w.hubY) / upY;
      w.compressionVel = (w.hubVy - w.hardpointVel.y) / upY;
    }
    const frontKin = solveAxleKinematics3D(
      this.frontSuspHardpoints,
      this.wheels[0].compression,
      this.wheels[1].compression,
      -inp.steer * this.maxSteerRad,
      this.config.chassis.trackWidthFront,
      this.wheels[0].loadedRadius || this.tyres[0].data.front.radius,
      this.wheels[1].loadedRadius || this.tyres[0].data.front.radius,
      this.frontKin
    );
    const rearKin = solveAxleKinematics3D(
      this.rearSuspHardpoints,
      this.wheels[2].compression,
      this.wheels[3].compression,
      0,
      this.config.chassis.trackWidthRear,
      this.wheels[2].loadedRadius || this.tyres[1].data.rear.radius,
      this.wheels[3].loadedRadius || this.tyres[1].data.rear.radius,
      this.rearKin
    );
    const vPitch = 0.5 * (0.5 * (this.wheels[0].compressionVel + this.wheels[1].compressionVel) - 0.5 * (this.wheels[2].compressionVel + this.wheels[3].compressionVel));
    for (let ai = 0; ai < 2; ai++) {
      const axle3 = this.axles[ai];
      const s = axle3.spec;
      const d = axle3.dampers;
      const knee = d.fastThresholdMs;
      const reboundKnee = d.fastReboundThresholdMs ?? knee;
      const L = this.wheels[ai * 2];
      const R = this.wheels[ai * 2 + 1];
      for (let side = 0; side < 2; side++) {
        const w = side === 0 ? L : R;
        let f = springForce(w.springPreload + w.compression, s.springs);
        const intoRubber = w.compression - s.bumpStop.range;
        if (intoRubber > 0) f += s.bumpStop.rate * intoRubber + s.bumpStop.progression * intoRubber * intoRubber;
        const hard = s.bumpStop.hardStop;
        if (hard && w.compression > hard.range) f += hard.rate * (w.compression - hard.range);
        const pastDroop = -s.droopTravel - w.compression;
        if (pastDroop > 0) f -= DROOP_STOP_RATE * pastDroop + DROOP_STOP_DAMP * Math.max(0, -w.compressionVel);
        f += damperForce(d.base, w.compressionVel, knee, reboundKnee);
        w.suspensionForce = f;
        w.bumpStopTravel = s.bumpStop.range - w.compression;
      }
      const arb = s.arb * (L.compression - R.compression);
      const roll = damperForce(d.roll, 0.5 * (L.compressionVel - R.compressionVel), knee);
      L.suspensionForce += arb + roll;
      R.suspensionForce -= arb + roll;
      if (axle3.heaveActive) {
        const heave = 0.5 * (L.compression + R.compression);
        const hv = 0.5 * (L.compressionVel + R.compressionVel);
        const hx2 = Math.max(0, heave - axle3.heaveFreeM);
        const heaveKnee = d.heaveFastThresholdMs ?? knee;
        const fh = (s.heave.rate + (s.heave.progressiveRate ?? 0) * hx2) * hx2 + s.heave.packerRate * Math.max(0, heave - s.heave.packerGap) + damperForce(d.heave, hv, heaveKnee, d.heaveFastReboundThresholdMs ?? d.heaveFastThresholdMs ?? reboundKnee);
        L.suspensionForce += 0.5 * fh;
        R.suspensionForce += 0.5 * fh;
      }
      const fp = damperForce(d.pitch, ai === 0 ? vPitch : -vPitch, knee);
      L.suspensionForce += 0.5 * fp;
      R.suspensionForce += 0.5 * fp;
    }
    const tyreTorque = _tyreTorque.fill(0);
    let ffbMz = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const axle3 = this.axles[w.isFront ? 0 : 1];
      const tyre2 = this.tyres[w.isFront ? 0 : 1];
      const geo = w.isFront ? tyre2.data.front : tyre2.data.rear;
      const model = tyre2.data.modelData;
      const g = w.ground;
      const R0 = geo.radius + (geo.radiusGrowthPerRadS ?? 0) * Math.min(Math.abs(w.omega), MAX_GROWTH_SPIN_RADS);
      const dR = geo.radiusGrowthPerRadS !== void 0 ? 0 : tyreCentrifugalGrowthM(w.omega);
      w.verticalRate = this.tyreVerticalRate(w);
      const kin = w.isFront ? w.isLeft ? frontKin.left : frontKin.right : w.isLeft ? rearKin.left : rearKin.right;
      const rackSteer = w.isFront ? -inp.steer * this.maxSteerRad : 0;
      w.toeRad = (w.isLeft ? -1 : 1) * (kin.wheelSteerRad - rackSteer) + this.damageToeRad[i];
      w.casterTrailM = kin.kingpinTrailM;
      w.scrubRadiusM = kin.kingpinScrubM;
      let fz = 0;
      let delta = 0;
      if (w.grounded) {
        const roadDz = roadTextureHeightM(w.hardpointWorld.x, w.hardpointWorld.z, w.patchHalfLengthM, _roadSlope);
        const roadVy = _roadSlope.dhdx * w.hardpointVel.x + _roadSlope.dhdz * w.hardpointVel.z;
        delta = R0 - (w.hubY - g.height - roadDz) * g.ny;
        const vRelN = w.hardpointVel.x * g.nx + (w.hubVy - roadVy) * g.ny + w.hardpointVel.z * g.nz;
        if (delta > 0) fz = Math.max(0, w.verticalRate * delta - model.verticalDamping * vRelN);
      }
      w.fz = fz;
      w.deflection = Math.max(0, delta);
      w.loadedRadius = R0 - w.deflection + dR * 0.25;
      w.rollingRadius = Math.max(0.2, R0 - w.deflection / 3);
      w.steerRad = kin.wheelSteerRad + (w.isLeft ? -1 : 1) * ((w.isFront ? this.staticToeRad.front : this.staticToeRad.rear) + this.damageToeRad[i]);
      if (w.isFront && this.steerComplianceRadPerN > 0) {
        const target = -this.steerComplianceRadPerN * w.fy;
        w.complianceRad += (target - w.complianceRad) * Math.min(1, h / STEER_COMPLIANCE_TAU_S);
        w.steerRad += w.complianceRad;
      }
      _n.set(g.nx, g.ny, g.nz);
      _fw.copy(_ez).multiplyScalar(Math.cos(w.steerRad)).addScaledVector(_ex, Math.sin(w.steerRad));
      _fw.addScaledVector(_n, -_fw.dot(_n)).normalize();
      _lw.crossVectors(_n, _fw);
      _p.set(w.hardpointWorld.x, w.grounded ? g.height : w.hubY - R0, w.hardpointWorld.z);
      _r.subVectors(_p, this.position);
      _v.crossVectors(this.angularVelocity, _r).add(this.velocity);
      const vx = _v.dot(_fw);
      const vy = _v.dot(_lw);
      const absVx = Math.abs(vx);
      w.vx = vx;
      w.vy = vy;
      const leanBody = Math.asin(THREE5.MathUtils.clamp(_ey.dot(_lw), -1, 1));
      w.camberLeftRad = (w.isLeft ? 1 : -1) * (axle3.spec.staticCamber * DEG2RAD3 + kin.uprightCamberRad) + leanBody;
      const rim = w.omega * w.rollingRadius;
      const vsx = rim - vx;
      w.slipVelX = vsx;
      const wWaterMm = this.wheelWaterMm[i] > 0 ? this.wheelWaterMm[i] : this.waterMm;
      const wWetness = wWaterMm > 0 ? wetnessFromWater(wWaterMm) : this.wetness;
      if (fz > 0) {
        let rx;
        let ry;
        if (tyre2.brush) {
          rx = ry = brushRelaxationLength(tyre2.brush, fz, w.combinedSlip) * dynamicBristleRelaxationScale(tyre2.fz0, tyre2.fz0, wWetness);
        } else {
          rx = model.relaxationLengthX * dynamicBristleRelaxationScale(fz, tyre2.fz0, wWetness);
          ry = model.relaxationLengthY * tyreCorneringStiffnessLoadFactor(tyre2, fz) * dynamicBristleRelaxationScale(tyre2.fz0, tyre2.fz0, wWetness);
        }
        w.slipRatio = (w.slipRatio + h * vsx / rx) / (1 + h * absVx / rx);
        w.tanSlipAngle = (w.tanSlipAngle + h * vy / ry) / (1 + h * absVx / ry);
        w.slipRatio = THREE5.MathUtils.clamp(w.slipRatio, -5, 5);
        w.tanSlipAngle = THREE5.MathUtils.clamp(w.tanSlipAngle, -5, 5);
      } else {
        w.slipRatio *= 0.9;
        w.tanSlipAngle *= 0.9;
      }
      w.slipAngleRad = Math.atan(w.tanSlipAngle);
      let fx = 0;
      let fy = 0;
      const cmdSteerRad = w.isFront ? -inp.steer * this.maxSteerRad : 0;
      if (fz > 0) {
        const td = tyre2.data;
        const cam = td.camberData;
        const sh = w.bandLoadShares;
        const k = tyre2.brush ? GRIP_TEMP_SURFACE_SHARE : 1;
        const thermal = realismThermalGrip(
          sh[0] * tyre2.thermal.evaluate(w.bandCoreTempsC[0] + k * (w.bandTempsC[0] - w.bandCoreTempsC[0])) + sh[1] * tyre2.thermal.evaluate(w.bandCoreTempsC[1] + k * (w.bandTempsC[1] - w.bandCoreTempsC[1])) + sh[2] * tyre2.thermal.evaluate(w.bandCoreTempsC[2] + k * (w.bandTempsC[2] - w.bandCoreTempsC[2])),
          this.realism
        );
        const pressureGrip = tyrePressureGrip(td.pressureData, w.pressurePsi);
        w.thermalGrip = thermal;
        const treadGrip = tyre2.brush ? 1 / (1 + 0.2 * w.blisterLevel) : (1 - 0.08 * w.grainLevel) * (1 - 0.12 * w.blisterLevel);
        const wearGrip = tyre2.wearCurve ? tyre2.wearCurve.evaluate(w.wear * tyre2.wearOutKm) : wearGripMultiplier(w.wear);
        const degradation = wearGrip * treadGrip * (1 - 0.18 * w.dirtyLevel) * (1 - 0.05 * w.flatSpotSeverity);
        const severity = this.realism.wetSeverity;
        const traits = td.wetTraits ?? SLICK_TRAITS;
        const wet = wWaterMm > 0 ? wetGripFactor(traits, wWaterMm, absVx, severity, w.wear) * surfaceWetMultiplier(g.props.wetFriction, wWetness, severity) : 1;
        const wlf = evaluateFlashTempAndWlfGrip(traits, w.surfaceTempC, Math.hypot(vsx, vy), fz, wWetness);
        const base = thermal * wlf.viscoelasticMult * pressureGrip * degradation * g.grip * this.trackEvolution.gripMultiplier * wet * this.damageGrip[i];
        const forceSign = w.tanSlipAngle > 0 ? -1 : 1;
        const gInto = w.camberLeftRad * forceSign;
        const camberGrip = THREE5.MathUtils.clamp(1 + cam.dcamber0 * gInto + cam.dcamber1 * gInto * gInto, 0.7, 1.1);
        const gAbs = Math.abs(w.camberLeftRad);
        const camberGripX = THREE5.MathUtils.clamp(1 + cam.dcamber0_x * gAbs + cam.dcamber1_x * gAbs * gAbs, 0.7, 1.1);
        const dY = tyrePeakMu(tyre2, fz, "y");
        const dX = tyrePeakMu(tyre2, fz, "x");
        const brakeMod = w.slipRatio < 0 ? 1 + tyre2.brakeDxMod : 1;
        const speedGrip = tyre2.brush ? brushSpeedGrip(tyre2.brush, Math.hypot(vsx, vy)) : 1;
        const muY = dY * base * camberGrip * speedGrip;
        const muX = dX * brakeMod * base * camberGripX * speedGrip;
        w.muY = muY;
        w.muX = muX;
        let tanPeak;
        let s;
        let cfa;
        let cfk;
        if (tyre2.brush) {
          const bt = tyre2.brush;
          tanPeak = brushPeakSlipTan(bt, fz, base, w.pressurePsi / td.pressureData.optimalPsi) * (1 + w.grainLevel);
          const camberShift = Math.sin(w.camberLeftRad) * cam.camberGain * Math.min(1, absVx / CAMBER_THRUST_FULL_MS);
          const tanEff = Math.tan(Math.atan(w.tanSlipAngle) - camberShift);
          brushForces(bt, w.slipRatio, tanEff, tanPeak, _brush);
          fx = muX * fz * _brush.fx;
          fy = -muY * fz * _brush.fy;
          s = _brush.slipNorm;
          cfa = muY * fz * brushSlipStiffness(bt, tanPeak);
          cfk = muX * fz * brushSlipStiffness(bt, tanPeak / bt.longStiffnessMult);
        } else {
          tanPeak = tyrePeakSlipTan(tyre2, fz) / tyreCarcassStiffnessFactor(td.thermalData, w.coreTempC);
          const gc = THREE5.MathUtils.clamp(w.camberLeftRad, -tyre2.camberThrustLimit, tyre2.camberThrustLimit);
          const thrust = cam.camberGain * (cam.contact_camber_c1 * gc - cam.contact_camber_c2 * gc * gc * gc);
          const BC = tyre2.B * tyre2.C;
          const tanEff = w.tanSlipAngle - thrust * tanPeak / Math.max(1e-3, muY * BC);
          combinedSlipForces(tyre2, model, w.slipRatio / tyre2.peakSlipRatio, tanEff / tanPeak, _comb);
          fx = muX * fz * _comb.fx;
          fy = -muY * fz * _comb.fy;
          s = Math.hypot(_comb.sx, _comb.sy);
          cfa = muY * fz * BC / tyre2.tanPeakAngle;
          cfk = muX * fz * BC / tyre2.peakSlipRatio;
          w.corneringStiffness = muY * fz * BC / tanPeak;
        }
        if (tyre2.brush) w.corneringStiffness = cfa;
        w.peakSlipAngleRad = Math.atan(tanPeak);
        w.combinedSlip = s;
        const slipUse = Math.hypot(fx / (muX * fz), fy / (muY * fz));
        const fade = Math.max(0, 1 - absVx / LOW_SPEED_FADE_MS);
        if (fade > 0) {
          fx += fade * LOW_SPEED_DAMPING * muX * fz * vsx;
          fy -= fade * LOW_SPEED_DAMPING * muY * fz * vy;
        }
        const limit = Math.max(1, slipUse);
        const use = Math.hypot(fx / (muX * fz), fy / (muY * fz));
        if (use > limit) {
          fx *= limit / use;
          fy *= limit / use;
        }
        w.circleFraction = Math.min(use, 1);
        const wetTrailMult = wWaterMm > 0 ? wetPneumaticTrailScale(td.wetTraits ?? SLICK_TRAITS, wWaterMm, absVx, w.wear) : 1;
        w.patchHalfLengthM = contactHalfLengthM(R0, w.deflection);
        const trail0 = model.trailShare === void 0 ? w.patchHalfLengthM / 3 : w.patchHalfLengthM * model.trailShare;
        w.mz = -fy * trail0 * wetTrailMult * Math.max(0, 1 - s);
        const yCpShift = THREE5.MathUtils.clamp(
          -0.35 * geo.width * Math.sin(w.camberLeftRad) + fy / Math.max(500, fz) * 0.018,
          -0.45 * geo.width,
          0.45 * geo.width
        );
        w.mx = fz * yCpShift;
        const patchB = PATCH_HALF_WIDTH_SHARE * geo.width;
        const kTwist = patchTwistStiffness(cfa, cfk, model.relaxationLengthY, model.relaxationLengthX, w.patchHalfLengthM, patchB);
        const maxTwist = kTwist > 0 ? 0.5 * (muX + muY) * fz * spinFrictionArmM(w.patchHalfLengthM, patchB) / kTwist : 0;
        const ownSteerDelta = Number.isFinite(w.twistSteerRad) ? w.steerRad - cmdSteerRad - w.twistSteerRad : 0;
        const psiRate = (w.isFront ? this.cmdSteerRateRadS : 0) + ownSteerDelta / h + this.angularVelocity.dot(_n);
        w.twistRad = stepPatchTwist(w.twistRad, psiRate * h, absVx * h, w.patchHalfLengthM, maxTwist);
        const twistRate = psiRate - absVx / Math.max(1e-3, w.patchHalfLengthM) * w.twistRad;
        const mTwistMax = kTwist * maxTwist;
        w.mzTwist = -THREE5.MathUtils.clamp(kTwist * (w.twistRad + PATCH_TWIST_DAMPING_S * twistRate), -mTwistMax, mTwistMax);
      } else {
        w.combinedSlip = 0;
        w.circleFraction = 0;
        w.patchHalfLengthM = 0;
        w.corneringStiffness = 0;
        w.mz = 0;
        w.mzTwist = 0;
        w.twistRad = 0;
        w.mx = 0;
      }
      w.twistSteerRad = w.steerRad - cmdSteerRad;
      tyreTorque[i] = -fx * w.rollingRadius;
      const hydroDrag = wWaterMm > 0 && vx > 0.5 ? hydrodynamicDragN(wWaterMm, absVx, geo.width, fz) : 0;
      fx -= hydroDrag;
      w.fx = fx;
      w.fy = fy;
      if (w.isFront) {
        _kpGeo.kpiRad = kin.kpiRad;
        _kpGeo.casterRad = kin.casterRad;
        _kpGeo.scrubRadiusM = kin.kingpinScrubM;
        _kpGeo.casterTrailM = kin.kingpinTrailM;
        const tyreKingpinNm = kingpinMomentNm(
          _ex,
          _ey,
          _ez,
          _n,
          _fw,
          _lw,
          w.isLeft ? -1 : 1,
          w.steerRad,
          w.loadedRadius,
          _kpGeo,
          fx,
          fy,
          fz,
          w.mz + w.mzTwist,
          w.mx
        );
        w.gyroSteerNm = this.wheelGyroSteerNm(w, _fw);
        ffbMz += tyreKingpinNm + flatSpotThumpNm(w.flatSpotSeverity, w.rotationRad, w.omega, fz, w.circumferentialWear) + w.gyroSteerNm;
      }
      let dragX = 0;
      let dragY = 0;
      const patchSpeed = Math.hypot(vx, vy);
      const dragN = surfaceDragN(g.props?.rollingResistance ?? 0, fz, patchSpeed);
      if (dragN > 0) {
        dragX = -dragN * vx / patchSpeed;
        dragY = -dragN * vy / patchSpeed;
      }
      _f.copy(_fw).multiplyScalar(fx + dragX).addScaledVector(_lw, fy + dragY);
      _f.x += fz * g.nx;
      _f.z += fz * g.nz;
      this.addForceAt(_f, _p);
      const mzBody = w.mz + w.mzTwist;
      if (mzBody !== 0) this.torque.addScaledVector(_n, mzBody);
      const inX = w.isLeft ? -1 : 1;
      const fIn = inX * (_f.dot(_ex) + fz * g.ny * _ex.y);
      const fFwd = _f.dot(_ez) + fz * g.ny * _ez.y;
      const tDrive = Math.abs(w.driveTorqueNm);
      const fDrive = tDrive > 0 ? tDrive / (tDrive + w.brakeTorqueNm) * (fx + hydroDrag) * _fw.dot(_ez) : 0;
      const sfIn = inX * this.bodySpecificForce.dot(_ex);
      const sfFwd = this.bodySpecificForce.dot(_ez);
      const jack = fIn * kin.contactInboardPerBump + (fFwd - fDrive) * kin.contactForwardPerBump + fDrive * kin.hubForwardPerBump - axle3.unsprungMass * (sfIn * kin.hubInboardPerBump + sfFwd * kin.hubForwardPerBump);
      const link = w.suspensionForce - jack;
      const hubAcc = (fz * g.ny - link * _ey.y) / axle3.unsprungMass - G2;
      w.hubVy += hubAcc * h;
      w.hubY += w.hubVy * h;
      _f.set(0, link * _ey.y, 0);
      this.addForceAt(_f, w.hardpointWorld);
    }
    const driverNm = driverRackTorqueNm(ffbMz, this.velocity.dot(_ez), this.powerSteering);
    this.telemetry.ffbTorqueNorm = THREE5.MathUtils.clamp(driverNm / FFB_REFERENCE_NM, -1, 1);
    this.ffbSum += this.telemetry.ffbTorqueNorm;
    this.ffbSamples++;
    this.ffbStepSum += this.telemetry.ffbTorqueNorm;
    this.ffbStepSamples++;
    this.solveDrivetrain(h, inp, tyreTorque);
    if (this.config.aero.rhMap) this.applyMapAero(h, this.config.aero.rhMap);
    else this.applyAero();
    this.applyPlankContact();
    this.bodySpecificForce.set(this.force.x / this.totalMassKg, this.force.y / this.sprungMassKg, this.force.z / this.totalMassKg);
    this.force.y -= this.sprungMassKg * G2;
    const tank = this.config.chassis.fuelTank;
    if (tank && this.fuelKg > 0) {
      _r.set(0, tank.y, tank.z).applyQuaternion(this.quaternion);
      this.torque.add(_tmp.crossVectors(_r, _f.set(0, -this.fuelKg * G2, 0)));
    }
    this.velocity.x += this.force.x / this.totalMassKg * h;
    this.velocity.z += this.force.z / this.totalMassKg * h;
    this.velocity.y += this.force.y / this.sprungMassKg * h;
    this.wallPrevCg.copy(this.position);
    this.position.addScaledVector(this.velocity, h);
    _w.copy(this.angularVelocity).applyQuaternion(_qd.copy(this.quaternion).invert());
    _tmp.copy(this.torque).applyQuaternion(_qd);
    const I = this.inertiaBody;
    let hx = 0;
    let hz = 0;
    for (const w of this.wheels) {
      const spin = this.axles[w.isFront ? 0 : 1].wheelInertia * w.omega;
      hx += spin * Math.cos(w.steerRad);
      hz -= spin * Math.sin(w.steerRad);
    }
    const lx = I.x * _w.x + hx;
    const ly = I.y * _w.y;
    const lz = I.z * _w.z + hz;
    const gx = _w.y * lz - _w.z * ly;
    const gy = _w.z * lx - _w.x * lz;
    const gz = _w.x * ly - _w.y * lx;
    _w.x += (_tmp.x - gx) / I.x * h;
    _w.y += (_tmp.y - gy) / I.y * h;
    _w.z += (_tmp.z - gz) / I.z * h;
    this.angularVelocity.copy(_w).applyQuaternion(this.quaternion);
    const ox = this.angularVelocity.x * 0.5 * h;
    const oy = this.angularVelocity.y * 0.5 * h;
    const oz = this.angularVelocity.z * 0.5 * h;
    const q = this.quaternion;
    _qd.set(ox, oy, oz, 0).multiply(q);
    q.set(q.x + _qd.x, q.y + _qd.y, q.z + _qd.z, q.w + _qd.w).normalize();
    for (const w of this.wheels) w.rotationRad = (w.rotationRad + w.omega * h) % (2 * Math.PI);
    this.applyWallContacts();
  }
  /** I^-1 v in world axes (body-frame diagonal inertia) */
  applyInverseInertia(v, out) {
    _qi.copy(this.quaternion).invert();
    out.copy(v).applyQuaternion(_qi);
    out.set(out.x / this.inertiaBody.x, out.y / this.inertiaBody.y, out.z / this.inertiaBody.z);
    return out.applyQuaternion(this.quaternion);
  }
  /** Inverse effective mass of the body at offset r along unit direction d */
  inverseMassAlong(r, d) {
    _rxd.crossVectors(r, d);
    this.applyInverseInertia(_rxd, _w2);
    return 1 / this.totalMassKg + d.dot(_rxd.crossVectors(_w2, r));
  }
  applyImpulseAt(j, r) {
    this.velocity.addScaledVector(j, 1 / this.totalMassKg);
    _rxd.crossVectors(r, j);
    this.angularVelocity.add(this.applyInverseInertia(_rxd, _w2));
  }
  /**
   * Ground under a wheel's contact patch (`ContactPatch.ts`): the enveloped road height and plane normal over a patch
   * as long as the tyre's deflection chord (at least `CONTACT_PATCH_MIN_HALF_LENGTH_M` each way) and as wide as its
   * tread, headed along the road wheel (last sub-step's steer). False when nothing is under the patch centre.
   */
  queryContactPatch(w) {
    const geo = w.isFront ? this.tyres[0].data.front : this.tyres[1].data.rear;
    const R0 = geo.radius;
    const d = Math.min(Math.max(0, w.deflection), R0);
    const halfLength = Math.max(CONTACT_PATCH_MIN_HALF_LENGTH_M, Math.sqrt(d * (2 * R0 - d)));
    const c = Math.cos(w.steerRad);
    const s = Math.sin(w.steerRad);
    const fx = _ez.x * c + _ex.x * s;
    const fz = _ez.z * c + _ex.z * s;
    const fl = Math.sqrt(fx * fx + fz * fz);
    const p = w.hardpointWorld;
    if (fl < 1e-3) return this.ground.query(p.x, p.z, p.y + GROUND_PROBE_UP_M, w.ground);
    return queryContactPatch(
      this.ground,
      p.x,
      p.z,
      p.y + GROUND_PROBE_UP_M,
      fx / fl,
      fz / fl,
      halfLength,
      TREAD_HALF_WIDTH_SHARE * geo.width,
      R0,
      CONTACT_MAX_SLOPE,
      w.ground
    );
  }
  /**
   * A tyre meets an abrupt rise (a surface seam, the edge of a raised verge) along its contact arc: over a step
   * of height d it rises across √(2Rd − d²) of travel, so the contact height climbs at most travel·√(d / 2R)
   * per step instead of jumping (a one-step jump drives the whole step into the tyre spring and launches the
   * car). Gentle grades pass straight through, and so do drops: the contact patch's trailing samples already hold the
   * tyre up on an edge until it has rolled off (`queryContactPatch`).
   */
  climbStep(w, h) {
    const g = w.ground;
    const R0 = (w.isFront ? this.tyres[0].data.front : this.tyres[1].data.rear).radius;
    const rise = g.height - w.contactY;
    if (!(rise > 0) || w.hubY - R0 >= g.height) {
      w.contactY = g.height;
      return;
    }
    const travel = Math.hypot(w.hardpointVel.x, w.hardpointVel.z) * h;
    const d = Math.min(rise, R0);
    const allowed = Math.max(travel * 0.25, travel * Math.sqrt(d / (2 * R0)), STEP_CLIMB_MIN_M);
    w.contactY = rise > allowed ? w.contactY + allowed : g.height;
    g.height = w.contactY;
  }
  /**
   * Barriers: the outline probes against the wall segments. A probe past a wall (on the far side from the CG, within
   * the segment) gets an impulse with a capped rebound and wall friction, and the body is pushed fully back out along
   * the wall normal. The impulse acts at the CG's height: a barrier loads the whole side of the body, so a hit yaws
   * the car but does not roll it over the wall. The CG's own path is swept against the walls as well, so it can never
   * end up behind one (the side the CG is on is what the probes measure from).
   */
  applyWallContacts() {
    const walls = this.walls;
    const wasTouching = this.wallContactNow;
    this.wallContactNow = false;
    if (!walls) return;
    const p = this.position;
    const prev = this.wallPrevCg;
    const n = walls.near(p.x, p.z, this.wallQueryRadius + Math.hypot(p.x - prev.x, p.z - prev.z), this.wallIds);
    if (n === 0) return;
    let impact = 0;
    let hitX = 0;
    let hitZ = 0;
    if (wallSweep(walls, this.wallIds, n, prev.x, prev.z, p.x, p.z, p.y, WALL_Y_SLACK_M, _wallHit) >= 0) {
      this.wallContactNow = true;
      p.x += _wallHit.nx * (_wallHit.depth + WALL_SKIN_M);
      p.z += _wallHit.nz * (_wallHit.depth + WALL_SKIN_M);
      impact = Math.max(impact, this.wallImpulse(_r.set(0, 0, 0), _wallHit.nx, _wallHit.nz));
    }
    for (const probe of this.wallProbePoints) {
      _p.copy(probe).applyQuaternion(this.quaternion).add(p);
      const depth = wallPenetration(walls, this.wallIds, n, _p.x, _p.y, _p.z, p.x, p.z, WALL_MAX_DEPTH_M, WALL_Y_SLACK_M, _wallHit);
      if (depth <= 0) continue;
      this.wallContactNow = true;
      _r.subVectors(_p, p);
      _r.y = 0;
      const hitMs = this.wallImpulse(_r, _wallHit.nx, _wallHit.nz);
      if (hitMs > impact) {
        impact = hitMs;
        hitX = probe.x;
        hitZ = probe.z;
      }
      p.x += _wallHit.nx * (depth + WALL_SKIN_M);
      p.z += _wallHit.nz * (depth + WALL_SKIN_M);
    }
    if (this.wallContactNow) {
      this.wallContactStep = true;
      if (!wasTouching) this.wallContactPeakMs = 0;
      const harder = impact >= this.wallContactPeakMs + WALL_IMPACT_HARDER_MS;
      this.wallContactPeakMs = Math.max(this.wallContactPeakMs, impact);
      this.wallImpactStep = Math.max(this.wallImpactStep, impact);
      if ((!wasTouching || harder) && impact >= WALL_IMPACT_EVENT_MS) {
        this.onEvent?.({ type: "WALL_IMPACT", speedMs: impact, localX: hitX, localZ: hitZ });
      }
    }
  }
  /**
   * Barrier impulse at the horizontal lever arm `r` against a wall with normal (nx, nz): the into-wall speed there
   * becomes a rebound of WALL_RESTITUTION × that speed (at most WALL_MAX_REBOUND_MS), and wall friction scrubs the
   * sliding speed along the barrier. Returns the into-wall speed (m/s, 0 when the point is already leaving).
   */
  wallImpulse(r, nx, nz) {
    _n.set(nx, 0, nz);
    _v.crossVectors(this.angularVelocity, r).add(this.velocity);
    const vn = _v.dot(_n);
    if (vn >= 0) return 0;
    const jn = (Math.min(WALL_RESTITUTION * -vn, WALL_MAX_REBOUND_MS) - vn) / this.inverseMassAlong(r, _n);
    this.applyImpulseAt(_f.copy(_n).multiplyScalar(jn), r);
    _v.crossVectors(this.angularVelocity, r).add(this.velocity);
    _v.addScaledVector(_n, -_v.dot(_n));
    _v.y = 0;
    const vt = _v.length();
    if (vt > 1e-4) {
      _v.divideScalar(vt);
      const jt = Math.min(vt / this.inverseMassAlong(r, _v), WALL_FRICTION * jn);
      this.applyImpulseAt(_f.copy(_v).multiplyScalar(-jt), r);
    }
    return -vn;
  }
  /**
   * Engine, clutch, ramp LSD and brakes as velocity constraints (sequential impulses, accumulated and
   * clamped to each element's torque capacity).
   */
  solveDrivetrain(h, inp, tyreTorque) {
    const cfg = this.config;
    const eng = cfg.engine;
    const gb = cfg.gearbox;
    const ers = cfg.ers;
    const mode2 = cfg.performanceModes[this.performanceMode];
    const W = this.wheels;
    const ratio = this.totalRatio();
    const rpm = this.rpm;
    const omegaE = Math.max(50, this.engineOmega);
    if (rpm >= gb.gears.redline_rpm) this.limiterTimer = eng.limiterCutS;
    const mapIdx = THREE5.MathUtils.clamp(Math.round(this.engineMap), 1, 5);
    const engineMapTorqueScale = [1, 0.985, 0.96, 0.925, 0.87][mapIdx - 1] ?? 1;
    const wetPedalBlend = Math.max(eng.wetPedalMap ? this.wetness : 0, mapIdx >= 4 ? (mapIdx - 3) * 0.35 : 0);
    const lowGearWetExp = this.gear >= 1 && this.gear <= 4 ? (5 - this.gear) * 0.065 * wetPedalBlend : 0;
    const baseExp = (mapIdx >= 3 ? 1 + (mapIdx - 2) * 0.12 : 1) + lowGearWetExp;
    const rawThrottle = baseExp > 1 ? Math.pow(inp.throttle, baseExp) : inp.throttle;
    let plate = this.luts.throttle.evaluate(rawThrottle);
    const dn = gb.downshift;
    const downshifting = dn !== void 0 && this.sinceDownshiftS < dn.clutchHomeS && this.sinceDownshiftS < this.sinceUpshiftS;
    if (downshifting && dn.blip && this.sinceDownshiftS < Math.max(dn.neutralS, dn.clutchReleaseS)) {
      const wanted = Math.min(Math.abs(this.drivenOmega() * ratio) * RADS2RPM, gb.gears.redline_rpm);
      const emptiesS = (eng.torqueResponseS?.fall ?? 0) + 60 / Math.max(rpm, eng.idleRpm);
      const stillGains = this.icePlate * this.luts.power.evaluate(rpm) * 1e3 / omegaE / eng.inertia * emptiesS * RADS2RPM;
      if (rpm + stillGains < wanted) plate = Math.max(plate, dn.blip.level * Math.min(1, this.sinceDownshiftS / Math.max(1e-6, dn.blip.riseS)));
    }
    const resp = eng.torqueResponseS;
    if (resp) {
      const tau = (plate > this.icePlate ? resp.rise : resp.fall) + 60 / Math.max(rpm, eng.idleRpm);
      this.icePlate += (plate - this.icePlate) * Math.min(1, h / tau);
    } else {
      this.icePlate = plate;
    }
    plate = Math.max(this.icePlate, THREE5.MathUtils.clamp((eng.idleRpm + 200 - rpm) / 800, 0, 0.15));
    if (this.limiterTimer > 0) plate = 0;
    const shiftCut = gb.upshiftCutS !== void 0 && this.sinceUpshiftS < gb.upshiftCutS;
    if (shiftCut && gb.upshiftCutLift) plate = 0;
    const sparkShare = shiftCut ? 0 : inp.ignitionCut ?? 1;
    const turbo = eng.turbo;
    const boostShare = turbo && this.turbocharged ? Math.min(1, (1 + this.turboBoost) / (1 + turboSteadyBoost(turbo, rpm) * plate)) : 1;
    const airShare = eng.airDensitySensitivity ? 1 + eng.airDensitySensitivity * (this.airDensity / cfg.aero.airDensity - 1) : 1;
    const tCombustion = plate * sparkShare * this.luts.power.evaluate(rpm) * engineMapTorqueScale * airShare * 1e3 / omegaE;
    let tIce = tCombustion * boostShare - (1 - plate) * this.luts.coast.evaluate(rpm) * mode2.coastTorqueScale * this.engineBrakingScale;
    let turboDeficit = tCombustion * (1 - boostShare);
    if (this.shiftTimer > 0 && tIce > 0 && !downshifting) {
      tIce *= gb.shiftTorqueFraction;
      turboDeficit *= gb.shiftTorqueFraction;
    }
    if (tIce > 0) tIce *= this.damagePowerMult;
    const axleOmega = this.drivenOmega();
    const wheelSideRpm = Math.abs(axleOmega * ratio) * RADS2RPM;
    const cl = cfg.clutch;
    let engage = 0;
    if (this.gear !== 0) {
      let biteRpm = cl.biteRpm;
      if (cl.launchRpm !== void 0 && Math.abs(this.gear) === 1) {
        const launch = THREE5.MathUtils.clamp((inp.throttle - 0.2) / 0.6, 0, 1);
        biteRpm += launch * Math.max(0, cl.launchRpm - cl.lockRpm);
      }
      const lockRpm = biteRpm + (cl.lockRpm - cl.biteRpm);
      const t = THREE5.MathUtils.clamp((rpm - biteRpm) / (lockRpm - biteRpm), 0, 1);
      engage = wheelSideRpm >= lockRpm ? 1 : t * t * (3 - 2 * t);
      if (wheelSideRpm < eng.idleRpm) {
        const pedal = THREE5.MathUtils.clamp(inp.throttle / 0.05, 0, 1);
        const turning = THREE5.MathUtils.smoothstep(wheelSideRpm, 0.7 * eng.idleRpm, eng.idleRpm);
        engage *= Math.max(pedal, turning);
      }
      if (inp.clutch !== void 0) engage = Math.min(engage, 1 - inp.clutch);
      if (gb.upshiftNeutralS !== void 0 && this.sinceUpshiftS < gb.upshiftNeutralS) engage = 0;
      if (downshifting) {
        const from = Math.max(dn.neutralS, dn.clutchReleaseS);
        if (this.sinceDownshiftS >= from && Math.abs(rpm - wheelSideRpm) < 0.02 * Math.max(rpm, wheelSideRpm)) {
          this.sinceDownshiftS = dn.clutchHomeS;
        } else {
          const home = this.sinceDownshiftS < from ? 0 : (this.sinceDownshiftS - from) / Math.max(1e-6, dn.clutchHomeS - from);
          engage = Math.min(engage, home);
        }
      }
    }
    this.clutchEngagement = engage;
    const clutchCap = cl.maxTorqueNm * engage;
    const soc = this.ersEnergyJ / ers.ERS_MAX_CHARGE;
    const speedKmh = this.velocity.length() * 3.6;
    const topGear = this.gear === gb.ratios.length;
    let pK = 0;
    let deployAllowed = false;
    let liftW = 0;
    const everyGear = ers.liftHarvestEveryGear;
    const coupled = engage > 0.9 && this.gear > 0;
    if (coupled) {
      if (everyGear && inp.throttle < ers.liftThrottle) {
        liftW = ers.topGearLiftHarvestW * mode2.liftHarvestScale * (1 - inp.throttle / ers.liftThrottle);
      }
      if (inp.brake > 0.05) {
        pK = -ers.maxHarvestW * mode2.brakeHarvestScale * Math.min(1, inp.brake * 3);
      } else if (liftW > 0) {
        pK = -liftW;
      } else if (!everyGear && topGear && inp.throttle < ers.liftThrottle) {
        pK = -ers.topGearLiftHarvestW * mode2.liftHarvestScale;
      } else if (topGear && inp.throttle > 0.95 && mode2.topGearClipHarvestW > 0) {
        pK = -mode2.topGearClipHarvestW;
      } else if (inp.throttle > 0.05 && inp.throttle < 0.9 && mode2.partThrottleHarvestW > 0) {
        pK = -mode2.partThrottleHarvestW;
      } else if (inp.throttle > 0.05 && soc > mode2.socFloor && this.lapDeployJ < ers.deployPerLapJ + this.extraDeployJ) {
        deployAllowed = mode2.deployFraction > 0;
        pK = ers.ERS_MAX_DEPLOY * mode2.deployFraction * this.luts.deployVsSpeed[this.performanceMode].evaluate(speedKmh) * this.luts.deployVsGear.evaluate(this.gear) * inp.throttle;
      }
      if (pK < 0 && this.wetness > 0) {
        const wetClip = Math.max(
          0.35,
          (1 - 0.32 * this.wetness) * (1 - 0.18 * Math.min(1.5, Math.abs(this.telemetry.latG)) * this.wetness)
        );
        pK *= wetClip;
        liftW *= wetClip;
      }
      if (pK < 0 && (soc >= 1 || this.lapHarvestJ >= ers.harvestPerLapJ)) pK = liftW = 0;
    }
    const br = cfg.brakes;
    const mig = br.migration ?? { amount: 0.015, rampStart: 0 };
    const migAmount = this.liveBrakeMigrationAmount;
    this.dynamicBrakeBias = br.brakeByWire !== false || migAmount > 0 ? computeDynamicBrakeMigration(this.brakeBias, inp.brake, migAmount, mig.rampStart) : this.brakeBias;
    const bias = this.dynamicBrakeBias;
    let tK = 0;
    if (pK > 0) tK = Math.min(pK / omegaE, this.luts.mgukDeploy.evaluate(rpm)) * sparkShare;
    else if (pK < 0) {
      let cap = this.luts.mgukHarvest.evaluate(rpm);
      if (inp.brake > 0.05 && br.brakeByWire !== false && ratio !== 0) {
        const rearDemand = 2 * inp.brake * br.maxTorqueNm * (1 - bias);
        cap = Math.min(cap, Math.max(0, rearDemand / (Math.abs(ratio) * gb.efficiency) - Math.max(0, -tIce)));
      }
      tK = -Math.min(-pK / omegaE, cap);
      if (everyGear && liftW > 0 && ratio !== 0) {
        const lift = Math.min(liftW / omegaE, this.luts.mgukHarvest.evaluate(rpm), everyGear.maxAxleTorqueNm / Math.abs(ratio));
        tK = inp.brake > 0.05 ? Math.min(tK, -lift) : -lift;
      }
    }
    if (deployAllowed && turboDeficit > 0) {
      const fillCap = Math.min(this.luts.mgukDeploy.evaluate(rpm), ers.ERS_MAX_DEPLOY * this.luts.deployVsGear.evaluate(this.gear) / omegaE);
      tK = Math.max(tK, Math.min(fillCap * sparkShare, tK + turboDeficit));
    }
    if (this.limiterTimer > 0 && tK > 0) tK = 0;
    const powerCap = this.luts.powerCap;
    if (powerCap && tIce + tK > 0) {
      const capW = powerCap.evaluate(rpm) * (this.luts.powerCapVsSpeed?.evaluate(speedKmh) ?? 1) * 1e3;
      const capNm = capW / (omegaE * gb.efficiency);
      if (tIce + tK > capNm) {
        tIce = Math.max(Math.min(tIce, 0), capNm - tK);
        tK = Math.min(tK, capNm - tIce);
      }
    }
    this.mgukTorque = tK;
    const crankBrake = Math.max(0, -tK) + Math.max(0, -tIce);
    const driveBrake = (inp.brake > 0.05 || liftW > 0) && br.brakeByWire !== false ? crankBrake * engage * Math.abs(ratio) * gb.efficiency / 2 : 0;
    const [dl, dr] = this.drivenWheels;
    for (let i = 0; i < 4; i++) {
      const w = W[i];
      const demand = inp.brake * (inp.brakeWheelScale ? inp.brakeWheelScale[i] : 1) * br.maxTorqueNm * (w.isFront ? bias : 1 - bias);
      const friction = (i === dl || i === dr ? Math.max(0, demand - driveBrake) : demand) * w.brakeDisc.muFactor;
      const compound2 = this.tyres[w.isFront ? 0 : 1].data;
      const tyre2 = compound2.modelData;
      const rollV = w.vx;
      const softDrag = 1 + (compound2.pressureData.pressureRollingGain ?? 0) * (compound2.pressureData.optimalPsi / Math.max(1, w.pressurePsi) - 1);
      const scrub = (tyre2.rollingResistanceSlipGain ?? 0) * Math.min(w.combinedSlip, tyre2.rollingResistanceSlipMax ?? SCRUB_MAX_SLIP) * Math.min(1, Math.abs(w.omega) / SCRUB_FULL_SPIN_RADS);
      const rollingResistance = (tyre2.rollingResistance + (tyre2.rollingResistanceSpeedSq ?? 0) * rollV * rollV) * softDrag * (1 + scrub * softDrag);
      const handbrake = !w.isFront && inp.handbrake ? inp.handbrake * (br.handbrakeTorqueNm ?? 0) : 0;
      w.brakeTorqueNm = friction + handbrake + w.fz * rollingResistance * w.rollingRadius;
    }
    const brakeLock = cfg.differential.brakeLock;
    const cw = this.coupledWheels;
    if (brakeLock) {
      const map = tIce + tK > 0 ? brakeLock.power : brakeLock.coast;
      for (const [pl, pr] of this.drivenPairs) {
        const l = Math.abs(W[pl].omega);
        const r = Math.abs(W[pr].omega);
        const spin = Math.max(l, r) / Math.max(1, Math.min(l, r)) - 1;
        const share = THREE5.MathUtils.clamp((spin - map.deadZone) / Math.max(1e-6, map.fullSpin - map.deadZone), 0, 1);
        W[l > r ? pl : pr].brakeTorqueNm += share * map.torqueNm;
      }
    }
    const Ie = eng.inertia;
    const Iw = _wheelInertia;
    const wW = _wheelOmega;
    for (let i = 0; i < 4; i++) {
      Iw[i] = this.axles[W[i].isFront ? 0 : 1].wheelInertia;
      wW[i] = W[i].omega + tyreTorque[i] / Iw[i] * h;
    }
    const tCrank = tIce + tK;
    const tDriveline = tCrank > 0 ? tCrank * (1 - (1 - gb.efficiency) * engage) : tCrank;
    let wE = this.engineOmega + tDriveline / Ie * h;
    const accB = _brakeImpulse.fill(0);
    let accC = 0;
    let accD = 0;
    const half = 0.5 * ratio;
    let mC = ratio !== 0 ? 1 / (1 / Ie + half * half / Iw[dl] + half * half / Iw[dr]) : 0;
    let mD = 1 / (1 / Iw[dl] + 1 / Iw[dr]);
    const shaft = cfg.differential.halfshaft;
    let gammaC = 0;
    let biasC = 0;
    let gammaD = 0;
    let biasD = 0;
    if (shaft) {
      const k = shaft.stiffnessNmPerRad;
      const cS = shaft.dampingNmsPerRad;
      if (ratio !== 0) {
        const kC = 2 * k / (ratio * ratio);
        const denC = 2 * cS / (ratio * ratio) + h * kC;
        gammaC = 1 / (h * denC);
        biasC = kC * ratio * this.shaftTwistMeanRad / denC;
        mC = 1 / (1 / mC + gammaC);
      }
      const denD = 0.5 * cS + h * 0.5 * k;
      gammaD = 1 / (h * denD);
      biasD = 0.5 * k * -2 * this.shaftTwistHalfDiffRad / denD;
      mD = 1 / (1 / mD + gammaD);
    }
    const diffCfg = cfg.differential;
    const diff = diffCfg.settings;
    const cot = (deg) => 1 / Math.tan(Math.max(5, deg) * DEG2RAD3);
    const hiSpdKmh = diffCfg.hiSpdSwitchKmh ?? 250;
    const smooth = THREE5.MathUtils.smoothstep;
    const turnedIn = smooth(Math.abs(inp.steer) * this.maxSteerRad * RAD2DEG3, DIFF_TURNED_IN_DEG[0], DIFF_TURNED_IN_DEG[1]);
    const brakeW = smooth(inp.brake, DIFF_BRAKE_PHASE[0], DIFF_BRAKE_PHASE[1]);
    const powerW = smooth(inp.throttle, DIFF_POWER_PHASE[0], DIFF_POWER_PHASE[1]);
    let entryW = brakeW * (1 - turnedIn * (1 - brakeW));
    let exitW = powerW * (1 - turnedIn * (1 - powerW)) * (1 - brakeW);
    let powerCoeff = diff.power;
    let coastCoeff = THREE5.MathUtils.lerp(diff.coast, diffCfg.coastBraking ?? diff.coast, entryW);
    if (diffCfg.threePhase) {
      const hiSpdW = speedKmh < 1 ? 1 : smooth(speedKmh, hiSpdKmh - DIFF_HISPD_BLEND_KMH, hiSpdKmh + DIFF_HISPD_BLEND_KMH);
      entryW *= 1 - hiSpdW;
      exitW = Math.max(exitW, hiSpdW);
      const level = (dial) => (THREE5.MathUtils.clamp(dial, 1, 12) - 1) / 11;
      const mid = level(this.diffMidLevel);
      powerCoeff = THREE5.MathUtils.lerp(mid, level(this.diffExitLevel), exitW);
      coastCoeff = THREE5.MathUtils.lerp(mid, level(this.diffEntryLevel), entryW);
    } else {
      const dial = (level) => 0.65 + (THREE5.MathUtils.clamp(level, 1, 12) - 1) / 11 * 0.7;
      powerCoeff = THREE5.MathUtils.clamp(diff.power * dial(this.diffExitLevel) / dial(this.diffExitDefault), 0, 1);
      coastCoeff = THREE5.MathUtils.clamp(coastCoeff * dial(this.diffEntryLevel) / dial(this.diffEntryDefault), 0, 1);
    }
    this.diffActivePhase = entryW > 0.5 ? "ENTRY" : exitW > 0.5 ? "EXIT" : "MID";
    const lockPower = powerCoeff * diff.friction_faces * cot(diff.power_ramp_deg);
    const lockCoast = coastCoeff * diff.friction_faces * cot(diff.coast_ramp_deg);
    let lockTorque = diff.preload;
    const awd = cfg.awd;
    let accX = 0;
    let accS = 0;
    let mX = 0;
    let gammaX = 0;
    let xLo = 0;
    let xHi = 0;
    let mS = 0;
    let lockPowerS = 0;
    let lockCoastS = 0;
    let lockS = 0;
    let sl = 0;
    let sr = 0;
    if (awd && cw) {
      [sl, sr] = cw;
      const ramp = Math.max(1e-6, awd.centre.rampNmPerRadS);
      gammaX = 1 / (h * ramp);
      mX = 1 / (0.25 * (1 / Iw[sl] + 1 / Iw[sr] + 1 / Iw[dl] + 1 / Iw[dr]) + gammaX);
      const gate = THREE5.MathUtils.clamp(inp.throttle / AWD_THROTTLE_ENGAGE, 0, 1) * THREE5.MathUtils.clamp(1 - inp.brake / AWD_BRAKE_RELEASE, 0, 1);
      const cap = awd.centre.maxTorqueNm * gate * h;
      if (ratio < 0) xLo = -cap;
      else xHi = cap;
      mS = 1 / (1 / Iw[sl] + 1 / Iw[sr]);
      const sd = awd.secondaryDiff;
      lockPowerS = sd.power * sd.friction_faces * cot(sd.power_ramp_deg);
      lockCoastS = sd.coast * sd.friction_faces * cot(sd.coast_ramp_deg);
      lockS = sd.preload;
    }
    for (let it = 0; it < SOLVER_ITERATIONS; it++) {
      for (let i = 0; i < 4; i++) {
        const max = W[i].brakeTorqueNm * h;
        const prev = accB[i];
        accB[i] = THREE5.MathUtils.clamp(prev - wW[i] * Iw[i], -max, max);
        wW[i] += (accB[i] - prev) / Iw[i];
      }
      if (clutchCap > 0 && ratio !== 0) {
        const c = wE - half * (wW[dl] + wW[dr]);
        const max = clutchCap * h;
        const prev = accC;
        accC = THREE5.MathUtils.clamp(prev - (c + biasC + gammaC * prev) * mC, -max, max);
        const d = accC - prev;
        wE += d / Ie;
        wW[dl] -= half * d / Iw[dl];
        wW[dr] -= half * d / Iw[dr];
      }
      if (awd && cw) {
        const c = 0.5 * (wW[sl] + wW[sr]) - 0.5 * (wW[dl] + wW[dr]);
        const prev = accX;
        accX = THREE5.MathUtils.clamp(prev - (c + gammaX * prev) * mX, xLo, xHi);
        const d = 0.5 * (accX - prev);
        wW[sl] += d / Iw[sl];
        wW[sr] += d / Iw[sr];
        wW[dl] -= d / Iw[dl];
        wW[dr] -= d / Iw[dr];
      }
      let tIn = -accC / h * ratio;
      if (awd) tIn -= accX / h;
      lockTorque = diff.preload + Math.abs(tIn) * (tIn >= 0 ? lockPower : lockCoast);
      {
        const c = wW[dl] - wW[dr];
        const max = lockTorque * h;
        const prev = accD;
        accD = THREE5.MathUtils.clamp(prev - (c + biasD + gammaD * prev) * mD, -max, max);
        const d = accD - prev;
        wW[dl] += d / Iw[dl];
        wW[dr] -= d / Iw[dr];
      }
      if (awd && cw) {
        const tInS = (ratio < 0 ? -accX : accX) / h;
        lockS = awd.secondaryDiff.preload + Math.abs(tInS) * (tInS >= 0 ? lockPowerS : lockCoastS);
        const c = wW[sl] - wW[sr];
        const max = lockS * h;
        const prev = accS;
        accS = THREE5.MathUtils.clamp(prev - c * mS, -max, max);
        const d = accS - prev;
        wW[sl] += d / Iw[sl];
        wW[sr] -= d / Iw[sr];
      }
    }
    this.lsdLockTorque = lockTorque;
    if (awd) {
      this.centreCouplingTorqueNm = accX / h;
      this.coupledLockTorqueNm = lockS;
    }
    if (shaft) {
      const k = shaft.stiffnessNmPerRad;
      const den = shaft.dampingNmsPerRad + h * k;
      const tMean = clutchCap > 0 && ratio !== 0 ? -(accC / h) * half : 0;
      this.shaftTwistMeanRad += h * (tMean - k * this.shaftTwistMeanRad) / den;
      this.shaftTwistHalfDiffRad += h * (accD / h - k * this.shaftTwistHalfDiffRad) / den;
    }
    this.engineOmega = Math.max(0, wE);
    for (let i = 0; i < 4; i++) {
      W[i].driveTorqueNm = i === dl || i === dr ? -(accC / h) * half : 0;
      W[i].omega = wW[i];
    }
    if (awd && cw) {
      const tX = 0.5 * accX / h;
      W[dl].driveTorqueNm -= tX;
      W[dr].driveTorqueNm -= tX;
      W[sl].driveTorqueNm = tX;
      W[sr].driveTorqueNm = tX;
    }
    let pMech = tK * this.engineOmega;
    if (pMech > 0) {
      const room = Math.min(ers.deployPerLapJ + this.extraDeployJ - this.lapDeployJ, this.ersEnergyJ);
      const want = pMech / ers.deployEfficiency * h;
      if (want > room) {
        const scale2 = Math.max(0, room) / want;
        pMech *= scale2;
        this.mgukTorque *= scale2;
      }
      const e = pMech / ers.deployEfficiency * h;
      this.ersEnergyJ = Math.max(0, this.ersEnergyJ - e);
      this.lapDeployJ += e;
    } else if (pMech < 0) {
      const e = -pMech * ers.harvestEfficiency * h;
      this.ersEnergyJ = Math.min(ers.ERS_MAX_CHARGE, this.ersEnergyJ + e);
      this.lapHarvestJ += e;
    }
  }
  /** Front wing, venturi floor and rear wing on the current ride heights, with wake and body-yaw sensitivity */
  applyAero() {
    const aero = this.config.aero;
    const W = this.wheels;
    const a = this.cgToFrontM;
    const b = this.cgToRearM;
    const L = this.wheelbaseM;
    _p.set(0, this.floorOffsetY, a).applyQuaternion(this.quaternion).add(this.position);
    const fy = _p.y;
    _p.set(0, this.floorOffsetY, -b).applyQuaternion(this.quaternion).add(this.position);
    const ry = _p.y;
    const gF = 0.5 * (this.groundYUnder(W[0]) + this.groundYUnder(W[1]));
    const gR = 0.5 * (this.groundYUnder(W[2]) + this.groundYUnder(W[3]));
    this.rideFront = fy - gF;
    this.rideRear = ry - gR;
    const hMean = 0.5 * (this.rideFront + this.rideRear);
    const rakeDeg = Math.atan2(this.rideRear - this.rideFront, L) * RAD2DEG3;
    const pitchDelta = rakeDeg - this.staticRakeDeg;
    const wake = this.aeroWake;
    const air = _air.copy(this.velocity).sub(this.windWorld);
    const vF = air.dot(_ez);
    const q = 0.5 * this.airDensity * vF * vF;
    const yawDeg = Math.abs(vF) > 1 ? Math.abs(Math.atan2(air.dot(_ex), Math.abs(vF))) * RAD2DEG3 : 0;
    this.aeroYawDeg = yawDeg;
    let down = 0;
    let front = 0;
    let drag = aero.drag * wake.dragMultiplier;
    const perElement = this.dragAtElements;
    const bodyY = aero.dragCentreY ?? 0;
    let dragMoment = perElement ? drag * bodyY : 0;
    for (const wing2 of this.wings) {
      const s = wing2.spec;
      const h = s.heightRef === "front" ? this.rideFront : s.heightRef === "rear" ? this.rideRear : hMean;
      const aoa = s.name === "VENTURI_FLOOR" ? rakeDeg : s.angleDeg + pitchDelta;
      let cl = wing2.aoaCl.evaluate(aoa) * wing2.ghCl.evaluate(h);
      let cd = wing2.aoaCd.evaluate(aoa) * wing2.ghCd.evaluate(h);
      if (wing2.yawCl) cl *= wing2.yawCl.evaluate(yawDeg);
      if (wing2.yawCd) cd *= wing2.yawCd.evaluate(yawDeg);
      if (s.drs && !(this.drsFlaps === "rear" && s.name === "FRONT_WING")) {
        cl *= 1 + (s.drs.clMult - 1) * this.drsBlend;
        cd *= 1 + (s.drs.cdMult - 1) * this.drsBlend;
      }
      const wakeClMult = s.name === "FRONT_WING" ? wake.frontDownforceMultiplier : s.name === "REAR_WING" ? wake.rearDownforceMultiplier : 0.5 * (wake.frontDownforceMultiplier + wake.rearDownforceMultiplier);
      const fd = q * cl * s.area * wakeClMult;
      const dragArea = cd * s.area * wake.dragMultiplier;
      drag += dragArea;
      if (perElement) dragMoment += dragArea * (s.dragY ?? bodyY);
      down += fd;
      front += fd * ((s.positionZ + b) / L);
      _f.copy(_ey).multiplyScalar(-fd);
      _p.set(0, this.floorOffsetY, s.positionZ).applyQuaternion(this.quaternion).add(this.position);
      this.addForceAt(_f, _p);
    }
    for (const [cl, z] of [
      [aero.front_lift, a],
      [aero.rear_lift, -b]
    ]) {
      const fd = q * cl;
      down += fd;
      if (z > 0) front += fd;
      _f.copy(_ey).multiplyScalar(-fd);
      _p.set(0, this.floorOffsetY, z).applyQuaternion(this.quaternion).add(this.position);
      this.addForceAt(_f, _p);
    }
    const speed = air.length();
    const dragN = 0.5 * this.airDensity * speed * speed * drag;
    if (speed > 1e-3) {
      if (perElement && drag > 0) this.addDragAtCentre(air, dragN / speed, dragMoment / drag);
      else this.addDragAtCentre(air, dragN / speed);
    }
    this.aeroDownN = down;
    this.aeroFrontN = front;
    this.aeroDragN = dragN;
  }
  /**
   * 2D ride-height map aero: CL·A / CD·A × the ride-height tables (clearance of the pickups at the axles) × roll and yaw,
   * the front share from the balance table, plus the wings' angle offsets and the active-aero flaps; each force lags
   * by its own delay and acts at the axles
   */
  applyMapAero(h, map) {
    const W = this.wheels;
    const a = this.cgToFrontM;
    const b = this.cgToRearM;
    const L = this.wheelbaseM;
    _p.set(0, map.frontPickupY, a).applyQuaternion(this.quaternion).add(this.position);
    const fy = _p.y;
    _p.set(0, map.rearPickupY, -b).applyQuaternion(this.quaternion).add(this.position);
    const ry = _p.y;
    this.rideFront = fy - 0.5 * (this.groundYUnder(W[0]) + this.groundYUnder(W[1]));
    this.rideRear = ry - 0.5 * (this.groundYUnder(W[2]) + this.groundYUnder(W[3]));
    const rakeDeg = Math.atan2(this.rideRear - this.rideFront, L) * RAD2DEG3;
    const pitchDelta = rakeDeg - this.staticRakeDeg;
    const wake = this.aeroWake;
    const air = _air.copy(this.velocity).sub(this.windWorld);
    const vF = air.dot(_ez);
    const q = 0.5 * this.airDensity * vF * vF;
    const rollDeg = Math.asin(THREE5.MathUtils.clamp(_ex.y, -1, 1)) * RAD2DEG3;
    const yawDeg = Math.abs(vF) > 1 ? Math.atan2(air.dot(_ex), Math.abs(vF)) * RAD2DEG3 : 0;
    this.aeroYawDeg = Math.abs(yawDeg);
    const ml = this.mapLuts;
    const clMult = rhTable(map, map.cl, this.rideFront, this.rideRear) * ml.rollCl.evaluate(rollDeg) * ml.yawCl.evaluate(yawDeg);
    const cdMult = rhTable(map, map.cd, this.rideFront, this.rideRear) * ml.rollCd.evaluate(rollDeg) * ml.yawCd.evaluate(yawDeg);
    const balance = THREE5.MathUtils.clamp(
      rhTable(map, map.balance, this.rideFront, this.rideRear) + ml.rollBalance.evaluate(rollDeg) + ml.yawBalance.evaluate(yawDeg),
      0,
      1
    );
    const act = map.activeAero;
    const open = this.drsBlend;
    const rearOnly = this.drsFlaps === "rear";
    const dClAFront = rearOnly ? 0 : act.dClAFront;
    const dFlaps = Math.abs(act.dClAFront) + Math.abs(act.dClARear);
    const dCdA = rearOnly && dFlaps > 0 ? act.dCdA * Math.abs(act.dClARear) / dFlaps : act.dCdA;
    const clA = map.clA * clMult;
    let front = q * (clA * balance + dClAFront * open);
    let rear = q * (clA * (1 - balance) + act.dClARear * open);
    let cdA = map.cdA * cdMult + dCdA * open;
    for (const wing2 of this.wings) {
      const s = wing2.spec;
      const aoa = s.angleDeg + pitchDelta;
      const fd = q * wing2.aoaCl.evaluate(aoa) * s.area;
      const share = THREE5.MathUtils.clamp((s.positionZ + b) / L, 0, 1);
      front += fd * share;
      rear += fd * (1 - share);
      cdA += wing2.aoaCd.evaluate(aoa) * s.area;
    }
    front *= wake.frontDownforceMultiplier;
    rear *= wake.rearDownforceMultiplier;
    const speed = air.length();
    const drag = 0.5 * this.airDensity * speed * speed * cdA * wake.dragMultiplier;
    const lag = (tau) => tau > 0 ? Math.min(1, h / tau) : 1;
    this.mapAeroFrontN += (front - this.mapAeroFrontN) * lag(map.frontDelayS);
    this.mapAeroRearN += (rear - this.mapAeroRearN) * lag(map.rearDelayS);
    this.mapAeroDragN += (drag - this.mapAeroDragN) * lag(map.dragDelayS);
    for (const [fd, z] of [
      [this.mapAeroFrontN, a],
      [this.mapAeroRearN, -b]
    ]) {
      _f.copy(_ey).multiplyScalar(-fd);
      _p.set(0, this.floorOffsetY, z).applyQuaternion(this.quaternion).add(this.position);
      this.addForceAt(_f, _p);
    }
    if (speed > 1e-3) this.addDragAtCentre(air, this.mapAeroDragN / speed);
    this.aeroDownN = this.mapAeroFrontN + this.mapAeroRearN;
    this.aeroFrontN = this.mapAeroFrontN;
    this.aeroDragN = this.mapAeroDragN;
  }
  /** Skid-block contact at the front and rear of the plank (floor reference plane) */
  applyPlankContact() {
    const pl = this.config.aero.plank;
    const y = pl ? pl.y : this.floorOffsetY;
    for (let axle3 = 0; axle3 < 2; axle3++) {
      const z = axle3 === 0 ? pl ? pl.frontZ : this.cgToFrontM : pl ? pl.rearZ : -this.cgToRearM;
      _p.set(0, y, z).applyQuaternion(this.quaternion).add(this.position);
      if (!this.ground.query(_p.x, _p.z, _p.y + PLANK_PROBE_UP_M, _plankHit)) continue;
      const pen = _plankHit.height - _p.y;
      if (pen <= 0) continue;
      _n.set(_plankHit.nx, _plankHit.ny, _plankHit.nz);
      _r.subVectors(_p, this.position);
      _v.crossVectors(this.angularVelocity, _r).add(this.velocity);
      const vn = _v.dot(_n);
      const fn = Math.max(0, PLANK_RATE * pen * _n.y - PLANK_DAMP * vn);
      _f.copy(_n).multiplyScalar(fn);
      _v.addScaledVector(_n, -vn);
      const vt = _v.length();
      if (vt > 1e-3) _f.addScaledVector(_v, -PLANK_FRICTION * fn * Math.min(1, vt / 0.5) / vt);
      this.addForceAt(_f, _p);
    }
  }
  /** 6-node I/M/O + 16-sector tyre temperatures, wear, flat-spots, graining, blistering, dirt, and 2-node brake discs */
  updateThermal(dt) {
    const carSpeedMs = this.velocity.length();
    for (const w of this.wheels) {
      const td = this.tyres[w.isFront ? 0 : 1].data;
      const th = td.thermalData;
      const v = Math.abs(w.vx);
      const traits = td.wetTraits ?? SLICK_TRAITS;
      const heatScale = wetHeatScale(traits, this.wetness);
      const roadG = ROAD_CONDUCTANCE + wetRoadCoolingWK(this.wetness, v);
      const extWetCool = wetExternalGasCoolingWK(this.wetness, v);
      const slipPower = (Math.abs(w.fx * w.slipVelX) + Math.abs(w.fy * w.vy)) * heatScale;
      const hyst = th.hysteresis * w.fz * v * heatScale;
      const inward = w.isLeft ? -1 : 1;
      const camberIn = inward * w.camberLeftRad;
      const fyIn = inward * w.fy / Math.max(500, w.fz);
      const spread = th.bandSpread;
      const bias = THREE5.MathUtils.clamp(-camberIn * (spread ? spread.camber : 3.8) + fyIn * (spread ? spread.lateral : 0.22), -0.75, 0.75);
      const sI = Math.max(0.08, (1 - bias) * 0.33);
      const sM = 0.34;
      const sO = Math.max(0.08, (1 + bias) * 0.33);
      const sSum = sI + sM + sO;
      const shares = w.bandLoadShares;
      shares[0] = sI / sSum;
      shares[1] = sM / sSum;
      shares[2] = sO / sSum;
      const size = this.tyres[w.isFront ? 0 : 1].thermalSize;
      const surfaceCap = th.surfaceHeatCapacity * size;
      const coreCap = th.coreHeatCapacity * size;
      const ph = th.pressureHeat;
      let slipHeat = slipPower;
      let rollHeat = hyst;
      if (ph) {
        const pd = td.pressureData;
        const pRel = w.pressurePsi / pd.optimalPsi - 1;
        slipHeat = slipPower * Math.max(0, 1 - ph.slipGain * pRel);
        rollHeat = hyst * Math.max(0, 1 + (pd.pressureRollingGain ?? 0) * (pd.optimalPsi / Math.max(1, w.pressurePsi) - 1));
        const hI = shares[0] * Math.max(0, 1 - ph.crownGain * pRel);
        const hM = shares[1] * Math.max(0, 1 + 2 * ph.crownGain * pRel);
        const hO = shares[2] * Math.max(0, 1 - ph.crownGain * pRel);
        const hSum = hI + hM + hO;
        _heatShares[0] = hI / hSum;
        _heatShares[1] = hM / hSum;
        _heatShares[2] = hO / hSum;
      }
      for (let b = 0; b < 3; b++) {
        const share = (ph ? _heatShares[b] : shares[b]) * 3;
        const bToCore = th.surfaceToCore * size * (w.bandTempsC[b] - w.bandCoreTempsC[b]);
        const bSurfCool = (th.surfaceCooling[0] + th.surfaceCooling[1] * v) * size * (w.bandTempsC[b] - this.ambientC);
        const bRoadCool = w.fz > 0 ? roadG * size * (shares[b] * 3) * (w.bandTempsC[b] - this.trackTempC) : 0;
        const bCoreCool = (th.coreCooling[0] + th.coreCooling[1] * v + extWetCool) * size * (w.bandCoreTempsC[b] - this.ambientC);
        w.bandTempsC[b] += (th.slipHeatShare * slipHeat * share - bToCore - bSurfCool - bRoadCool) / surfaceCap * dt;
        w.bandCoreTempsC[b] += (rollHeat * share + bToCore - bCoreCool) / coreCap * dt;
      }
      const kSurf = 3 * BAND_TREAD_CONDUCTANCE / surfaceCap * dt;
      const kCore = 3 * BAND_CARCASS_CONDUCTANCE / coreCap * dt;
      const d01 = kSurf * (w.bandTempsC[0] - w.bandTempsC[1]);
      const d12 = kSurf * (w.bandTempsC[1] - w.bandTempsC[2]);
      w.bandTempsC[0] -= d01;
      w.bandTempsC[1] += d01 - d12;
      w.bandTempsC[2] += d12;
      const c01 = kCore * (w.bandCoreTempsC[0] - w.bandCoreTempsC[1]);
      const c12 = kCore * (w.bandCoreTempsC[1] - w.bandCoreTempsC[2]);
      w.bandCoreTempsC[0] -= c01;
      w.bandCoreTempsC[1] += c01 - c12;
      w.bandCoreTempsC[2] += c12;
      for (let b = 0; b < 3; b++) w.bandCarcassTempsC[b] = 0.55 * w.bandTempsC[b] + 0.45 * w.bandCoreTempsC[b];
      w.surfaceTempC = shares[0] * w.bandTempsC[0] + shares[1] * w.bandTempsC[1] + shares[2] * w.bandTempsC[2];
      w.coreTempC = (w.bandCoreTempsC[0] + w.bandCoreTempsC[1] + w.bandCoreTempsC[2]) / 3;
      const wearRt = this.tyres[w.isFront ? 0 : 1];
      const wearDelta = wearRt.wearCurve ? Math.hypot(w.slipVelX, w.vy) * dt * (td.wear?.loadScaled ? w.fz / (td.wear.loadRefN ?? wearRt.fz0) : 1) / (1e3 * wearRt.wearOutKm) * (w.fz > 0 ? 1 : 0) * this.realism.tyreWearScale * wetWearScale(traits, this.wetness) : (slipPower * 14e-9 + w.fz * v * 25e-11) * dt * this.realism.tyreWearScale * wetWearScale(traits, this.wetness);
      w.wear = Math.min(1, w.wear + wearDelta);
      const numSec = w.circumferentialWear.length;
      const rimSpeed = Math.abs(w.omega * w.rollingRadius);
      const sec = (Math.floor(w.rotationRad / (2 * Math.PI) * numSec) % numSec + numSec) % numSec;
      if (v > 4 && rimSpeed < 0.35 * v) {
        const lockFrac = (0.35 * v - rimSpeed) / (0.35 * v);
        const prevSec = (sec + numSec - 1) % numSec;
        const nextSec = (sec + 1) % numSec;
        const locWear = td.flatSpotSoftness === void 0 ? wearDelta * (1 + 11 * lockFrac) : wearDelta * (1 + 11 * lockFrac) * td.flatSpotSoftness;
        w.circumferentialWear[sec] = Math.min(1, w.circumferentialWear[sec] + locWear * 0.6);
        w.circumferentialWear[prevSec] = Math.min(1, w.circumferentialWear[prevSec] + locWear * 0.2);
        w.circumferentialWear[nextSec] = Math.min(1, w.circumferentialWear[nextSec] + locWear * 0.2);
      } else {
        for (let sIdx = 0; sIdx < numSec; sIdx++) {
          w.circumferentialWear[sIdx] = Math.min(1, w.circumferentialWear[sIdx] + wearDelta);
          w.circumferentialTempsC[sIdx] += (w.surfaceTempC - w.circumferentialTempsC[sIdx]) * Math.min(1, dt * 3.5);
        }
      }
      let minSecW = w.circumferentialWear[0];
      let maxSecW = w.circumferentialWear[0];
      for (let sIdx = 1; sIdx < numSec; sIdx++) {
        const sw = w.circumferentialWear[sIdx];
        if (sw < minSecW) minSecW = sw;
        if (sw > maxSecW) maxSecW = sw;
      }
      w.flatSpotSeverity = Math.min(1, Math.max(0, (maxSecW - minSecW) * 18));
      const rt = this.tyres[w.isFront ? 0 : 1];
      const grain = rt.grain;
      const core = w.coreTempC;
      if (rt.brush) {
        const tread = th.tread;
        if (tread && v > 2 && w.fz > 0) {
          const work = w.ground.grip * v * this.realism.tyreWearScale * dt;
          const slip = Math.min(2, w.combinedSlip);
          const [peakFrom, peakTo] = rt.peakWindowC;
          if (core < peakFrom) w.grainLevel += Math.pow(slip, tread.grainGamma) * work * tread.grainGain * (peakFrom - core) * TREAD_CONDITION_RATE;
          const wearOff = tread.wearOffWithSlip ? Math.pow(slip, tread.grainGamma) * work : work;
          w.grainLevel = THREE5.MathUtils.clamp(w.grainLevel - wearOff * tread.grainGain * GRAIN_WEAR_OFF_RATE, 0, 1);
          if (core > peakTo) {
            w.blisterLevel = Math.min(1, w.blisterLevel + Math.pow(slip, tread.blisterGamma) * work * tread.blisterGain * (core - peakTo) * TREAD_CONDITION_RATE);
          }
        }
      } else {
        const surfCoreDelta = w.surfaceTempC - w.coreTempC;
        if (core < grain.grainBelow && surfCoreDelta > 10 && slipPower > 6e3) {
          w.grainLevel = Math.min(1, w.grainLevel + slipPower / 1e5 * ((grain.grainBelow - core) / 30) * 0.25 * dt);
        } else if (core >= grain.healFrom && core <= grain.healTo && w.fz > 500 && slipPower < 25e3) {
          w.grainLevel = Math.max(0, w.grainLevel - 0.035 * dt);
        }
        if (core > grain.blisterAbove) {
          w.blisterLevel = Math.min(1, w.blisterLevel + (core - grain.blisterAbove) * 35e-4 * dt);
        }
      }
      w.dirtyLevel = advanceTreadDirt(w.dirtyLevel, w.ground.surface, v, dt, this.trackEvolution.marbleLevel);
      const p = td.pressureData;
      const rimWetDeltaC = rimWetEnvironmentCoolingWK(this.wetness, v) * 0.45 * Math.max(0, w.coreTempC - this.ambientC) * 0.02;
      const effectiveGasTempC = Math.max(this.ambientC - 5, w.coreTempC - rimWetDeltaC);
      w.pressurePsi = tyreGaugePressureAtTemperature(w.coldPressurePsi, p.coldRefC, effectiveGasTempC);
      const frictionTorqueNm = this.lastInputs.brake > 0.01 ? Math.abs(w.brakeTorqueNm) : 0;
      const sprayBoost = this.aeroWake.sprayIntensity ?? 0;
      stepBrakeDiscThermal(
        w.brakeDisc,
        frictionTorqueNm,
        Math.abs(w.omega),
        carSpeedMs,
        this.ambientC,
        dt,
        this.brakeCompound,
        w.isFront ? this.brakeDuctScale.front : this.brakeDuctScale.rear * this.brakeRearDuctShare,
        Math.min(1, this.wetness + 0.5 * sprayBoost),
        this.brakePadCurve
      );
    }
  }
  // ===========================================================================
  // Outputs
  // ===========================================================================
  updateOutputs(dt) {
    this.updateBasis();
    this.modelPosition.copy(this.position).addScaledVector(_ey, -this.config.chassis.cgHeight);
    const t = this.telemetry;
    const W = this.wheels;
    const inp = this.lastInputs;
    t.speedKmh = this.velocity.length() * 3.6;
    t.rpm = this.rpm;
    t.gear = this.gear;
    t.throttle = inp.throttle;
    t.brake = inp.brake;
    t.steer = inp.steer;
    t.clutchEngagement = this.clutchEngagement;
    if (dt > 0) {
      _v.subVectors(this.velocity, this.prevVelocity).divideScalar(dt);
      t.lonG = _v.dot(_ez) / G2;
      t.latG = _v.dot(_ex) / G2;
    }
    t.WHEEL_SPEED_LF = W[0].omega;
    t.WHEEL_SPEED_RF = W[1].omega;
    t.WHEEL_SPEED_LR = W[2].omega;
    t.WHEEL_SPEED_RR = W[3].omega;
    t.WHEEL_SR_LF = W[0].slipRatio;
    t.WHEEL_SR_RF = W[1].slipRatio;
    t.WHEEL_SR_LR = W[2].slipRatio;
    t.WHEEL_SR_RR = W[3].slipRatio;
    t.SLIP_ANGLE_LF = W[0].slipAngleRad * RAD2DEG3;
    t.SLIP_ANGLE_RF = W[1].slipAngleRad * RAD2DEG3;
    t.SLIP_ANGLE_LR = W[2].slipAngleRad * RAD2DEG3;
    t.SLIP_ANGLE_RR = W[3].slipAngleRad * RAD2DEG3;
    t.BUMPSTOPUP_TRAVEL_LF = W[0].bumpStopTravel;
    t.BUMPSTOPUP_TRAVEL_RF = W[1].bumpStopTravel;
    t.BUMPSTOPUP_TRAVEL_LR = W[2].bumpStopTravel;
    t.BUMPSTOPUP_TRAVEL_RR = W[3].bumpStopTravel;
    for (let i = 0; i < 4; i++) {
      const w = W[i];
      t.tyreLoadN[i] = w.fz;
      t.circleFraction[i] = w.circleFraction;
      t.surface[i] = w.ground.surface;
      t.surfaceGrip[i] = w.grounded ? w.ground.grip : 0;
      t.camberDeg[i] = w.camberLeftRad * RAD2DEG3 * (w.isLeft ? 1 : -1);
      t.tyreSurfaceTempC[i] = w.surfaceTempC;
      t.tyreCoreTempC[i] = w.coreTempC;
      t.tyrePressurePsi[i] = w.pressurePsi;
    }
    t.aeroHeightFront = this.rideFront;
    t.aeroHeightRear = this.rideRear;
    t.AERO_HEIGHT = 0.5 * (this.rideFront + this.rideRear);
    t.AERO_BALANCE = this.aeroDownN > 1 ? 100 * this.aeroFrontN / this.aeroDownN : 0;
    t.downforceN = this.aeroDownN;
    t.dragN = this.aeroDragN;
    const ers = this.config.ers;
    t.ERS_CHARGE = this.ersEnergyJ / ers.ERS_MAX_CHARGE;
    t.ERS_CURRENT_CHARGE = this.ersEnergyJ;
    t.ERS_MAX_CHARGE = ers.ERS_MAX_CHARGE;
    t.ERS_MAX_DEPLOY = ers.ERS_MAX_DEPLOY;
    t.MGUK_POWER = this.mgukTorque * this.engineOmega;
    t.ERS_CHARGING = t.MGUK_POWER < 0;
    t.lapDeployJ = this.lapDeployJ;
    t.lapHarvestJ = this.lapHarvestJ;
    t.performanceMode = this.performanceMode;
    t.DRS = this.drsBlend;
    t.drsOpen = this.drsOpen;
    t.wallContact = this.wallContactStep;
    t.wallImpactMs = this.wallImpactStep;
    t.LSD_LOCKING_TORQUE = this.lsdLockTorque;
    t.brakeBias = this.brakeBias;
    t.compound = this.compound;
  }
  createTelemetry() {
    const four = () => [0, 0, 0, 0];
    return {
      speedKmh: 0,
      rpm: 0,
      gear: this.gear,
      throttle: 0,
      brake: 0,
      steer: 0,
      clutchEngagement: 0,
      lonG: 0,
      latG: 0,
      WHEEL_SPEED_LF: 0,
      WHEEL_SPEED_RF: 0,
      WHEEL_SPEED_LR: 0,
      WHEEL_SPEED_RR: 0,
      WHEEL_SR_LF: 0,
      WHEEL_SR_RF: 0,
      WHEEL_SR_LR: 0,
      WHEEL_SR_RR: 0,
      SLIP_ANGLE_LF: 0,
      SLIP_ANGLE_RF: 0,
      SLIP_ANGLE_LR: 0,
      SLIP_ANGLE_RR: 0,
      BUMPSTOPUP_TRAVEL_LF: 0,
      BUMPSTOPUP_TRAVEL_RF: 0,
      BUMPSTOPUP_TRAVEL_LR: 0,
      BUMPSTOPUP_TRAVEL_RR: 0,
      tyreLoadN: four(),
      circleFraction: four(),
      surface: ["road", "road", "road", "road"],
      surfaceGrip: [1, 1, 1, 1],
      camberDeg: four(),
      tyreSurfaceTempC: four(),
      tyreCoreTempC: four(),
      tyrePressurePsi: four(),
      AERO_HEIGHT: 0,
      aeroHeightFront: 0,
      aeroHeightRear: 0,
      AERO_BALANCE: 0,
      downforceN: 0,
      dragN: 0,
      ERS_CHARGE: 1,
      ERS_CURRENT_CHARGE: this.ersEnergyJ,
      ERS_MAX_CHARGE: this.config.ers.ERS_MAX_CHARGE,
      ERS_MAX_DEPLOY: this.config.ers.ERS_MAX_DEPLOY,
      MGUK_POWER: 0,
      ERS_CHARGING: false,
      lapDeployJ: 0,
      lapHarvestJ: 0,
      performanceMode: this.performanceMode,
      DRS: 0,
      drsOpen: false,
      drsZone: false,
      drsAvailable: false,
      wallContact: false,
      wallImpactMs: 0,
      LSD_LOCKING_TORQUE: 0,
      brakeBias: this.brakeBias,
      ffbTorqueNorm: 0,
      compound: this.compound
    };
  }
};

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/ai/ai-track.ts
function sampleGrid(arr, s, ds) {
  const n = arr.length;
  const k = s / ds;
  const f = Math.floor(k);
  const t = k - f;
  const i0 = (f % n + n) % n;
  const i1 = (i0 + 1) % n;
  return arr[i0] + (arr[i1] - arr[i0]) * t;
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/tyre-slide-fx.ts
function lockShareOf(slipVelX, roadVx) {
  return Math.min(1, Math.max(0, -slipVelX / Math.max(3, Math.abs(roadVx))));
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/chassis-g.ts
var CHASSIS_G_CUTOFF_HZ = 20;
var TAU_S = 1 / (2 * Math.PI * CHASSIS_G_CUTOFF_HZ);
function filterChassisG(prevG, sampleG, dtS) {
  if (!Number.isFinite(sampleG) || !(dtS > 0)) return prevG;
  return prevG + (sampleG - prevG) * (1 - Math.exp(-dtS / TAU_S));
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/course-limits.ts
var COURSE_HOP_M = 100;
var isCourseHop = (ds) => Math.abs(ds) > COURSE_HOP_M;
var COURSE_CUT_SETTLE_S = 1;
var CourseCutWatch = class {
  /** The jumps not yet settled, summed (m, + ahead), and how long since the last one (s) */
  pendingM = 0;
  sinceS = 0;
  reset() {
    this.pendingM = 0;
    this.sinceS = 0;
  }
  /** A jump is waiting to be settled */
  get pending() {
    return this.pendingM !== 0;
  }
  /** One update: `ds` the change of lap position (m, wrapped), `dtS` the time it took. True when a cut settles */
  update(ds, dtS) {
    if (isCourseHop(ds)) {
      this.pendingM += ds;
      this.sinceS = 0;
      if (!isCourseHop(this.pendingM)) this.pendingM = 0;
      return false;
    }
    if (this.pendingM === 0) return false;
    this.sinceS += dtS;
    return this.sinceS >= COURSE_CUT_SETTLE_S && this.settle();
  }
  /** Settles what is pending now (at the line): true if it is a jump ahead */
  settle() {
    const cut = this.pendingM > COURSE_HOP_M;
    this.reset();
    return cut;
  }
};
var LAYOUT_KERB_M = 1.5;
var LAYOUT_EDGE_SLACK_M = 0.3;
function inLapStretch(stretches, s, lapLengthM) {
  if (!stretches) return false;
  const x = (s % lapLengthM + lapLengthM) % lapLengthM;
  for (const [a, b] of stretches) {
    if (a <= b ? x >= a && x <= b : x >= a || x <= b) return true;
  }
  return false;
}
function beyondLayoutEdge(sample, x, z) {
  const bl = Math.hypot(sample.binormal.x, sample.binormal.z) || 1;
  const lat = ((x - sample.position.x) * sample.binormal.x + (z - sample.position.z) * sample.binormal.z) / bl;
  const half = sample.width / 2 + LAYOUT_EDGE_SLACK_M;
  return lat >= 0 ? lat > half + (sample.kerbRight ? LAYOUT_KERB_M : 0) : -lat > half + (sample.kerbLeft ? LAYOUT_KERB_M : 0);
}

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/F12026CarSim.ts
var G3 = 9.81;
var DEG2RAD4 = Math.PI / 180;
var leastBent = (left, right) => Math.abs(left) < Math.abs(right) ? left : right;
var RAD2DEG4 = 180 / Math.PI;
var AIR_DENSITY = 1.06;
var airDensityAt = (altitudeM) => 1.225 * Math.pow(1 - 225577e-10 * altitudeM, 4.25588);
var envelopeAt = (b, rho) => ({ ...b, aeroG: b.aeroG * rho / AIR_DENSITY });
var DEFAULT_AID_CONTROL = {
  tcStageASlip: 0.03,
  tcStageACut: 0.25,
  tcStageBSlope: 1.6,
  tcStageBSlopeTc2: 3.2,
  tcFloor: 0.18,
  tcFloorPerTc2: 0.011,
  tcSlipMaxWeight: 0.65,
  tcSlipMeanWeight: 0.35,
  tcReleaseShare: 0.24,
  tcWetSlide: { gain: 0.22, from: 0.45 },
  absGain: 12.5,
  absFloor: 0.08,
  absApplyShare: 0.65,
  absReleaseShare: 0.16,
  absAnticipationS: 0.016
};
var DEFAULT_TC_LATERAL_TIGHTENING = { gain: 0.14, exponent: 1.3, floor: 0.42 };
var DRIVER_RIM_SPEED_DEG_S = 900;
var DEFAULT_STEER_RATIO = 12.6;
var DEFAULT_ABS_REAR_GUARD = { gain: 1.4, deadbandRad: 0.03, floor: 0.72 };
var F12026_ELECTRONICS = {
  absLevels: [0.08, 0.09, 0.1, 0.11, 0.12, 0.13, 0.14, 0.15, 0.16, 0.17, 0.18, 0.19],
  absDefault: 0.15,
  absRateHz: 240,
  tcLevels: [0.065, 0.07, 0.075, 0.08, 0.085, 0.09, 0.095, 0.1, 0.11, 0.12, 0.135, 0.15],
  tcDefault: 0.1,
  tcRateHz: 130,
  tcMinSpeedKmh: 7.2
};
var F1_ASSIST_DIALS = {
  pro: { tcLevel: 0, tc2Level: 6, absLevel: 0 },
  semi_pro: { tcLevel: 5, tc2Level: 6, absLevel: 5 },
  assisted: { tcLevel: 8, tc2Level: 9, absLevel: 9 }
};
var F12026_SIM_PROFILE = {
  id: "f12026-car",
  config: F12026_CAR_CONFIG,
  hasErs: true,
  hasDrs: true,
  turbo: true,
  // 2026 open-wheel setup ranges
  coldPsiRange: [15, 25],
  frontCamberRange: [-3.6, 0],
  rearCamberRange: [-2, 0],
  tcMinSpeedMs: 2,
  electronics: F12026_ELECTRONICS,
  // Wing offsets: front 10–30° (set 25), rear 0–20° (set 15)
  aeroPackagesDeg: { low_downforce: [-10, -10], balanced: [0, 0], high_downforce: [5, 5] },
  // Flat-ground steer ramps: 2.3 g at 100 km/h on 1.24 g of load (μ ≈ 1.8), falling with load
  padLateralMu: 1.75,
  // Flat-ground probes: 2.3 / 3.6 / 4.0 g lateral at 100 / 200 / 280 km/h, 4.3 g on the brakes from 300
  braking: { lowG: 1.6, aeroG: 2.8, refMs: 70 },
  assistDials: F1_ASSIST_DIALS,
  keyboardSteer: OPEN_WHEEL_KEYBOARD_STEER
};
function autopilotEdgeMarginM(profile) {
  const ch = profile.config.chassis;
  return 0.5 * Math.max(ch.trackWidthFront, ch.trackWidthRear) + 0.4;
}
var AP_EDGE_STEP_M = 0.08;
var AP_EDGE_PROBE_M = 0.1;
var AP_EDGE_APRON_M = 0.6;
var AP_KERB_PROBE_M = 3;
var apEdges = /* @__PURE__ */ new WeakMap();
function autopilotEdges(track, ground) {
  let perTrack = apEdges.get(ground);
  if (!perTrack) apEdges.set(ground, perTrack = /* @__PURE__ */ new WeakMap());
  const cached = perTrack.get(track);
  if (cached) return cached;
  const L = track.totalLengthM;
  const n = Math.ceil(L / AP_PROFILE_STEP_M);
  const raw = { neg: new Float32Array(n), pos: new Float32Array(n) };
  const rawOut = { neg: new Float32Array(n), pos: new Float32Array(n) };
  const hit = createGroundHit();
  for (let i = 0; i < n; i++) {
    const smp = track.getSampleAtDistance(i * L / n);
    const half = smp.width / 2;
    const b = smp.binormal;
    for (const side of [-1, 1]) {
      const at2 = (lat) => ground.query(smp.position.x + b.x * lat, smp.position.z + b.z * lat, smp.position.y + b.y * lat + 1.5, hit) ? hit.height : null;
      let usable = half;
      let prev = at2(0);
      for (let lat = AP_EDGE_PROBE_M; prev !== null && lat <= half + AP_EDGE_APRON_M + 1e-6; lat += AP_EDGE_PROBE_M) {
        const h = at2(side * lat);
        if (h === null ? lat <= half : h - prev - b.y * side * AP_EDGE_PROBE_M > AP_EDGE_STEP_M) {
          usable = Math.min(half, lat - AP_EDGE_PROBE_M - (h === null ? 0 : AP_EDGE_APRON_M));
          break;
        }
        if (h === null) break;
        prev = h;
      }
      (side < 0 ? raw.neg : raw.pos)[i] = Math.min(1, half - usable);
      let out2 = 0;
      let last = usable >= half ? at2(side * half) : null;
      for (let d = AP_EDGE_PROBE_M; last !== null && d <= AP_KERB_PROBE_M + 1e-6; d += AP_EDGE_PROBE_M) {
        const h = at2(side * (half + d));
        if (h === null || hit.surface !== "kerb" && hit.surface !== "road") break;
        if (h - last - b.y * side * AP_EDGE_PROBE_M > AP_EDGE_STEP_M) break;
        if (hit.surface === "kerb") out2 = d;
        last = h;
      }
      (side < 0 ? rawOut.neg : rawOut.pos)[i] = out2;
    }
  }
  const hold = Math.round(10 / (L / n));
  const holdOut = Math.max(1, Math.round(5 / (L / n)));
  const out = { neg: new Float32Array(n), pos: new Float32Array(n), negOut: new Float32Array(n), posOut: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    let neg = 0;
    let pos = 0;
    for (let k = -hold; k <= hold; k++) {
      const j = (i + k + n) % n;
      neg = Math.max(neg, raw.neg[j]);
      pos = Math.max(pos, raw.pos[j]);
    }
    let negOut = Infinity;
    let posOut = Infinity;
    for (let k = -holdOut; k <= holdOut; k++) {
      const j = (i + k + n) % n;
      negOut = Math.min(negOut, rawOut.neg[j]);
      posOut = Math.min(posOut, rawOut.pos[j]);
    }
    const half = track.getSampleAtDistance(i * L / n).width / 2;
    out.neg[i] = half - neg;
    out.pos[i] = half - pos;
    out.negOut[i] = neg > 0 ? 0 : negOut;
    out.posOut[i] = pos > 0 ? 0 : posOut;
  }
  perTrack.set(track, out);
  return out;
}
function autopilotLateralRange(track, sample, s, edges, profile) {
  const margin = autopilotEdgeMarginM(profile);
  let neg = sample.width / 2;
  let pos = neg;
  if (edges) {
    const n = edges.neg.length;
    const i = Math.round(wrap(s, track.totalLengthM) / track.totalLengthM * n) % n;
    neg = Math.min(neg, edges.neg[i]);
    pos = Math.min(pos, edges.pos[i]);
  }
  const lo = -(neg - margin);
  const hi = pos - margin;
  return lo <= hi ? [lo, hi] : [0.5 * (lo + hi), 0.5 * (lo + hi)];
}
function autopilotDecel(b, speedMs) {
  return 0.85 * 9.81 * (b.lowG + b.aeroG * Math.min(1, (speedMs / b.refMs) ** 2));
}
var AP_PROFILE_STEP_M = 5;
var AP_LATERAL_SHARE = 1.1;
var AP_BANK_DEADBAND_RAD = 4 * Math.PI / 180;
var apProfiles = /* @__PURE__ */ new WeakMap();
function autopilotProfile(track, profile, edges) {
  let perCar = apProfiles.get(track);
  if (!perCar) apProfiles.set(track, perCar = /* @__PURE__ */ new Map());
  const key = edges ? `${profile.id}:colliders` : profile.id;
  const cached = perCar.get(key);
  if (cached) return cached;
  const b = envelopeAt(profile.braking, airDensityAt(track.baseAltitudeM ?? BASE_ALTITUDE_M));
  const L = track.totalLengthM;
  const n = Math.ceil(L / AP_PROFILE_STEP_M);
  const ds = L / n;
  const px = new Float64Array(n);
  const pz = new Float64Array(n);
  const bank = new Float64Array(n);
  const offs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const smp = track.getSampleAtDistance(i * ds);
    bank[i] = smp.bankingRad;
    const [lo, hi] = autopilotLateralRange(track, smp, i * ds, edges, profile);
    offs[i] = THREE6.MathUtils.clamp(aiLineOffsetM(smp, profile.racingLine), lo, hi);
  }
  for (let i = 0; i < n; i++) {
    const smp = track.getSampleAtDistance(i * ds);
    const off = (offs[(i - 2 + n) % n] + 2 * offs[(i - 1 + n) % n] + 3 * offs[i] + 2 * offs[(i + 1) % n] + offs[(i + 2) % n]) / 9;
    px[i] = smp.position.x + smp.binormal.x * off;
    pz[i] = smp.position.z + smp.binormal.z * off;
  }
  const k = new Float64Array(n);
  const turnSign = new Float64Array(n);
  const span = Math.max(1, Math.round(10 / ds));
  for (let i = 0; i < n; i++) {
    const a = (i - span + n) % n;
    const c2 = (i + span) % n;
    const abx = px[i] - px[a], abz = pz[i] - pz[a], bcx = px[c2] - px[i], bcz = pz[c2] - pz[i];
    const acx = px[c2] - px[a], acz = pz[c2] - pz[a];
    const cross = abx * bcz - abz * bcx;
    turnSign[i] = Math.sign(cross) || 1;
    k[i] = 2 * Math.abs(cross) / Math.max(1e-6, Math.hypot(abx, abz) * Math.hypot(bcx, bcz) * Math.hypot(acx, acz));
  }
  const gN = new Float64Array(n);
  const gT = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const raw = bank[i] * turnSign[i];
    const into = Math.sign(raw) * Math.max(0, Math.abs(raw) - AP_BANK_DEADBAND_RAD);
    gN[i] = Math.cos(into);
    gT[i] = 9.81 * Math.sin(into);
  }
  const crest = new Float64Array(n);
  const vSpan = Math.max(1, Math.round(20 / ds));
  const height = (i) => track.getSampleAtDistance((i % n + n) % n * ds).position.y;
  for (let i = 0; i < n; i++) crest[i] = Math.max(0, -(height(i + vSpan) - 2 * height(i) + height(i - vSpan)) / (vSpan * ds) ** 2);
  const v = new Float32Array(n);
  const c = AP_LATERAL_SHARE * 0.85 * 9.81;
  for (let i = 0; i < n; i++) {
    const kk = Math.max(1e-5, (k[(i - 1 + n) % n] + 2 * k[i] + k[(i + 1) % n]) / 4);
    const light = c * b.lowG * (crest[(i - 1 + n) % n] + 2 * crest[i] + crest[(i + 1) % n]) / 4 / 9.81;
    const den = kk + light - c * b.aeroG / (b.refMs * b.refMs);
    const vLow = den > 0 ? Math.sqrt(Math.max(0, c * b.lowG * gN[i] + gT[i]) / den) : Infinity;
    v[i] = Math.min(110, vLow < b.refMs ? vLow : Math.sqrt(Math.max(0, c * (b.lowG * gN[i] + b.aeroG) + gT[i]) / (kk + light)));
  }
  for (let pass = 0; pass < 2 * n; pass++) {
    const i = (n - 1 - pass % n + n) % n;
    const j = (i + 1) % n;
    const vj = v[j];
    const aLat = Math.max(0, vj * vj * k[j] - gT[j]);
    const aDec = autopilotDecel(b, vj);
    const aLong = Math.sqrt(Math.max(0.15 * aDec * aDec, aDec * aDec - (aLat / AP_LATERAL_SHARE) ** 2));
    v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * aLong * ds));
  }
  perCar.set(key, v);
  return v;
}
function assistPresetDials(profile, preset) {
  return profile.assistDials[preset];
}
var CONTROL_DT_S = VehiclePhysics.FIXED_DT;
var MAX_CATCH_UP_S = 0.25;
var AUTOPILOT_STALE_S = 1;
var BOOST_S = 8;
var BOOST_COOLDOWN_S = 4;
var AMBIENT_C = 27;
var AP_LINE_KP = 2.25;
var AP_LINE_KD = 2.1;
var AP_LINE_MAX_MS2 = 3;
var TRACK_LOOK_S = 0.22;
var TRACK_LOOK_MIN_M = 5;
var TRACK_REJOIN_MS2 = 6;
var TRACK_KI = 1.2;
var TRACK_I_MAX_MS2 = 2.5;
var TRACK_KERB_ALLOW_M = 0.6;
var TRACK_KERB_EDGE_ROOM_M = 0.3;
var AP_REAR_GUARD = 0.9;
var AP_REAR_GUARD_GAIN = 4;
var AP_PEDAL_P = 0.5;
var AUTOPILOT_STUCK_S = 4;
var LOST_BELOW_TRACK_M = 15;
var VF_ORDER = [1, 0, 3, 2];
var wrapHalf = (d, L) => ((d + L / 2) % L + L) % L - L / 2;
var wrap = (s, L) => (s % L + L) % L;
function surfaceType(kind) {
  switch (kind) {
    case "kerb":
    case "sausage":
      return "kerb";
    case "runoff":
    case "gravel":
      return "runoff";
    case "grass":
      return "grass";
    default:
      return "asphalt";
  }
}
function inOvertakingZone(progress) {
  for (const z of RWANDA_DRS_ZONES) if (inLapWindow(progress, z.start, z.end)) return true;
  return false;
}
var TrackSampleGroundQuery = class {
  constructor(track) {
    this.track = track;
  }
  track;
  /** Interpolated from the samples: nothing for a contact patch to envelope, so the tyres probe it at one point */
  smooth = true;
  hintS;
  query(x, z, probeY, out) {
    const p = this.track.projectWorldToTrack(x, z, this.hintS);
    this.hintS = p.s;
    const sample = p.sample;
    const lat = p.lateralOffset;
    const h = evaluateSampleLateralHeightM(sample, lat);
    if (h > probeY) return false;
    const dl = 0.5;
    const dh = (evaluateSampleLateralHeightM(sample, lat + dl) - evaluateSampleLateralHeightM(sample, lat - dl)) / (2 * dl);
    const bx = sample.binormal.x;
    const bz = sample.binormal.z;
    const bl = Math.hypot(bx, bz) || 1;
    const tx = sample.tangent.x;
    const tz = sample.tangent.z;
    const tl = Math.hypot(tx, tz) || 1;
    const slope = sample.slopeSin / Math.sqrt(Math.max(1e-6, 1 - sample.slopeSin * sample.slopeSin));
    const gx = dh * bx / bl + slope * tx / tl;
    const gz = dh * bz / bl + slope * tz / tl;
    const n = Math.hypot(gx, 1, gz);
    out.height = h;
    out.nx = -gx / n;
    out.ny = 1 / n;
    out.nz = -gz / n;
    const edge = Math.abs(lat) - sample.width / 2;
    const left = lat < 0;
    const kerb = left ? sample.kerbLeft : sample.kerbRight;
    const runoff = (left ? sample.runoffLeftM : sample.runoffRightM) ?? 3;
    const gravel = (left ? sample.gravelLeftM : sample.gravelRightM) ?? 0;
    const kind = kerb && edge > KERB_PROFILE_L[0] && edge < KERB_PROFILE_L[KERB_PROFILE_L.length - 1] ? "kerb" : edge <= 0 ? "road" : edge < runoff ? "runoff" : edge < runoff + gravel ? "gravel" : "grass";
    const props = getActiveSurfaceTable()[kind];
    if (kind === "kerb") {
      const wSpan = KERB_PROFILE_L[KERB_PROFILE_L.length - 1] - KERB_PROFILE_L[0];
      const across = Math.sin(Math.PI * Math.min(1, Math.max(0, (edge - KERB_PROFILE_L[0]) / wSpan)));
      out.height += kerbProfileM(edge) + surfaceRippleM(props, p.s, across);
    } else if (kind === "gravel" || kind === "grass") {
      out.height += surfaceRippleM(props, p.s, 1);
    }
    out.surface = kind;
    out.grip = props.friction;
    out.props = props;
    out.source = "track-samples";
    return true;
  }
};
var _ex2 = new THREE6.Vector3();
var _ey2 = new THREE6.Vector3();
var _ez2 = new THREE6.Vector3();
var _v2 = new THREE6.Vector3();
var _qInv = new THREE6.Quaternion();
var F12026CarSim = class _F12026CarSim {
  vehicle;
  config;
  telemetry;
  worldPosition = new THREE6.Vector3();
  worldQuaternion = new THREE6.Quaternion();
  worldVelocity = new THREE6.Vector3();
  wheels;
  /** Visual tyre state per corner (FR, FL, RR, RL), refreshed in `syncPose()`. Read-only for consumers. */
  tyreVisuals;
  profile;
  /** This car's braking guidance (the circuit's car's when it has no planning model of its own) */
  brakingGuide;
  /** The racing line this car follows (`CarSimProfile.racingLine`) */
  line;
  wheelbaseM;
  get cgHeightM() {
    return this.config.chassis.cgHeight;
  }
  /**
   * Simulated time not yet stepped (s, under one 2 ms step). The renderer carries the pose forward by it: without it
   * a 60 Hz display drew 8, 8, then 9 steps' worth of motion, a 14 cm lurch every third frame at 250 km/h (#65)
   */
  get renderLeadS() {
    return this.controlAccumulatorS + this.vehicle.unsteppedS;
  }
  /** Simulated time since the car was built (s): whole control ticks, whatever frames it was stepped in */
  get simTimeS() {
    return this.steppedTicks * CONTROL_DT_S;
  }
  steppedTicks = 0;
  /** Road-wheel angle at full lock (rad), after the garage's steering ratio */
  get maxSteerAngleRad() {
    return this.vehicle.maxSteerRad;
  }
  /** Car-to-car contact uses this car's own mass and yaw inertia (a GT3 is ~1.75× an F1 car's mass) */
  get contactMassKg() {
    return this.vehicle.totalMassKg;
  }
  get contactYawInertiaKgM2() {
    const ch = this.config.chassis;
    return ch.inertia.yaw * this.vehicle.totalMassKg / ch.totalMassKg;
  }
  cgToFrontAxleM;
  cgToRearAxleM;
  // The rig's extra pitch / roll / heave (SimulatorCar): none, since the rigid body's pose already carries them.
  // Not the setup's ride height, which lives on `this.vehicle.rideHeightOffsetM` and is part of that pose
  pitchRad = 0;
  rollRad = 0;
  rideHeightOffsetM = 0;
  /** Off-track verdict of the last frame with a wheel on the ground */
  wasOffTrack = false;
  wheelRotationRad = 0;
  vyMs = 0;
  yawRateRadS = 0;
  steerAngleNorm = 0;
  get vehicleId() {
    return this.profile.id;
  }
  get racingLineId() {
    return this.line;
  }
  aiAutopilot = false;
  /** The car puts itself back on the line when stuck (off in a race: the field rejoins its cars, `ai-car-control.ts`) */
  aiSelfRecovery = true;
  lastWake = null;
  damage = null;
  /** Fraction of the car's own limit speed (see `autopilotProfile`) the autopilot drives at */
  aiPaceScale = 0.8;
  /** Lateral offset bias from the racing line for AI traffic / passing (m) */
  aiLineBiasM = 0;
  /** Speed cap for AI traffic when following another car (m/s) */
  aiSpeedCapMs = Infinity;
  /** The plan's top speed is no limit (`SimulatorCar.aiTopSpeedOpen`) */
  aiTopSpeedOpen = false;
  /**
   * AI tuning (`ai-tuning.ts`): target speed along the lap (m/s, uniform spacing) used instead of this car's own
   * limit profile (`aiBaseSpeedProfile`), e.g. with earlier braking points; null = the limit profile
   */
  aiTargetSpeedMs = null;
  /** AI tuning: multiplier on the autopilot's steering (shorter pursuit look-ahead when higher) */
  aiSteerGain = 1;
  /**
   * A plan to track: lateral offset and speed along the lap (`ai/drive-plan.ts`). Set, the autopilot follows it as
   * given, with `aiLineBiasM`, `aiSpeedCapMs`, `aiPaceScale` and the tuning target's errors on top; null keeps the
   * autopilot's own line and limit profile
   */
  aiPlan = null;
  /** Integral of the lateral error while tracking a plan (m/s²) */
  trackI = 0;
  _assistPreset = "semi_pro";
  /** Live MFD Stage-1 TC slip dial (0 = OFF, 1 = min intervention / max slip, 12 = max intervention / min slip) */
  tcLevel = 5;
  /** Live MFD Stage-2 TC torque cut depth dial (1..12) */
  tc2Level = 6;
  /** Live MFD 4-channel ABS dial (0 = OFF, 1 = min intervention, 12 = max stability) */
  absLevel = 5;
  /** User-selected ERS deployment mode in MFD (overridden to 'PSH' while manual override / boost is held) */
  userErsMode = "RAC";
  /** Push mode is running (the override held or latched, the 8 s boost, or the AI's Overtake Mode), not just picked */
  pushActive = false;
  /** Seconds the autopilot has been off: `step` decides from it whether a takeover starts it afresh */
  autopilotIdleS = 0;
  gamepadAssistEnabled = true;
  /** Automatic gear changes; off = the driver shifts. The autopilot always shifts for itself (VehiclePhysics.autoShift) */
  autoGearbox = true;
  /** Keyboard and controller steering assist */
  steeringAssist = new SteeringAssist();
  /** DRS is driver-operated on the f12026-car (and absent on a GT3): there is no automatic mode, so writes are ignored */
  get autoXMode() {
    return false;
  }
  set autoXMode(_auto) {
  }
  /** Race control for the overtaking aids (the 1 s and lap rules); null = practice, the aids are free */
  raceControl = null;
  /** The car's era: 2026 Straight Mode + Overtake Mode, or rear-flap DRS (`setOvertakingRules`) */
  rules = "straight-mode-2026";
  overtake = new OvertakeGrant();
  track;
  trackRoot = null;
  baseWingDeg;
  /** Garage: the profile's own suspension and ride heights, the wing trim (deg) and the setup in force */
  chassisBase;
  wingTrimDeg = { front: 0, rear: 0 };
  chassis = { ...DEFAULT_CHASSIS_SETUP };
  channels = {
    WHEEL_SR_LF: 0,
    WHEEL_SR_RF: 0,
    WHEEL_SR_LR: 0,
    WHEEL_SR_RR: 0,
    BUMPSTOPUP_TRAVEL_LF: 0,
    BUMPSTOPUP_TRAVEL_RF: 0,
    BUMPSTOPUP_TRAVEL_LR: 0,
    BUMPSTOPUP_TRAVEL_RR: 0,
    AERO_HEIGHT: 0,
    AERO_BALANCE: 0,
    LSD_LOCKING_TORQUE: 0,
    CHANGED_DRS_OPEN: false,
    drsOpenEvents: 0,
    drsZone: false,
    drsAvailable: false,
    drsDetection: null,
    circleFraction: [0, 0, 0, 0],
    performanceMode: "RAC",
    carId: "f12026-car",
    hasErs: true,
    hasDrs: true,
    tcActive: false,
    absActive: false,
    wallContact: false,
    wallImpact: null
  };
  aero = "balanced";
  compound = "soft";
  /** AI cars fit the tyre the weather calls for (set on cars made by `createAiPeerCar`) */
  aiAutoTyres = false;
  realism = { ...FULL_REALISM };
  coldPsi = axlePressures(0, 0);
  onColliders = false;
  /** The track's road collider once the car is on it (`attachTrackRoot`) */
  collider = null;
  progressHintS;
  poseHintS;
  s = 0;
  lateral = 0;
  prevS = 0;
  lastSector = 1;
  /** On a point-to-point course: a run is under way (started at the start line, not yet at the finish) */
  runActive = false;
  /** On a point-to-point course: the car has stood still just behind the start line, so its next run starts from rest */
  atRestOnLine = false;
  simTimeMs = 0;
  /** Frame time not yet run as control ticks (s, under one tick) */
  controlAccumulatorS = 0;
  /** A paddle pressed in a frame that ran no tick waits for the next one */
  shiftUpPending = false;
  shiftDownPending = false;
  /** The steering rim's position at the last frame (`ControlInputs.steerRim`), its move is spread over this frame's ticks */
  lastRimSteer = null;
  lapStartMs = 0;
  sectorStartMs = 0;
  lapValid = true;
  /**
   * Track limits: 'strict' deletes the lap the instant the car is off the track; 'judged' leaves the verdict to race
   * control (`TrackLimitsMonitor`), which calls `invalidateLap()` and holds `trackLimitsHold` while it is judging.
   */
  trackLimitsMode = "strict";
  trackLimitsHold = false;
  lineCrossingStartsLap = true;
  /** Jumps of the lap position round the course: one that stands cuts the lap (course-limits.ts) */
  cutWatch = new CourseCutWatch();
  drsPressPending = false;
  boostRemainingS = 0;
  boostCooldownS = 0;
  /** Fuel on board (kg): the garage's starting load at each restart (`fillFuel`) */
  fuelKg = 0;
  /** The profile's TC / ABS gains over the defaults */
  aidControl;
  /** Rim lock each way (deg): `maxRoadWheelDeg` × the profile's steering ratio */
  rimLockDeg;
  tcCut = 1;
  absCut = 1;
  /** Per-wheel ABS pressure share (LF, RF, LR, RR); `absCut` is their minimum */
  absWheelCut = [1, 1, 1, 1];
  prevWheelOmega = [0, 0, 0, 0];
  slipScratch = new AxleSlipScratch();
  steerCmd = 0;
  /** Autopilot pedal (−1 full brake … +1 full throttle): the integral of its speed error */
  apPedal = 0;
  apThrottle = 0;
  /** Pulling away from rest (cleared at 20 m/s) */
  apLaunch = false;
  /** Autopilot steer trim (rad) integrated from the yaw-rate shortfall, i.e. the car's understeer */
  apYawI = 0;
  lastAxMs2 = 0;
  lastAyMs2 = 0;
  /** Measured vertical acceleration of the chassis (g), low-passed tick by tick (`chassis-g.ts`) */
  chassisG = 1;
  stuckS = 0;
  constructor(track, root, profile = F12026_SIM_PROFILE) {
    this.track = track;
    this.profile = profile;
    this.line = profile.racingLine ?? "f1";
    this.brakingGuide = profile.speedProfile ? brakingGuideFor(track.samples, profile.id, profile.speedProfile, this.line) : circuitBrakingGuide(track.samples, this.line);
    this.config = structuredClone(profile.config);
    this.aidControl = { ...DEFAULT_AID_CONTROL, ...(profile.electronics ?? F12026_ELECTRONICS).control };
    this.rimLockDeg = this.config.chassis.maxRoadWheelDeg * (profile.steerRatio ?? DEFAULT_STEER_RATIO);
    const geo = compoundData(this.config, this.config.compoundSlots.soft);
    const vis = (radius) => ({
      loadedRadiusM: radius,
      verticalDeflectionM: 0,
      lateralForceN: 0,
      camberRad: 0,
      contactInCar: { x: 0, y: 0, z: 0 },
      onRoad: false
    });
    this.tyreVisuals = [vis(geo.front.radius), vis(geo.front.radius), vis(geo.rear.radius), vis(geo.rear.radius)];
    this.baseWingDeg = this.config.aero.wings.map((w) => w.angleDeg);
    const sp = this.config.suspensions;
    this.chassisBase = {
      front: { springRate: sp.front.springs.wheel_rate, arb: sp.front.arb, bumpStopRate: sp.front.bumpStop.rate, bumpStopRange: sp.front.bumpStop.range },
      rear: { springRate: sp.rear.springs.wheel_rate, arb: sp.rear.arb, bumpStopRate: sp.rear.bumpStop.rate, bumpStopRange: sp.rear.bumpStop.range },
      maxSteerRad: this.config.chassis.maxRoadWheelDeg * (Math.PI / 180),
      brakeTorqueNm: this.config.brakes.maxTorqueNm,
      diffPreloadNm: this.config.differential.settings.preload,
      frontDamper: { ...sp.dampers_controller.front.base },
      rearDamper: { ...sp.dampers_controller.rear.base },
      frontHeight: this.config.aero.front_target_height,
      rearHeight: this.config.aero.rear_target_height
    };
    const L = track.totalLengthM;
    this.vehicle = new VehiclePhysics({
      ground: new TrackSampleGroundQuery(track),
      config: this.config,
      compound: this.config.compoundSlots[this.compound],
      airDensity: airDensityAt(track.baseAltitudeM ?? BASE_ALTITUDE_M),
      ambientC: AMBIENT_C,
      drsZones: profile.hasDrs ? RWANDA_DRS_ZONES : [],
      // 2026 Straight Mode opens on every straight; the zones in the circuit's data are only some of them
      straightZones: profile.hasDrs ? straightModeWindows(track) : [],
      locateProgress: (x, z) => {
        const p = track.projectWorldToTrack(x, z, this.progressHintS);
        this.progressHintS = p.s;
        return p.s / L;
      },
      drsEligibleAtDetection: (zone) => this.raceControl?.racing ? this.raceControl.earnedAtDetection(zone.id) : true,
      onEvent: (e) => this.onVehicleEvent(e)
    });
    const v = this.vehicle;
    v.turbocharged = profile.turbo;
    this.wheelbaseM = v.wheelbaseM;
    this.cgToFrontAxleM = v.cgToFrontM;
    this.cgToRearAxleM = v.cgToRearM;
    const mkWheel = () => ({
      worldPos: { x: 0, y: 0, z: 0 },
      zRoad: 0,
      fzN: 0,
      combinedSlipNorm: 0,
      slideSpeedMs: 0,
      lockShare: 0,
      surfaceType: "asphalt",
      spinVel: 0,
      brakeTempC: 300
    });
    this.wheels = [mkWheel(), mkWheel(), mkWheel(), mkWheel()];
    this.applyAssistPresetLevels(this._assistPreset);
    this.telemetry = this.createTelemetry();
    this.telemetry.f12026 = this.channels;
    this.channels.carId = profile.id;
    this.channels.hasErs = profile.hasErs;
    this.channels.hasDrs = profile.hasDrs;
    this.coldPsi = axlePressures(v.wheels[0].coldPressurePsi, v.wheels[2].coldPressurePsi);
    if (root) this.attachColliders(root);
    this.resetToStartGrid(false);
  }
  // ===========================================================================
  // Track
  // ===========================================================================
  /** Where the road under this car's track colliders really ends (null on the sample ground) */
  autopilotEdges() {
    return this.collider ? autopilotEdges(this.track, this.collider) : null;
  }
  /** The autopilot's own limit speed along the lap (m/s, every 5 m): what AI tuning scales */
  aiBaseSpeedProfile() {
    return autopilotProfile(this.track, this.profile, this.autopilotEdges());
  }
  /** Instantiate an AI opponent car with the exact same vehicle profile and track colliders */
  createAiPeerCar() {
    const peer = new _F12026CarSim(this.track, this.trackRoot, this.profile);
    peer.aiAutoTyres = true;
    peer.setOvertakingRules(this.rules);
    return peer;
  }
  get overtakingRules() {
    return this.profile.hasDrs && this.rules !== "none" ? this.rules : void 0;
  }
  /**
   * The overtaking aids of the car's era: both flaps in every zone + Overtake (2026), the rear flap by the 1 s rule
   * (2011-2025), or none at all (before 2011)
   */
  setOvertakingRules(rules) {
    this.rules = rules;
    this.vehicle.drsFitted = rules !== "none";
    this.vehicle.drsFlaps = rules === "drs-rear" ? "rear" : "front-rear";
    this.vehicle.drsGatedByDetection = rules === "drs-rear";
    this.channels.hasDrs = this.profile.hasDrs && rules !== "none";
    this.overtake.reset();
  }
  /** 2026 Overtake Mode (the override): usable now — always in practice, in a race once earned at the detection point */
  get overtakeAvailable() {
    return this.rules !== "straight-mode-2026" || this.overtake.available(this.raceControl);
  }
  /** Switch to the GLB's road / surface colliders and barriers (no-op when they cannot be built) */
  attachTrackRoot(root) {
    const wasOn = this.onColliders;
    if (!this.attachColliders(root)) return;
    if (!wasOn && this.vehicle.speedMs < 0.5) {
      const p = this.vehicle.position;
      this.resetVehicle(p.x, p.z, this.yaw());
      this.syncPose();
    }
  }
  /** Puts the car on the track root's colliders, where it stands (false: the root has no road collider) */
  attachColliders(root) {
    this.trackRoot = root;
    const { ground, walls } = trackColliders(root);
    if (!ground) return false;
    this.vehicle.setGround(ground);
    this.vehicle.setWalls(walls);
    this.onColliders = true;
    this.collider = ground;
    return true;
  }
  get onTrackColliders() {
    return this.onColliders;
  }
  /** The track collider the car drives on (null on the track samples' ground), for the rigs to seat the wheels on */
  get groundQuery() {
    return this.collider;
  }
  // ===========================================================================
  // SimulatorCar surface
  // ===========================================================================
  get sMeters() {
    return this.s;
  }
  set sMeters(value) {
    const L = this.track.totalLengthM;
    const ds = wrapHalf(value - this.s, L);
    if (ds === 0) return;
    const t = this.track.getSampleAtDistance(this.s).tangent;
    const tl = Math.hypot(t.x, t.z) || 1;
    this.vehicle.position.x += t.x / tl * ds;
    this.vehicle.position.z += t.z / tl * ds;
    this.poseHintS = wrap(value, L);
    this.syncPose();
  }
  get lateralOffsetM() {
    return this.lateral;
  }
  set lateralOffsetM(value) {
    const dl = value - this.lateral;
    if (dl === 0) return;
    const b = this.track.getSampleAtDistance(this.s).binormal;
    const bl = Math.hypot(b.x, b.z) || 1;
    this.vehicle.position.x += b.x / bl * dl;
    this.vehicle.position.z += b.z / bl * dl;
    this.syncPose();
  }
  get vxMs() {
    return this.vehicle.velocity.dot(_ez2.set(0, 0, 1).applyQuaternion(this.vehicle.quaternion));
  }
  set vxMs(value) {
    const v = this.vehicle;
    const vx = this.vxMs;
    if (Math.abs(value - vx) > 3 && Math.abs(vx) < 5 && value > 0) {
      const p = v.position;
      this.resetVehicle(p.x, p.z, this.yaw(), value);
    } else {
      _ez2.set(0, 0, 1).applyQuaternion(v.quaternion);
      v.velocity.addScaledVector(_ez2, value - vx);
      if (Math.abs(vx) > 1 && Math.sign(value) === Math.sign(vx)) {
        const scale2 = value / vx;
        for (const w of v.wheels) w.omega *= scale2;
      } else {
        for (const w of v.wheels) w.omega = value / Math.max(0.2, w.rollingRadius || 0.35);
      }
    }
    this.syncPose();
  }
  get ersEnergyJ() {
    return this.vehicle.ersEnergyJ;
  }
  get aeroPreset() {
    return this.aero;
  }
  set aeroPreset(preset) {
    this.aero = preset;
    const [front, rear] = this.profile.aeroPackagesDeg[preset];
    const trim = this.wingTrimDeg;
    this.config.aero.wings.forEach((w, i) => {
      w.angleDeg = this.baseWingDeg[i] + (w.name === "FRONT_WING" ? front + trim.front : w.name === "REAR_WING" ? rear + trim.rear : 0);
    });
  }
  getChassisSetup() {
    return { ...this.chassis };
  }
  /** The vehicle model whose setup limits, wing steps and fuel this car takes */
  get setupCar() {
    const id = this.profile.id;
    return id === "amg-gt3" || id === "liana" || id === "mtr-496r" || id === "lc-lmdh" || id === "nissan-r33-jgtc" || id === "nissan-r32-jtcc" ? id : "f12026-car";
  }
  /** The garage's starting fuel into the car, with the spring preloads set for that load */
  fillFuel() {
    this.fuelKg = startingFuelKg(this.setupCar, this.chassis);
    this.vehicle.setFuelMass(this.fuelKg);
    this.vehicle.refreshStaticGeometry();
    this.telemetry.fuelKg = Number(this.fuelKg.toFixed(2));
  }
  /**
   * Garage chassis setup as offsets from the car's baseline. Springs, bars, dampers and wings are read live by
   * VehiclePhysics; a ride-height change re-derives the spring preloads, so the car settles at the new height.
   */
  applyChassisSetup(setup) {
    const s = clampChassisSetup(setup);
    const refuel = s.fuelDeltaKg !== this.chassis.fuelDeltaKg;
    this.chassis = s;
    const car = this.setupCar;
    if (refuel) {
      this.fuelKg = startingFuelKg(car, s);
      this.vehicle.setFuelMass(this.fuelKg);
      this.telemetry.fuelKg = Number(this.fuelKg.toFixed(2));
    }
    const click = WING_CLICK_DEG[car];
    this.wingTrimDeg = { front: s.frontWingClicks * click.front, rear: s.rearWingClicks * click.rear };
    this.aeroPreset = this.aero;
    const base = this.chassisBase;
    const susp = this.config.suspensions;
    const axle3 = (spec, b, springPct, arbPct, stopRatePct, stopRangeMm) => {
      spec.springs.wheel_rate = b.springRate * pctScale(springPct);
      spec.arb = b.arb * pctScale(arbPct);
      spec.bumpStop.rate = b.bumpStopRate * pctScale(stopRatePct);
      spec.bumpStop.range = Math.max(2e-3, b.bumpStopRange + stopRangeMm / 1e3);
    };
    axle3(susp.front, base.front, s.springFrontPct, s.arbFrontPct, s.bumpStopRateFrontPct, s.bumpStopRangeFrontMm);
    axle3(susp.rear, base.rear, s.springRearPct, s.arbRearPct, s.bumpStopRateRearPct, s.bumpStopRangeRearMm);
    const damp = (d, b, front) => {
      d.slow_bump = b.slow_bump * pctScale(front ? s.bumpFrontPct : s.bumpRearPct);
      d.fast_bump = b.fast_bump * pctScale(front ? s.fastBumpFrontPct : s.fastBumpRearPct);
      d.slow_rebound = b.slow_rebound * pctScale(front ? s.reboundFrontPct : s.reboundRearPct);
      d.fast_rebound = b.fast_rebound * pctScale(front ? s.fastReboundFrontPct : s.fastReboundRearPct);
    };
    damp(susp.dampers_controller.front.base, base.frontDamper, true);
    damp(susp.dampers_controller.rear.base, base.rearDamper, false);
    const v = this.vehicle;
    const DEG = Math.PI / 180;
    v.staticToeRad = { front: s.toeFrontDeg * DEG, rear: s.toeRearDeg * DEG };
    v.engineBrakingScale = pctScale(s.engineBrakingPct);
    v.brakeDuctScale = { front: Math.max(0.3, 1 + s.brakeDuctFront * BRAKE_DUCT_STEP), rear: Math.max(0.3, 1 + s.brakeDuctRear * BRAKE_DUCT_STEP) };
    this.config.brakes.maxTorqueNm = base.brakeTorqueNm * pctScale(s.brakePowerPct);
    this.config.differential.settings.preload = Math.max(0, base.diffPreloadNm + s.diffPreloadNm);
    const ratio = STEER_RATIO_BASE[car];
    v.maxSteerRad = base.maxSteerRad * ratio / (ratio + s.steerRatioDelta);
    const aero = this.config.aero;
    const fh = base.frontHeight + s.rideHeightFrontMm / 1e3;
    const rh = base.rearHeight + s.rideHeightRearMm / 1e3;
    aero.front_target_height = fh;
    aero.rear_target_height = rh;
    this.vehicle.rideHeightOffsetM = (s.rideHeightFrontMm + s.rideHeightRearMm) / 2e3;
    this.vehicle.refreshStaticGeometry();
  }
  get tireCompound() {
    return this.compound;
  }
  defaultColdPsiForCompound() {
    return defaultColdPressurePsi(this.compoundData);
  }
  set tireCompound(compound2) {
    const prevDefault = this.defaultColdPsiForCompound();
    const deltas = { ...this.coldPsi };
    for (const k of ["fl", "fr", "rl", "rr"]) deltas[k] -= prevDefault;
    this.compound = compound2;
    this.vehicle.setCompound(this.config.compoundSlots[compound2]);
    const nextDefault = this.defaultColdPsiForCompound();
    const pr = this.profile;
    for (const k of ["fl", "fr", "rl", "rr"]) {
      const sheet = THREE6.MathUtils.clamp(this.setupPsi(nextDefault + deltas[k], true), pr.coldPsiRange[0], pr.coldPsiRange[1]);
      this.coldPsi[k] = pr.setupPressureRefC === void 0 ? Math.round(sheet * 10) / 10 : this.setupPsi(sheet, false);
    }
    this.applyColdPressures();
  }
  get assistPreset() {
    return this._assistPreset;
  }
  set assistPreset(preset) {
    this._assistPreset = preset;
    this.applyAssistPresetLevels(preset);
  }
  applyAssistPresetLevels(preset) {
    Object.assign(this, assistPresetDials(this.profile, preset));
  }
  getLiveTunerState() {
    const v = this.vehicle;
    const cut = this.absWheelCut;
    return {
      tcLevel: this.tcLevel,
      tc2Level: this.tc2Level,
      absLevel: this.absLevel,
      brakeBiasPct: Number((v.brakeBias * 100).toFixed(1)),
      brakeMigrationPct: Number((v.liveBrakeMigrationAmount * 100).toFixed(1)),
      diffEntry: v.diffEntryLevel,
      diffMid: v.diffMidLevel,
      diffExit: v.diffExitLevel,
      diffActivePhase: v.diffActivePhase,
      diffLockingTorqueNm: Math.round(v.telemetry.LSD_LOCKING_TORQUE),
      engineMap: v.engineMap,
      // The setting the player picked, not the push mode an override runs: the tuner steps from what it reads back
      ersMode: this.userErsMode,
      hasErs: this.profile.hasErs,
      tcCutFraction: Number(Math.max(0, 1 - this.tcCut).toFixed(3)),
      absCutPerWheel: [
        Number(Math.max(0, 1 - cut[0]).toFixed(3)),
        Number(Math.max(0, 1 - cut[1]).toFixed(3)),
        Number(Math.max(0, 1 - cut[2]).toFixed(3)),
        Number(Math.max(0, 1 - cut[3]).toFixed(3))
      ],
      mgukGearClipFraction: Number(v.getMgukGearClipFraction().toFixed(3))
    };
  }
  setLiveTuner(patch) {
    const v = this.vehicle;
    if (patch.tcLevel !== void 0) {
      this.tcLevel = THREE6.MathUtils.clamp(Math.round(patch.tcLevel), 0, 12);
    }
    if (patch.tc2Level !== void 0) {
      this.tc2Level = THREE6.MathUtils.clamp(Math.round(patch.tc2Level), 1, 12);
    }
    if (patch.absLevel !== void 0) {
      this.absLevel = THREE6.MathUtils.clamp(Math.round(patch.absLevel), 0, 12);
    }
    if (patch.ersMode !== void 0 && this.profile.hasErs) {
      const m = patch.ersMode;
      if (m === "PSH" || m === "RAC" || m === "BAL" || m === "LIC" || m === "CHR") {
        this.userErsMode = m;
        v.setPerformanceMode(m);
      }
    }
    if (patch.brakeBiasPct !== void 0) {
      v.brakeBias = THREE6.MathUtils.clamp(patch.brakeBiasPct / 100, 0.45, 0.78);
    }
    if (patch.brakeMigrationPct !== void 0) {
      v.liveBrakeMigrationAmount = THREE6.MathUtils.clamp(patch.brakeMigrationPct / 100, 0, 0.06);
    }
    if (patch.diffEntry !== void 0) {
      v.diffEntryLevel = THREE6.MathUtils.clamp(Math.round(patch.diffEntry), 1, 12);
    }
    if (patch.diffMid !== void 0) {
      v.diffMidLevel = THREE6.MathUtils.clamp(Math.round(patch.diffMid), 1, 12);
    }
    if (patch.diffExit !== void 0) {
      v.diffExitLevel = THREE6.MathUtils.clamp(Math.round(patch.diffExit), 1, 12);
    }
    if (patch.engineMap !== void 0) {
      v.engineMap = THREE6.MathUtils.clamp(Math.round(patch.engineMap), 1, 5);
    }
    this.telemetry.liveTuner = this.getLiveTunerState();
  }
  /** DRS open = X_MODE (low drag), closed = Z_MODE */
  get activeAeroMode() {
    return this.vehicle.drsOpen ? "X_MODE" : "Z_MODE";
  }
  set activeAeroMode(mode2) {
    if (this.profile.hasDrs && mode2 !== this.activeAeroMode) this.drsPressPending = true;
  }
  /** The selected compound's data */
  get compoundData() {
    return compoundData(this.config, this.config.compoundSlots[this.compound]);
  }
  /** A cold pressure at the tyres' own reference temperature as the setup sheet states it, and back */
  setupPsi(psi, toSheet) {
    const sheetC = this.profile.setupPressureRefC;
    if (sheetC === void 0) return psi;
    const tyreC = this.compoundData.pressureData.coldRefC;
    return Math.round(tyreGaugePressureAtTemperature(psi, toSheet ? tyreC : sheetC, toSheet ? sheetC : tyreC) * 10) / 10;
  }
  getTyreSetup() {
    const s = this.config.suspensions;
    const p = this.coldPsi;
    return {
      coldPressurePsi: { fl: this.setupPsi(p.fl, true), fr: this.setupPsi(p.fr, true), rl: this.setupPsi(p.rl, true), rr: this.setupPsi(p.rr, true) },
      camberDeg: { front: s.front.staticCamber, rear: s.rear.staticCamber }
    };
  }
  /** Clamps cold pressure (psi gauge, rounded to 0.1) and camber (degrees) to the active vehicle profile's limits. */
  setTyreSetup(setup) {
    const pick = (v, [lo, hi], current) => Number.isFinite(v) ? THREE6.MathUtils.clamp(v, lo, hi) : current;
    const pr = this.profile;
    for (const k of ["fl", "fr", "rl", "rr"]) {
      const sheet = pick(setup.coldPressurePsi[k], pr.coldPsiRange, this.setupPsi(this.coldPsi[k], true));
      this.coldPsi[k] = pr.setupPressureRefC === void 0 ? Math.round(sheet * 10) / 10 : this.setupPsi(sheet, false);
    }
    const s = this.config.suspensions;
    s.front.staticCamber = pick(setup.camberDeg.front, pr.frontCamberRange, s.front.staticCamber);
    s.rear.staticCamber = pick(setup.camberDeg.rear, pr.rearCamberRange, s.rear.staticCamber);
    this.applyColdPressures();
  }
  /** Push mode (PSH) for 8 s; on a 2026 car in a race only with Overtake Mode earned */
  activateBoostOverride() {
    if (this.profile.hasErs && this.overtakeAvailable && this.vehicle.ersEnergyJ > 2e5 && this.boostCooldownS <= 0) {
      this.boostRemainingS = BOOST_S;
      return true;
    }
    return false;
  }
  setAeroWakeState(wake) {
    this.lastWake = wake;
    this.vehicle.setAeroWakeState(withDamage(wake, this.damage));
  }
  /** Damage from contact and barriers (car-damage.ts): aero through the wake multipliers, grip and toe per wheel */
  setDamageEffects(effects) {
    this.damage = effects;
    const v = this.vehicle;
    const map = [1, 0, 3, 2];
    for (let i = 0; i < 4; i++) {
      v.damageGrip[i] = effects ? effects.wheelGripMult[map[i]] : 1;
      v.damageToeRad[i] = effects ? effects.wheelToeRad[map[i]] : 0;
    }
    v.damagePowerMult = effects ? effects.powerMult : 1;
    v.setAeroWakeState(withDamage(this.lastWake, effects));
  }
  setTrackEvolutionSample(sample) {
    this.vehicle.setTrackEvolutionSample(sample);
  }
  /** The weather under the car: water for the tyres, air temperature for tyre / brake cooling and the air density */
  setWeatherSample(sample) {
    if (![sample.waterMm, sample.wetness, sample.ambientC].every(Number.isFinite)) return;
    const v = this.vehicle;
    v.waterMm = Math.max(0, sample.waterMm);
    if (sample.wheelWaterMm) {
      v.wheelWaterMm[0] = Math.max(0, sample.wheelWaterMm[1] ?? sample.waterMm);
      v.wheelWaterMm[1] = Math.max(0, sample.wheelWaterMm[0] ?? sample.waterMm);
      v.wheelWaterMm[2] = Math.max(0, sample.wheelWaterMm[3] ?? sample.waterMm);
      v.wheelWaterMm[3] = Math.max(0, sample.wheelWaterMm[2] ?? sample.waterMm);
    } else {
      v.wheelWaterMm.fill(v.waterMm);
    }
    v.wetness = Math.min(1, Math.max(0, sample.wetness));
    v.ambientC = sample.ambientC;
    v.windWorld.set(Number.isFinite(sample.windVxMs) ? sample.windVxMs : 0, 0, Number.isFinite(sample.windVzMs) ? sample.windVzMs : 0);
    v.airDensity = this.circuitAirDensity() * ((AMBIENT_C + 273.15) / (sample.ambientC + 273.15));
  }
  /** Air density at this circuit's altitude (standard atmosphere): 1.07 at Rwanda, 1.21 at a sea-level track */
  circuitAirDensity() {
    return airDensityAt(this.track.baseAltitudeM ?? BASE_ALTITUDE_M);
  }
  /** Simulation realism: tyre wear, temperature grip, fuel use and wet severity */
  setSimRealism(flags) {
    this.realism = { ...flags };
    this.vehicle.realism = { ...flags };
  }
  /** Car-to-car contact as world deltas (see `SimulatorCar.applyRigidBodyCollision` for the convention) */
  applyRigidBodyCollision(posDeltaX, posDeltaZ, velDeltaX, velDeltaZ, yawRateDeltaRadS) {
    if (![posDeltaX, posDeltaZ, velDeltaX, velDeltaZ, yawRateDeltaRadS].every(Number.isFinite)) return;
    const v = this.vehicle;
    v.position.x += posDeltaX;
    v.position.z += posDeltaZ;
    v.velocity.x += velDeltaX;
    v.velocity.z += velDeltaZ;
    v.angularVelocity.y += yawRateDeltaRadS;
    this.syncPose();
  }
  /**
   * Standing start from grid slot `gridSlot` (0 = pole), or a flying lap from the run-up of the main
   * straight (further slots queue 28 m apart, alternating sides), as the LC26 does.
   */
  resetToStartGrid(flyingStart = false, gridSlot = 0, fieldSize) {
    if (this.track.pointToPoint) flyingStart = false;
    this.runActive = false;
    this.atRestOnLine = false;
    this.fillFuel();
    const L = this.track.totalLengthM;
    if (flyingStart) {
      const start = flyingStartPoint(this.track);
      const s = fieldSize !== void 0 ? rollingStartSlots(this.track, start, gridSlot + 1)[gridSlot] : wrap(start.s - gridSlot * FLYING_SLOT_SPACING_M, L);
      const stagger = gridSlot === 0 ? 0 : gridSlot % 2 === 1 ? -2.6 : 2.6;
      const rangeAt = (at2) => autopilotLateralRange(this.track, this.track.getSampleAtDistance(at2), at2, this.autopilotEdges(), this.profile);
      const lineAt = (at2) => {
        const [lo2, hi2] = rangeAt(at2);
        return THREE6.MathUtils.clamp(aiLineOffsetM(this.track.getSampleAtDistance(at2), this.line) + stagger, Math.min(0, lo2), Math.max(0, hi2));
      };
      const [lo, hi] = rangeAt(s);
      const prof = autopilotProfile(this.track, this.profile, this.autopilotEdges());
      const ownAt = (at2) => prof[Math.floor(wrap(at2, L) / (L / prof.length)) % prof.length];
      const spotSpeed = (at2) => {
        const sample = this.track.getSampleAtDistance(at2);
        return Math.min(75, 0.9 * Math.min(ownAt(at2), (sample.brakeLimitKmh ?? sample.optimalSpeedKmh) / 3.6));
      };
      const cornerExit = start.cornerS === null ? 0 : 0.9 * Math.min(ownAt(start.cornerS), this.track.getSampleAtDistance(start.cornerS).optimalSpeedKmh / 3.6);
      let speed = spotSpeed(s);
      if (fieldSize !== void 0) speed = rollingStartSpeedMs(this.track, start, fieldSize, spotSpeed, cornerExit);
      else if (start.cornerS !== null) speed = Math.min(speed, flyingExitSpeedMs(cornerExit, wrap(s - start.cornerS, L)));
      if (fieldSize === void 0) {
        const pose = startPose(this.track, this.collider, s, lineAt(s), lineAt, lo, hi, this.startFootprint(), speed * START_HANDS_OFF_S);
        this.progressHintS = this.poseHintS = s;
        this.resetVehicle(pose.x, pose.z, pose.yawRad, speed);
      } else {
        this.placeAt(s, lineAt(s), speed);
      }
    } else {
      const grid = this.track.spawnGrid;
      const slot = grid[Math.min(gridSlot, grid.length - 1)];
      if (slot) {
        this.progressHintS = this.poseHintS = slot.s;
        this.resetVehicle(slot.position[0], slot.position[2], slot.yawRad);
      } else {
        this.placeAt(L - 12 - gridSlot * 8, 0, 0);
      }
    }
    this.afterPlacement();
    this.vehicle.ersEnergyJ = this.config.ers.ERS_MAX_CHARGE;
    this.vehicle.resetLapEnergy();
    this.simTimeMs = 0;
    this.lapStartMs = 0;
    this.sectorStartMs = 0;
    this.lapValid = true;
    this.telemetry.lapInvalid = false;
    this.lineCrossingStartsLap = true;
    this.telemetry.currentLapTimeMs = 0;
    this.telemetry.topSpeedThisLapKmh = 0;
  }
  teleportToDistance(sMeters, speedMs = 0, lateral = 0) {
    this.lineCrossingStartsLap = false;
    this.invalidateLap();
    this.placeAt(wrap(sMeters, this.track.totalLengthM), lateral, Math.max(0, speedMs));
    this.afterPlacement();
  }
  /** Back on the ground at a recorded pose, rolling at its speed, with the tyres as they are now */
  /** Browser GP: what this car's driver aims for round the lap, for the simple model of far AI cars (src/libreCar.js) */
  farPlan() {
    const prof = autopilotProfile(this.track, this.profile, this.autopilotEdges()), L = this.track.totalLengthM, n = prof.length, ds = L / n, lim = new Float32Array(n);
    for (let i = 0; i < n; i++) { const smp = this.track.getSampleAtDistance(i * ds); lim[i] = Math.min((smp.brakeLimitKmh ?? smp.optimalSpeedKmh) / 3.6, (this.aiTargetSpeedMs ?? prof)[i]); }
    const b = envelopeAt(this.profile.braking, this.circuitAirDensity());
    return { n, ds, L, lim, decel: (v) => autopilotDecel(b, v) };
  }
  restorePose(pose) {
    if (!this.lineCrossingStartsLap) this.invalidateLap();
    const p = this.track.projectWorldToTrack(pose.x, pose.z, pose.s ?? this.s);
    this.progressHintS = this.poseHintS = p.s;
    this.resetVehicle(pose.x, pose.z, pose.yawRad, Math.max(0, pose.speedMs), true);
    this.afterPlacement();
  }
  teleportToTurn(turnNumber) {
    const samples = this.track.samples;
    const idx = samples.findIndex((s) => s.turnNumber === turnNumber);
    const target = idx >= 0 ? samples[(idx + 2) % samples.length] : samples[0];
    const onLine = (s) => {
      const sm = this.track.getSampleAtDistance(wrap(s, this.track.totalLengthM));
      const b = sm.binormal;
      const bl = Math.hypot(b.x, b.z) || 1;
      const lat = aiLineOffsetM(sm, this.line);
      return [sm.position.x + b.x / bl * lat, sm.position.z + b.z / bl * lat];
    };
    const [x, z] = onLine(target.s);
    const [xa, za] = onLine(target.s - 2.5);
    const [xb, zb] = onLine(target.s + 2.5);
    this.lineCrossingStartsLap = false;
    this.invalidateLap();
    this.progressHintS = this.poseHintS = target.s;
    this.resetVehicle(x, z, Math.atan2(xb - xa, zb - za), Math.min(62, target.optimalSpeedKmh / 3.6));
    this.afterPlacement();
  }
  step(dtSeconds, raw) {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return this.telemetry;
    const v = this.vehicle;
    const inputs = {
      throttle: THREE6.MathUtils.clamp(raw.throttle ?? 0, 0, 1),
      brake: THREE6.MathUtils.clamp(raw.brake ?? 0, 0, 1),
      steerLeft: raw.steerLeft ?? 0,
      steerRight: raw.steerRight ?? 0,
      analogSteer: raw.analogSteer,
      padSteer: raw.padSteer !== void 0 ? THREE6.MathUtils.clamp(raw.padSteer, -1, 1) : void 0,
      kbSteer: raw.kbSteer !== void 0 ? Math.sign(raw.kbSteer) : void 0,
      steerRim: raw.steerRim === true && Number.isFinite(raw.analogSteer),
      manualOverride: raw.manualOverride ?? false,
      toggleXMode: raw.toggleXMode ?? false,
      shiftUp: raw.shiftUp ?? false,
      shiftDown: raw.shiftDown ?? false
    };
    if (inputs.toggleXMode && this.profile.hasDrs) this.drsPressPending = true;
    this.controlAccumulatorS = Math.min(this.controlAccumulatorS + dtSeconds, MAX_CATCH_UP_S);
    let ticks = 0;
    for (let a = this.controlAccumulatorS; a >= CONTROL_DT_S; a -= CONTROL_DT_S) ticks++;
    this.controlAccumulatorS -= ticks * CONTROL_DT_S;
    const steppedS = ticks * CONTROL_DT_S;
    this.steppedTicks += ticks;
    if (this.aiAutopilot) {
      if (this.autopilotIdleS > AUTOPILOT_STALE_S) this.apPedal = this.apYawI = this.apThrottle = 0;
      this.autopilotIdleS = 0;
    } else {
      this.autopilotIdleS += steppedS;
    }
    this.boostCooldownS = Math.max(0, this.boostCooldownS - steppedS);
    if (this.boostRemainingS > 0 && steppedS > 0) {
      this.boostRemainingS = Math.max(0, this.boostRemainingS - steppedS);
      if (this.boostRemainingS === 0) this.boostCooldownS = BOOST_COOLDOWN_S;
    }
    const overtakeOk = this.overtakeAvailable;
    if (!overtakeOk) this.boostRemainingS = 0;
    const aiOvertake = this.aiAutopilot && this.rules === "straight-mode-2026" && !!this.raceControl?.racing && overtakeOk && inOvertakingZone(v.trackProgress);
    const push = this.profile.hasErs && overtakeOk && (inputs.manualOverride || this.boostRemainingS > 0 || aiOvertake) && v.ersEnergyJ > 0;
    this.pushActive = push;
    v.setPerformanceMode(push ? "PSH" : this.userErsMode);
    v.extraDeployJ = this.rules === "straight-mode-2026" ? this.overtake.extraDeployJ(this.raceControl) : 0;
    const progressBefore = v.trackProgress;
    this.shiftUpPending ||= inputs.shiftUp;
    this.shiftDownPending ||= inputs.shiftDown;
    const drsPress = this.drsPressPending;
    const shiftUp = this.shiftUpPending;
    const shiftDown = this.shiftDownPending;
    if (ticks > 0) this.drsPressPending = this.shiftUpPending = this.shiftDownPending = false;
    this.vehicle.autoShift = this.autoGearbox || this.aiAutopilot;
    const rim = inputs.steerRim && inputs.analogSteer !== void 0 ? inputs.analogSteer : null;
    const rimFrom = rim !== null && this.lastRimSteer !== null ? this.lastRimSteer : rim;
    for (let k = 0; k < ticks; k++) {
      if (rim !== null && rimFrom !== null) inputs.analogSteer = rimFrom + (rim - rimFrom) * (k + 1) / ticks;
      // Browser GP: an AI car's driver may decide every apEvery-th step and hold its command in between (src/libreCar.js)
      const every = this.aiAutopilot && this.apEvery > 1 ? this.apEvery : 1, cmd = !this.aiAutopilot ? this.driverCommand(inputs, CONTROL_DT_S) : every > 1 && this.apHeld && ++this.apSkip < every ? this.apHeld : (this.apSkip = 0, this.apHeld = { ...this.autopilot(CONTROL_DT_S * every) });
      const vin = {
        throttle: cmd.throttle,
        // An empty tank (fuel is only burnt with fuel use on): the engine no longer fires. A race field's own car is
        // spared: it starts on a load nobody chose and has no pit stop to take
        ignitionCut: this.fuelKg > 0 || !this.realism.fuelUse || this.aiAutopilot && !this.aiSelfRecovery ? cmd.ignitionCut : 0,
        brake: cmd.brake,
        brakeWheelScale: cmd.brakeWheelScale,
        steer: cmd.steer,
        drs: drsPress || cmd.drs,
        shiftUp,
        shiftDown
      };
      this.steerCmd = Number.isFinite(cmd.steer) ? cmd.steer : 0;
      _v2.copy(v.velocity);
      v.step(CONTROL_DT_S, vin);
      this.updateBrakes(CONTROL_DT_S);
      const stepS = v.lastStepTimeS;
      if (stepS > 0) {
        const dvx = _v2.subVectors(v.velocity, _v2);
        this.lastAxMs2 = dvx.dot(_ez2.set(0, 0, 1).applyQuaternion(v.quaternion)) / stepS;
        this.lastAyMs2 = dvx.dot(_ex2.set(1, 0, 0).applyQuaternion(v.quaternion)) / stepS;
        _ey2.set(0, 1, 0).applyQuaternion(v.quaternion);
        this.chassisG = filterChassisG(this.chassisG, (dvx.dot(_ey2) / stepS + G3 * _ey2.y) / G3, stepS);
      }
      if (v.telemetry.throttle > 0.01 && this.fuelKg > 0 && this.realism.fuelUse) {
        const mapFlowMult = v.engineMap === 1 ? 1.04 : v.engineMap === 2 ? 1 : v.engineMap === 3 ? 0.96 : v.engineMap === 4 ? 0.9 : 0.85;
        const perRpm = this.profile.fuelLPerS1000Rpm;
        const baseFlowKgS = perRpm !== void 0 ? v.rpm / 1e3 * perRpm * FUEL_KG_PER_L : this.profile.fuelFlowKgS ?? 0.0278;
        this.fuelKg = Math.max(0, this.fuelKg - baseFlowKgS * mapFlowMult * v.telemetry.throttle * CONTROL_DT_S);
        v.setFuelMass(this.fuelKg);
      }
    }
    if (ticks > 0 || rim === null) this.lastRimSteer = rim;
    if (this.rules === "straight-mode-2026" && this.profile.hasDrs) {
      this.overtake.observe(progressBefore, v.trackProgress, RWANDA_DRS_ZONES, this.raceControl);
    }
    this.simTimeMs += steppedS * 1e3;
    if (this.recoverIfLost()) return this.telemetry;
    if (this.aiAutopilot && this.aiSelfRecovery) this.recoverIfStuck(steppedS);
    else this.stuckS = 0;
    this.wheelRotationRad = (this.wheelRotationRad + 0.5 * (v.wheels[2].omega + v.wheels[3].omega) * steppedS) % (Math.PI * 2);
    this.syncPose();
    this.updateTiming(steppedS);
    // Browser GP: an AI car's telemetry (only its gauges, sound and lights read it) may refresh every telEvery-th step
    if (!(this.aiAutopilot && this.telEvery > 1) || ++this.telSkip >= this.telEvery || !this.telSkip) { this.telSkip = 0; this.updateTelemetry(inputs); }
    return this.telemetry;
  }
  // ===========================================================================
  // Inputs
  // ===========================================================================
  /**
   * Steering (wheel / mouse straight to the rack; keyboard, and the controller unless its assist is off, through the
   * steering assist) and 130 Hz TC1/TC2 + 240 Hz 4-Ch ABS
   */
  driverCommand(inputs, h) {
    const want = THREE6.MathUtils.clamp(this.steeringAssist.steer(inputs, this.gamepadAssistEnabled, this.steeringAssistState, h), -1, 1);
    if (inputs.steerRim && this.steeringAssist.source === "direct") {
      return { ...this.electronicAids(inputs.throttle, inputs.brake, h, this), steer: want, drs: false };
    }
    const maxStep = DRIVER_RIM_SPEED_DEG_S / this.rimLockDeg * h;
    const steer = this.steerCmd + THREE6.MathUtils.clamp(want - this.steerCmd, -maxStep, maxStep);
    return { ...this.electronicAids(inputs.throttle, inputs.brake, h, this), steer, drs: false };
  }
  /** The car as the steering assist reads it */
  steeringAssistState = (brake) => {
    const v = this.vehicle;
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      const o = this.slipScratch.wheels[i];
      o.loadN = w.grounded ? w.fz : 0;
      o.slipAngleRad = w.slipAngleRad;
      o.ndSlip = w.combinedSlip;
      o.slipRatio = w.slipRatio;
      o.onRoad = w.ground.surface === "road" || w.ground.surface === "pitlane";
    }
    const wetMuScale = v.waterMm > 0 ? wetGripFactor(
      this.compoundData.wetTraits ?? SLICK_TRAITS,
      v.waterMm,
      v.speedMs,
      v.realism.wetSeverity,
      0.5 * (v.wheels[0].wear + v.wheels[1].wear)
    ) / (this.compoundData.wetTraits?.dryGrip ?? 1) : 1;
    return {
      vxMs: this.vxMs,
      vyMs: this.bodyVy(),
      yawRateRadS: this.bodyYawRate(),
      cgToFrontAxleM: this.cgToFrontAxleM,
      cgToRearAxleM: this.cgToRearAxleM,
      wheelbaseM: this.wheelbaseM,
      maxSteerAngleRad: this.maxSteerAngleRad,
      frontPeakSlipRad: this.frontPeakSlipRad(),
      brake,
      maxLateralAccel: this.profile.padLateralMu * wetMuScale * (G3 + v.telemetry.downforceN / v.totalMassKg),
      slip: this.slipScratch.sample(),
      frontComplianceRad: -leastBent(v.wheels[0].complianceRad, v.wheels[1].complianceRad),
      keyboardSteer: this.profile.keyboardSteer
    };
  };
  /**
   * 130 Hz TC1/TC2 + 240 Hz 4-Ch ABS on the pedals, at the given dial positions (the driver's, or the autopilot's). The
   * TC cuts spark and fuel (`ignitionCut`), which takes torque off at once; the pedal itself passes through
   */
  electronicAids(throttleIn, brake, h, dials) {
    const v = this.vehicle;
    const W = v.wheels;
    const speed = v.speedMs;
    const elec = this.profile.electronics ?? F12026_ELECTRONICS;
    const throttle = throttleIn;
    let ignitionCut = 1;
    const tcLv = THREE6.MathUtils.clamp(Math.round(dials.tcLevel), 0, 12);
    const tcBaseTarget = tcLv > 0 ? elec.tcLevels[THREE6.MathUtils.clamp(12 - tcLv, 0, elec.tcLevels.length - 1)] : 0;
    const tcMinSpeedMs = elec.tcMinSpeedKmh / 3.6;
    if (tcBaseTarget > 0 && speed > Math.max(this.profile.tcMinSpeedMs, tcMinSpeedMs)) {
      const tight = elec.tcLateralTightening ?? DEFAULT_TC_LATERAL_TIGHTENING;
      const gLat = Math.abs(this.lastAyMs2) / G3;
      const saLimitRad = Math.max(0.05, (this.compoundData.modelData.friction_limit_angle || DEFAULT_FRICTION_LIMIT_ANGLE_DEG) * DEG2RAD4);
      const [dl, dr] = v.drivenWheels;
      const saDriven = Math.max(Math.abs(W[dl].slipAngleRad), Math.abs(W[dr].slipAngleRad)) / saLimitRad;
      const ctl = this.aidControl;
      const slide = v.waterMm > 0 ? ctl.tcWetSlide : elec.tcDryRearSlide;
      const slideTerm = slide ? slide.gain * Math.max(0, saDriven - slide.from) : 0;
      const latFactor = Math.max(tight.floor, 1 - tight.gain * Math.pow(gLat, tight.exponent) - slideTerm);
      const tcEffTarget = tcBaseTarget * latFactor;
      const axleSlip2 = (l, r) => {
        const kL = Math.max(0, W[l].slipRatio);
        const kR = Math.max(0, W[r].slipRatio);
        return ctl.tcSlipMaxWeight * Math.max(kL, kR) + ctl.tcSlipMeanWeight * (0.5 * (kL + kR));
      };
      let kDriven = axleSlip2(dl, dr);
      if (v.coupledWheels) kDriven = Math.max(kDriven, axleSlip2(v.coupledWheels[0], v.coupledWheels[1]));
      const eTc = Math.max(0, kDriven - tcEffTarget);
      const tc2 = THREE6.MathUtils.clamp(dials.tc2Level, 1, 12);
      const tc2Norm = (tc2 - 1) / 11;
      const stageACut = Math.min(1, eTc / ctl.tcStageASlip) * ctl.tcStageACut * (0.55 + 0.45 * tc2Norm);
      const peak = Math.max(0.05, this.compoundData.modelData.slip_ratio_limit);
      const stageBCut = eTc > ctl.tcStageASlip ? (eTc - ctl.tcStageASlip) / peak * (ctl.tcStageBSlope + ctl.tcStageBSlopeTc2 * tc2Norm) : 0;
      const minThrottleShare = Math.max(0.05, ctl.tcFloor - ctl.tcFloorPerTc2 * tc2);
      const want = eTc > 0 ? Math.max(minThrottleShare, 1 - stageACut - stageBCut) : 1;
      const tcRate = elec.tcRateHz;
      this.tcCut += (want - this.tcCut) * Math.min(1, (want < this.tcCut ? tcRate : tcRate * ctl.tcReleaseShare) * h);
      ignitionCut = this.tcCut;
    } else {
      this.tcCut = 1;
    }
    const absLv = THREE6.MathUtils.clamp(Math.round(dials.absLevel), 0, 12);
    const absBaseTarget = absLv > 0 ? elec.absLevels[THREE6.MathUtils.clamp(12 - absLv, 0, elec.absLevels.length - 1)] : 0;
    const cut = this.absWheelCut;
    if (this.absCut === 1) cut.fill(1);
    if (absBaseTarget > 0 && speed > 3 && brake > 0.01) {
      const absRate = elec.absRateHz;
      const guard = elec.absRearSlipAngleGuard ?? DEFAULT_ABS_REAR_GUARD;
      const ctl = this.aidControl;
      let minCut = 1;
      for (let i = 0; i < 4; i++) {
        const w = W[i];
        const wheelDecel = Math.max(0, -(w.omega - this.prevWheelOmega[i]) / Math.max(1e-4, h));
        const decelAnticipation = wheelDecel * w.rollingRadius / Math.max(8, speed) * ctl.absAnticipationS;
        const lock = -w.slipRatio + decelAnticipation;
        const rearLatGuard = i >= 2 ? Math.max(guard.floor, 1 - guard.gain * Math.max(0, Math.abs(w.slipAngleRad) - guard.deadbandRad)) : 1;
        const effAbsTarget = absBaseTarget * rearLatGuard;
        const want = lock > effAbsTarget ? Math.max(ctl.absFloor, 1 - (lock - effAbsTarget) * ctl.absGain) : 1;
        cut[i] += (want - cut[i]) * Math.min(1, (want < cut[i] ? absRate * ctl.absApplyShare : absRate * ctl.absReleaseShare) * h);
        minCut = Math.min(minCut, cut[i]);
      }
      this.absCut = minCut;
    } else {
      this.absCut = 1;
      cut.fill(1);
    }
    for (let i = 0; i < 4; i++) this.prevWheelOmega[i] = W[i].omega;
    return { throttle, ignitionCut, brake, brakeWheelScale: cut };
  }
  /**
   * Autopilot: pure pursuit on the racing line with countersteer on body slip, a target speed of
   * `aiPaceScale` × this car's limit speed just ahead (its own profile, never above the circuit's braking-limit
   * speed), the pedals through the car's own TC and 4-channel ABS at the semi-pro dials.
   * Opens DRS on full throttle when it is available.
   */
  autopilot(h) {
    this.steeringAssist.reset();
    const v = this.vehicle;
    const L = this.track.totalLengthM;
    const speed = v.speedMs;
    const p = this.track.projectWorldToTrack(v.position.x, v.position.z, this.poseHintS);
    _ex2.set(1, 0, 0).applyQuaternion(v.quaternion);
    _ez2.set(0, 0, 1).applyQuaternion(v.quaternion);
    const beta = Math.atan2(v.velocity.dot(_ex2), Math.max(1, v.velocity.dot(_ez2)));
    const plan = this.aiPlan;
    let kappa;
    if (plan) {
      kappa = this.planCurvature(plan, p, speed);
    } else {
      const look = this.track.getSampleAtDistance((p.s + Math.max(10, speed * 0.55 / this.aiSteerGain)) % L);
      const [lookLo, lookHi] = autopilotLateralRange(this.track, look, look.s, this.autopilotEdges(), this.profile);
      const off = THREE6.MathUtils.clamp(aiLineOffsetM(look, this.line) + this.aiLineBiasM, lookLo, lookHi);
      const dx = look.position.x + look.binormal.x * off - v.position.x;
      const dz = look.position.z + look.binormal.z * off - v.position.z;
      const dl = Math.hypot(dx, dz);
      const alpha = Math.atan2(dx * _ex2.x + dz * _ex2.z, dx * _ez2.x + dz * _ez2.z);
      kappa = 2 * Math.sin(alpha) / Math.max(5, dl);
      {
        const [lo, hi] = autopilotLateralRange(this.track, p.sample, p.s, this.autopilotEdges(), this.profile);
        const lineNow = THREE6.MathUtils.clamp(aiLineOffsetM(p.sample, this.line) + this.aiLineBiasM, lo, hi);
        const b2 = p.sample.binormal;
        const bl = Math.hypot(b2.x, b2.z) || 1;
        const leftOf = (b2.x * _ex2.x + b2.z * _ex2.z) / bl;
        const errLeft = (lineNow - p.lateralOffset) * leftOf;
        const rateLeft = -((v.velocity.x * b2.x + v.velocity.z * b2.z) / bl) * leftOf;
        const aLat = THREE6.MathUtils.clamp(
          (AP_LINE_KP * errLeft + AP_LINE_KD * rateLeft) * this.aiSteerGain,
          -AP_LINE_MAX_MS2,
          AP_LINE_MAX_MS2
        );
        kappa += aLat / Math.max(100, speed * speed);
      }
    }
    const yawErr = speed * kappa - v.angularVelocity.y;
    const kYaw = v.wheelbaseM / Math.max(10, speed);
    const kYawP = 0.5 + 3 * THREE6.MathUtils.clamp((speed - 65) / 30, 0, 1);
    const [fl, fr] = v.wheels;
    const sxF = 0.5 * (Math.max(0, -fl.slipRatio) + Math.max(0, -fr.slipRatio)) / Math.max(0.01, this.compoundData.modelData.slip_ratio_limit);
    const peak = this.frontPeakSlipRad() * Math.sqrt(Math.max(0.2, 1.15 * 1.15 - sxF * sxF));
    const betaF = Math.atan2(v.velocity.dot(_ex2) - this.bodyYawRate() * this.cgToFrontAxleM, Math.max(1, v.velocity.dot(_ez2)));
    const kF = fl.corneringStiffness + fr.corneringStiffness;
    const understeer = this.profile.understeerRadPerMs2 !== void 0 ? this.profile.understeerRadPerMs2 * speed * speed * kappa : kF > 0 ? THREE6.MathUtils.clamp(v.totalMassKg * speed * speed * kappa * this.cgToRearAxleM / (v.wheelbaseM * kF), -peak, peak) : 0;
    const raw = Math.atan(v.wheelbaseM * kappa) + understeer + 0.8 * beta + kYawP * kYaw * yawErr + this.apYawI;
    const delta = THREE6.MathUtils.clamp(raw, betaF - peak, betaF + peak);
    const frontsSaturated = delta !== raw;
    if (!frontsSaturated) this.apYawI = THREE6.MathUtils.clamp(this.apYawI + yawErr * kYaw * 2 * h, -0.05, 0.05);
    const lead = Math.max(5, speed * 0.2);
    const prof = autopilotProfile(this.track, this.profile, this.autopilotEdges());
    const b = envelopeAt(this.profile.braking, this.circuitAirDensity());
    let vTarget = this.aiSpeedCapMs;
    let pedalFF = 0;
    if (plan) {
      const r = this.planSpeedTarget(plan, p.s, speed, prof);
      if (r.v <= vTarget) {
        vTarget = r.v;
        pedalFF = r.pedalFF;
      }
    }
    for (let d = 0; d <= 300 && !plan; d += 5) {
      const smp = this.track.getSampleAtDistance((p.s + lead + d) % L);
      const tab = this.aiTargetSpeedMs ?? prof;
      const own = tab[Math.floor((p.s + lead + d) % L / (L / tab.length)) % tab.length];
      const vC = Math.min((smp.brakeLimitKmh ?? smp.optimalSpeedKmh) / 3.6, own) * this.aiPaceScale;
      if (vC >= vTarget) continue;
      const a = 0.5 * (autopilotDecel(b, vC) + autopilotDecel(b, Math.min(speed, Math.sqrt(vC * vC + 2 * autopilotDecel(b, vC) * d))));
      vTarget = Math.min(vTarget, Math.sqrt(vC * vC + 2 * a * d));
    }
    if (!plan) {
      const lineErr = Math.abs(aiLineOffsetM(p.sample, this.line) + this.aiLineBiasM - p.lateralOffset);
      vTarget *= 1 - 0.04 * Math.min(5, Math.max(0, lineErr - 1));
    }
    const vErr = vTarget - speed;
    const pedalP = AP_PEDAL_P * vErr;
    if (!(Math.abs(this.apPedal + pedalP) >= 1 && Math.sign(vErr) === Math.sign(this.apPedal + pedalP))) {
      this.apPedal = THREE6.MathUtils.clamp(this.apPedal + vErr * 0.01 * (h * 120), -1, 1);
    }
    const pedal = THREE6.MathUtils.clamp(this.apPedal + pedalP + pedalFF, -1, 1);
    const W = v.wheels;
    const rearSlip = Math.max(Math.abs(W[2].slipAngleRad), Math.abs(W[3].slipAngleRad)) / peak;
    const rearCut = THREE6.MathUtils.clamp(1 - AP_REAR_GUARD_GAIN * (rearSlip - AP_REAR_GUARD), 0.15, 1);
    if (speed < 1) this.apLaunch = true;
    else if (speed > 20) this.apLaunch = false;
    const squeeze = this.apLaunch ? 12 : 2.5;
    const throttle = Math.min(Math.max(0, pedal), this.apThrottle + squeeze * h) * rearCut;
    this.apThrottle = throttle;
    const aids = this.electronicAids(
      throttle,
      // understeering on the brakes: ease off so the fronts have grip left to turn with
      Math.max(0, -pedal) * (frontsSaturated ? 0.5 : 1) * rearCut,
      h,
      assistPresetDials(this.profile, "semi_pro")
    );
    return {
      ...aids,
      // aimed at the road-wheel angle: the rack gives up `complianceRad` to the lateral force, so add it back
      steer: this.autopilotSteer(THREE6.MathUtils.clamp(-(delta - 0.5 * (W[0].complianceRad + W[1].complianceRad)) / v.maxSteerRad, -1, 1), h),
      drs: v.telemetry.drsAvailable && !v.drsOpen && aids.throttle > 0.95
    };
  }
  /**
   * The autopilot's steering, turned no faster than a driver's hands can turn the wheel when it tracks a plan (the
   * player's 900°/s at the rim): a hand-back after a knock otherwise slammed the rack across in one step
   */
  autopilotSteer(want, h) {
    if (!this.aiPlan) return want;
    const maxStep = DRIVER_RIM_SPEED_DEG_S / this.rimLockDeg * h;
    return this.steerCmd + THREE6.MathUtils.clamp(want - this.steerCmd, -maxStep, maxStep);
  }
  /**
   * Where the car's centre may be at lap distance `s` (m, + right): the autopilot's usable road (track edges, raised
   * lips under the colliders, half the car's track plus a margin), plus `TRACK_KERB_ALLOW_M` over an edge with a kerb
   * that isn't a lip. The line generator bounds its lines with this, and the tracker keeps its target inside it.
   */
  lateralRangeAt(s, sample = this.track.getSampleAtDistance(s)) {
    const edges = this.autopilotEdges();
    let [lo, hi] = autopilotLateralRange(this.track, sample, s, edges, this.profile);
    const half = sample.width / 2;
    let lipNeg = false, lipPos = false;
    let outNeg = 0, outPos = 0;
    if (edges) {
      const n = edges.neg.length;
      const i = Math.round(wrap(s, this.track.totalLengthM) / this.track.totalLengthM * n) % n;
      lipNeg = edges.neg[i] < half - 0.05;
      lipPos = edges.pos[i] < half - 0.05;
      outNeg = edges.negOut[i];
      outPos = edges.posOut[i];
    }
    if (sample.kerbLeft && !lipNeg) lo -= TRACK_KERB_ALLOW_M;
    if (sample.kerbRight && !lipPos) hi += TRACK_KERB_ALLOW_M;
    const halfTrack = 0.5 * Math.max(this.profile.config.chassis.trackWidthFront, this.profile.config.chassis.trackWidthRear);
    if (!lipNeg && outNeg > 0) lo = Math.min(lo, -(half + outNeg - halfTrack - TRACK_KERB_EDGE_ROOM_M));
    if (!lipPos && outPos > 0) hi = Math.max(hi, half + outPos - halfTrack - TRACK_KERB_EDGE_ROOM_M);
    return [lo, hi];
  }
  /**
   * The curvature (+ left, as the pursuit's) to steer for on a supplied plan: the path's own, a little ahead for the
   * steering's lag, plus a pull onto the path on the lateral error and its rate. The target is the plan's offset with
   * the traffic bias, kept inside the autopilot's usable road (edges and lips as ever).
   */
  planCurvature(plan, p, speed) {
    const v = this.vehicle;
    const t = plan.track;
    const [lo0, hi0] = this.lateralRangeAt(p.s, p.sample);
    const nNow = THREE6.MathUtils.clamp(sampleGrid(plan.n, p.s, t.ds) + this.aiLineBiasM, lo0, hi0);
    const eFar = Math.max(0, Math.abs(nNow - p.lateralOffset) - 1);
    const ld = Math.max(TRACK_LOOK_MIN_M, speed * TRACK_LOOK_S, Math.sqrt(2 * speed * speed * eFar / TRACK_REJOIN_MS2)) / this.aiSteerGain;
    const kc = sampleGrid(t.kappa, p.s + 0.5 * ld, t.ds);
    const nMid = sampleGrid(plan.n, p.s + 0.5 * ld, t.ds);
    const sLook = p.s + ld / Math.max(0.4, 1 - kc * nMid);
    const look = this.track.getSampleAtDistance(wrap(sLook, this.track.totalLengthM));
    const [lo, hi] = this.lateralRangeAt(sLook, look);
    const nT = THREE6.MathUtils.clamp(sampleGrid(plan.n, sLook, t.ds) + this.aiLineBiasM, lo, hi);
    const dx = look.position.x + look.binormal.x * nT - v.position.x;
    const dz = look.position.z + look.binormal.z * nT - v.position.z;
    const dl = Math.hypot(dx, dz);
    const alpha = Math.atan2(dx * _ex2.x + dz * _ex2.z, dx * _ez2.x + dz * _ez2.z);
    let kappa = 2 * Math.sin(alpha) / Math.max(3, dl);
    {
      const b = p.sample.binormal;
      const leftOf = (b.x * _ex2.x + b.z * _ex2.z) / (Math.hypot(b.x, b.z) || 1);
      const errLeft = (nNow - p.lateralOffset) * leftOf;
      this.trackI = THREE6.MathUtils.clamp(this.trackI + TRACK_KI * errLeft * CONTROL_DT_S, -TRACK_I_MAX_MS2, TRACK_I_MAX_MS2);
      kappa += this.trackI / Math.max(100, speed * speed);
    }
    return kappa;
  }
  /**
   * The speed to drive now on a supplied plan, and the pedal its slope asks for: the plan a little ahead (the pedal's
   * lag) at this car's pace, with the AI tuning target's errors and learning carried over as its ratio to the limit
   * profile it was built from
   */
  planSpeedTarget(plan, s, speed, prof) {
    const t = plan.track;
    const L = this.track.totalLengthM;
    const lead = Math.max(3, speed * 0.15);
    const env = this.aiTopSpeedOpen ? plan.vOpen : plan.v;
    const at2 = (d) => {
      let vv = sampleGrid(env, s + d, t.ds) * this.aiPaceScale;
      const tab = this.aiTargetSpeedMs;
      if (tab) {
        const k = Math.floor(wrap(s + d, L) / L * tab.length) % tab.length;
        const base = prof[Math.floor(wrap(s + d, L) / L * prof.length) % prof.length];
        if (base > 1) vv *= THREE6.MathUtils.clamp(tab[k] / base, 0.8, 1.05);
      }
      return vv;
    };
    const v0 = at2(lead);
    const v1 = at2(lead + 6);
    const aFF = (v1 * v1 - v0 * v0) / 12;
    if (aFF >= -0.5 && speed < v0) {
      const ayShare = Math.abs(sampleGrid(plan.kappa, s + lead, t.ds)) * speed * speed / plan.limits.lateral(speed);
      if (ayShare > 0.3) {
        const vExp = sampleGrid(plan.vExpected, s + lead, t.ds) * this.aiPaceScale;
        const vExp1 = sampleGrid(plan.vExpected, s + lead + 6, t.ds) * this.aiPaceScale;
        const aExp = (vExp1 * vExp1 - vExp * vExp) / 12;
        return { v: Math.min(v0, vExp), pedalFF: THREE6.MathUtils.clamp(aExp / Math.max(1, plan.limits.traction(speed)), 0, 1) };
      }
      return { v: Infinity, pedalFF: 1 };
    }
    const pedalFF = aFF >= 0 ? 0 : aFF / Math.max(1, plan.limits.braking(speed) / plan.limits.gripScale);
    return { v: v0, pedalFF: THREE6.MathUtils.clamp(pedalFF, -1, 1) };
  }
  /**
   * The integration blew up (a non-finite or impossible state: see `VehiclePhysics.stateIsSane`) or the car fell
   * through the world, e.g. launched over a barrier where there is no ground: put it back on the track, stopped, at
   * the last good position. True if it did.
   */
  recoverIfLost() {
    const v = this.vehicle;
    const s = Number.isFinite(this.s) ? this.s : 0;
    if (v.stateIsSane() && v.position.y > this.track.getSampleAtDistance(s).position.y - LOST_BELOW_TRACK_M) return false;
    this.teleportToDistance(s, 0, 0);
    return true;
  }
  /** Beached or pinned against a barrier: rejoin on the racing line a little further on */
  recoverIfStuck(dt) {
    this.stuckS = this.vehicle.speedMs < 2 ? this.stuckS + dt : 0;
    if (this.stuckS < AUTOPILOT_STUCK_S) return;
    this.stuckS = 0;
    const sample = this.track.getSampleAtDistance(this.s + 20);
    this.teleportToDistance(sample.s, Math.min(25, sample.optimalSpeedKmh / 3.6), aiLineOffsetM(sample, this.line));
  }
  // ===========================================================================
  // State
  // ===========================================================================
  onVehicleEvent(e) {
    const c = this.channels;
    switch (e.type) {
      case "CHANGED_DRS_OPEN":
        c.CHANGED_DRS_OPEN = e.open;
        c.drsOpenEvents++;
        break;
      case "DRS_DETECTION":
        c.drsDetection = { zone: e.zone, eligible: e.eligible, atMs: this.simTimeMs };
        break;
      case "WALL_IMPACT":
        c.wallImpact = { speedMs: e.speedMs, atMs: this.simTimeMs, localX: e.localX, localZ: e.localZ };
        break;
      case "CHANGED_PERFORMANCE_MODE":
        c.performanceMode = e.mode;
        break;
    }
  }
  yaw() {
    _ez2.set(0, 0, 1).applyQuaternion(this.vehicle.quaternion);
    return Math.atan2(_ez2.x, _ez2.z);
  }
  bodyVy() {
    return this.vehicle.velocity.dot(_ex2.set(1, 0, 0).applyQuaternion(this.vehicle.quaternion));
  }
  /** + = turning right (rotation about +Y turns the nose toward +X = left) */
  bodyYawRate() {
    return -this.vehicle.angularVelocity.dot(_ey2.set(0, 1, 0).applyQuaternion(this.vehicle.quaternion));
  }
  /**
   * The front tyres' peak slip angle as they are loaded now (rad): it grows with load, so the loaded outside front peaks
   * later than the data's angle at Fz0. Load-weighted over the axle; the data's angle while both fronts are unloaded.
   */
  frontPeakSlipRad() {
    const [l, r] = this.vehicle.wheels;
    const fz = l.fz + r.fz;
    return fz > 0 && l.peakSlipAngleRad > 0 && r.peakSlipAngleRad > 0 ? (l.fz * l.peakSlipAngleRad + r.fz * r.peakSlipAngleRad) / fz : (this.compoundData.modelData.friction_limit_angle || DEFAULT_FRICTION_LIMIT_ANGLE_DEG) * DEG2RAD4;
  }
  /** The tyres' outer edges either side of the car's centre and its axles ahead and behind (`startPose`) */
  startFootprint() {
    const ch = this.config.chassis;
    const tyres = this.compoundData;
    return {
      halfWidthM: 0.5 * Math.max(ch.trackWidthFront + tyres.front.width, ch.trackWidthRear + tyres.rear.width),
      frontM: this.vehicle.cgToFrontM,
      rearM: this.vehicle.cgToRearM
    };
  }
  /** At track distance `s`, `lateral` m right of the centreline, heading along the track */
  placeAt(s, lateral, speedMs) {
    const sample = this.track.getSampleAtDistance(s);
    const b = sample.binormal;
    const bl = Math.hypot(b.x, b.z) || 1;
    const x = sample.position.x + b.x / bl * lateral;
    const z = sample.position.z + b.z / bl * lateral;
    this.progressHintS = this.poseHintS = s;
    this.resetVehicle(x, z, Math.atan2(sample.tangent.x, sample.tangent.z), speedMs);
  }
  /**
   * Every placement goes through here: VehiclePhysics.reset() puts the tyres back in their blankets at the
   * compound's optimal pressure, so the driver's cold pressures are set again right after it
   */
  resetVehicle(x, z, yawRad, speedMs = 0, keepTyres = false) {
    this.vehicle.reset(x, z, yawRad, speedMs, keepTyres);
    if (!keepTyres) this.applyColdPressures();
  }
  afterPlacement() {
    this.steeringAssist.reset();
    this.steerCmd = 0;
    this.lastRimSteer = null;
    this.shiftUpPending = this.shiftDownPending = false;
    this.tcCut = this.absCut = 1;
    this.absWheelCut.fill(1);
    for (let i = 0; i < 4; i++) this.prevWheelOmega[i] = this.vehicle.wheels[i].omega;
    this.apPedal = this.apYawI = this.apThrottle = this.trackI = 0;
    this.apLaunch = false;
    this.drsPressPending = false;
    this.boostRemainingS = 0;
    this.pushActive = false;
    this.overtake.reset();
    this.lastAxMs2 = this.lastAyMs2 = 0;
    this.chassisG = 1;
    this.stuckS = 0;
    this.wasOffTrack = false;
    const c = this.channels;
    c.CHANGED_DRS_OPEN = false;
    c.drsOpenEvents = 0;
    c.drsDetection = null;
    c.wallImpact = null;
    this.syncPose();
    this.prevS = this.s;
    this.cutWatch.reset();
    this.lastSector = this.track.getSampleAtDistance(this.s).sector;
    this.updateTelemetry(null);
  }
  applyColdPressures() {
    for (const w of this.vehicle.wheels) {
      w.coldPressurePsi = pressureAt(this.coldPsi, w.isFront, w.isLeft);
      w.pressurePsi = w.coldPressurePsi;
    }
  }
  /** Sync adapter brake temps from VehiclePhysics 2-node physical brake disc state */
  updateBrakes(_h) {
    const v = this.vehicle;
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      const vf = this.wheels[VF_ORDER.indexOf(i)];
      vf.brakeTempC = w.brakeDisc.surfaceTempC;
    }
  }
  /** Render pose, track coordinates and the VF-order wheels from the rigid body */
  syncPose() {
    const v = this.vehicle;
    const q = v.quaternion;
    _ey2.set(0, 1, 0).applyQuaternion(q);
    this.worldPosition.copy(v.position).addScaledVector(_ey2, -this.config.chassis.cgHeight);
    this.worldQuaternion.copy(q);
    this.worldVelocity.copy(v.velocity);
    _qInv.copy(q).invert();
    const p = this.track.projectWorldToTrack(this.worldPosition.x, this.worldPosition.z, this.poseHintS);
    this.poseHintS = p.s;
    this.s = p.s;
    this.lateral = p.lateralOffset;
    this.vyMs = this.bodyVy();
    this.yawRateRadS = this.bodyYawRate();
    this.steerAngleNorm = this.steerCmd;
    const cd = this.compoundData;
    const rearModel = cd.rearOverride?.modelData;
    const relaxFx = cd.modelData.relaxationLengthX;
    const relaxFy = cd.modelData.relaxationLengthY;
    const relaxRx = rearModel?.relaxationLengthX ?? relaxFx;
    const relaxRy = rearModel?.relaxationLengthY ?? relaxFy;
    for (let k = 0; k < 4; k++) {
      const w = v.wheels[VF_ORDER[k]];
      const out = this.wheels[k];
      out.worldPos.x = w.hardpointWorld.x;
      out.worldPos.y = w.ground.height;
      out.worldPos.z = w.hardpointWorld.z;
      out.zRoad = w.ground.height;
      out.fzN = w.fz;
      out.combinedSlipNorm = w.combinedSlip;
      out.slideSpeedMs = w.fz > 0 ? Math.hypot(w.slipVelX, w.vy) : 0;
      out.lockShare = w.fz > 0 ? lockShareOf(w.slipVelX, w.vx) : 0;
      out.surfaceType = surfaceType(w.ground.surface);
      out.spinVel = w.omega;
      const vis = this.tyreVisuals[k];
      if (w.loadedRadius > 0) vis.loadedRadiusM = w.loadedRadius;
      vis.verticalDeflectionM = w.deflection;
      vis.lateralForceN = w.fy;
      vis.camberRad = w.camberLeftRad;
      const elastic = 1 / Math.max(1, w.combinedSlip);
      vis.carcassDeflectionXM = w.slipRatio * (w.isFront ? relaxFx : relaxRx) * elastic;
      vis.carcassDeflectionYM = w.tanSlipAngle * (w.isFront ? relaxFy : relaxRy) * elastic;
      vis.onRoad = w.deflection > 0;
      _v2.set(w.hardpoint.x, 0, w.hardpoint.z).applyQuaternion(q).add(this.worldPosition);
      const c = vis.contactInCar;
      c.x = w.hardpoint.x;
      c.y = (v.tyreBottomY(w) - _v2.y) / Math.max(0.5, _ey2.y);
      c.z = w.hardpoint.z;
    }
  }
  /** Sector / lap timing at the sector boundaries and the start / finish line (as the LC26) */
  updateTiming(dtS) {
    const L = this.track.totalLengthM;
    const sample = this.track.getSampleAtDistance(this.s);
    const ds = wrapHalf(this.s - this.prevS, L);
    const hop = isCourseHop(ds);
    if (this.cutWatch.update(ds, dtS)) this.invalidateLap();
    if (sample.sector !== this.lastSector) {
      if (!hop && sample.sector === this.lastSector + 1) this.onSectorCompleted(this.lastSector);
      this.lastSector = sample.sector;
    }
    const p2p = this.track.pointToPoint;
    if (p2p) {
      if (this.s >= L - 10 && Math.abs(this.vxMs) < 0.5) this.atRestOnLine = true;
      if (this.prevS > L * 0.85 && this.s < L * 0.15) {
        this.cutWatch.reset();
        this.lineCrossingStartsLap = false;
        this.runActive = true;
        this.lapStartMs = this.simTimeMs;
        this.sectorStartMs = this.simTimeMs;
        this.lapValid = this.atRestOnLine;
        this.telemetry.lapInvalid = !this.atRestOnLine;
        this.atRestOnLine = false;
      } else if (this.runActive && this.prevS < p2p.finishS && this.s >= p2p.finishS && this.s - this.prevS < 50) {
        if (this.cutWatch.settle()) this.invalidateLap();
        this.runActive = false;
        this.onLapCompleted();
      }
    } else if (this.prevS > L * 0.85 && this.s < L * 0.15) {
      const cut = this.cutWatch.settle();
      if (this.lineCrossingStartsLap) {
        this.lineCrossingStartsLap = false;
        this.lapStartMs = this.simTimeMs;
        this.sectorStartMs = this.simTimeMs;
      } else {
        if (cut) this.invalidateLap();
        this.onLapCompleted();
      }
    }
    this.prevS = this.s;
  }
  onSectorCompleted(sector) {
    const t = this.telemetry;
    const duration = this.simTimeMs - this.sectorStartMs;
    this.sectorStartMs = this.simTimeMs;
    if (duration > Math.min(8e3, this.minLapMs / 5)) {
      t.sectorTimesMs[sector - 1] = duration;
      const best = t.bestSectorTimesMs[sector - 1];
      if (this.lapValid && (best === null || duration < best)) t.bestSectorTimesMs[sector - 1] = duration;
    }
  }
  onLapCompleted() {
    const t = this.telemetry;
    const lapTime = this.simTimeMs - this.lapStartMs;
    this.onSectorCompleted(3);
    this.lapStartMs = this.simTimeMs;
    const valid = this.lapValid && !(this.trackLimitsMode === "judged" && (this.trackLimitsHold || t.offTrack));
    if (lapTime > this.minLapMs) {
      t.lastLapTimeMs = lapTime;
      if (valid && (t.bestLapTimeMs === null || lapTime < t.bestLapTimeMs)) t.bestLapTimeMs = lapTime;
    }
    t.lastLapValid = valid;
    t.lapCount++;
    t.topSpeedThisLapKmh = this.vxMs * 3.6;
    this.lapValid = true;
    t.lapInvalid = false;
  }
  /**
   * A lap (or a hill climb's run) quicker than this is no lap: 90 m/s on average, and never more than 45 s, which a
   * short layout's lap (Sachsenring's short course, 1.5 km) or a hill climb's run can take less than
   */
  get minLapMs() {
    return Math.min(45e3, (this.track.pointToPoint?.finishS ?? this.track.totalLengthM) / 90 * 1e3);
  }
  /** Race control deleted the running lap (judged track limits) */
  invalidateLap() {
    this.lapValid = false;
    this.telemetry.lapInvalid = true;
  }
  /** `CarTelemetry` (wheel arrays FL, FR, RL, RR = f12026 LF, RF, LR, RR) and live engineering channels */
  updateTelemetry(inputs) {
    const v = this.vehicle;
    const vt = v.telemetry;
    const t = this.telemetry;
    const W = v.wheels;
    const sample = this.track.getSampleAtDistance(this.s);
    const vx = this.vxMs;
    const speedKmh = Math.max(0, vx * 3.6);
    if (speedKmh > t.topSpeedThisLapKmh) t.topSpeedThisLapKmh = speedKmh;
    if (speedKmh > t.allTimeTopSpeedKmh) t.allTimeTopSpeedKmh = speedKmh;
    const quad = (f) => [f(W[0], 0), f(W[1], 1), f(W[2], 2), f(W[3], 3)];
    const surfaces = quad((w) => surfaceType(w.ground.surface));
    const onKerbLeft = surfaces[0] === "kerb" || surfaces[2] === "kerb";
    const onKerbRight = surfaces[1] === "kerb" || surfaces[3] === "kerb";
    const fenced = inLapStretch(this.track.otherLayoutRoads, this.s, this.track.totalLengthM);
    let anyGrounded = false;
    let allOff = true;
    for (const w of W) {
      if (!w.grounded) continue;
      anyGrounded = true;
      const kind = w.ground.surface;
      if (!w.ground.props.validTrack) continue;
      if (fenced && (kind === "road" || kind === "kerb") && beyondLayoutEdge(sample, w.hardpointWorld.x, w.hardpointWorld.z)) continue;
      allOff = false;
    }
    const offTrack = anyGrounded ? allOff : this.wasOffTrack;
    this.wasOffTrack = offTrack;
    if (offTrack && this.trackLimitsMode === "strict") this.lapValid = false;
    t.lapInvalid = !this.lapValid;
    let surface = "asphalt";
    if (onKerbLeft || onKerbRight) surface = "kerb";
    else if (surfaces[0] === "grass" || surfaces[1] === "grass") surface = "grass";
    else if (surfaces[0] === "runoff" || surfaces[1] === "runoff") surface = "runoff";
    const mgukKw = vt.MGUK_POWER / 1e3;
    let wheelKw = 0;
    for (const w of W) wheelKw += w.driveTorqueNm * w.omega / 1e3;
    const iceKw = Math.max(0, wheelKw - Math.max(0, mgukKw));
    const frontDf = vt.downforceN * vt.AERO_BALANCE / 100;
    t.speedMs = vx;
    t.speedKmh = speedKmh;
    t.rpm = Math.round(vt.rpm);
    t.gear = vt.gear;
    t.throttle = vt.throttle;
    t.brake = vt.brake;
    t.clutch = vt.clutchEngagement;
    t.steering = this.steerCmd;
    t.longitudinalG = this.lastAxMs2 / G3;
    t.lateralG = -this.lastAyMs2 / G3;
    t.verticalG = 1 + vt.downforceN / (v.totalMassKg * G3);
    t.chassisVerticalG = this.chassisG;
    t.altitudeM = BASE_ALTITUDE_M + this.worldPosition.y;
    t.trackElevationM = sample.position.y;
    t.airDensityKgM3 = v.airDensity;
    t.activeAeroMode = this.activeAeroMode;
    t.autoXMode = false;
    t.downforceN = vt.downforceN;
    t.downforceKgf = vt.downforceN / G3;
    t.frontDownforceN = frontDf;
    t.rearDownforceN = vt.downforceN - frontDf;
    t.groundEffectFactor = 1;
    t.aeroCopFrontPct = vt.AERO_BALANCE;
    t.floorStallFactor = 1;
    t.dragN = vt.dragN;
    t.icePowerKw = iceKw;
    t.mgukPowerKw = mgukKw;
    const [shaftL, shaftR] = v.drivenWheels;
    t.driveshaftRadS = 0.5 * (W[shaftL].omega + W[shaftR].omega);
    t.driveshaftTorqueNm = W[shaftL].driveTorqueNm + W[shaftR].driveTorqueNm;
    if (this.profile.motorOnGearbox) {
      const gb = v.config.gearbox;
      const ratio = vt.gear > 0 ? gb.ratios[vt.gear - 1] * gb.finalDrive : vt.gear < 0 ? gb.reverse * gb.finalDrive : 0;
      t.mguRpm = ratio > 0 ? Math.abs(t.driveshaftRadS) * ratio * 30 / Math.PI : vt.rpm;
    }
    t.totalPowerKw = Math.max(0, iceKw + Math.max(0, mgukKw));
    t.ersBatteryPercent = vt.ERS_CHARGE * 100;
    t.manualOverrideActive = this.pushActive;
    t.boostRemainingS = this.boostRemainingS;
    t.overtakingRules = this.profile.hasDrs ? this.rules : void 0;
    t.overtakeAvailable = this.profile.hasErs && this.overtakeAvailable;
    t.turboBoostBar = this.profile.turbo ? Number(v.turboBoostBar.toFixed(2)) : 1;
    t.fuelKg = Number(this.fuelKg.toFixed(2));
    t.tireSlipRatio = quad((w) => w.combinedSlip);
    t.wheelSlipRatios = quad((w) => w.slipRatio);
    t.wheelSlipAnglesDeg = quad((w) => w.slipAngleRad * RAD2DEG4);
    t.wheelLoadsN = quad((w) => Math.round(w.fz));
    t.wheelRideHeightsMm = quad((w) => Math.round((w.isFront ? vt.aeroHeightFront : vt.aeroHeightRear) * 1e3));
    t.suspensionTravelMm = quad((w) => Number((w.compression * 1e3).toFixed(2)));
    t.suspensionVelocityMs = quad((w) => w.compressionVel);
    t.tireTempsC = quad((w) => Math.round(0.6 * w.surfaceTempC + 0.4 * w.coreTempC));
    t.tireWearPct = quad((w) => Math.round(w.wear * 100));
    t.tireBandTempsC = quad((w) => [
      Math.round(w.bandTempsC[0]),
      Math.round(w.bandTempsC[1]),
      Math.round(w.bandTempsC[2])
    ]);
    t.tireFlatSpotSeverity = quad((w) => Number(w.flatSpotSeverity.toFixed(3)));
    t.tireGrainLevel = quad((w) => Number(w.grainLevel.toFixed(3)));
    t.tireBlisterLevel = quad((w) => Number(w.blisterLevel.toFixed(3)));
    t.tireDirtyLevel = quad((w) => Number(w.dirtyLevel.toFixed(3)));
    t.tirePressuresPsi = quad((w) => Number(w.pressurePsi.toFixed(1)));
    const frontOpt = v.tyreOptimum(0);
    const rearOpt = v.tyreOptimum(1);
    t.tireOptimalPsi = [frontOpt.psi, frontOpt.psi, rearOpt.psi, rearOpt.psi];
    t.tireOptimalTempC = frontOpt.tempC;
    t.tireGripFactor = quad((w) => Number((w.thermalGrip * w.ground.grip * v.trackEvolution.gripMultiplier).toFixed(2)));
    t.brakeTempsC = quad((w) => Math.round(w.brakeDisc.surfaceTempC));
    t.brakeCoreTempsC = quad((w) => Math.round(w.brakeDisc.coreTempC));
    t.brakePadMuFactor = quad((w) => Number(w.brakeDisc.muFactor.toFixed(3)));
    t.aeroWakeDownforceMult = Number(v.aeroWake.totalDownforceMultiplier.toFixed(3));
    t.aeroWakeDragMult = Number(v.aeroWake.dragMultiplier.toFixed(3));
    t.wheelSurfaces = surfaces;
    t.frontSlipAngleDeg = 0.5 * (t.wheelSlipAnglesDeg[0] + t.wheelSlipAnglesDeg[1]);
    t.rearSlipAngleDeg = 0.5 * (t.wheelSlipAnglesDeg[2] + t.wheelSlipAnglesDeg[3]);
    t.ffbTorqueNorm = -this.vehicle.takeFfbAverage();
    t.ffbSubframeSamples = this.vehicle.takeFfbSubframeSamples();
    t.ffbClipping = Math.abs(t.ffbTorqueNorm) > 0.95;
    t.onKerbLeft = onKerbLeft;
    t.onKerbRight = onKerbRight;
    t.offTrack = offTrack;
    t.surface = surface;
    _ez2.set(0, 0, 1).applyQuaternion(v.quaternion);
    const tan = sample.tangent;
    const bin = sample.binormal;
    t.trackDistanceM = this.s;
    t.trackProgress = this.s / this.track.totalLengthM;
    t.lateralOffsetM = this.lateral;
    t.gapToRacingLineM = this.lateral - aiLineOffsetM(sample, this.line);
    t.headingErrorRad = Math.atan2(_ez2.x * bin.x + _ez2.z * bin.z, _ez2.x * tan.x + _ez2.z * tan.z);
    const guide = this.brakingGuide;
    t.targetCornerSpeedKmh = Math.round(sampleProfile(guide.speedMs, this.s, this.track.totalLengthM) * 3.6);
    t.brakingUrgency = evaluateDynamicBrakingUrgency(this.track, this.s, vx, (this.s + 25) % this.track.totalLengthM, guide);
    t.currentSector = sample.sector;
    t.currentTurnNumber = sample.turnNumber;
    t.currentTurnName = sample.turnName;
    t.bankingDeg = sample.bankingRad * RAD2DEG4;
    t.slopePercent = sample.slopeSin * 100;
    t.currentLapTimeMs = Math.max(0, this.simTimeMs - this.lapStartMs);
    t.aiAutopilot = this.aiAutopilot;
    if (inputs && !this.aiAutopilot) {
      t.throttle = inputs.throttle;
      t.brake = inputs.brake;
    }
    const c = this.channels;
    c.WHEEL_SR_LF = vt.WHEEL_SR_LF;
    c.WHEEL_SR_RF = vt.WHEEL_SR_RF;
    c.WHEEL_SR_LR = vt.WHEEL_SR_LR;
    c.WHEEL_SR_RR = vt.WHEEL_SR_RR;
    c.BUMPSTOPUP_TRAVEL_LF = vt.BUMPSTOPUP_TRAVEL_LF;
    c.BUMPSTOPUP_TRAVEL_RF = vt.BUMPSTOPUP_TRAVEL_RF;
    c.BUMPSTOPUP_TRAVEL_LR = vt.BUMPSTOPUP_TRAVEL_LR;
    c.BUMPSTOPUP_TRAVEL_RR = vt.BUMPSTOPUP_TRAVEL_RR;
    c.AERO_HEIGHT = vt.AERO_HEIGHT;
    c.AERO_BALANCE = vt.AERO_BALANCE;
    c.LSD_LOCKING_TORQUE = vt.LSD_LOCKING_TORQUE;
    c.drsZone = vt.drsZone;
    c.drsAvailable = vt.drsAvailable;
    for (let i = 0; i < 4; i++) c.circleFraction[i] = vt.circleFraction[i];
    c.performanceMode = v.performanceMode;
    c.tcActive = this.tcCut < 0.98;
    c.absActive = this.absCut < 0.98;
    c.wallContact = vt.wallContact;
    t.liveTuner = this.getLiveTunerState();
  }
  createTelemetry() {
    const four = (x) => [x, x, x, x];
    return {
      speedKmh: 0,
      speedMs: 0,
      rpm: this.config.engine.idleRpm,
      gear: 1,
      throttle: 0,
      brake: 0,
      clutch: 1,
      steering: 0,
      longitudinalG: 0,
      lateralG: 0,
      verticalG: 1,
      chassisVerticalG: 1,
      altitudeM: BASE_ALTITUDE_M,
      trackElevationM: 0,
      airDensityKgM3: AIR_DENSITY,
      activeAeroMode: "Z_MODE",
      autoXMode: false,
      downforceN: 0,
      downforceKgf: 0,
      frontDownforceN: 0,
      rearDownforceN: 0,
      groundEffectFactor: 1,
      aeroCopFrontPct: 50,
      floorStallFactor: 1,
      dragN: 0,
      icePowerKw: 0,
      mgukPowerKw: 0,
      totalPowerKw: 0,
      ersBatteryPercent: 100,
      manualOverrideActive: false,
      boostRemainingS: 0,
      turboBoostBar: 1,
      fuelKg: 0,
      tireSlipRatio: four(0),
      wheelSlipRatios: four(0),
      wheelSlipAnglesDeg: four(0),
      wheelLoadsN: four(0),
      wheelRideHeightsMm: four(0),
      suspensionTravelMm: four(0),
      suspensionVelocityMs: four(0),
      tireTempsC: four(70),
      tireWearPct: four(0),
      tireBandTempsC: [
        [70, 70, 70],
        [70, 70, 70],
        [70, 70, 70],
        [70, 70, 70]
      ],
      tireFlatSpotSeverity: four(0),
      tireGrainLevel: four(0),
      tireBlisterLevel: four(0),
      tireDirtyLevel: four(0),
      tirePressuresPsi: four(0),
      tireGripFactor: four(1),
      brakeTempsC: four(380),
      brakeCoreTempsC: four(380),
      brakePadMuFactor: four(1),
      aeroWakeDownforceMult: 1,
      aeroWakeDragMult: 1,
      wheelSurfaces: four("asphalt"),
      frontSlipAngleDeg: 0,
      rearSlipAngleDeg: 0,
      ffbTorqueNorm: 0,
      ffbSubframeSamples: [],
      ffbClipping: false,
      onKerbLeft: false,
      onKerbRight: false,
      offTrack: false,
      surface: "asphalt",
      trackDistanceM: 0,
      trackProgress: 0,
      lateralOffsetM: 0,
      gapToRacingLineM: 0,
      headingErrorRad: 0,
      targetCornerSpeedKmh: 0,
      brakingUrgency: 0,
      currentSector: 1,
      currentTurnNumber: 0,
      currentTurnName: "",
      bankingDeg: 0,
      slopePercent: 0,
      lapCount: 1,
      currentLapTimeMs: 0,
      lastLapTimeMs: null,
      bestLapTimeMs: null,
      sectorTimesMs: [0, 0, 0],
      bestSectorTimesMs: [null, null, null],
      topSpeedThisLapKmh: 0,
      allTimeTopSpeedKmh: 0,
      aiAutopilot: false,
      peers: []
    };
  }
};

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/Lc26Config.ts
var at = (points, x) => new Lut(points).evaluate(x);
var TURBO = {
  maxBoost: 2.2,
  referenceRpm: 7e3,
  gamma: 2,
  spoolUpS: LC26_ENGINE.turboSpoolTauS,
  spoolRefRpm: 1e4,
  spoolDownS: LC26_ENGINE.turboDecayTauS,
  displayMaxBoostBar: 2.2
};
var POWER_CURVE = LC26_ENGINE.torqueCurve.filter(([rpm]) => rpm > 0 && rpm <= LC26_ENGINE.maxRpm).map(([rpm, nm]) => [rpm, nm * (1 + at(LC26_ENGINE.boostCurve, rpm)) * rpm * Math.PI / 30 / 1e3]);
var ENGINE = {
  powerCurve: POWER_CURVE,
  // Overrun torque as a positive magnitude [data coastCurve]
  coastCurve: LC26_ENGINE.coastCurve.map(([rpm, nm]) => [rpm, -nm]),
  throttleResponseCurve: [
    [0, 0],
    [1, 1]
  ],
  torqueResponseS: { rise: 0.03, fall: 0.02 },
  wetPedalMap: true,
  turbo: TURBO,
  idleRpm: LC26_ENGINE.idleRpm,
  // Crank and flywheel + the gearbox's input side [data]
  inertia: LC26_ENGINE.inertia + LC26_DRIVETRAIN.gearboxInertia,
  limiterCutS: 0.02
};
function harvestTorque(maxW, maxNm) {
  const kneeRpm = maxW / maxNm * (30 / Math.PI);
  const pts = [
    [0, maxNm],
    [kneeRpm, maxNm]
  ];
  for (let rpm = 6e3; rpm <= 16e3; rpm += 1e3) if (rpm > kneeRpm) pts.push([rpm, maxW / (rpm * Math.PI / 30)]);
  return pts;
}
var ERS = {
  torqueLut: LC26_ERS.kineticTorque,
  coastLut: harvestTorque(LC26_ERS.maxPowerW, 654),
  ERS_MAX_DEPLOY: LC26_ERS.maxPowerW,
  maxHarvestW: LC26_ERS.maxPowerW,
  ERS_MAX_CHARGE: LC26_ERS.batteryJ,
  // The 2026 lap allowances, as the f12026-car's
  deployPerLapJ: 9e6,
  harvestPerLapJ: 85e5,
  deployEfficiency: 0.95,
  harvestEfficiency: LC26_ERS.harvestEfficiency,
  liftThrottle: 0.15,
  topGearLiftHarvestW: 9e4,
  deployVsGear: LC26_ERS.deployVsGear
};
function deployVsSpeed(speed, throttleGain, taperFromKmh) {
  const cap = (kmh) => kmh <= taperFromKmh ? 1 : kmh >= 355 ? 0 : (355 - kmh) / (355 - taperFromKmh);
  const xs = [.../* @__PURE__ */ new Set([...speed.map(([kmh]) => kmh), taperFromKmh, 355])].sort((a, b) => a - b);
  return xs.map((kmh) => [kmh, Number(Math.min(Math.min(1, throttleGain) * at(speed, kmh), cap(kmh)).toFixed(4))]);
}
var mode = (performance_mode_name, deploy, socFloor, rest = {}) => ({
  performance_mode_name,
  deployFraction: 1,
  deployVsSpeed: deploy,
  socFloor,
  brakeHarvestScale: 1,
  liftHarvestScale: 1,
  topGearClipHarvestW: 0,
  partThrottleHarvestW: 0,
  coastTorqueScale: 1,
  ebbOffset: 0,
  ...rest
});
var M = LC26_ERS.modes;
var PERFORMANCE_MODES = {
  // The override: its own map held to 337 km/h, the store used to the bottom
  PSH: mode("PSH", deployVsSpeed(M.PSH.speed, 1, 337), 0),
  // Race: 80 % of the power, the store kept above a fifth [data soc curve]
  RAC: mode("RAC", deployVsSpeed(M.RAC.speed, 0.8, 290), 0.2, { liftHarvestScale: M.RAC.coastHarvest }),
  BAL: mode("BAL", deployVsSpeed(M.BAL.speed, 1, 290), 0.4, { liftHarvestScale: M.BAL.coastHarvest }),
  // Lift and coast: race delivery, harvesting on the lift [est: the data has no such mode]
  LIC: mode("LIC", deployVsSpeed(M.RAC.speed, 0.8, 290), 0.2, { coastTorqueScale: 0.35 }),
  // Charge: no deploy, harvest at part and full throttle [data: its throttle curve is negative throughout]
  CHR: mode("CHR", deployVsSpeed(M.CHR.speed, 0, 290), 0, { deployFraction: 0, topGearClipHarvestW: 12e4, partThrottleHarvestW: 8e4, coastTorqueScale: 1.15 })
};
var damper2 = (slow_bump, fast_bump, slow_rebound, fast_rebound) => ({
  slow_bump,
  fast_bump,
  slow_rebound,
  fast_rebound
});
var NO_DAMPER2 = damper2(0, 0, 0, 0);
function axle(a, tyreRadius, link) {
  return {
    type: "SuspensionType_DoubleWishbone",
    actuation: "push_rod",
    staticCamber: a.staticCamberDeg,
    camberGainKinematic: a.camberGainDegPerM,
    springs: { wheel_rate: a.springRate, helper_rate: 0, helper_range: 0 },
    heave: { rate: a.heaveRate, gap: 0, packerGap: a.heavePackerTravel, packerRate: a.heavePackerRate, progressiveRate: a.heaveProgressiveRate },
    bumpStop: { range: a.bumpStopTravel, rate: a.bumpStopRate, progression: 0 },
    droopTravel: a.droopTravel,
    rollCentreHeight: Number(computeRollCentreHeight(a, tyreRadius).toFixed(4)),
    arb: a.arbRate,
    hardpoints: [...a.hardpoints.map((p) => [p[0], p[1], p[2]]), ...link]
  };
}
function suspensionData(F, R, frontRadius, rearRadius) {
  return {
    front: axle(F, frontRadius, [
      [F.hardpoints[0][0], F.hardpoints[0][1], 0.08],
      [F.hardpoints[4][0], F.hardpoints[4][1], 0.08]
    ]),
    rear: axle(R, rearRadius, [
      [R.hardpoints[1][0], R.hardpoints[1][1], -0.06],
      [R.hardpoints[4][0], R.hardpoints[4][1], -0.06]
    ]),
    dampers_controller: {
      front: {
        base: damper2(F.damper.bumpSlow, F.damper.bumpFast, F.damper.reboundSlow, F.damper.reboundFast),
        // One rate for the heave damper [data heaveDamping]
        heave: damper2(F.heaveDamping, F.heaveDamping, F.heaveDamping, F.heaveDamping),
        roll: NO_DAMPER2,
        pitch: NO_DAMPER2,
        fastThresholdMs: F.damper.bumpThreshold,
        fastReboundThresholdMs: F.damper.reboundThreshold
      },
      rear: {
        base: damper2(R.damper.bumpSlow, R.damper.bumpFast, R.damper.reboundSlow, R.damper.reboundFast),
        heave: damper2(R.heaveDamping, R.heaveDamping, R.heaveDamping, R.heaveDamping),
        roll: NO_DAMPER2,
        pitch: NO_DAMPER2,
        fastThresholdMs: R.damper.bumpThreshold,
        fastReboundThresholdMs: R.damper.reboundThreshold
      }
    }
  };
}
var wing = (name) => {
  const w = LC26_WINGS.find((x) => x.name === name);
  if (!w) throw new Error(`LC26 has no aero element ${name}`);
  return w;
};
var scale = (points, k) => points.map(([x, y]) => [x, Number((y * k).toFixed(5))]);
var shiftX = (points, dx) => points.map(([x, y]) => [Number((x + dx).toFixed(4)), y]);
var flat = (y) => [
  [-30, Number(y.toFixed(5))],
  [30, Number(y.toFixed(5))]
];
var yawTable = (gain) => [0, 2, 5, 10, 20, 30].map((deg) => [deg, Number(Math.max(0, 1 + gain * deg * Math.PI / 180).toFixed(4))]);
var flap = (w) => ({
  clMult: Number((at(w.aoaCl, w.xModeAngleDeg) / at(w.aoaCl, w.angleDeg)).toFixed(4)),
  cdMult: Number((at(w.aoaCd, w.xModeAngleDeg) / at(w.aoaCd, w.angleDeg)).toFixed(4))
});
function aeroData(F, R, dragAtElements = false) {
  const FLOOR_Y = wing("FLOOR_FL").position[1];
  const STATIC_PITCH = (R.staticRideHeight - F.staticRideHeight) / LC26_CHASSIS.wheelbase;
  const CG_TO_FRONT = LC26_CHASSIS.wheelbase * (1 - LC26_CHASSIS.frontWeightFraction);
  const CG_TO_REAR = LC26_CHASSIS.wheelbase * LC26_CHASSIS.frontWeightFraction;
  const overFront = (w) => w.position[1] - FLOOR_Y - (w.position[2] - CG_TO_FRONT) * STATIC_PITCH;
  const overRear = (w) => w.position[1] - FLOOR_Y - (w.position[2] + CG_TO_REAR) * STATIC_PITCH;
  const FRONT = wing("FRONT_L");
  const REAR = wing("REAR");
  const DRS = wing("DRS");
  const DIFFUSER = wing("DIFFUSER_RL");
  const FLOORS = LC26_WINGS.filter((w) => w.name.startsWith("FLOOR"));
  const BODY = wing("BODY");
  const area = (w) => w.chord * w.span;
  const floorArea = FLOORS.reduce((a, w) => a + area(w), 0);
  const floorClGain = FLOORS.reduce((a, w) => a + area(w) * w.clGain, 0) / floorArea;
  const WINGS = [
    {
      // The two front wing halves [data FRONT_L / FRONT_R]
      name: "FRONT_WING",
      area: 2 * area(FRONT),
      positionZ: FRONT.position[2],
      angleDeg: FRONT.angleDeg,
      heightRef: "front",
      lutAOA_CL: scale(FRONT.aoaCl, FRONT.clGain),
      lutAOA_CD: scale(FRONT.aoaCd, FRONT.cdGain),
      lutGH_CL_mult: shiftX(FRONT.ghCl ?? [[0, 1]], -overFront(FRONT)),
      lutGH_CD_mult: shiftX(FRONT.ghCd ?? [[0, 1]], -overFront(FRONT)),
      drs: flap(FRONT),
      lutYaw_CL_mult: yawTable(FRONT.yawClGain)
    },
    {
      // The four floor strips [data FLOOR_*]: the data flies them at a fixed 3.5°, not at the body's rake
      name: "VENTURI_FLOOR",
      area: floorArea,
      positionZ: FLOORS[0].position[2],
      angleDeg: FLOORS[0].angleDeg,
      heightRef: "mean",
      lutAOA_CL: flat(at(FLOORS[0].aoaCl, FLOORS[0].angleDeg) * floorClGain),
      lutAOA_CD: flat(at(FLOORS[0].aoaCd, FLOORS[0].angleDeg) * FLOORS[0].cdGain),
      lutGH_CL_mult: FLOORS[0].ghCl ?? [[0, 1]],
      lutGH_CD_mult: FLOORS[0].ghCd ?? [[0, 1]],
      lutYaw_CL_mult: yawTable(FLOORS[0].yawClGain)
    },
    {
      // The two diffuser halves [data DIFFUSER_RL / RR], at their own fixed angle
      name: "VENTURI_FLOOR",
      area: 2 * area(DIFFUSER),
      positionZ: DIFFUSER.position[2],
      angleDeg: DIFFUSER.angleDeg,
      heightRef: "rear",
      lutAOA_CL: flat(at(DIFFUSER.aoaCl, DIFFUSER.angleDeg) * DIFFUSER.clGain),
      lutAOA_CD: flat(at(DIFFUSER.aoaCd, DIFFUSER.angleDeg) * DIFFUSER.cdGain),
      lutGH_CL_mult: shiftX(DIFFUSER.ghCl ?? [[0, 1]], -overRear(DIFFUSER)),
      lutGH_CD_mult: shiftX(DIFFUSER.ghCd ?? [[0, 1]], -overRear(DIFFUSER)),
      lutYaw_CL_mult: yawTable(DIFFUSER.yawClGain)
    },
    {
      // The rear wing's main plane [data REAR]
      name: "REAR_WING",
      area: area(REAR),
      positionZ: REAR.position[2],
      angleDeg: REAR.angleDeg,
      heightRef: "rear",
      lutAOA_CL: scale(REAR.aoaCl, REAR.clGain),
      lutAOA_CD: scale(REAR.aoaCd, REAR.cdGain),
      lutGH_CL_mult: [[0, 1]],
      lutGH_CD_mult: [[0, 1]],
      lutYaw_CL_mult: yawTable(REAR.yawClGain)
    },
    {
      // ... and its flap, which lies flat in the straight-line mode [data DRS]
      name: "REAR_WING",
      area: area(DRS),
      positionZ: DRS.position[2],
      angleDeg: DRS.angleDeg,
      heightRef: "rear",
      lutAOA_CL: scale(DRS.aoaCl, DRS.clGain),
      lutAOA_CD: scale(DRS.aoaCd, DRS.cdGain),
      lutGH_CL_mult: [[0, 1]],
      lutGH_CD_mult: [[0, 1]],
      drs: flap(DRS),
      lutYaw_CL_mult: yawTable(DRS.yawClGain)
    }
  ];
  const dragParts = [
    [area(BODY) * at(BODY.aoaCd, BODY.angleDeg) * BODY.cdGain, BODY.position[1]],
    [2 * area(FRONT) * at(FRONT.aoaCd, FRONT.angleDeg) * FRONT.cdGain, FRONT.position[1]],
    [area(REAR) * at(REAR.aoaCd, REAR.angleDeg) * REAR.cdGain, REAR.position[1]],
    [area(DRS) * at(DRS.aoaCd, DRS.angleDeg) * DRS.cdGain, DRS.position[1]],
    [floorArea * at(FLOORS[0].aoaCd, FLOORS[0].angleDeg) * FLOORS[0].cdGain, FLOOR_Y]
  ];
  const dragArea = dragParts.reduce((a, [cda]) => a + cda, 0);
  const elementY = [FRONT.position[1], FLOOR_Y, DIFFUSER.position[1], REAR.position[1], DRS.position[1]];
  return {
    front_lift: 0,
    rear_lift: 0,
    // The body element: drag only at its 3.5° [data BODY]
    drag: Number((area(BODY) * at(BODY.aoaCd, BODY.angleDeg) * BODY.cdGain).toFixed(4)),
    // The one height of all the drag; with the elements at their own heights, the body element's alone
    dragCentreY: dragAtElements ? BODY.position[1] : Number((dragParts.reduce((a, [cda, y]) => a + cda * y, 0) / dragArea).toFixed(3)),
    wings: dragAtElements ? WINGS.map((w, i) => ({ ...w, dragY: elementY[i] })) : WINGS,
    front_target_height: F.staticRideHeight,
    rear_target_height: R.staticRideHeight,
    floorOffsetY: FLOOR_Y,
    drsTransitionS: 0.2,
    drsCloseThrottle: 0.5,
    airDensity: 1.225
  };
}
var pressureSpring = (rate, refPsi) => [refPsi - 8, refPsi - 4, refPsi, refPsi + 4, refPsi + 8].map((psi) => [psi, Math.round(rate * (0.6 + 0.4 * (psi + 14.7) / (refPsi + 14.7)))]);
function peakWindow(curve) {
  const peak = Math.max(...curve.map(([, g]) => g));
  const top = curve.filter(([, g]) => g >= peak - 1e-6);
  return [top[0][0], top[top.length - 1][0]];
}
function modelData(t) {
  return {
    Dy0: t.dyRef,
    Dx0: t.dxRef,
    lsExpY: t.lsExpY,
    lsExpX: t.lsExpX,
    Fz0: t.fz0,
    dyCurve: t.dyCurve,
    dxCurve: t.dxCurve,
    // A brush tyre on the data's own shape: peak slip angle, sliding level and its decay, the slip ratio of the drive
    // force's peak, the grip lost to sliding speed [data]
    curve: "brush",
    friction_limit_angle: t.frictionLimitAngleDeg,
    speedSensitivity: t.speedSensitivity,
    pKy2: 4.2,
    slip_ratio_limit: t.peakSlipRatio,
    new_combined: false,
    fx_shift_SA: 0,
    fx_scale_SA: 0,
    fy_shift_SR: 0,
    fy_scale_SR: 0,
    use_slip_falloff: true,
    falloff_level: t.falloffLevel,
    falloff_slope: t.falloffSpeed,
    relaxationLengthX: t.relaxationLength,
    relaxationLengthY: t.relaxationLength,
    rollingResistance: t.rollingResistance,
    verticalDamping: t.damp,
    brakeDxMod: t.brakeDxMod ?? 0
  };
}
function compound(tyre_compound, name, shortName, slot, tyreOf, heat) {
  const f = tyreOf(slot, "front");
  const r = tyreOf(slot, "rear");
  const rear = modelData(r);
  return {
    name,
    shortName,
    tyre_compound,
    front: { width: f.width, radius: f.radius, rimRadius: f.rimRadius, verticalRateScale: 1 },
    rear: { width: r.width, radius: r.radius, rimRadius: r.rimRadius, verticalRateScale: 1 },
    modelData: modelData(f),
    thermalData: {
      thermalPerformanceCurve: f.thermalCurve,
      optimalTempC: peakWindow(f.thermalCurve),
      // Slow graining and blistering, as the f12026-car's slick [est]
      tread: { grainGain: 0.125, grainGamma: 0.5, blisterGain: 0.125, blisterGamma: 0.5 },
      // The f12026-car slick's heat capacities and cooling; the carcass heats by the tyre's rolling loss [est]
      surfaceHeatCapacity: 1500,
      coreHeatCapacity: 9500,
      slipHeatShare: 0.35,
      hysteresis: 0.0107,
      surfaceToCore: 40,
      surfaceCooling: [5, 0.6],
      coreCooling: [8, 0.2],
      thermalVerticalK: -12e-4,
      thermalVerticalRefC: 100,
      ...heat ? { pressureHeat: heat.pressureHeat } : {}
    },
    pressureData: {
      optimalPsi: f.pressureRefPsi,
      pressureSpringCurve: pressureSpring(f.rate, f.pressureRefPsi),
      pressureGripSensitivity: 1,
      // Out of the blankets, as the f12026-car [est]
      coldRefC: 80,
      ...heat ? { pressureRollingGain: heat.pressureRollingGain } : {}
    },
    camberData: {
      camberGain: f.camberGain,
      contact_camber_c1: f.contactCamberC1,
      contact_camber_c2: f.contactCamberC2,
      dcamber0: f.dcamber0,
      dcamber1: f.dcamber1,
      dcamber0_x: 0,
      dcamber1_x: -6
    },
    rearOverride: {
      modelData: rear,
      pressureData: { optimalPsi: r.pressureRefPsi, pressureSpringCurve: pressureSpring(r.rate, r.pressureRefPsi) },
      camberData: { camberGain: r.camberGain, dcamber0: r.dcamber0, dcamber1: r.dcamber1 }
    }
  };
}
function tyreCompounds(tyreOf, heat) {
  const MEDIUM = compound("PhysicsTyreCompound_F1_Medium", "Medium", "M", "medium", tyreOf, heat);
  return {
    PhysicsTyreCompound_F1_Soft: compound("PhysicsTyreCompound_F1_Soft", "Soft", "S", "soft", tyreOf, heat),
    PhysicsTyreCompound_F1_Medium: MEDIUM,
    PhysicsTyreCompound_F1_Hard: compound("PhysicsTyreCompound_F1_Hard", "Hard", "H", "hard", tyreOf, heat),
    // Rain tyres on the medium's carcass, as the data builds its own
    PhysicsTyreCompound_F1_Intermediate: deriveRainCompound(MEDIUM, "intermediate", "PhysicsTyreCompound_F1_Intermediate", "Intermediate", true),
    PhysicsTyreCompound_F1_Wet: deriveRainCompound(MEDIUM, "wet", "PhysicsTyreCompound_F1_Wet", "Full Wet", true)
  };
}
var MASS = LC26_CHASSIS.totalMassKg;
var B = LC26_CHASSIS.inertiaBox;
var box = (a, b) => MASS / 12 * (a * a + b * b);
function buildLc26Config(overrides = {}) {
  const F = { ...LC26_CHASSIS.front, ...overrides.front };
  const R = { ...LC26_CHASSIS.rear, ...overrides.rear };
  const tyreOf = (slot, axle3) => overrides.tyre ? overrides.tyre(LC26_TYRES[slot][axle3], axle3) : LC26_TYRES[slot][axle3];
  const softFront = tyreOf("soft", "front");
  const softRear = tyreOf("soft", "rear");
  const rideChange = (F.staticRideHeight - LC26_CHASSIS.front.staticRideHeight + R.staticRideHeight - LC26_CHASSIS.rear.staticRideHeight) / 2;
  return {
    screenName: "lc26",
    chassis: {
      totalMassKg: MASS,
      frontWeightFraction: LC26_CHASSIS.frontWeightFraction,
      wheelbase: LC26_CHASSIS.wheelbase,
      trackWidthFront: F.track,
      trackWidthRear: R.track,
      // Wheel radius + BASEY, the axles' mean [data, derived]
      cgHeight: Number((LC26_CG_HEIGHT_M + rideChange).toFixed(4)),
      inertia: { pitch: box(B.height, B.length), roll: box(B.width, B.height), yaw: box(B.width, B.length) },
      unsprungMassFront: F.unsprungMassKg,
      unsprungMassRear: R.unsprungMassKg,
      ...overrides.fuelTank ? { fuelTank: overrides.fuelTank } : {},
      wheelInertiaFront: softFront.angularInertia,
      wheelInertiaRear: softRear.angularInertia,
      maxRoadWheelDeg: LC26_CHASSIS.steering.lockDeg / LC26_CHASSIS.steering.ratio,
      ffbMechanicalTrailM: LC26_CHASSIS.steering.mechanicalTrail,
      // The rack's give under load and the hydraulic assist, as the f12026-car's [est]
      steerComplianceDegPerKN: 0.05,
      powerSteering: { steeringRatio: LC26_CHASSIS.steering.ratio, deadbandNm: 26, rampNm: 6, maxRatio: 0.45 }
    },
    engine: {
      ...ENGINE,
      inertia: (overrides.engineInertia ?? LC26_ENGINE.inertia) + LC26_DRIVETRAIN.gearboxInertia,
      torqueResponseS: overrides.torqueResponseS ?? ENGINE.torqueResponseS,
      powerCurve: overrides.icePowerScale === void 0 ? ENGINE.powerCurve : ENGINE.powerCurve.map(([rpm, kw]) => [rpm, kw * overrides.icePowerScale]),
      coastCurve: ENGINE.coastCurve.map(([rpm, nm]) => [rpm, nm * (overrides.coastScale ?? 1)])
    },
    ers: overrides.ers ? { ...ERS, ...overrides.ers } : ERS,
    performanceModes: PERFORMANCE_MODES,
    gearbox: {
      ratios: [...LC26_DRIVETRAIN.gearRatios],
      reverse: Math.abs(LC26_DRIVETRAIN.reverseRatio),
      finalDrive: LC26_DRIVETRAIN.finalDrive,
      shiftTimeS: LC26_DRIVETRAIN.upshiftTimeS,
      downshiftTimeS: LC26_DRIVETRAIN.downshiftTimeS,
      shiftTorqueFraction: 0.85,
      ...overrides.upshiftCutS !== void 0 ? { upshiftCutS: overrides.upshiftCutS } : {},
      efficiency: LC26_DRIVETRAIN.efficiency,
      gears: { redline_rpm: LC26_ENGINE.limiterRpm, upshift_rpm: LC26_DRIVETRAIN.autoUpshiftRpm, downshift_rpm: LC26_DRIVETRAIN.autoDownshiftRpm }
    },
    clutch: {
      maxTorqueNm: LC26_DRIVETRAIN.clutchMaxTorqueNm,
      biteRpm: LC26_DRIVETRAIN.autoClutchStartRpm,
      lockRpm: LC26_DRIVETRAIN.autoClutchFullRpm,
      // In first gear the engine is held where it has its torque: at the anti-stall window it makes a third of it and
      // the car took 4 s to 100 km/h. 7000 rpm is chosen on the launches it gives: 3.0 s with or without traction
      // control, and without it the whole pedal spins the rear wheels past their grip while the car still runs
      // straight (from 7250 rpm up it turns round)
      launchRpm: 7e3
    },
    // Locking torque = preload + POWER / COAST × input torque [data]
    differential: {
      type: "LSD_Ramp",
      settings: {
        power: overrides.diffPowerLock ?? LC26_DRIVETRAIN.diffPowerLock,
        coast: LC26_DRIVETRAIN.diffCoastLock,
        preload: LC26_DRIVETRAIN.diffPreloadNm,
        friction_faces: 1,
        power_ramp_deg: 45,
        coast_ramp_deg: 45
      },
      // The f12026-car's halfshafts [est]
      halfshaft: { stiffnessNmPerRad: 13e3, dampingNmsPerRad: 33 }
    },
    // The front share moves 6 % forward by full pedal [data migrationAtFullPedal]
    brakes: {
      maxTorqueNm: overrides.brakeTorqueNm ?? LC26_BRAKES.maxTorqueNm,
      front_bias: LC26_BRAKES.frontBias,
      ebbStep: 5e-3,
      migration: { amount: LC26_BRAKES.migrationAtFullPedal, rampStart: 0 },
      ...overrides.brakes
    },
    suspensions: suspensionData(F, R, softFront.radius, softRear.radius),
    aero: aeroData(F, R, overrides.dragAtElements),
    tyreCompounds: tyreCompounds(tyreOf, overrides.tyreHeat),
    compoundSlots: {
      soft: "PhysicsTyreCompound_F1_Soft",
      medium: "PhysicsTyreCompound_F1_Medium",
      hard: "PhysicsTyreCompound_F1_Hard",
      intermediate: "PhysicsTyreCompound_F1_Intermediate",
      wet: "PhysicsTyreCompound_F1_Wet"
    }
  };
}
var LC26_CAR_CONFIG = buildLc26Config();

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/Lc26Tune.ts
var UNSPRUNG_KG = { front: 30, rear: 34 };
var WHEEL_RATE = { front: 11e4, rear: 75e3 };
var HEAVE_RATE = { front: 2e5, rear: 23e4 };
var PACKER = { gap: { front: 3e-3, rear: 4e-3 }, rate: 8e5 };
var BAR = { front: 58e3, rear: 25e3 };
var RIDE_HEIGHT = { front: LC26_CHASSIS.front.staticRideHeight, rear: LC26_CHASSIS.rear.staticRideHeight + 2e-3 };
function cornerDamper(axle3, zeta) {
  const sprungKg = LC26_CHASSIS.totalMassKg - 2 * (UNSPRUNG_KG.front + UNSPRUNG_KG.rear);
  const cornerKg = sprungKg * (axle3 === "front" ? LC26_CHASSIS.frontWeightFraction : 1 - LC26_CHASSIS.frontWeightFraction) / 2;
  const critical = 2 * Math.sqrt((WHEEL_RATE[axle3] + 2 * BAR[axle3]) * cornerKg);
  const round = (c) => Math.round(c / 100) * 100;
  const bump = round(zeta * critical);
  const rebound = round(1.45 * zeta * critical);
  return { bumpSlow: bump, bumpFast: round(0.55 * bump), reboundSlow: rebound, reboundFast: round(0.55 * rebound), bumpThreshold: 0.05, reboundThreshold: 0.05 };
}
var axle2 = (a) => ({
  springRate: WHEEL_RATE[a],
  heaveRate: HEAVE_RATE[a],
  heavePackerTravel: PACKER.gap[a],
  heavePackerRate: PACKER.rate,
  arbRate: BAR[a],
  unsprungMassKg: UNSPRUNG_KG[a],
  damper: cornerDamper(a, 0.4),
  staticRideHeight: RIDE_HEIGHT[a]
});
var LOAD_SHAPE = [
  [0, 1],
  [4e3, 1],
  [6e3, 0.975],
  [8e3, 0.94],
  [1e4, 0.89],
  [12e3, 0.83],
  [16e3, 0.72]
];
var LONGITUDINAL_SCALE = 0.95;
var loadShape = new Lut(LOAD_SHAPE);
function gripCurve(curve, ref, exponent, fz0, scale2) {
  const data = curve ? new Lut(curve) : null;
  const loads = [.../* @__PURE__ */ new Set([...(curve ?? []).map(([fz]) => fz), 1e3, 2e3, 3e3, 4e3, 6e3, 8e3, 1e4, 12e3, 16e3])].sort((a, b) => a - b);
  return loads.map((fz) => {
    const mu = data ? data.evaluate(fz) : ref * Math.pow(fz / fz0, exponent - 1);
    return [fz, Number((mu * loadShape.evaluate(fz) * scale2).toFixed(4))];
  });
}
var COLD_SIDE = [
  [0, 0.85],
  [20, 0.885],
  [40, 0.915],
  [60, 0.948],
  [80, 0.985]
];
function tyre(spec, a) {
  const front = a === "front";
  return {
    ...spec,
    // 2026 tyres: 25 mm narrower at the front and 30 mm at the rear, on 705 and 710 mm [rules]
    width: front ? 0.28 : 0.375,
    radius: front ? 0.3525 : 0.355,
    // The carcass at running pressure, 290 and 315 kN/m, and its own damping [ref]
    rate: Math.round(spec.rate * 0.87),
    damp: front ? 600 : 650,
    angularInertia: front ? 1.35 : 1.55,
    dyCurve: gripCurve(spec.dyCurve, spec.dyRef, spec.lsExpY, spec.fz0, 1),
    dxCurve: gripCurve(spec.dxCurve, spec.dxRef, spec.lsExpX, spec.fz0, LONGITUDINAL_SCALE),
    // No extra grip on the brakes: the pedal locks the wheel the load and the balance say it does [ref]
    brakeDxMod: 0,
    // The wide rear builds its force at a smaller angle than the front, which keeps the tail behind the nose [ref]
    frictionLimitAngleDeg: front ? spec.frictionLimitAngleDeg : 5.9,
    relaxationLength: front ? 0.1 : 0.12,
    // Past the peak the tyre keeps 86 % and gets there within twice the peak slip [ref]
    falloffLevel: 0.86,
    falloffSpeed: 4,
    thermalCurve: [...COLD_SIDE, ...spec.thermalCurve.filter(([c]) => c >= 95)]
  };
}
var PAD_GRIP = [
  [0, 0.6],
  [400, 1],
  [950, 1],
  [1150, 0.92],
  [1300, 0.75]
];
var LC26_TUNE = {
  front: axle2("front"),
  rear: axle2("rear"),
  tyre,
  // The combustion engine at the 2026 fuel-energy limit: 421 kW at the crank, 400 at the wheels. The data's curve peaks
  // at 527 kW, a 2025 engine's, and with the MGU-K the car out-pulled 2026 laps by 16 % at 240 km/h and 30 % at 280
  // [rules, ref; tuned: full-throttle g at 160 to 280 km/h against those laps]
  icePowerScale: 0.8,
  // Crank, flywheel and the MGU-K geared to it [ref]
  engineInertia: 0.08,
  // Overrun: 60 Nm at 15 000 rpm, a V6's pumping and friction; the data's 30 Nm left the car coasting on a lift [ref]
  coastScale: 2,
  // 5.2 g at 300 km/h on discs at their temperature, where the brakes and not the tyres set the limit [tuned]
  brakeTorqueNm: 6200,
  // The discs start at 250 °C, which is where the front pair arrives at the first corner of a flying lap (240 to
  // 445 °C at the pedal round Rwanda): the first stop from 300 km/h peaks at 4.7 g, one on discs at 400 °C at 5.2 g
  // and one at 100 °C at 4.2 g, over 6.6 m more road. The rear ducts pass a fifth of the front's air: the MGU-K does
  // most of the rear axle's braking, and on the front's airflow the rear discs ran at 60 to 90 °C, where these pads
  // have 69 % of their grip; on a fifth they run at 270 to 315 °C and have 91 % (the engine's own curve: 92 %)
  // [tuned: the rear discs at the pedal over a lap of Rwanda]
  brakes: { padMuCurve: PAD_GRIP, discStartTempC: 250, rearDuctShare: 0.2 },
  // Less lock under power than the data's 0.2: with the softer rear the inside wheel keeps its share [tuned: as the bars]
  diffPowerLock: 0.15,
  // An up-shift is the control unit's: the drive is off for 20 ms and the engine meets the next gear at the wheels'
  // speed. The data's closed clutch handed the engine's excess to the rear wheels at every change: 6 % slip became
  // 36 % on a shift at full throttle, 1 % became 20 % on a light pedal [ref: such cars cut for 40 to 50 ms and get
  // part of it back from the engine; tuned: the slip across a shift, and the jolt of one on a light pedal]
  upshiftCutS: 0.02,
  // The engine's torque follows the pedal in 80 ms and lets go in 50 (the data: 30 and 20), so the rear tyres load up
  // over a tenth of a second and not at once [ref]
  torqueResponseS: { rise: 0.08, fall: 0.05 },
  // A lift recovers energy in every gear, not in eighth alone, where it was a step in the car's deceleration between
  // seventh and eighth (0.19 g at 200 km/h in the lift-and-coast map). It is whole with the pedal shut and gone by the
  // 5 % where the deployment starts, in every gear alike (eighth harvested up to 15 %); the rear axle is never held
  // back by more than the data's 900 Nm, which is 0.33 g under 125 km/h [ref: recovery on a lift in every gear, easing
  // off with the pedal; data: the axle's ceiling; tuned: lift-off deceleration at 60 to 280 km/h in each gear]
  ers: { liftThrottle: 0.05, liftHarvestEveryGear: { maxAxleTorqueNm: LC26_ERS.coastHarvestMaxAxleTorqueNm } },
  // The fuel cell is behind the driver: 0.15 m behind the centre of gravity of the car without fuel and 0.2 m above
  // it [ref]. With the fuel at that centre the weight split never moved with the load; from here a full 110 kg tank
  // takes 0.6 point off the front axle's share (45.65 % empty, 45.42 % with 40 kg, 45.07 % full) and the car gets it
  // back as the fuel burns [measured at rest on flat ground]
  fuelTank: { y: 0.2, z: -0.15 },
  // Inflation pressure is in the tyres' heat: an under-inflated tyre flexes more as it rolls (1.3 × the pressure it
  // is short of its best [ref]) and slides its tread harder, an over-inflated one runs on its crown (the sliding
  // heat and the crown's share as the 496R's [est]). The pressure moved the grip and the spring before, never the
  // temperature: after 60 s at 2 g the loaded front's carcass was at 87 °C whatever the pressure; now 93 °C set
  // 4 psi under and 86 °C set 4 psi over [measured on flat ground at 150 km/h]
  tyreHeat: { pressureHeat: { slipGain: 0.5, crownGain: 0.05 }, pressureRollingGain: 1.3 },
  // Every aero element drags at its own height [data: the rear wing 0.55 m over the centre of gravity and its flap
  // 0.59 m, the body 0.15 m, the front wing 0.09 m under it and the floor 0.23 m], not all of them at the 0.25 m they
  // give together at rest with the flaps shut. Shut, the drag still acts at 0.24 m. Open, the rear wing sheds its
  // drag and the line of action drops to 0.15 m: at 300 km/h the front axle carries 144 N more and the rear as much
  // less, 45.4 % of the load on the front (was 44.8 %) [measured on flat ground]
  dragAtElements: true
};
var LC26_TUNED_CONFIG = buildLc26Config(LC26_TUNE);

// ../../../../../../../../../private/tmp/claude-501/s/004496284795/scratchpad/libre/mit/src/lib/sim/f12026-car/Lc26Sim.ts
function lc26TunedProfileCar(airDensity = NOMINAL_AIR_DENSITY) {
  const { maxTorqueNm, front_bias } = LC26_TUNED_CONFIG.brakes;
  const soft = LC26_TUNED_CONFIG.tyreCompounds.PhysicsTyreCompound_F1_Soft;
  return {
    ...createLc26ProfileCarModel("balanced", airDensity),
    muLat: 1.63,
    muLong: 1.4,
    maxBrakeForceN: 0.92 * 2 * maxTorqueNm * (front_bias / soft.front.radius + (1 - front_bias) / soft.rear.radius)
  };
}
var LC26_SIM_PROFILE = {
  id: "lc26",
  config: LC26_TUNED_CONFIG,
  hasErs: true,
  hasDrs: true,
  turbo: true,
  coldPsiRange: LC26_TYRE_SETUP_RANGES.coldPsiRange,
  // The car's setup sheet gives cold pressures at 20 °C, as its other engine reads them
  setupPressureRefC: 20,
  frontCamberRange: LC26_TYRE_SETUP_RANGES.frontCamberRange,
  rearCamberRange: LC26_TYRE_SETUP_RANGES.rearCamberRange,
  tcMinSpeedMs: 2,
  // The f12026-car's driver-aid tables
  electronics: F12026_ELECTRONICS,
  assistDials: F1_ASSIST_DIALS,
  // Wing offsets of the three aero packages, front and rear (deg) [lc26-aero AERO_PACKAGES]
  aeroPackagesDeg: { low_downforce: [-1.5, -3], balanced: [0, 0], high_downforce: [2, 3] },
  // As the f12026-car until the flat-ground probes are run on this car
  padLateralMu: 1.75,
  // The ratio the config's lock is given on (270° of rim lock on 14:1)
  steerRatio: LC26_CHASSIS.steering.ratio,
  braking: { lowG: 1.6, aeroG: 2.8, refMs: 70 },
  speedProfile: lc26TunedProfileCar(),
  keyboardSteer: OPEN_WHEEL_KEYBOARD_STEER
};
var LC26_DATA_SIM_PROFILE = { ...LC26_SIM_PROFILE, config: LC26_CAR_CONFIG, speedProfile: void 0 };
function createLc26Sim(track, root, profile = LC26_SIM_PROFILE) {
  return new F12026CarSim(track, root, profile);
}

// tools/physics/libre/glue.ts
import * as THREE7 from "three";
var CAR_LEN_M = 5;
var CAR_WID_M = 1.95;
var CONTACT_MASS_KG = 778;
var CONTACT_YAW_INERTIA_KGM2 = 1120;
var CONTACT_MAX_POS_M = 0.25;
var CONTACT_MAX_DV_MS = 6;
var CONTACT_MAX_DYAW_RADS = 0.25;
var fieldContactYawCap = (impactMs) => THREE7.MathUtils.clamp(0.25 + 0.09 * impactMs, CONTACT_MAX_DYAW_RADS, 2.5);
var fieldContactDvCap = (impactMs) => Math.max(CONTACT_MAX_DV_MS, 2 + 1.3 * impactMs);
var CONTACT_BROAD_M2 = CAR_LEN_M * CAR_LEN_M + CAR_WID_M * CAR_WID_M;
var REMOTE_SEP_RATE_MS = 1.5;
var REMOTE_SLOP_M = 0.02;
var REMOTE_CONTACT_SLOP_M = 0.03;
var REMOTE_RESTITUTION = 0.1;
var _obbA = {
  x: 0,
  y: 0,
  z: 0,
  fwdX: 0,
  fwdZ: 1,
  vx: 0,
  vz: 0,
  yawRateRadS: 0,
  massKg: CONTACT_MASS_KG,
  yawInertiaKgM2: CONTACT_YAW_INERTIA_KGM2,
  halfLengthM: 0,
  halfWidthM: 0
};
var _obbB = { ..._obbA };
var _sep = [0, 0];
function fillObb(sim, out) {
  const q = sim.worldQuaternion;
  let fx = 2 * (q.x * q.z + q.w * q.y);
  let fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  const fl = Math.hypot(fx, fz) || 1;
  fx /= fl;
  fz /= fl;
  out.x = sim.worldPosition.x;
  out.y = sim.worldPosition.y;
  out.z = sim.worldPosition.z;
  out.fwdX = fx;
  out.fwdZ = fz;
  out.vx = sim.vxMs * fx + sim.vyMs * fz;
  out.vz = sim.vxMs * fz - sim.vyMs * fx;
  out.yawRateRadS = -sim.yawRateRadS;
  out.halfLengthM = CAR_LEN_M * 0.5;
  out.halfWidthM = CAR_WID_M * 0.5;
  out.massKg = sim.contactMassKg ?? CONTACT_MASS_KG;
  out.yawInertiaKgM2 = sim.contactYawInertiaKgM2 ?? CONTACT_YAW_INERTIA_KGM2;
}
function applyObbDeltas(sim, pos, vel, yaw, maxDv = CONTACT_MAX_DV_MS, maxYaw = CONTACT_MAX_DYAW_RADS) {
  if (!sim.applyRigidBodyCollision) return;
  const pl = Math.hypot(pos[0], pos[1]);
  const ps = pl > CONTACT_MAX_POS_M ? CONTACT_MAX_POS_M / pl : 1;
  const vl = Math.hypot(vel[0], vel[1]);
  const vs = vl > maxDv ? maxDv / vl : 1;
  const y = THREE7.MathUtils.clamp(yaw, -maxYaw, maxYaw);
  sim.applyRigidBodyCollision(pos[0] * ps, pos[1] * ps, vel[0] * vs, vel[1] * vs, y);
}
function resolveSimPair(A, B2) {
  if (!A.applyRigidBodyCollision || !B2.applyRigidBodyCollision) return -1;
  const dx = B2.worldPosition.x - A.worldPosition.x;
  const dz = B2.worldPosition.z - A.worldPosition.z;
  if (dx * dx + dz * dz > CONTACT_BROAD_M2 || Math.abs(B2.worldPosition.y - A.worldPosition.y) > 2) return -1;
  fillObb(A, _obbA);
  fillObb(B2, _obbB);
  const hit = resolveCarToCarObbCollision(_obbA, _obbB);
  if (!hit.collided) return -1;
  const yawCap = fieldContactYawCap(hit.impactSpeedMs);
  const dvCap = fieldContactDvCap(hit.impactSpeedMs);
  applyObbDeltas(A, hit.posDeltaA, hit.velDeltaA, hit.yawDeltaA, dvCap, yawCap);
  applyObbDeltas(B2, hit.posDeltaB, hit.velDeltaB, hit.yawDeltaB, dvCap, yawCap);
  return hit.impactSpeedMs;
}
function resolveSimVsRemote(player, x, y, z, heading, vx, vz, yawRateRadS, dt) {
  if (!player.applyRigidBodyCollision) return false;
  const dx = x - player.worldPosition.x;
  const dz = z - player.worldPosition.z;
  if (dx * dx + dz * dz > CONTACT_BROAD_M2 || Math.abs(y - player.worldPosition.y) > 2) return false;
  fillObb(player, _obbA);
  _obbB.x = x;
  _obbB.y = y;
  _obbB.z = z;
  _obbB.fwdX = Math.sin(heading);
  _obbB.fwdZ = Math.cos(heading);
  _obbB.vx = vx;
  _obbB.vz = vz;
  _obbB.yawRateRadS = -yawRateRadS;
  _obbB.halfLengthM = CAR_LEN_M * 0.5;
  _obbB.halfWidthM = CAR_WID_M * 0.5;
  _obbB.massKg = F12026_CAR_CONFIG.chassis.totalMassKg;
  _obbB.yawInertiaKgM2 = F12026_CAR_CONFIG.chassis.inertia.yaw;
  const hit = resolveCarToCarObbCollision(_obbA, _obbB, REMOTE_RESTITUTION);
  if (!hit.collided || hit.penetrationM <= REMOTE_CONTACT_SLOP_M) return false;
  const sep = Math.min(Math.max(0, 0.5 * hit.penetrationM - REMOTE_SLOP_M), REMOTE_SEP_RATE_MS * Math.max(0, dt));
  _sep[0] = -hit.nx * sep;
  _sep[1] = -hit.nz * sep;
  applyObbDeltas(player, _sep, hit.velDeltaA, hit.yawDeltaA);
  return true;
}
export {
  LAT_PROFILE_OFFSETS,
  LC26_SIM_PROFILE,
  LC26_TUNE,
  TrackWallQuery,
  buildLc26Config,
  createLc26Sim,
  evaluateAeroWakeDeficit,
  getActiveTrackData,
  resolveSimPair,
  resolveSimVsRemote,
  setActiveTrack
};
