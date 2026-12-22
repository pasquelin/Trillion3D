// The penumbra's program (`penumbraWgsl.ts`), its shipped WGSL run in JavaScript (`shaderRun.fixture.ts`) over a wall facing a
// perspective camera of a quarter turn, its tiles flagged from the words the projection writes of it, and the exact share of a sun's
// disk behind a straight edge its proofs hold it to.
import { cross, unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { dotVector3 } from '../../../../../../math/src/vector/vector.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { PN_REACH, pagedShadowPenumbraWgsl } from './penumbraWgsl.ts'
import { PENUMBRA_BEFORE } from './penumbraBefore.fixture.ts'
import { depthAt, wallParams } from './denoise.fixture.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { penumbraFlags, projectedWords } from './penumbraTiles.fixture.ts'

export const SIZE = 32
/** The column the shadow ends at: the pixels left of it are in umbra. A pixel of the wall 10 from the eye is 20 / 32 wide. */
export const EDGE = 16

export type Sun = [x: number, y: number, z: number, tangent: number]
export interface World {
  /** A sun's share at a pixel, its layer `layer`. */
  share?: (x: number, y: number, layer: number) => number
  /** The occluder's distance at a pixel, the sun's of layer `layer` (−1 where none). */
  distance?: (x: number, y: number, layer: number) => number
  /** The wall's distance from the eye at a pixel. */
  wall?: (x: number, y: number) => number
  /** The surface's normal, the view's, at every pixel or at each. */
  normal?: Vec3 | ((x: number, y: number) => Vec3)
  suns?: Sun[]
  copy?: boolean
  /** The view's pixels a side. */
  size?: number
  /** Whether the filter is the one the pass drew before (`penumbraBefore.fixture.ts`). */
  before?: boolean
}

/** The penumbra's program over `world`: the suns' shares in their layers, their occluders' distances past them. */
export function penumbraOf({
  share = (x) => (x < EDGE ? 0 : 1),
  distance = (x) => (x < EDGE ? 25 : -1),
  wall = () => 10,
  normal = [0, 0, 1],
  suns = [[0, 0, 1, 0.1]],
  copy = false,
  size = SIZE,
  before = false,
}: World) {
  const reach = before ? DENOISE_GROUP : PN_REACH
  const normalAt = typeof normal === 'function' ? normal : () => normal
  const layers = suns.length
  const dn = {
    ...wallParams(size, [reach, copy ? 1 : 0, 0, reach / DENOISE_GROUP]),
    extra: [layers, layers, 0, 0],
    suns: [...suns, [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]].slice(0, 4),
  }
  const words = projectedWords(
    {
      width: size,
      height: size,
      suns: suns.map(([x, y, z, tangent]) => ({
        direction: [x, y, z],
        sine: tangent / Math.hypot(1, tangent),
      })),
    },
    (x, y, k) => {
      const z = wall(x, y)
      const at = [(((x + 0.5) * 2) / size - 1) * z, (1 - ((y + 0.5) * 2) / size) * z, -z]
      return { share: share(x, y, k), distance: distance(x, y, k), at, normal: normalAt(x, y) }
    },
  )
  // The filter as it was drew every tile the words list within a tile: here, all of them.
  const flags = before ? words.map(() => 1) : penumbraFlags(words, dn)
  const across = size / DENOISE_GROUP
  const listed = Array.from({ length: across ** 2 }, (_, i) => i).filter((i) => flags[i] !== 0)
  const reads = { count: 0 }
  const read =
    <T>(texel: (at: number[], layer: number) => T) =>
    (at: number[], layer: number) => {
      reads.count++
      return texel(at, layer)
    }
  const mask = (x: number, y: number, layer: number) =>
    layer < layers ? share(x, y, layer) : distance(x, y, layer - layers)
  let stored = NaN
  type Lane = (wid: number[], lid: number[]) => void
  const { pagedShadowDenoise } = shaderRun<{ pagedShadowDenoise: Lane }>(
    before ? PENUMBRA_BEFORE : pagedShadowPenumbraWgsl(),
    ['pagedShadowDenoise'],
    {
      dn,
      dnFlags: flags,
      dnList: [listed.length, ...listed],
      dnDepth: { load: read(([x, y]) => depthAt(wall(x!, y!))) },
      dnNormals: { load: read(([x, y]) => [...normalAt(x!, y!), 0]) },
      dnSrc: { load: read(([x, y], layer) => [mask(x!, y!, layer), 0, 0, 1]) },
      dnDst: {
        store: (_at: number[], _layer: number, [v]: number[]) => {
          stored = v!
        },
      },
    },
  )
  /** The share the mask holds of the pixel once the pass has run over the listed tiles: its lane's, or as it was. */
  const at = (x: number, y: number, layer = 0) => {
    const tile = listed.indexOf(
      Math.floor(y / DENOISE_GROUP) * across + Math.floor(x / DENOISE_GROUP),
    )
    if (tile < 0) return share(x, y, layer)
    pagedShadowDenoise([tile, 0, layer], [x % DENOISE_GROUP, y % DENOISE_GROUP, 0])
    return stored
  }
  /** The shares of row 16 from column `from` to `to`, sun `layer`'s. */
  const row = (from: number, to: number, layer = 0) =>
    Array.from({ length: to - from + 1 }, (_, i) => at(from + i, 16, layer))
  return { row, at, reads, listed }
}

/** The pixels of `shares` strictly inside the penumbra. */
export const softened = (shares: number[]) => shares.filter((v) => v > 0.02 && v < 0.98).length

/** The breadth of the penumbra `shares` cross, in pixels up to a factor: proportional to its width for one profile. */
export const breadth = (shares: number[]) => shares.reduce((sum, v) => sum + v * (1 - v), 0)

export const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

/** The share of a disk of radius `r` an edge at the signed distance `d` of its centre leaves lit: the exact penumbra of a
 *  straight edge under a round sun. */
export const litShare = (d: number, r: number) => {
  const u = Math.max(-1, Math.min(1, d / r))
  return 1 - (Math.acos(u) - u * Math.sqrt(1 - u * u)) / Math.PI
}

/** The point of pixel (x, y) on the plane of normal `n`, 10 from the eye at the image's centre. */
export const planePoint = (n: Vec3, x: number, y: number): Vec3 => {
  const ray: Vec3 = [((x + 0.5) * 2) / SIZE - 1, 1 - ((y + 0.5) * 2) / SIZE, -1]
  const t = (-10 * n[2]) / dotVector3(n, ray)
  return [ray[0] * t, ray[1] * t, -t]
}

/** The mean error, in 255ths, of the pass against the exact penumbra a straight edge `radius` pixels of half width away casts
 *  on the plane of normal `normal`, 10 from the eye at the image's centre, under a sun toward `light`: over edges of several
 *  turns and places in the pixel, their filtered edge `ramp` pixels wide before the pass. */
export function penumbraError(
  radius: number,
  ramp: number,
  normal: Vec3 = [0, 0, 1],
  light: Vec3 = normal,
) {
  const pixel = 20 / SIZE
  const half = radius * pixel
  const pointAt = (x: number, y: number) => planePoint(normal, x, y)
  const u = unit(cross(normal, [1, 0, 0]))
  const v = cross(normal, u)
  let sum = 0
  let count = 0
  for (const turn of [0, 0.3, 0.7, 1.2, 1.9, 2.6])
    for (const place of [0, 0.37, 0.7]) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)]
      const edge: Vec3 = [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s]
      const side = unit(cross(light, edge))
      const from = dotVector3(side, pointAt(EDGE + place, 16))
      const across = (x: number, y: number) => dotVector3(side, pointAt(x, y)) - from
      const share = (x: number, y: number) =>
        Math.max(0, Math.min(1, across(x, y) / (ramp * pixel) + 0.5))
      const shares = penumbraOf({
        share,
        distance: (x, y) => (share(x, y) < 1 ? half / 0.1 : -1),
        wall: (x, y) => -pointAt(x, y)[2],
        normal,
        suns: [[...light, 0.1]],
      }).row(EDGE - 10, EDGE + 10)
      shares.forEach((lit, i) => {
        const d = across(EDGE - 10 + i, 16)
        if (Math.abs(d) >= half) return
        sum += Math.abs(lit - litShare(d, half))
        count++
      })
    }
  return (255 * sum) / count
}

// The filtered read's window: four texels of weights 1 − f, 1, 1, f over 3, their place in the pixel anywhere.
export const filteredEdge = (d: number, texel: number) =>
  mean(
    Array.from({ length: 20 }, (_, k) => {
      const at = d + ((k + 0.5) / 20 - 0.5) * texel
      return Math.max(0, Math.min(1, at / (3 * texel) + 0.5))
    }),
  )
