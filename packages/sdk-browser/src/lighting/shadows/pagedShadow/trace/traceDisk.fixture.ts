// The part of a sun's disk its map hides (`traceDiskWgsl.ts`), its shipped WGSL run in JavaScript over a sun's map of sheets held
// above a flat receiver, and the exact integral of the disk under them. Pixels are two texels.
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../../modules/shadows/kit.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { f32Bits } from '../../../../../../math/src/float/bits.ts'
import { pagedShadowLayout } from '../layout.ts'
import { PAGED_SHADOW_DISK_STILL } from './traceDiskWgsl.ts'

const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
const CODE = pagedShadowSunsProjectionWgsl(LAYOUT, 'gbuffer', false, true)
const K = wgslConstants(CODE)
const TEXELS = K.PAGED_SHADOW_LEVEL0_TEXELS
const MAPPED = (K.PAGED_SHADOW_ENTRY_MAPPED_BIT | K.PAGED_SHADOW_ENTRY_DRAWABLE_BIT) >>> 0
/** World = map UV and depth, a depth unit a hundredth of a unit along the light (`traceFiltered.test.ts`). */
const IDENTITY = Array.from(IDENTITY_MATRIX4)
const DEPTH = 0.01
const record = {
  shiftedToMapUv: new Mat(IDENTITY),
  planesToMapUv: new Mat(IDENTITY),
  lightViewToClip: new Mat(IDENTITY.map((v, i) => (i === 10 ? -DEPTH : v))),
  finestMip: 0,
}
const TANGENT = 0.1
const PIXEL = 2
/** The receiver's depth, and how far above it an occluder stands whose penumbra is `reach` pixels wide each side. */
const GROUND = 0.5
export const above = (reach: number) => (reach * PIXEL) / TEXELS / TANGENT

/** An occluder: its penumbra's half width in pixels, and where it lies. */
export interface Sheet {
  reach: number
  covers: (x: number, y: number) => boolean
}
type Result = { shadowFactor: number; occluderDistance: number }
type Read = (...args: unknown[]) => Result

/** The sun's reads over `sheets`, the map storing the one nearest the sun at each texel, the ground of depth `ground` under them. */
export function mapOf(
  sheets: Sheet[],
  slope = [0, 0],
  absent: (page: number[]) => boolean = () => false,
  /** The steps the trace is asked (`shadowSamplesPerRayDirectional`), which its half lines and their texels follow. */
  asked = 8,
) {
  const plane = (x: number, y: number) =>
    GROUND + (slope[0]! * x * PIXEL + slope[1]! * y * PIXEL) / TEXELS
  const depth = (x: number, y: number) => {
    let reach = 0
    for (const s of sheets) if (s.reach > reach && s.covers(x, y)) reach = s.reach
    return plane(x, y) + above(reach) * DEPTH
  }
  let texels = 0
  const run = shaderRun<{
    pagedShadowSunDisk: Read
    pagedShadowSunFiltered: Read
    pagedShadowDiskCounts: (asked: number) => [number, number]
  }>(CODE, ['pagedShadowSunDisk', 'pagedShadowSunFiltered', 'pagedShadowDiskCounts'], {
    ...K,
    pagedShadow: { poolRowShift: LAYOUT.poolRowShift },
    pagedShadowEdgeBoundsLoad: () => 0,
    pagedShadowProjectionData: [record],
    pagedShadowTableEntryOf: (_h: unknown, _mip: number, key: number[]) => key,
    pagedShadowTableWord: (key: number[]) =>
      absent(key) ? 0 : (MAPPED | (key[1]! << 10) | key[0]!) >>> 0,
    pagedShadowPoolLoad: ([x, y]: number[]) => {
      texels++
      return f32Bits(depth((x! + 0.5) / PIXEL, (y! + 0.5) / PIXEL))
    },
    pagedShadowDepthGradientUv: () => slope,
  })
  const [lines, steps] = run.pagedShadowDiskCounts(asked)
  const map = { handle: { id: 0 }, level: { id: 1 }, pInMap: [0, 0, 0] }
  const at = (x: number, y: number) => [
    (x * PIXEL) / TEXELS,
    (y * PIXEL) / TEXELS,
    Math.fround(plane(x, y)),
  ]
  const farthest = above(sheets.reduce((most, s) => Math.max(most, s.reach), 1))
  return {
    /** The texels of the pool read so far. */
    texels: () => texels,
    /** The disk's read at the pixel point (x, y), its half lines turned and slid by `noise`, in a tile of `reach` pixels at least; with
     *  `held`, its ellipse held to a share of that reach along an axis, an angle of the map. */
    disk: (
      x: number,
      y: number,
      noise: readonly number[] = PAGED_SHADOW_DISK_STILL,
      reach = 0,
      held?: readonly [share: number, axis: number],
    ) =>
      run.pagedShadowSunDisk(map, at(x, y), [0, 0, 1], {
        farthest: Math.max(farthest, above(reach)),
        tangent: TANGENT,
        noise,
        axis: held ? [Math.cos(held[1]), Math.sin(held[1]), 0] : [0, 0, 0],
        held: held ? [held[0], 1] : [1, 1],
        lines,
        steps,
      }),
    filtered: (x: number, y: number) =>
      run.pagedShadowSunFiltered(map, at(x, y), [0, 0, 1], true).shadowFactor,
  }
}

/** The disk's points, an equal share each: what `sheets` hide of them is the exact shadow. */
export const DISK = Array.from({ length: 4000 }, (_, i) => {
  const [r, a] = [Math.sqrt((i + 0.5) / 4000), i * Math.PI * (3 - Math.sqrt(5))]
  return [r * Math.cos(a), r * Math.sin(a)] as const
})
export const exact = (sheets: Sheet[], x: number, y: number) =>
  DISK.filter(([a, b]) => !sheets.some((s) => s.covers(x + a * s.reach, y + b * s.reach))).length /
  DISK.length

/** Eight images' noise, as the additive sequences the blue noise follows in time. */
export const NOISES = Array.from({ length: 8 }, (_, f) => [
  (0.21 + f * 0.6180339887) % 1,
  (0.47 + f * 0.7548776662) % 1,
])

/** A sheet's half plane, left of `edge`. */
export const left = (edge: number) => (x: number) => x < edge
