// What the undersides' map tests draw and read by (`underside.test.ts` and its siblings): a map of shapes
// about the eye, rocks strewn about it, the boxes the map sent and whether one holds a point.
import { ensureUndersideMap, followUnderside } from './underside.ts'
import { bladeUnderObject, UNDERSIDE_TEXEL as TEXEL } from './undersideWgsl.ts'
import { eyeAt, IDENTITY, terrainOf, undersideDevice } from './underside.fixture.ts'
import type { UndersideShape } from './undersideRaster.ts'

/** A map of `shapes` drawn about the eye at `(x, z)` on a fake device. */
export function mapOf(shapes: UndersideShape[], x = 0, z = 0) {
  const kit = undersideDevice(),
    gpu = {},
    terrain = {}
  const map = ensureUndersideMap(kit.device, terrain, gpu, true)
  const set = { revision: 1, shapes }
  followUnderside(map, eyeAt(x, z), set, terrainOf(IDENTITY), 1, Infinity)
  const first = kit.take(map)
  const under = (px: number, pz: number, top: number) =>
    bladeUnderObject(kit.texels, map.origins, TEXEL, px, pz, top, 0)
  return { ...kit, map, gpu, terrain, set, first, under }
}

/** Rocks strewn about the eye, `count` of them, a sphere of 24² quads each. */
export function rocks(count: number) {
  const shapes: UndersideShape[] = []
  for (let k = 0; k < count; k++) {
    const r = 0.4 + (k % 5) * 0.3,
      x = ((k * 37) % 60) - 30,
      z = ((k * 53) % 60) - 30,
      n = 24
    const positions: number[] = [],
      indices: number[] = []
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        const t = (Math.PI * i) / n,
          f = (2 * Math.PI * j) / n
        positions.push(
          r * Math.sin(t) * Math.cos(f),
          r * Math.cos(t) * 0.6,
          r * Math.sin(t) * Math.sin(f),
        )
      }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const a = i * (n + 1) + j,
          b = a + n + 1
        indices.push(a, b, a + 1, a + 1, b, b + 1)
      }
    shapes.push({
      positions: Float32Array.from(positions),
      indices: Uint32Array.from(indices),
      box: Float64Array.from([-r, -0.6 * r, -r, r, 0.6 * r, r]),
      placements: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, z, 1]),
      count: 1,
    })
  }
  return shapes
}

/** The boxes `map` sent since its image began (`sentBoxes`, its first `sentCount`), each
 *  `[x0, z0, x1, z1]` in the terrain's local metres. */
export const sentOf = (map: { sentBoxes: Float64Array; sentCount: number }) =>
  Array.from({ length: map.sentCount }, (_, k) => [...map.sentBoxes.subarray(4 * k, 4 * k + 4)])
/** Whether a box of `boxes` holds the point `(x, z)`. */
export const holds = (boxes: number[][], x: number, z: number) =>
  boxes.some(([x0, z0, x1, z1]) => x >= x0! && x <= x1! && z >= z0! && z <= z1!)
