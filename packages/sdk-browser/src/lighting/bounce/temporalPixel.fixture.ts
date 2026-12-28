// The view probes' temporal pass run for one pixel on the shipped text: every read the pixel makes stubbed — its surface, the
// integration's light, this image's occlusion and its neighbourhood, the history reprojected and what it kept —, the words it stores
// caught by texture and read back.

import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import { SP_ASIDE, SP_BENT_WGSL, spHistory } from './screen/historyWgsl.ts'
import { VIEW_PROBE_FLAGS as F } from './screen/viewProbeLayout.ts'
import { temporalShader } from '../../modules/bounce/kit.fixture.ts'

/** The longest history the pixel's counts are held to. */
export const LONGEST = 10

/** What the pixel reads: the integration's light with the share of it that moves in `w` (zero: it read no probe), its rough specular
 *  and its back (none unless named), whether the probes only estimated it (`noise` -1; 0 unless named), this image's occlusion (the
 *  open sky's direction and its amount) with the mean and deviation of its neighbourhood, and what its history kept — its light, rough
 *  specular and back (none unless named) and occlusion, its counts (the light's frames, the share that moved, the occlusion's frames) —,
 *  none for a pixel with no history; `clamp` the scale of the deviation the occlusion's history is held to
 *  (`viewProbeOcclusionClampScale`, 1 unless named). */
export type TemporalPixel = {
  fresh: number[]
  rough?: number[]
  back?: number[]
  noise?: number
  occlusion: number[]
  hood: number[][]
  kept?: {
    light: number[]
    rough?: number[]
    back?: number[]
    occlusion: number[]
    counts: number[]
  }
  clamp?: number
}

/** The words read back: the light of the history word, the amount of its occlusion, the frames its light and its occlusion hold, the mean
 *  and the deviation of the occlusion's neighbourhood kept beside them. */
const words = shaderRun<{
  spBentUnpack: (word: number) => number[]
  unpackLight: (word: number) => number[]
  spFramesHeld: (code: number) => number
  spOcclusionFramesHeld: (code: number) => number
  spHoodMeanHeld: (code: number) => number
  spDeviationHeld: (code: number) => number
  spFastHeld: (code: number) => number
}>(
  wgslModule(SP_BENT_WGSL, unpackLight, spHistory(9, 10, 8)),
  [
    'spBentUnpack',
    'unpackLight',
    'spFramesHeld',
    'spOcclusionFramesHeld',
    'spHoodMeanHeld',
    'spDeviationHeld',
    'spFastHeld',
  ],
  { sp: { counts: [LONGEST, 0, 0, 0] } },
)

/** The temporal pass of the pixel (10, 10) of a 64 by 64 image whose occlusion is searched at its size with its bent normal and blended in
 *  time, its young history's words held (`flags` the parameters' flags), every read of it stubbed as `pixel` says: what it stores, by texture, the young tiles it lists and
 *  marks, and the words read back. */
