// What the laid fine grass's shader tests share (`layWgsl.test.ts` and its siblings): the shipped
// text run on the processor, the variety's wake and cover as the pass's uniform holds them.
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { blades } from './bladesFrame.fixture.ts'
import { grassLaidBladeWgsl, LAY_ANGLES, GRASS_LAY } from './layWgsl.ts'
import { writeLayCuts } from './layPass.ts'

export type V2 = [number, number]

export type V3 = [number, number, number]

export type V4 = [number, number, number, number]

/** The words of the pass's uniform, `words` of them, as doubles: the exact cuts a twin is drawn
 *  from (`writeLayCuts`). */
const layWords = (words = GRASS_LAY.words) => ({
  i: new Int32Array(words),
  f: new Float64Array(words),
})

/** The cuts the corner of the tile `tile` adds to blades of `size` (wide, long), along each
 *  direction: `cutWhole` and `cutPart` as the shader reads them, doubles. */
export function cutsOf(tile: V2, size: V2) {
  const words = layWords(),
    { at } = GRASS_LAY
  writeLayCuts(words, tile[0], tile[1], size[0], size[1])
  const row = (view: ArrayLike<number>, from: number, k: number) =>
    [0, 1, 2, 3].map((c) => view[from + 4 * k + c]!) as V4
  return {
    cutWhole: Array.from({ length: LAY_ANGLES }, (_, k) => row(words.i, at.cutWhole, k)),
    cutPart: Array.from({ length: LAY_ANGLES }, (_, k) => row(words.f, at.cutPart, k)),
  }
}

/** The pass's uniform as the laid blades read it: the cuts of the eye's tile, the origin's at
 *  first. */
export const lay = cutsOf([0, 0], [1, 1])

export const blade = shaderRun<{
  grassLaidBlade(rest: V2, dir: V2, size: V4, b: number): V4
}>(wgslModule(grassLaidBladeWgsl), ['grassLaidBlade'], { lay })

/** The laid grass at `q`, the terrain's local x and z, seen from the origin's tile. */
export const laidAt = (q: V2, dir: V2, size: V4, b: number) => blade.grassLaidBlade(q, dir, size, b)

/** The variety's laid blades, as the pass's uniform holds them, seen at `footprint` metres a
 *  pixel: their mean width and length, their tone's variation. */
export const bladeOf = (footprint: number, variety = blades): V4 => [
  (variety.blades.width[0] + variety.blades.width[1]) / 2,
  (variety.blades.height[0] + variety.blades.height[1]) / 2,
  variety.blades.colorVariation,
  footprint,
]

/** `n` points of a square `side` metres wide from (1200, −830), the terrain's metres, by a fixed walk. */
export function points(n: number, side = 2): V2[] {
  const out: V2[] = []
  for (let k = 0; k < n; k++)
    out.push([1200 + ((k * 0.7548776662) % 1) * side, -830 + ((k * 0.569840291) % 1) * side])
  return out
}

export const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length

export const spread = (v: number[]) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)))
