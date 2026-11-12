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
    /** How the reflections' screen trace reads the depth pyramid: 'reference' walks the closest
     *  depth of the opaque image, each texel at its centre, mip by mip; 'planes' reads each pixel
     *  as a plane, half its slopes' sum nearer and farther at its edge, which keeps a hit on a
     *  grazing surface that the centre alone passes over. Takes one of 'reference', 'planes'.
     *  @defaultValue "reference" */
    hizTrace: choice('hizTrace', 'reference', HIZ_TRACES),
    /** Whether the trace layers of the pyramid hold, beside the opaque depth, the nearest
     *  transparent surface of each pixel, so that a ray stops at glass; off by default, the traces
     *  read the opaque depth alone. @defaultValue false */
    hizFoldTransparents: flag('hizFoldTransparents', false),
    /** How a transparent cluster is tested against the opaque depth already drawn: 'finer' reads up
     *  to sixteen texels a side of a level fine enough to hold its rectangle (the half-resolution
     *  mip at the finest) and rejects the clusters wholly behind it; 'reference' reads four texels
     *  a side of the lowest level that holds it. Takes one of 'finer', 'reference'. @defaultValue
     *  "finer" */
    hizTransparentTest: choice('hizTransparentTest', 'finer', HIZ_TRANSPARENT_TESTS),
    /** Whether the screen probes' 'reference' screen trace goes down to the full-resolution depth,
     *  which is more accurate and adds incoherency to the inner loop (true, the default), or stops
     *  at the half-resolution level of the pyramid, a texel there taking the closest depth of its 2
     *  × 2 pixels, a little farther at the start of the ray. @defaultValue true */
    hizFullResDepth: flag('hizFullResDepth', true),
    /** Whether the light grid leaves empty the cells no pixel can read: those whose nearest face is
     *  behind the farthest depth of the opaque image in their 64-pixel column (read from the depth
     *  pyramid the image built, with the margin the fog volume reads the lists behind a surface
     *  with), and ends every light's run at the cell that holds that depth. true by default; false
     *  lists every cell the lights reach. @defaultValue true */
    lightGridHizCull: flag('lightGridHizCull', true),
    /** Whether the light grid makes the lists of its cells from chains of links taken from one
     *  shared pool: each light a cell takes asks the next link of the pool, the chains are then
     *  written out as contiguous lists in light order, and the number of lights per cell is no
     *  longer limited, only the pool as a whole (true, the default). false gives each cell its own
     *  share of the pool, lightGridMaxCulledLightsPerCell words, and keeps its first lights up to
     *  it. @defaultValue true */
    lightGridLinkedLists: flag('lightGridLinkedLists', true),
    /** The light entries the view's light grid holds for each of its cells (32 by default, from 1
     *  to 1024): the grid's pool is its cells times this. Takes a whole number from 1 to 1024.
     *  @defaultValue 32 */
    lightGridMaxCulledLightsPerCell: integer(
      'lightGridMaxCulledLightsPerCell',
      32,
      MAX_CULLED_LIGHTS_PER_CELL,
    ),
    /** Which view of the light grid is drawn over the image, a whole number from 0 to 3: 0 off (the
     *  default), 1 the number of lights in the grid cell of each pixel depth, 2 the greatest number
     *  over the slices of the cell column but the last, 3 over all the slices; each cell in a heat
     *  colour from blue to red with its count written, its borders in grey. Takes a whole number
     *  from 0 to 3. @defaultValue 0 */
    lightGridDebug: integer('lightGridDebug', 0, [0, 3]),
    /** The number of lights drawn red by the light grid view (lightGridDebug), a whole number from
     *  1 to 1024; 8 by default. Takes a whole number from 1 to 1024. @defaultValue 8 */
    lightGridDebugMaxThreshold: integer('lightGridDebugMaxThreshold', 8, [1, 1024]),
    /** The one depth slice of the light grid that its view (lightGridDebug) shows, a whole number
     *  from 0 to 1023, read no higher than the last slice; -1, the default, shows the slice of each
     *  pixel depth or the greatest count over the slices. Takes a whole number from -1 to 1023.
     *  @defaultValue -1 */
    lightGridDebugSlice: integer('lightGridDebugSlice', -1, [-1, 1023]),
    /** When a view builds a primed depth pyramid before its cut's main pass, from a small, coarse
     *  draw of its objects, for the main pass to test against: 'off', the default, never;
     *  'whenMissing', for an image whose view has no pyramid of the image before — its first, one
     *  after a resize, one after a cut of the camera —; 'always', for every image, the previous
     *  image's pyramid being left aside. Takes one of 'whenMissing', 'always', 'off'. @defaultValue
     *  "off" */
    hizPrime: choice('hizPrime', 'off', HIZ_PRIMES),
    /** How much smaller than the image the primed draw is: its width and height are the image's
     *  shifted right by one more than this, 2 by default, so an eighth of the image's, never under
     *  one pixel. Takes a whole number from 0 to 30. @defaultValue 2 */
    hizPrimeSizeBias: integer('hizPrimeSizeBias', 2, PRIME_SIZE_BIASES),
    /** Metres the primed depth is pushed away from the eye by before it is reduced into the
     *  pyramid, 1.5 by default: the coarse draw is then never in front of the image's own surfaces,
     *  so what the pyramid hides stays hidden in the image. @defaultValue 1.5 */
    hizPrimeDepthBias: number('hizPrimeDepthBias', 1.5, ANY),
    /** The factor on the cut's pixel error for the primed draw, 32 by default: the clusters drawn
     *  are that much coarser than the image's own. @defaultValue 32 */
    hizPrimeErrorScale: number('hizPrimeErrorScale', 32, ANY),
    /** Whether the primed draw holds the objects that set farField alone (true, the default), or
     *  every object of the view. @defaultValue true */
    hizPrimeFarFieldOnly: flag('hizPrimeFarFieldOnly', true),
    /** Whether the main view hides the objects the depth it drew already hides, by hardware
     *  occlusion queries: off by default. @defaultValue false */
    occlusionQueries: flag('occlusionQueries', false),
    /** Whether the hardware occlusion queries (occlusionQueries) test the boxes against a smaller
     *  copy of the depth the image drew: off by default. @defaultValue false */
    downsampledOcclusionQueries: flag('downsampledOcclusionQueries', false),
    /** Whether the main view hides the objects the depth it drew already hides: 0, the default,
     *  none; 1, each object's world box is projected and tested against the farthest depth of the
     *  pyramid every image, the verdicts come back a few images late, and an object found behind
     *  the depth is left out of the next images' cut until a test finds it in front again; 2, the
     *  same, forced. Takes a whole number from 0 to 2. @defaultValue 0 */
    hzbOcclusion: integer('hzbOcclusion', 0, HZB_OCCLUSION_MODES),
    /** Metres from the eye within which an object is never tested, 0 by default (none). Takes a
     *  finite number of at least 0. @defaultValue 0 */
    hzbOcclusionNeverTestDistance: nonNegative('hzbOcclusionNeverTestDistance', 0),
    /** Metres every tested box is grown by on each side before it is projected, 0 by default; the
     *  larger, the fewer the objects hidden and the fewer the objects that show late. Takes a
     *  finite number of at least 0. @defaultValue 0 */
    hzbOcclusionExpandAmount: nonNegative('hzbOcclusionExpandAmount', 0),
    /** Metres an object not tested for hzbOcclusionFramesNotTestedToExpand images has its box grown
     *  by, beside hzbOcclusionExpandAmount, for the next hzbOcclusionFramesToExpandNewly images it
     *  is tested, 0 by default. Takes a finite number of at least 0. @defaultValue 0 */
    hzbOcclusionExpandNewlyAmount: nonNegative('hzbOcclusionExpandNewlyAmount', 0),
    /** Pixels every tested box is grown by on each side in the screen, 0 by default, applied after
     *  hzbOcclusionExpandAmount. Takes a finite number of at least 0. @defaultValue 0 */
    hzbOcclusionExpandScreenSpace: nonNegative('hzbOcclusionExpandScreenSpace', 0),
    /** Pixels an object not tested for hzbOcclusionFramesNotTestedToExpand images has its box grown
     *  by in the screen, beside hzbOcclusionExpandScreenSpace, for the next
     *  hzbOcclusionFramesToExpandNewly images it is tested, 0 by default. Takes a finite number of
     *  at least 0. @defaultValue 0 */
    hzbOcclusionExpandNewlyScreenSpace: nonNegative('hzbOcclusionExpandNewlyScreenSpace', 0),
    /** The images an object goes untested (outside the view, or within
     *  hzbOcclusionNeverTestDistance) before it counts as newly tested and has its box grown by the
     *  newly amounts, 5 by default. Takes a whole number from 0 to 1000000. @defaultValue 5 */
    hzbOcclusionFramesNotTestedToExpand: integer(
      'hzbOcclusionFramesNotTestedToExpand',
      5,
      [0, 1000000],
    ),
    /** The images a newly tested object has its box grown by the newly amounts, 2 by default. Takes
     *  a whole number from 0 to 1000000. @defaultValue 2 */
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
