// The tiles of a view of the denoise's proofs under the suns' penumbra, by the shaders' own texts run in JavaScript: the words the
// projection writes of them (`SUN_TILE_WGSL`), and the size of each sun's penumbra the marks flag them with (`dnPenumbraSize`).
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { PENUMBRA_REACH_WGSL, SUN_TILE_WGSL } from '../projection/projectionEntryWgsl.ts'
import { pagedShadowDenoiseMarkWgsl } from './denoiseTilesWgsl.ts'
import { PENUMBRA_SIZE_OCTAVES, PENUMBRA_SIZE_STEPS, PENUMBRA_SUNS } from './denoiseWgsl.ts'

const PROJECTION = wgslModule(PENUMBRA_REACH_WGSL, SUN_TILE_WGSL)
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
        pagedShadowPenumbraOf: (
          k: number,
          at: readonly number[],
          normal: readonly number[],
        ) => { major: number; facing: number }
        pagedShadowTileNote: (k: number, share: number, reach: number, facing: number) => void
        pagedShadowTileStore: (tile: number[], lane: number) => void
      }>(
        PROJECTION,
        [
          'pagedShadowTilesAsked',
          'pagedShadowPenumbraOf',
          'pagedShadowTileNote',
          'pagedShadowTileStore',
        ],
        {
          pagedShadowSunTiles: words,
          pagedShadowView,
          pagedShadowTileLit: 0,
          pagedShadowTileReach: [0, 0, 0, 0],
          pagedShadowTileSize: [0, 0, 0, 0],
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
          const { major, facing } = run.pagedShadowPenumbraOf(k, at, normal)
          const far = Math.max(distance, 0)
          run.pagedShadowTileNote(k, share, far * major, far * facing)
        }
      }
      for (const lane of lanes) run.pagedShadowTileStore([tx, ty], lane)
    }
  return words
}

/** The size the words and the flags keep of a penumbra of `pixels` facing the eye, rounded up to its step. */
export const sizeOf = (pixels: number) =>
  Math.ceil((Math.log2(pixels) + PENUMBRA_SIZE_OCTAVES) * PENUMBRA_SIZE_STEPS - 1e-4)

/** The first word of a tile: its suns' bits of light, and the size of each one's penumbra. */
export const firstWord = (lit: number, sizes: readonly number[]) =>
  sizes.reduce((word, size, k) => (word | (size << (4 + 7 * k))) >>> 0, lit)

/** The suns of a view whose light runs along its eye: no direction in the screen. */
const NO_SUNS = Array.from({ length: PENUMBRA_SUNS }, () => [0, 0, 0, 0])

/** The flags the marks give the tiles of the words `words`, of the parameters `dn`: a byte a sun, 0 for a tile left out; with `whole`, every
 *  sun's whole window read, whatever reach its group holds. */
export function penumbraFlags(
  words: number[][],
  dn: {
    rect: number[]
    suns?: number[][]
    depthMap?: number[]
    row0?: number[]
    row1?: number[]
    scale?: number[]
  },
  whole = false,
) {
  const [across, down] = [dn.rect[2], dn.rect[3]].map((side) => ceilDiv(side!, DENOISE_GROUP))
  const flags = new Array<number>(across! * down!)
  for (let gy = 0; gy * DENOISE_GROUP < down!; gy++)
    for (let gx = 0; gx * DENOISE_GROUP < across!; gx++) {
      const dnWindow: number[][] = []
      // A group's own window, filled by its lanes before one reads it.
      const run = shaderRun<{
        dnWindowLoad: (group: number[], lane: number) => void
        dnPenumbraSize: (tile: number[], at: number[], reaches: number) => number
      }>(MARKS, ['dnWindowLoad', 'dnPenumbraSize'], {
        dn: {
          row0: [1, 0, 0, 0],
          row1: [0, 1, 0, 0],
          depthMap: [0, 0.1, -1, 0],
          scale: [1, 1, 2 / dn.rect[2]!, 2 / dn.rect[3]!],
          ...dn,
          suns: dn.suns ?? NO_SUNS,
        },
        dnStats: words,
        dnWindow,
        dnWindowReach: 0,
      })
      for (let lane = 0; lane < DENOISE_GROUP ** 2; lane++) run.dnWindowLoad([gx, gy], lane)
      // The kernel's own early out: no penumbra in the window of the group, no tile listed.
      const reached = dnWindow.reduce((all, held) => (all | held[1]!) >>> 0, 0)
      for (let lane = 0; lane < DENOISE_GROUP ** 2; lane++) {
        const [x, y] = [lane % DENOISE_GROUP, Math.floor(lane / DENOISE_GROUP)]
        const [tx, ty] = [gx * DENOISE_GROUP + x, gy * DENOISE_GROUP + y]
        if (tx < across! && ty < down!)
          flags[ty * across! + tx] = !reached
            ? 0
            : run.dnPenumbraSize([x, y], [tx, ty], whole ? 0xffffffff : reached)
      }
    }
  return flags
}
