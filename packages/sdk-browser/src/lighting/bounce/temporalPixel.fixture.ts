// The screen probes' temporal pass run for one pixel on the shipped text: every read the pixel makes stubbed — its surface, the
// integration's light, this image's occlusion and its neighbourhood, the history reprojected and what it kept, its light's short memory
// among it —, the words it stores caught by texture and read back.

import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { SRGB_LUMINANCE } from '../../../../math/src/color/color.ts'
import { unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import { SP_ASIDE, SP_BENT_WGSL, SP_HOLD_SHIFT, spHistory } from './screen/historyWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { temporalShader } from './screen/temporalWgsl.ts'

/** The longest history the pixel's counts are held to. */
export const LONGEST = 10

/** What the pixel reads: the integration's light with the share of it that moves in `w`, the relative deviation of the four probes it read
 *  (`noise`, 1 unless named: no change of its light is ever seen; -1 a light the probes only estimated), this image's occlusion (the
 *  open sky's direction and its amount) with the mean and deviation of its neighbourhood, and what its history kept — its light and
 *  occlusion, its counts (the light's frames, the fast
 *  update, the occlusion's frames), the images its light is still held for after the fast update and its light's short memory (`short`: the
 *  luminance the last image read and its noise; unless named, its own light's luminance with a noise of 1) —, none for a pixel with no
 *  history; `around` the integration's light at a texel round the pixel's (its own unless named); `pre` the box's pre-blur near what
 *  moves (its light, its deviation, its occlusion — the pixel's own with a deviation of one unless named, a box that holds anything —, the
 *  weight it holds: none unless named, so that the fast update's law holds), `wide` the value's where the history is cut, and the one a
 *  pixel with no history starts from (`pre` unless named); `clamp` the scale of the deviation the occlusion's history is held to (`screenProbeOcclusionClampScale`, 1 unless named). */
export type TemporalPixel = {
  fresh: number[]
  noise?: number
  pre?: PreBlur
  wide?: PreBlur
  occlusion: number[]
  hood: number[][]
  kept?: { light: number[]; occlusion: number[]; counts: number[]; hold?: number; short?: number[] }
  around?: (texel: number[]) => number[]
  clamp?: number
  /** The share of its light the probes round it found come (above none) or gone (below) where their rays meet what moves (`spMovedShare`),
   *  none unless named. */
  moved?: number[]
}

/** A pre-blur the pass reads: its light, its deviation, its occlusion and the occlusion's deviation, the weight it holds and the
 *  effective count of its samples (the weight it holds unless named: neighbours of a weight of one each). */
type PreBlur = {
  light: number[]
  deviation?: number[]
  occlusion?: number[]
  occlusionDeviation?: number[]
  support?: number
  count?: number
}

/** The luminance of a light, the shaders' weights. */
export const luminanceOf = (c: number[]) =>
  SRGB_LUMINANCE[0] * c[0]! + SRGB_LUMINANCE[1] * c[1]! + SRGB_LUMINANCE[2] * c[2]!

/** A half float's sixteen bits, its value. */
const half = (bits: number) => {
  const exponent = (bits >> 10) & 31,
    mantissa = bits & 1023
  const magnitude =
    exponent === 0 ? mantissa * 2 ** -24 : (1 + mantissa / 1024) * 2 ** (exponent - 15)
  return bits & 0x8000 ? -magnitude : magnitude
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
    keptDepthOut = {},
    shortOut = {}
  // The marks of the 8 × 8 tiles of the image, and their list.
  const youngMarks = new Array<number>(64).fill(0)
  const youngTiles = { x: 0, y: 0, one: 1, count: 0, entries: [] as number[] }
  const kept = pixel.kept
  let preBlurred = false
  let movedAsked = false
  const asked: { own: number[]; stop: number[]; radius: number; taps: number }[] = []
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
      shortOut,
      youngMarks,
      youngTiles,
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
        rough: [0, 0, 0],
        back: [0, 0, 0],
        occlusion: kept?.occlusion ?? [0, 0, 0, 0],
        memory: kept ? (kept.short ?? [luminanceOf(kept.light), 1]) : [0, 0],
        held: kept ? 1 : 0,
      }),
      spHistoryKept: () => [...(kept?.counts ?? [0, 0, 0]), kept?.hold ?? 0],
      spMovedShare: () => {
        movedAsked = true
        return pixel.moved ?? [0, 0, 0]
      },
      blueNoiseScalar: () => 0.5,
      // The integration's texel: the pixel's own, or one round it.
      spFreshOf: (at: number[]) => ({
        light: at[0] === 10 && at[1] === 10 ? pixel.fresh : (pixel.around?.(at) ?? pixel.fresh),
        rough: [0, 0, 0],
        back: [0, 0, 0],
        noise: pixel.noise ?? 1,
      }),
      // The pre-blurs: what the pixel names, none else — the box's of eight taps, the value's of more —; what the pass asked (the pixel's
      // own occlusion, the stop, the radius and the taps) is kept.
      spPreBlur: (
        _at: unknown,
        _s: unknown,
        _fresh: unknown,
        ownOcclusion: number[],
        _occluded: unknown,
        stop: number[],
        radius: number,
        taps: number,
      ) => {
        preBlurred = true
        asked.push({ own: ownOcclusion, stop, radius, taps })
        const pre = taps > 8 ? (pixel.wide ?? pixel.pre) : pixel.pre
        const support = pre ? (pre.support ?? 9) : 0
        return {
          light: pre?.light ?? [0, 0, 0],
          rough: [0, 0, 0],
          back: [0, 0, 0],
          deviation: pre?.deviation ?? [0, 0, 0],
          roughDeviation: [0, 0, 0],
          occlusion: pre?.occlusion ?? pixel.occlusion,
          occlusionDeviation: pre?.occlusionDeviation ?? [1, 1, 1, 1],
          support,
          count: pre?.count ?? support,
        }
      },
      textureLoad: () => [0, 0, 0, 0],
      textureStore: (texture: object, _at: number[], value: number[]) =>
        void stores.set(texture, value),
    },
  )
  temporal([10, 10, 0], 0)
  const word = stores.get(historyOut)!
  const shading = stores.get(shadingOut)!
  const memory = stores.get(shortOut)![0]!
  return {
    stores,
    word,
    shading,
    /** Whether its words are set aside for the young history's filter: the bit its frames word holds. */
    aside: (shading[1]! & SP_ASIDE) !== 0,
    youngMarks,
    youngTiles,
    light: words.unpackLight(word[0]),
    occlusion: words.spBentUnpack(word[3])[3],
    frames: words.spFramesHeld(shading[1]),
    occlusionFrames: words.spOcclusionFramesHeld(shading[1]),
    hoodMean: words.spHoodMeanHeld(shading[1]),
    deviation: words.spDeviationHeld(shading[1]),
    /** The fast update's amount it holds for the next image, and the images its light is still held for after it. */
    fastHeld: words.spFastHeld(shading[1]),
    hold: shading[1]! >>> SP_HOLD_SHIFT,
    /** Whether the pass pre-blurred the pixel's fresh light (near what moves, or where it holds no history). */
    preBlurred,
    /** Whether the pass asked the share of the pixel's light that moved (`spMovedShare`). */
    movedAsked,
    /** What it asked of each pre-blur: the stop of its neighbours' occlusion, the radius, the taps. */
    asked,
    /** The light's short memory it leaves the next image: the luminance it read and the noise. */
    memory: [half(memory & 0xffff), half(memory >>> 16)],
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
