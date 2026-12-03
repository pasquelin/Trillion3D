/**
 * The fixture humanoid on real feet (`ragdollHumanoid.fixture.ts` BONES' `footL` and `footR`): a
 * foot a part on each calf, a person's — a quarter of a metre from heel to toes, its sole flat at
 * the model's own place, its ankle a person's. What a body with feet balances on: their
 * footprints, where the footless humanoid stands on its calves' ends, 0.05 m over its model's
 * place.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { RagdollMeasures } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'

/** A foot, metres and kg: how far its heel stands behind its ankle and its toes ahead of it (the
 *  humanoid faces `-z`), its capsule's radius, how high its ankle stands over its sole, its mass. */
export const FOOT = { heel: 0.06, toes: 0.19, radius: 0.035, ankle: 0.05, mass: 1 } as const
/** The ranks of the bones the feet are on, left then right (`BONES`' last two). */
const FOOT_BONES = [14, 15] as const
/** The footed humanoid's own measures: its soles at its model's place, 1.85 m under its head's
 *  top; a leg of two 0.45 m bones and its ankle's height; its arms the footless one's. What
 *  `made` tunes it for (`measures`). */
export const FOOTED: RagdollMeasures = { height: 1.85, leg: 0.95, arm: 0.53 }

/** `asset` with a foot on each calf: a capsule lying along `z`, its lowest line at the model's
 *  place, its ankle turning up and down about the foot's side axis (0.6 rad), a little to either
 *  side and about the shin (0.3 rad). */
export function withFeet(asset: RagdollAsset): RagdollAsset {
  const length = FOOT.heel + FOOT.toes
  const feet = ([-1, 1] as const).map((side) => {
    const parent = asset.parts.findIndex((p) => p.role === 'calf' && p.side === side)
    return {
      ...asset.parts[parent],
      bone: FOOT_BONES[side < 0 ? 0 : 1],
      parent,
      role: 'foot' as const,
      center: [0, FOOT.radius - FOOT.ankle, (FOOT.heel - FOOT.toes) / 2] as [
        number,
        number,
        number,
      ],
      rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2] as [number, number, number, number],
      radius: FOOT.radius,
      halfHeight: length / 2 - FOOT.radius,
      mass: FOOT.mass,
      joint: {
        position: [0, 0, 0] as [number, number, number],
        twistAxis: [0, -1, 0] as [number, number, number],
        planeAxis: [1, 0, 0] as [number, number, number],
        planeHalfCone: 0.6,
        normalHalfCone: 0.3,
        twistMin: -0.3,
        twistMax: 0.3,
      },
    }
  })
  return { parts: [...asset.parts, ...feet] }
}
