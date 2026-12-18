// Car-to-car contact from LibreCorsa's src/lib/sim/ai-opponents.ts (commit 0b3dbd9, MIT licence, see the bundle's
// header), copied here because that file also loads their AI field, their other cars and their circuits.
// Kept as they wrote it: the contact box, the clamps, the soft contact against another player's predicted car.
// Changed: the masses are the F1 2026 car's only (the one car the trial uses), and the field's AI hooks
// (afterContact, damage, incident reports) are left out.
import * as THREE from 'three';
import { resolveCarToCarObbCollision, type RigidBodyCollisionCar } from '@/lib/sim/track-evolution';
import { F12026_CAR_CONFIG } from '@/lib/sim/f12026-car/F12026CarConfig';
import type { SimulatorCar } from '@/lib/sim/simulator-car';

const CAR_LEN_M = 5.0;
const CAR_WID_M = 1.95;
const CONTACT_MASS_KG = 778;
const CONTACT_YAW_INERTIA_KGM2 = 1120;
const CONTACT_MAX_POS_M = 0.25;
const CONTACT_MAX_DV_MS = 6;
const CONTACT_MAX_DYAW_RADS = 0.25;
const fieldContactYawCap = (impactMs: number) => THREE.MathUtils.clamp(0.25 + 0.09 * impactMs, CONTACT_MAX_DYAW_RADS, 2.5);
const fieldContactDvCap = (impactMs: number) => Math.max(CONTACT_MAX_DV_MS, 2 + 1.3 * impactMs);
const CONTACT_BROAD_M2 = CAR_LEN_M * CAR_LEN_M + CAR_WID_M * CAR_WID_M;
const REMOTE_SEP_RATE_MS = 1.5;
const REMOTE_SLOP_M = 0.02;
const REMOTE_CONTACT_SLOP_M = 0.03;
const REMOTE_RESTITUTION = 0.1;

const _obbA: RigidBodyCollisionCar = {
  x: 0, y: 0, z: 0, fwdX: 0, fwdZ: 1, vx: 0, vz: 0, yawRateRadS: 0,
  massKg: CONTACT_MASS_KG, yawInertiaKgM2: CONTACT_YAW_INERTIA_KGM2, halfLengthM: 0, halfWidthM: 0,
};
const _obbB: RigidBodyCollisionCar = { ..._obbA };
const _sep: [number, number] = [0, 0];

function fillObb(sim: SimulatorCar, out: RigidBodyCollisionCar): void {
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

function applyObbDeltas(sim: SimulatorCar, pos: readonly [number, number], vel: readonly [number, number], yaw: number, maxDv = CONTACT_MAX_DV_MS, maxYaw = CONTACT_MAX_DYAW_RADS): void {
  if (!sim.applyRigidBodyCollision) return;
  const pl = Math.hypot(pos[0], pos[1]);
  const ps = pl > CONTACT_MAX_POS_M ? CONTACT_MAX_POS_M / pl : 1;
  const vl = Math.hypot(vel[0], vel[1]);
  const vs = vl > maxDv ? maxDv / vl : 1;
  const y = THREE.MathUtils.clamp(yaw, -maxYaw, maxYaw);
  sim.applyRigidBodyCollision(pos[0] * ps, pos[1] * ps, vel[0] * vs, vel[1] * vs, y);
}

/** Two cars both simulated in this browser (their field's pair contact). Returns the closing speed, or -1 for no contact. */
export function resolveSimPair(A: SimulatorCar, B: SimulatorCar): number {
  if (!A.applyRigidBodyCollision || !B.applyRigidBodyCollision) return -1;
  const dx = B.worldPosition.x - A.worldPosition.x;
  const dz = B.worldPosition.z - A.worldPosition.z;
  if (dx * dx + dz * dz > CONTACT_BROAD_M2 || Math.abs(B.worldPosition.y - A.worldPosition.y) > 2) return -1;
  fillObb(A, _obbA);
  fillObb(B, _obbB);
  const hit = resolveCarToCarObbCollision(_obbA, _obbB);
  if (!hit.collided) return -1;
  const yawCap = fieldContactYawCap(hit.impactSpeedMs);
  const dvCap = fieldContactDvCap(hit.impactSpeedMs);
  applyObbDeltas(A, hit.posDeltaA, hit.velDeltaA, hit.yawDeltaA, dvCap, yawCap);
  applyObbDeltas(B, hit.posDeltaB, hit.velDeltaB, hit.yawDeltaB, dvCap, yawCap);
  return hit.impactSpeedMs;
}

/** Another player's car, a pose predicted to now (their resolvePlayerVsRemoteCar): only this car is moved, the other
 * player's browser does the same for theirs. heading = atan2(forward x, forward z); yawRateRadS + = turning right. */
export function resolveSimVsRemote(player: SimulatorCar, x: number, y: number, z: number, heading: number, vx: number, vz: number, yawRateRadS: number, dt: number): boolean {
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
