// The tiles of a view of the denoise's proofs under the suns' penumbra, by the shaders' own texts run in JavaScript: the words the
// projection writes of them (`SUN_TILE_WGSL`), and the reach of each sun's penumbra the marks flag them with (`dnPenumbraReach`).
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { pagedShadowSunsEntryWgsl } from '../projection/projectionEntryWgsl.ts'
import { pagedShadowDenoiseMarkWgsl } from './denoiseTilesWgsl.ts'

const PROJECTION = pagedShadowSunsEntryWgsl()
const MARKS = pagedShadowDenoiseMarkWgsl()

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
  held = 1024,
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
        ) => number
        pagedShadowTileNote: (k: number, share: number, reach: number) => void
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
          pagedShadowTileReach: [0, 0, 0, 0],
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
          const reach = distance > 0 ? run.pagedShadowPenumbraReach(k, distance, at, normal) : 0
          run.pagedShadowTileNote(k, share, reach)
        }
      }
      for (const lane of lanes) run.pagedShadowTileStore([tx, ty], lane)
    }
  return words
}

/** The flags the marks give the tiles of the words `words`, of the parameters `dn`: a byte a sun, 0 for a tile left out. */
export function penumbraFlags(words: number[][], dn: { rect: number[] }) {
  const [across, down] = [dn.rect[2], dn.rect[3]].map((side) => ceilDiv(side!, DENOISE_GROUP))
  const flags = new Array<number>(across! * down!)
  for (let gy = 0; gy * DENOISE_GROUP < down!; gy++)
    for (let gx = 0; gx * DENOISE_GROUP < across!; gx++) {
      // A group's own window, filled by its lanes before one reads it.
      const run = shaderRun<{
        dnWindowLoad: (group: number[], lane: number) => void
        dnPenumbraReach: (tile: number[]) => number
      }>(MARKS, ['dnWindowLoad', 'dnPenumbraReach'], {
        dn,
        dnStats: words,
        dnWindow: [],
        dnWindowReach: 0,
      })
      for (let lane = 0; lane < DENOISE_GROUP ** 2; lane++) run.dnWindowLoad([gx, gy], lane)
      for (let lane = 0; lane < DENOISE_GROUP ** 2; lane++) {
        const [x, y] = [lane % DENOISE_GROUP, Math.floor(lane / DENOISE_GROUP)]
        const [tx, ty] = [gx * DENOISE_GROUP + x, gy * DENOISE_GROUP + y]
        if (tx < across! && ty < down!) flags[ty * across! + tx] = run.dnPenumbraReach([x, y])
      }
    }
  return flags
}
