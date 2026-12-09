// The reflections' last filter of one pixel (`bilateralTop`, run in JavaScript by `shaderRun`) on a field of neighbours the test
// writes. The texels are told by the functions that read them (`texelRadiance`, …), the surface by the targets' readers.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_BILATERAL_WGSL } from './bilateralWgsl.ts'

export type Vec3 = [number, number, number]
/** A history texel as the fake readers below tell it: its grey radiance, whether it holds, its luminance's second
 *  moment, its count. */
export type Texel = [number, number, number, number]

export interface Field {
  /** The pixel's own history, and every neighbour's. */
  own: Texel
  other: Texel
  /** The roughness of the lobe the pixel traces, as it is traced, and the normal and the offset along the pixel's normal of every
   *  neighbour. */
  rough?: number
  normal?: Vec3
  lift?: number
  /** The images a history holds (`ReflectionView.denoise.x`), the disocclusion frames (`spread.w`, the least a young history
   *  is settled at; zero turns the young filter off), and the block of pixels a ray (one by default). */
  frames?: number
  disocclusion?: number
  block?: number[]
  /** One tap of the disc for every neighbour, instead of the ring round the pixel, and the texels the neighbours are read at. */
  tap?: number[]
  read?: number[][]
  /** The hit's distance the pixel's resolved texel holds (20 m by default), and the texels the hit is read at. */
  hit?: number
  fresh?: number[][]
  /** The pixels whose point is read (`surfacePointAt`): the pixel's own where a filter runs, and every neighbour weighed. */
  points?: number[][]
}

const COORD = [32, 16]
/** The resolved pixels, the texels a hit's distance is read from. */
const RESOLVED = {}
/** The tap `k` of `taps` round the pixel (`reflectionReuseTap`), unturned by any seed: at 0.9 of the radius, `k / taps` of a turn on. */
export const ringTap = (k: number, taps: number) => [
  0.9 * Math.cos((2 * Math.PI * k) / taps),
  0.9 * Math.sin((2 * Math.PI * k) / taps),
]

/** What the pixel (32, 16), 10 m deep, facing the eye, reflects of the field `f` (its red). */
export const filtered = (f: Field) => {
  const run = shaderRun<{
    bilateralTop: (coord: number[], own: object, held: Texel, layer: number) => number[]
  }>(wgslModule(REFLECTION_BILATERAL_WGSL), ['bilateralTop'], {
    reflectionView: {
      denoise: [f.frames ?? 12, 1, 0.03, 10],
      spread: [8, 8, 0, f.disocclusion ?? 2],
      taps: [5, 4, 1024, 0],
      reach: [0, 0, 0, 10000],
      // A perspective whose pixel is a millimetre wide a metre away.
      slab: [0.001, 0, 0, 1],
      // No hit shading: a true mirror's ray carries no noise of the image.
      translucent: [0, 0, 0, 0],
    },
    reflectionDone: () => true,
    reflectionBlock: () => f.block ?? [1, 1],
    reflectionViewport: () => [64, 32],
    surfaceLinearDepth: () => 10,
    // The pixel's own point on its plane, 10 m deep; every neighbour's `lift` off it.
    surfacePointAt: (_layer: number, at: number[]) => (
      f.points?.push(at),
      [0, 0, 10 + (at[0] === COORD[0] && at[1] === COORD[1] ? 0 : (f.lift ?? 0))]
    ),
    surfaceNormalAt: () => [...(f.normal ?? [0, 0, 1]), 0],
    bilateralIn: {},
    temporalIn: RESOLVED,
    freshHit: () => f.hit ?? 20,
    textureLoad: (texture: object, at: number[]) =>
      texture === RESOLVED ? (f.fresh?.push(at), [0, 0]) : (f.read?.push(at), f.other),
    texelRadiance: (t: number[]) => [t[0], t[0], t[0]],
    historyValid: (t: number[]) => t[1] > 0,
    historyMoment: (t: number[]) => t[2],
    historyCount: (t: number[]) => t[3],
    reflectionDenoised: (c: number[]) => c,
    reflectionLinear: (c: number[]) => c,
    reflectionReuseSeed: () => [0, 0],
    reflectionReuseTap: (k: number, taps: number) => f.tap ?? ringTap(k, taps),
  })
  const own = {
    P: [0, 0, 10],
    N: [0, 0, 1],
    V: [0, 0, 1],
    rough: f.rough ?? 0.5,
    top: f.rough ?? 0.5,
  }
  return run.bilateralTop(COORD, own, f.own, 0)[0]!
}

/** A history of radiance `radiance`, its spread `spread`, `count` images held. */
export const history = (radiance: number, spread: number, count: number): Texel => [
  radiance,
  1,
  radiance * radiance + spread * spread,
  count,
]

/** A pixel whose history holds `count` images, its spread `spread` (none: quiet), its neighbours twice as bright: what it reflects
 *  and how many neighbours it read. */
export function reflected(rough: number, count: number, spread = 0, more: object = {}) {
  const read: number[][] = []
  const value = filtered({
    own: history(0.5, spread, count),
    other: history(2, 0, 12),
    rough,
    read,
    ...more,
  })
  return { value, reads: read.length }
}
