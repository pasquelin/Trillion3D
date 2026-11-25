/**
 * A shot that turns a standing humanoid about up (`ragdollReflexes.h` law 11, `ragdollShot.cpp`
 * shotStep; `ragdollBalance.cpp` aimTrunk, twistDown; `ragdollDrive.cpp` ledTarget) as the stance
 * tests take it: standing, its right arm aiming at a point ahead of its eyes, shot from in front on
 * an upper arm, then read frame by frame against its unspun twin's. Its front -z, its right +x.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import {
  angleOf,
  centreOf,
  FRONT,
  minus,
  shoot,
  STEP,
  tipOf,
  tune,
  turnAbout,
  UP,
  wayOf,
} from './ragdollBehaviour.fixture.ts'
import { rankOf, yawOf } from './ragdollBehaviourBody.fixture.ts'
import { after, BULLET, shotBody } from './ragdollBehaviourShot.fixture.ts'
import { solesOf } from './ragdollBehaviourStand.fixture.ts'

/** Its front, the way it aims. */
export const AHEAD = new Vector3(FRONT[0], FRONT[1], FRONT[2])
/** How far ahead of its eyes the point it aims at stands, m, and the seconds it aims first. */
const FAR = 5
const AIMED = 1.5
/** The spin's tuning here — a turn of some 0.3 to 0.6 rad, past its hips' twist, given over 2 s
 *  —, and the seconds the shot body is followed: its turn back over by then. */
export const SPIN = { spinGain: 3, spinTime: 0.5 }
export const WATCHED = 3
/** The least turn past the unturned twin — a spin's, its trunk's — for the reads to mean anything,
 *  rad; how much further off the point its aim may stand than the twin's, rad. */
export const TURN_LEAST = 0.15
export const AIM_KEPT = 0.05

/** How a body is stood and shot (`aimedShot`). */
export interface Stance {
  /** Whether its balance holds it: else it stands on its holds alone. @defaultValue true */
  balanced?: boolean
  /** Whether its pelvis is the animation's. @defaultValue false */
  pelvisHeld?: boolean
  /** Its asset from the humanoid's: a person's joints when left out. */
  asset?: (a: RagdollAsset) => RagdollAsset
  /** The upper arm struck: -1 the left, 1 the right. @defaultValue -1 */
  struck?: -1 | 1
  /** Whether its right arm aims before the shot. @defaultValue true */
  aims?: boolean
  /** Its tuning over the defaults: the spin's (`SPIN`) when left out. */
  tuning?: RagdollTuningPatch
}

/** A frame's reads: the angle at its eyes from the point to its right forearm's tip, its pelvis's
 *  yaw (`yawOf`), its chest's, its soles' and its thighs' turns about up from its rest front, left
 *  then right. */
export interface StanceFrame {
  eye: number
  yaw: number
  trunk: number
  soles: number[]
  thighs: number[]
}

/**
 * Standing as `stance` says, its right arm aiming `AIMED` s at a point `FAR` ahead of its eyes,
 * then shot from in front on its `struck` upper arm with `spin`: frame by frame for `WATCHED` s its
 * reads (`StanceFrame`); and its ragdoll.
 */
export async function aimedShot(spin: number, stance: Stance = {}) {
  const { balanced = true, pelvisHeld = false, asset, struck = -1, aims = true } = stance
  const body = await shotBody(balanced ? { asset } : { asset, reflexes: { balance: 0 } })
  tune(body.world, body.id, stance.tuning ?? { shot: SPIN })
  const { ragdoll } = body
  if (pelvisHeld) ragdoll.part('pelvis').blend = 0
  const [head, chest] = [rankOf(ragdoll, 'head'), rankOf(ragdoll, 'chest')]
  const [lower, hit] = [rankOf(ragdoll, 'lowerArm', 1), rankOf(ragdoll, 'upperArm', struck)]
  const point = centreOf(ragdoll, head).addScaledVector(AHEAD, FAR)
  if (aims) ragdoll.aim(point, 1)
  after(body, Math.round(AIMED / STEP))
  const at = centreOf(ragdoll, hit).addScaledVector(AHEAD, ragdoll.asset.parts[hit].radius)
  shoot(body.world, body.id, hit, { point: at, impulse: [0, 0, BULLET] }, { spin })
  const soles = solesOf(ragdoll)
  const thighs = ([-1, 1] as const).map((side) => rankOf(ragdoll, 'thigh', side))
  const yaws = (parts: number[]) => parts.map((k) => turnAbout(AHEAD, wayOf(ragdoll, k, FRONT), UP))
  const frames: StanceFrame[] = []
  after(body, Math.round(WATCHED / STEP), () => {
    const eye = centreOf(ragdoll, head)
    frames.push({
      eye: angleOf(minus(tipOf(ragdoll, lower), eye), minus(point, eye)),
      yaw: yawOf(ragdoll),
      trunk: turnAbout(AHEAD, wayOf(ragdoll, chest, FRONT), UP),
      soles: yaws(soles),
      thighs: yaws(thighs),
    })
  })
  return { frames, ragdoll }
}
