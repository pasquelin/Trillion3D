// The screen probes' temporal pass run for one pixel on the shipped text: every read the pixel makes stubbed — its surface, the
// integration's light, this image's occlusion and its neighbourhood, the history reprojected and what it kept —, the words it stores
// caught by texture and read back.

import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { unpackSharedLight } from '../../gpu/core/smallFloatWgsl.ts'
import { SP_ASIDE, SP_BENT_WGSL, spHistory } from './screen/historyWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { temporalShader } from './screen/temporalWgsl.ts'

/** The longest history the pixel's counts are held to. */
export const LONGEST = 10

/** What the pixel reads: the integration's light with the share of it that moves in `w`, this image's occlusion (the open sky's direction
 *  and its amount) with the mean and deviation of its neighbourhood, and what its history kept — its light and occlusion, and its counts
 *  (the light's frames, the fast update, the occlusion's frames) —, none for a pixel with no history; `clamp` the scale of the deviation the
 *  occlusion's history is held to (`screenProbeOcclusionClampScale`, 1 unless named); `range` the lowest and the highest fresh light round the
 *  pixel, then of its rough specular (`spLightRange`), the range from the fresh light to the kept one unless named (none of the rough);
 *  `still` whether the history is a still read (`spReproject`), its counts then holding the images past the longest fourth; `noise` the
 *  image's blue noise at the pixel, a half unless named. */
export type TemporalPixel = {
  fresh: number[]
  occlusion: number[]
  hood: number[][]
  kept?: { light: number[]; occlusion: number[]; counts: number[] }
  clamp?: number
  range?: number[][]
  still?: boolean
  noise?: number
}

/** The words read back: the light of the history word, the amount of its occlusion, the frames its light and its occlusion hold. */
const words = shaderRun<{
  spBentUnpack: (word: number) => number[]
  unpackSharedLight: (word: number) => number[]
  spFramesHeld: (code: number) => number
  spOcclusionFramesHeld: (code: number) => number
  spStillHeld: (code: number) => number
}>(
  wgslModule(SP_BENT_WGSL, unpackSharedLight, spHistory(9, 10, 8)),
  ['spBentUnpack', 'unpackSharedLight', 'spFramesHeld', 'spOcclusionFramesHeld', 'spStillHeld'],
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
    keptDepthOut = {},
    lightIn = {}
  // The marks of the 8 × 8 tiles of the image, and their list.
  const youngMarks = new Array<number>(64).fill(0)
  const youngTiles = { x: 0, y: 0, one: 1, count: 0, entries: [] as number[] }
  const kept = pixel.kept
  const own = pixel.fresh.slice(0, 3),
    held = kept?.light ?? own
  const range = pixel.range ?? [
    own.map((c, k) => Math.min(c, held[k])),
    own.map((c, k) => Math.max(c, held[k])),
    [0, 0, 0],
    [0, 0, 0],
  ]
  const { temporal } = shaderRun<{ temporal: (id: number[], lane: number) => void }>(
    temporalShader(1, [4, 2], true, 1),
    ['temporal'],
    {
      sp: {
        size: [64, 64, 16, 0],
        counts: [LONGEST, 0, 0, 0],
        motion: [0.005, 10, 0.9, 0],
        mode: [0, 0, flags, 0],
        occlusion: [2, 4, 0, pixel.clamp ?? 1],
        frames: [0, 0, 0, 0],
      },
      historyOut,
      shadingOut,
      keptDepthOut,
      youngMarks,
      youngTiles,
      lightIn,
      roughIn: {},
      backIn: {},
      spSurfaceAt: () => ({ lit: true, P: [0, 0, 0], N: [0, 1, 0], z: 0.5, foliage: false }),
      spOcclusionCell: (at: number[]) => ({ cell: at, moved: [0, 0], valid: true }),
      spOcclusionTexel: () => pixel.occlusion,
      spOcclusionHood: () => pixel.hood,
      spReproject: () => ({
        texel: [10, 10],
        weights: [kept ? 1 : 0, 0, 0, 0],
        codes: [0, 0, 0, 0],
        still: pixel.still ?? false,
      }),
      spKeptOf: () => ({
        light: kept?.light ?? [0, 0, 0],
        rough: [0, 0, 0],
        back: [0, 0, 0],
        occlusion: kept?.occlusion ?? [0, 0, 0, 0],
        held: kept ? 1 : 0,
      }),
      spHistoryKept: () => [0, 1, 2, 3].map((k) => kept?.counts[k] ?? 0),
      spLightRange: () => range,
      blueNoiseScalar: () => pixel.noise ?? 0.5,
      textureLoad: (texture: object) => (texture === lightIn ? pixel.fresh : [0, 0, 0, 0]),
      textureStore: (texture: object, _at: number[], value: number[]) =>
        void stores.set(texture, value),
    },
  )
  temporal([10, 10, 0], 0)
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
    light: words.unpackSharedLight(word[0]),
    occlusion: words.spBentUnpack(word[3])[3],
    frames: words.spFramesHeld(shading[1]),
    occlusionFrames: words.spOcclusionFramesHeld(shading[1]),
    still: words.spStillHeld(shading[1]),
  }
}
