// What the ground clipmap's tests check by (`groundClipmap.test.ts` and its siblings): the terrain's
// samples read as the clipmap should hold them, the windows an eye's step brings in, a clipmap over the
// hills, a variety to grow.
import assert from 'node:assert/strict'
import { type TerrainSamples } from '../../samples.ts'
import type { CheckedVariety } from '../grassOptions.ts'
import { ensureGroundClipmap, followEye, type GroundClipmap } from './groundClipmap.ts'
import {
  GROUND_CLIPMAP_LEVELS as LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  groundBlockRange,
  type GroundTexels,
} from './groundClipmapWgsl.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'

export const LAYER = 1

/** Whether component `rank` is drawn, as a test's terrain says: every one unless told. */
export type Drawn = (rank: number) => boolean
export const allDrawn: Drawn = () => true

/** The height texel `(u, v)` of level `l` should hold: the nearest sample's. */
export function expectedHeight(data: TerrainSamples, l: number, u: number, v: number) {
  const { samplesX: sx, samplesZ: sz } = data.grid,
    size = 2 ** l
  return data.heights[
    Math.min(Math.max(v * size, 0), sz - 1) * sx + Math.min(Math.max(u * size, 0), sx - 1)
  ]
}

/** What texel `(u, v)` of level `l` should hold, read from the terrain anew: its height, weight
 *  byte, hole byte, block's most weight byte and height layer's weight byte (`heightLayer`, 255
 *  for none), the components `drawn` says drawn alone solid. */
export function expectedTexel(
  data: TerrainSamples,
  l: number,
  u: number,
  v: number,
  heightLayer: number | null = null,
  drawn = allDrawn,
) {
  const { samplesX: sx, samplesZ: sz } = data.grid,
    size = 2 ** l
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < sx && j < sz
  const weight = (x: number, y: number, layer = LAYER) =>
    on(x * size, y * size) ? data.weights[(y * size * sx + x * size) * 2 + layer] : 0
  const i = u * size,
    j = v * size
  const height = expectedHeight(data, l, u, v)
  let hole = 0
  if (on(i, j)) {
    const qi = Math.min(i, sx - 1 - size),
      qj = Math.min(j, sz - 1 - size),
      { grain, componentsX } = data.grid
    // A quad of an absent component is a hole: nothing drawn there, no grass.
    const rank = Math.floor(qj / grain) * componentsX + Math.floor(qi / grain)
    let solid = data.present[rank] === 1 && drawn(rank)
    if (solid) {
      solid = false
      for (let b = 0; b < size; b++)
        for (let a = 0; a < size; a++) if (!data.holes[(qj + b) * (sx - 1) + qi + a]) solid = true
    }
    hole = solid ? 0 : 255
  }
  const bu = Math.floor(u / 4) * 4,
    bv = Math.floor(v / 4) * 4
  let most = 0
  for (let y = bv; y <= bv + 4; y++)
    for (let x = bu; x <= bu + 4; x++) most = Math.max(most, weight(x, y))
  const heightWeight = heightLayer === null ? 255 : weight(u, v, heightLayer)
  return [height, weight(u, v), hole, most, heightWeight]
}

/** Every texel of every level's window of `clip` in `texels` as the terrain says, the components
 *  `drawn` says drawn alone solid; and the range of every block the window meets, the least and
 *  most height of its texels and the row and column past them. */
export function assertWindows(
  clip: GroundClipmap,
  texels: GroundTexels,
  data: TerrainSamples,
  drawn = allDrawn,
) {
  for (let l = 0; l < LEVELS; l++) {
    const ox = clip.origins[2 * l],
      oz = clip.origins[2 * l + 1]
    for (let v = oz; v < oz + SIDE; v++)
      for (let u = ox; u < ox + SIDE; u++) {
        const at = (l * SIDE + (v & (SIDE - 1))) * SIDE + (u & (SIDE - 1))
        const want = expectedTexel(data, l, u, v, clip.heightLayer, drawn)
        const got = [texels.heights[at], ...texels.words.subarray(4 * at, 4 * at + 4)]
        if (got.some((g, k) => g !== want[k]))
          assert.deepEqual(got, want, `level ${l} texel ${u}, ${v}`)
      }
    for (let bv = Math.floor(oz / 4); bv <= Math.floor((oz + SIDE - 1) / 4); bv++)
      for (let bu = Math.floor(ox / 4); bu <= Math.floor((ox + SIDE - 1) / 4); bu++) {
        let low = Infinity,
          high = -Infinity
        for (let v = 4 * bv; v <= 4 * bv + 4; v++)
          for (let u = 4 * bu; u <= 4 * bu + 4; u++) {
            const h = Math.fround(expectedHeight(data, l, u, v))
            low = Math.min(low, h)
            high = Math.max(high, h)
          }
        const got = groundBlockRange(texels, bu, bv, l)
        if (got[0] !== low || got[1] !== high)
          assert.deepEqual(got, [low, high], `level ${l} block ${bu}, ${bv}`)
      }
  }
}

/** The texels of each level's window at `after` that its window at `before` did not hold, as
 *  `level,x,y` in its layer. */
export function entered(before: Int32Array, after: Int32Array) {
  const keys = new Set<string>()
  for (let l = 0; l < LEVELS; l++)
    for (let v = after[2 * l + 1]; v < after[2 * l + 1] + SIDE; v++)
      for (let u = after[2 * l]; u < after[2 * l] + SIDE; u++) {
        const held =
          u >= before[2 * l] &&
          u < before[2 * l] + SIDE &&
          v >= before[2 * l + 1] &&
          v < before[2 * l + 1] + SIDE
        if (!held) keys.add(`${l},${u & (SIDE - 1)},${v & (SIDE - 1)}`)
      }
  return keys
}

/** A clipmap of the hills' grass layer, its texels and its device, after a first eye at `(x, z)`. */
export function clipmapAt(x = 24, z = 24, data = hillsTerrain()) {
  const kit = clipmapDevice(),
    gpu = {}
  const clip = ensureGroundClipmap(kit.device, data, LAYER, gpu)
  followEye(clip, x, z)
  return { ...kit, clip, data, gpu, first: kit.take(clip) }
}

export const variety = (overrides: Partial<CheckedVariety> = {}): CheckedVariety => ({
  ...{ model: undefined as never, density: 400, useGrid: true, placementJitter: 0 },
  ...{ startCullDistance: 100, endCullDistance: 100, allowedDensityRange: [0, 1] },
  ...{ scaling: 'uniform', scaleX: [1, 1], scaleY: [1, 1], scaleZ: [1, 1] },
  ...{ randomRotation: false, alignToSurface: true, castShadow: true, rank: 0 },
  ...overrides,
})
