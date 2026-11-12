import {
  ANY_NUMBER as ANY,
  choiceSetting as choice,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  contextReader,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the depth pyramid (`packages/sdk-browser/src/visibility/hiz/`): what the
 * traces read from it, whether its trace layers hold the transparent surfaces, and how the
 * transparent clusters are tested against it. Run-time settings, as `./settingRules.ts` says. The
 * cut's own occlusion (`cutTwoPassOcclusion`, `./cutOptions.ts`) reads the culling layer, which no
 * setting here changes: it is the opaque depth, farthest, in every mode.
 *
 * `hizFullResDepth` is read by the screen probes' trace alone; and
 * `lightGridHizCull`, `lightGridLinkedLists` and `lightGridMaxCulledLightsPerCell` are read by the light grid's pass (`packages/sdk-browser/src/lighting/tiles/`),
 * which reads the culling layer too. The five `hizPrime…` settings belong to the primed pyramid
 * (`packages/sdk-browser/src/frame/render/primeHiz.ts`): a pyramid built before the cut's main
 * pass from a coarse, small draw of the flagged objects, which the main pass tests against when
 * the previous image left none.
 */

/** How a screen trace reads the pyramid: `'reference'`, the closest depth of the opaque image at
 *  each texel's centre, walked mip by mip; `'planes'`, the engine's own, each pixel a plane going
 *  half its slopes' sum nearer and farther at its edge. */
const HIZ_TRACES = ['reference', 'planes'] as const
/** How a transparent cluster is tested against the culling layer: `'finer'`, over up to sixteen
 *  texels a side of a level fine enough to hold the box's rectangle; `'reference'`, over four
 *  texels a side of the lowest level that holds it. */
const HIZ_TRANSPARENT_TESTS = ['finer', 'reference'] as const
/** When the primed pyramid is built: never; `'whenMissing'`, for an image whose view has no
 *  pyramid of the image before (its first, a resize, a cut of the camera); `'always'`, for every
 *  image. */
const HIZ_PRIMES = ['whenMissing', 'always', 'off'] as const

/** What tests a root against the depth pyramid to hide it from the view: 0 nothing (the default), 1 the root boxes' test (`hzbOcclusion`), 2 the
 *  same, forced. */
const HZB_OCCLUSION_MODES: readonly [number, number] = [0, 2]

/** The shifts the primed draw's size takes: the image's size shifted right by one more than the
 *  bias, so a bias from 0 to 30 — a shift is a whole number of bits of a 32-bit word, and the
 *  reference clamps a lower bias to 0. */
const PRIME_SIZE_BIASES: readonly [number, number] = [0, 30]

/** The words a cell of the view's light grid may hold, whole numbers from 1 to 1024: the pool of
 *  the view's grid is its cells times this. */
const MAX_CULLED_LIGHTS_PER_CELL: readonly [number, number] = [1, 1024]

/** The pyramid's settings by field: `hizTrace`, `'reference'` — how the reflections' trace reads
 *  the pyramid —; `hizFoldTransparents`, off — whether the trace layers hold the nearest
 *  transparent surface of each pixel beside the opaque depth —; `hizTransparentTest`, `'finer'` —
 *  how the transparent clusters are tested —; `hizFullResDepth`, on — whether the screen probes' `'reference'` walk goes down to the
 *  full-resolution depth, else it stops at the half-resolution level, the reflections' always going
 *  down —; `lightGridHizCull`, on — whether the light grid leaves empty the cells behind the
 *  farthest depth of their column of the image; `lightGridLinkedLists`, on — whether the cells'
 *  lists are made from chains of links taken from one pool, else each cell has its share of it;
 *  `lightGridMaxCulledLightsPerCell`, 32 — the light entries the view's light grid holds per cell, the
 *  pool being its cells times this, the lights asked past it dropped; `lightGridDebug`, 0 — the view over the image of the lights in each cell of the grid: 0 off,
 *  1 the count in the cell of each pixel's depth, 2 the greatest count of the slices but the last, 3 of all of them —, `lightGridDebugMaxThreshold`, 8 — the count drawn red —,
 *  `lightGridDebugSlice`, -1 — above -1, the one slice the view shows; `hizPrime`, `'off'` — when the primed pyramid is built
 *  —; `hizPrimeSizeBias`, 2 — the primed draw is the image's size shifted right by one more than this —;
 *  `hizPrimeDepthBias`, 1.5 — metres its depth is pushed away from the eye by —; `hizPrimeErrorScale`,
 *  32 — the factor on the cut's pixel error, so the clusters drawn are that much coarser —;
 *  `hizPrimeFarFieldOnly`, on — whether the primed draw holds the objects that set `farField` alone —; the root boxes' test against the
 *  pyramid (`packages/sdk-browser/src/visibility/hzbOcclusion/`) or, with `occlusionQueries`, off, to hardware occlusion queries
 *  (`packages/sdk-browser/src/visibility/hardwareOcclusion/`): `downsampledOcclusionQueries`, off — whether those queries test the boxes against the image's depth reduced to its farthest, half the size on each side —,
 *  `hzbOcclusion`, 0 — 0 off, 1 on, 2 forced —,
 *  `hzbOcclusionNeverTestDistance`, 0 — the metres from the eye within which a root is never tested —,
 *  `hzbOcclusionExpandAmount`, 0 and `hzbOcclusionExpandNewlyAmount`, 0 — the metres a tested box is grown by, every root and a root not tested for a while —,
 *  `hzbOcclusionExpandScreenSpace`, 0 and `hzbOcclusionExpandNewlyScreenSpace`, 0 — the pixels, the same —,
 *  `hzbOcclusionFramesNotTestedToExpand`, 5 and `hzbOcclusionFramesToExpandNewly`, 2 — the frames a root is not tested before it is a new one, and the frames it is then grown for. */
export const HIZ_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    hizTrace: choice('hizTrace', 'reference', HIZ_TRACES),
    hizFoldTransparents: flag('hizFoldTransparents', false),
    hizTransparentTest: choice('hizTransparentTest', 'finer', HIZ_TRANSPARENT_TESTS),
    hizFullResDepth: flag('hizFullResDepth', true),
    lightGridHizCull: flag('lightGridHizCull', true),
    lightGridLinkedLists: flag('lightGridLinkedLists', true),
    lightGridMaxCulledLightsPerCell: integer(
      'lightGridMaxCulledLightsPerCell',
      32,
      MAX_CULLED_LIGHTS_PER_CELL,
    ),
    lightGridDebug: integer('lightGridDebug', 0, [0, 3]),
    lightGridDebugMaxThreshold: integer('lightGridDebugMaxThreshold', 8, [1, 1024]),
    lightGridDebugSlice: integer('lightGridDebugSlice', -1, [-1, 1023]),
    hizPrime: choice('hizPrime', 'off', HIZ_PRIMES),
    hizPrimeSizeBias: integer('hizPrimeSizeBias', 2, PRIME_SIZE_BIASES),
    hizPrimeDepthBias: number('hizPrimeDepthBias', 1.5, ANY),
    hizPrimeErrorScale: number('hizPrimeErrorScale', 32, ANY),
    hizPrimeFarFieldOnly: flag('hizPrimeFarFieldOnly', true),
    occlusionQueries: flag('occlusionQueries', false),
    downsampledOcclusionQueries: flag('downsampledOcclusionQueries', false),
    hzbOcclusion: integer('hzbOcclusion', 0, HZB_OCCLUSION_MODES),
    hzbOcclusionNeverTestDistance: nonNegative('hzbOcclusionNeverTestDistance', 0),
    hzbOcclusionExpandAmount: nonNegative('hzbOcclusionExpandAmount', 0),
    hzbOcclusionExpandNewlyAmount: nonNegative('hzbOcclusionExpandNewlyAmount', 0),
    hzbOcclusionExpandScreenSpace: nonNegative('hzbOcclusionExpandScreenSpace', 0),
    hzbOcclusionExpandNewlyScreenSpace: nonNegative('hzbOcclusionExpandNewlyScreenSpace', 0),
    hzbOcclusionFramesNotTestedToExpand: integer(
      'hzbOcclusionFramesNotTestedToExpand',
      5,
      [0, 1000000],
    ),
    hzbOcclusionFramesToExpandNewly: integer('hzbOcclusionFramesToExpandNewly', 2, [0, 1000000]),
  }))()
/** The depth pyramid setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readHizSetting = /* @__PURE__ */ contextReader(HIZ_RULES)
/** The field of one setting of the pyramid. */
export type HizField = keyof typeof HIZ_RULES
/** The pyramid's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type HizOptions = SettingOptions<typeof HIZ_RULES>
