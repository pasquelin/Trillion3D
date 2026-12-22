// The tiles of a view of the denoise's proofs under the suns' penumbra, by the shaders' own texts run in JavaScript: the words the
// projection writes of them (`SUN_TILE_WGSL`), and the bands' own functions; the marks are `markPenumbra`'s (`penumbraRun.fixture.ts`).
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { PENUMBRA_BANDS_WGSL, PENUMBRA_LIT_BIT } from './penumbraBandsWgsl.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { pagedShadowSunsEntryWgsl } from '../projection/projectionEntryWgsl.ts'

const PROJECTION = wgslProgram(pagedShadowSunsEntryWgsl(), [PENUMBRA_BANDS_WGSL])

/** What the projection found at a pixel under a sun: the share it keeps, its occluder's distance (0 or less for none), the point of
 *  its receiver and its normal, in the space of `WALL_CLIP`. */
export interface ProjectedPixel {
  share: number
  distance: number
  at: readonly number[]
  normal: readonly number[]
}

/** A view of `width` × `height` pixels, its projection `WALL_CLIP`, and its suns: the direction toward each and the sine
 *  of its angular radius. */
export interface ProjectedView {
  width: number
  height: number
  /** The pixels a side of the whole view the projection's scale is read from, where the tiles are a part of it. */
  pixels?: number
  suns: readonly { direction: readonly number[]; sine: number }[]
}

/** The projection of `wallParams`: the eye at the origin, looking down −z, a field of a half turn's quarter each way. */
const WALL_CLIP = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0])

/** What an earlier image left in the words: a tile the projection writes keeps none of it. */
export const STALE_WORDS = [0xffffffff, 0xffffffff]

/** The words the projection writes of the tiles of `view`, in a buffer of `held` tiles: each group's lanes note their pixels of the
 *  view, then all store past the barrier. */
export function projectedWords(
  { width, height, pixels, suns }: ProjectedView,
  pixel: (x: number, y: number, k: number) => ProjectedPixel,
  held = Math.max(1024, ceilDiv(width, DENOISE_GROUP) * ceilDiv(height, DENOISE_GROUP)),
) {
  const words = Array.from({ length: held }, () => [...STALE_WORDS])
  const pagedShadowView = {
    projectionRect: [0, 0, width, height],
    shiftedToClip: WALL_CLIP,
    viewPixels: [pixels ?? width, pixels ?? height, 1 / width, 1 / height],
    lights: suns.map(({ direction, sine }) => ({
      direction,
      sourceWord: new Uint32Array(new Float32Array([sine]).buffer)[0],
    })),
  }
  const lanes = Array.from({ length: DENOISE_GROUP ** 2 }, (_, lane) => lane)
  for (let ty = 0; ty < ceilDiv(height, DENOISE_GROUP); ty++)
    for (let tx = 0; tx < ceilDiv(width, DENOISE_GROUP); tx++) {
      const run = shaderRun<{
        pagedShadowTilesAsked: () => boolean
        pagedShadowPenumbraReach: (
          k: number,
          distance: number,
          at: readonly number[],
          normal: readonly number[],
        ) => number[]
        pagedShadowTileNote: (k: number, share: number, reach: number[]) => void
        pagedShadowTileStore: (tile: number[], lane: number) => void
      }>(
        PROJECTION,
        [
          'pagedShadowTilesAsked',
          'pagedShadowPenumbraReach',
          'pagedShadowTileNote',
          'pagedShadowTileStore',
        ],
        {
          pagedShadowSunTiles: words,
          pagedShadowView,
          pagedShadowTileLit: 0,
          pagedShadowTileReach: Array<number>(16).fill(0),
          workgroupBarrier: () => {},
        },
      )
      if (!run.pagedShadowTilesAsked()) continue
      for (const lane of lanes) {
        const x = tx * DENOISE_GROUP + (lane % DENOISE_GROUP)
        const y = ty * DENOISE_GROUP + Math.floor(lane / DENOISE_GROUP)
        if (x >= width || y >= height) continue
        for (let k = 0; k < suns.length; k++) {
          const { share, distance, at, normal } = pixel(x, y, k)
          const reach =
            distance > 0 ? run.pagedShadowPenumbraReach(k, distance, at, normal) : [0, 0]
          run.pagedShadowTileNote(k, share, reach)
        }
      }
      for (const lane of lanes) run.pagedShadowTileStore([tx, ty], lane)
    }
  return words
}

/** The bands' own functions (`PENUMBRA_BANDS_WGSL`). */
export const BANDS = shaderRun<{
  pnSize: (reach: number[]) => number
  pnBandPart: (size: number, band: number) => number
  pnReachStep: (major: number, band: number) => number
  pnStepReach: (step: number, band: number) => number
  pnStepAt: (band: number) => number
  pnFlagBands: (flag: number, sun: number) => number
  pnFlagReach: (flag: number, sun: number) => number
}>(
  wgslProgram('', [PENUMBRA_BANDS_WGSL]),
  [
    ...['pnSize', 'pnBandPart', 'pnReachStep', 'pnStepReach', 'pnStepAt'],
    ...['pnFlagBands', 'pnFlagReach'],
  ],
  {},
)

/** The bit of a sun's sixteen that says a pixel keeps some light. */
export const LIT = 2 ** PENUMBRA_LIT_BIT

/** The sixteen bits a tile keeps of a sun whose penumbra reaches `reach` pixels, `minor` along its minor axis, `lit` where a pixel
 *  keeps some light. */
export const sunBits = (reach: number, lit: boolean, minor = reach) =>
  [0, 1, 2, 3].reduce(
    (bits, band) =>
      bits +
      (reach >= 0.5 && BANDS.pnBandPart(BANDS.pnSize([reach, minor]), band) > 0
        ? BANDS.pnReachStep(reach, band) * 2 ** BANDS.pnStepAt(band)
        : 0),
    lit ? LIT : 0,
  )

/** A pixel of a wall that faces the eye, ten away, of a square view of `size` pixels: its point and its normal. */
export const wallPixel = (size: number, x: number, y: number) => ({
  at: [(((x + 0.5) * 2) / size - 1) * 10, (1 - ((y + 0.5) * 2) / size) * 10, -10],
  normal: [0, 0, 1],
})
/** The sine of a sun whose disk is of tangent 0.1. */
export const SINE = 0.1 / Math.hypot(1, 0.1)
