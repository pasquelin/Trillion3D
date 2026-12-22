// The view of the proofs of the penumbras gathered over cells (`penumbraCells.test.ts`, `penumbraWidths.test.ts`, `penumbraReads.test.ts`).
import { penumbraOf, type World } from './penumbra.fixture.ts'

export const SIZE = 96
export const MIDDLE = SIZE / 2
/** A pixel of the wall, ten away from the eye. */
const PIXEL = 20 / SIZE
export const within = (v: number) => Math.max(0, Math.min(1, v))
/** The occluder's distance whose penumbra is of `radius` pixels under a sun of tangent 0.1 that faces the wall. */
export const away = (radius: number) => (radius * PIXEL) / 0.1
/** A shadow's edge drawn by the filtered read: a pixel and a half wide, at the signed distance `d` of the pixel's centre. */
export const drawn = (d: number) => within(d / 1.5 + 0.5)
export const across = (world: World, from: number, to: number) => {
  const { at } = penumbraOf({ size: SIZE, ...world })
  return Array.from({ length: to - from + 1 }, (_, i) => 255 * at(from + i, MIDDLE))
}
export const steps = (row: number[]) => row.slice(1).map((v, i) => Math.abs(v - row[i]!))