export function temporalPixel(
  pixel: TemporalPixel,
  flags = F.temporal | F.occlusion | F.occlusionTemporal | F.youngHistory,
) {
  const stores = new Map<object, number[]>()
  const historyOut = {},
    shadingOut = {},
    keptDepthOut = {}
  // The marks of the 8 × 8 tiles of the image, and their list.
  const youngMarks = new Array<number>(64).fill(0)
  const youngTiles = { x: 0, y: 0, one: 1, count: 0, entries: [] as number[] }
  const kept = pixel.kept
  // The tile of pixels (1, 1) the pixel lies in, the one the placement listed (`spListPixelTiles`): the workgroup its first.
  const pixelTiles = { x: 1, y: 1, one: 1, count: 1, entries: [1 | (1 << 16)] }
  const { temporal } = shaderRun<{
    temporal: (group: number[], groups: number[], inGroup: number[], lane: number) => void
  }>(temporalShader(1, [4, 2], true, 1), ['temporal'], {
    sp: {
      size: [64, 64, 16, 0],
      counts: [LONGEST, 0, 0, 0],
      motion: [0.005, 10, 0.9, 0],
      mode: [0, 0, flags, 0],
      occlusion: [2, 4, 0, pixel.clamp ?? 1],
      frames: [0, 0, 0, 0],
      // No change of the pre-exposure since the last image: the history as it was kept.
      projection: [1, 1, 0, 0],
    },
    historyOut,
    shadingOut,
    keptDepthOut,
    youngMarks,
    youngTiles,
    pixelTiles,
    spSurfaceAt: () => ({ lit: true, P: [0, 0, 0], N: [0, 1, 0], z: 0.5, foliage: false }),
    // The workgroup's tile of occlusion cells, which the stubbed pick and neighbourhood do not read; the pixel is its one thread.
    spCellPoints: [],
    spCellNormals: [],
    spCellWords: [],
    spOcclusionWord: () => 0,
    hizOpaqueDepth: () => 0.5,
    workgroupBarrier: () => {},
    // Whether a pixel of the workgroup marked its tile: cleared by its first thread, the pixel's.
    spTileMarked: 1,
    spOcclusionCell: (at: number[]) => ({ cell: at, moved: [0, 0], valid: true }),
    spOcclusionTexel: () => pixel.occlusion,
    spOcclusionHood: () => pixel.hood,
    spReproject: () => ({
      texel: [10, 10],
      weights: [kept ? 1 : 0, 0, 0, 0],
      codes: [0, 0, 0, 0],
    }),
    spKeptOf: () => ({
      light: kept?.light ?? [0, 0, 0],
      rough: kept?.rough ?? [0, 0, 0],
      back: kept?.back ?? [0, 0, 0],
      occlusion: kept?.occlusion ?? [0, 0, 0, 0],
      held: kept ? 1 : 0,
    }),
    spHistoryKept: () => kept?.counts ?? [0, 0, 0],
    blueNoiseScalar: () => 0.5,
    // The integration's texel, the pixel's own.
    spFreshOf: () => ({
      light: pixel.fresh,
      rough: pixel.rough ?? [0, 0, 0],
      back: pixel.back ?? [0, 0, 0],
      noise: pixel.noise ?? 0,
    }),
    textureLoad: () => [0, 0, 0, 0],
    textureStore: (texture: object, _at: number[], value: number[]) =>
      void stores.set(texture, value),
  })
  // The pixel (10, 10): the thread (2, 2) of the tile (1, 1).
  temporal([0, 0, 0], [1, 1, 1], [2, 2, 0], 0)
  const word = stores.get(historyOut)!
  const shading = stores.get(shadingOut)!
  return {
    stores,
    word,
    shading,
    /** Whether its words are set aside for the young history's filter: the bit its frames word holds. */
    aside: (shading[1]! & SP_ASIDE) !== 0,
    youngMarks,
    youngTiles,
    light: words.unpackLight(word[0]),
    rough: words.unpackLight(word[1]),
    back: words.unpackLight(word[2]),
    occlusion: words.spBentUnpack(word[3])[3],
    frames: words.spFramesHeld(shading[1]),
    occlusionFrames: words.spOcclusionFramesHeld(shading[1]),
    hoodMean: words.spHoodMeanHeld(shading[1]),
    deviation: words.spDeviationHeld(shading[1]),
    /** The share of the light that moved it holds for the next image. */
    fastHeld: words.spFastHeld(shading[1]),
  }
}

/** The temporal pass of a settled pixel (a fresh light of one at a low weight, a hood that agrees with its occlusion, a history
 *  of `counts` over a light of a half): `temporalPixel` under `flags`. */
export function settledPixel(counts = [LONGEST, 0, LONGEST], flags?: number) {
  return temporalPixel(
    {
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, 0.6],
      hood: [
        [0, 1, 0, 0.6],
        [0.2, 0.2, 0.2, 0.2],
      ],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts },
    },
    flags,
  )
}
