// What the near rings' tests share (`seedNear.test.ts`, `seedNearMotion.test.ts`).
import {
  bladeKey,
  bladeLeaf,
  bladeLevelSeed,
  bladeSeedValues,
  ringRadius,
  type BladeSeed,
  type BladeSeedValues,
  type GroundRead,
} from './seed.ts'
import { SEED, variety, view } from './seed.fixture.ts'

export const EYE: [number, number, number] = [500.3, 1.7, 500.6]

export const blades = variety()

/** The seeding's values from `eye`, its height over a flat meadow, `focal` 600, looking a little
 *  down. */
export const valuesFrom = (eye = EYE, fields: Record<string, unknown> = {}) =>
  bladeSeedValues(
    { ...blades, ...fields },
    1,
    SEED,
    view(eye, [1, -0.2, 0.3], 600, { lift: eye[1] }),
    [0, 0],
  )!

/** Every blade the rings keep within `reach` metres of the eye, by its key (`bladeKey`): each level's
 *  leaves walked over the square that holds them there. */
export function sownWithin(uni: BladeSeedValues, ground: GroundRead, reach: number) {
  const kept = new Map<string, BladeSeed>()
  for (let k = -uni.fine; k <= 0; k++) {
    const size = uni.cell * 2 ** k,
      half = Math.min(reach, k < 0 ? ringRadius(uni, k) : reach) + 2 * size
    const x0 = Math.floor((uni.eye[0] - half) / size),
      x1 = Math.floor((uni.eye[0] + half) / size),
      z0 = Math.floor((uni.eye[2] - half) / size),
      z1 = Math.floor((uni.eye[2] + half) / size)
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeLevelSeed(uni, ground, x, z, k)
        if (s.kept && s.distance < reach) kept.set(bladeKey(uni, x, z, k), s)
      }
  }
  return kept
}
