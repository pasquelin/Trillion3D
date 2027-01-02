// The cases of the bank track's reflection proof (`bank-track.gpu.ts`): three emitting skinned posts over a mirror, each playing
// the one track of a bank made here — two joints, the lower holding the foot, the upper carried along x by `MOVE` over the clip —, so
// that the GPU poses their palette (the bank pass) and the scene trace copies it into their poses (`copyPoses`). Every regime ends
// at the clip's last key, the posts bent by `MOVE` as the family's `skinned` shape is (`runtimeFamilyRays.ts`): its expectation is
// the family's (`expectedFloor`), and the same posts at rest are the control the reading must not match.
import type { DecodedBanks } from '../../../packages/sdk-core/src/scene/core/animationBanks.ts'
import type { FamilyCase, Shape } from './runtimeFamilyCases.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'

/** How the track reaches its last key: there from the start (`still`), over a second of frames (`moving`), in two frames
 *  (`fast`, a jump of the whole bend between two images). */
export const REGIMES = {
  still: { position: 1, playRate: 0 },
  moving: { position: 0, playRate: 1 },
  fast: { position: 0, playRate: 30 },
} as const
export type Regime = keyof typeof REGIMES

/** Where the upper joint ends, in the post's frame: across the post's whole width and more. */
export const MOVE: [number, number, number] = [1.1, 0, 0]
/** The clip: its keys and their rate, a second long. */
const FRAMES = 31,
  RATE = 30
/** A post's radius and half height. */
const RADIUS = 0.4,
  HALF = 1.4

/** The three posts, bent by `move`: at rest for `[0, 0, 0]`. */
function posts(move: [number, number, number]): Shape[] {
  return [-2.6, 0, 2.6].map((x, k) => ({
    kind: 'skinned',
    size: [RADIUS, HALF, 0],
    centre: [x, HALF + 0.3, -1],
    yaw: 0,
    pitch: 0,
    emission: [
      [4, 1.5, 0.5],
      [0.5, 4, 1.5],
      [1.5, 0.5, 4],
    ][k] as Shape['emission'],
    albedo: [0.5, 0.5, 0.5],
    opacity: 1,
    move,
    weight: 0,
  }))
}

/** The scene with the posts bent by `move`: a smooth metal floor (the rays answer its whole lobe), the eye low enough that the
 *  posts' reflections fill the lower half of the image, no temporal accumulation. */
export function bankCase(move: [number, number, number] = MOVE): FamilyCase {
  return {
    seed: 0,
    shapes: posts(move),
    floor: { metal: true, roughness: 0.02, albedo: [1, 1, 1] },
    eye: [0, 2.2, 9],
    target: [0, 0, 0],
    fov: 50,
    temporal: false,
  }
}

/** The pose rows of a joint: identity's linear part and the translation `t`, as a key holds it — translation, then rotation
 *  (x, y, z, w). */
const key = (t: readonly number[]) => [t[0], t[1], t[2], 0, 0, 0, 1]
/** An inverse bind of the identity: three rows of four. */
const IDENTITY_ROWS = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]

/** The bank of `regime`: one bake of the two joints, the upper carried linearly from rest to `MOVE` over the clip, the lower
 *  still; one item playing it, never resting whatever its size on screen, its bounds holding the bend. */
export function bankOf(regime: Regime): DecodedBanks {
  const joints = 2,
    inverses = joints * IDENTITY_ROWS.length
  const keys: number[] = []
  for (let f = 0; f < FRAMES; f++) {
    const share = f / (FRAMES - 1)
    appendAll(keys, key([0, 0, 0]))
    appendAll(keys, key(MOVE.map((m) => m * share)))
  }
  const { position, playRate } = REGIMES[regime]
  const reach = RADIUS + length3(MOVE[0], MOVE[1], MOVE[2])
  return {
    bakes: [{ joints, frames: FRAMES, inverseAt: 0, keysAt: inverses, rate: RATE }],
    items: [
      {
        bake: 0,
        looping: false,
        // The still regime starts at the clip's end: its last key from the first image.
        position: position * ((FRAMES - 1) / RATE),
        playRate,
        minScreenSize: -1,
        bounds: new Float64Array([-reach, -HALF, -reach, reach, HALF, reach]),
        mesh: 0,
      },
    ],
    pool: new Float32Array([...IDENTITY_ROWS, ...IDENTITY_ROWS, ...keys]),
  }
}
