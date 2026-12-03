import { nextPow2 } from '../../../../../math/src/scalar/integers.ts'
import { fieldLayout, vec4Array } from '../../../gpu/core/fieldLayout.ts'
import { IMPRINT_TILE_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import { PRIORITY_HISTOGRAM_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import { IMPRINT_PAGE_WORDS } from '../../../../../sdk-core/src/lighting/surfaceAtlas/pageRecords.ts'
import type { AtlasFormat } from '../../lightPattern/renderWgsl.ts'

/**
 * WHAT THE SURFACE ATLAS'S LIGHTING PASSES AND THEIR HOST AGREE ON: the numbers an image gives every kernel
 * (`LIGHTING_PARAMS`, one uniform written once an image) and the words of the update context's buffer, which
 * the kernels that choose the tiles to light write and every kernel after them reads.
 *
 * THE CONTEXT BUFFER. Header words first: for each of its lists — the two queues (`CONTEXT_LISTS`) of each of the two
 * updates (`LIGHTING_CONTEXTS`, the direct light and the radiosity), the list of a queue of an update `update + 2 · queue` — a
 * histogram of the tiles each priority bucket holds and the cut (the last bucket listed and the tiles of it that fit; the cut's
 * bucket is cut by index, `contextCut`, from the tiles of each block of pages by bucket and the cut it names); for each update
 * the tiles given out (two words an update, the first alone is used: both its queues give out of it), the pages listed and the
 * tiles listed (the tiles the pages are cut into); the radiosity's tiles and the arguments of the dispatches that follow the
 * lists, `args`, four words each: a group a tile of the direct and of the indirect list, the radiosity's traces and its probes
 * (a thread each) and a group of 64 shadow traces. The lists come after the header: the tiles of each update, a tile one word —
 * its page in the low 24 bits, its tile along x and y in four bits each —, the radiosity's tiles — the page in 22 bits, then 5
 * bits each of the probe's tile along x and y — and the pages of each update, a page one word.
 */

/** The blocks of page indices the cut is looked for in: a block holds `2 ** shift` pages, the shift the least that makes `CUT_BLOCKS` blocks hold every page. */
export const CUT_BLOCKS = 64

/** The lists of the header: the two queues each update's pages are chosen in, each its own histogram, budget and cut
 *  (`contextWgsl.ts`) — queue 0 the pages whose imprint stood still since their last update of it, queue 1 those whose imprint moved
 *  since (`IMPRINT_MOVED_WORD`), chosen first within half the update's budget, or what the still pages leave of it where that is
 *  more —, of the two updates: the list of a queue of an update is `update + 2 · queue`. */
export const CONTEXT_LISTS = 4

/** The words of the header and where each part begins. */
export const CONTEXT_AT = {
  histogram: 0,
  maxBucket: 64,
  allocated: 72,
  listed: 76,
  radiosityTiles: 78,
  pagesListed: 80,
  args: 84,
  /** The tiles of the pages by block of indices and priority bucket, for each list (`CUT_BLOCKS` blocks of `PRIORITY_HISTOGRAM_SIZE` buckets: `contextHistogram`
   *  writes them, `contextCut` reads them), then the cut of each list. */
  blockHistogram: 116,
  cut: 116 + CONTEXT_LISTS * CUT_BLOCKS * PRIORITY_HISTOGRAM_SIZE,
} as const

/** The pages of a block `contextCut` works at once: its lanes keep their tiles in workgroup memory. */
export const CUT_CHUNK = 2048

/** No cut: every page of the bucket the budget ends in fits. */
export const CUT_NONE = 0xffffffff

/** The dispatch arguments of the header, in slots of 4 words from `CONTEXT_AT.args`: a group a tile of each list (the
 *  direct list's also the shadow masks'), the radiosity's traces and its probes (a thread each) and a group of 64
 *  shadow traces of the image. */
export const CONTEXT_ARGS = {
  directTiles: 0,
  indirectTiles: 1,
  traces: 2,
  probes: 3,
  shadowTraces: 4,
} as const

/** The words of the buffer of the dispatch arguments that cut each update's pages into tiles, a slot of 4 words an update
 *  (`LIGHTING_CONTEXTS`): the cut writes the context, and a dispatch cannot take its size from a buffer it writes. */
export const PAGE_ARGS_SLOT_WORDS = 4
export const PAGE_ARGS_WORDS = 2 * PAGE_ARGS_SLOT_WORDS

/** The words of the header: what a clear of the context writes. */
export const CONTEXT_HEADER_WORDS = CONTEXT_AT.cut + CONTEXT_LISTS

/** Where the lists begin and the words the buffer holds, for lists of the given capacities in tiles. A listed page has
 *  at least a tile, so each page list holds no more pages than its update has tiles. */
export function contextLayout(directTiles: number, indirectTiles: number, radiosityTiles: number) {
  const directAt = CONTEXT_HEADER_WORDS
  const indirectAt = directAt + directTiles
  const radiosityAt = indirectAt + indirectTiles
  const directPagesAt = radiosityAt + radiosityTiles
  const indirectPagesAt = directPagesAt + directTiles
  return {
    directAt,
    indirectAt,
    radiosityAt,
    directPagesAt,
    indirectPagesAt,
    words: indirectPagesAt + indirectTiles,
  }
}

/** The words of a page's record (`pageRecords.ts`) that hold the lighting's own state: the image of the last
 *  direct and the last indirect update (`lastUpdate`, two words) and the number of each (`temporal`, two words). */
export const PAGE_LIGHTING = {
  lastUpdate: IMPRINT_PAGE_WORDS - 4,
  temporal: IMPRINT_PAGE_WORDS - 2,
} as const

/**
 * THE LIGHT TILES of the direct update: a light tile is a tile of the update's list and one of the lights it keeps. The cull of
 * the lights (`cullWgsl.ts`) appends them to a list as it picks them, and a tile's own are found again by its offset and count
 * in `imprintTileOffsets` (two words a tile of the list). Each lies in a slot by its light: a point light, a spot and a rectangle
 * each its own slot — the batchable types, `BATCHABLE_LIGHT_TYPES`, where `LIGHTING_FLAG.lightTilesPerType` is on — and any
 * other (a sun, a light whose function the atlas holds no slot of, every light with the flag off) the slot of its rank after
 * them. The counters (`lightTileCountsWords`) hold the light tiles given out and the entries given out in the lists of the tiles
 * (`LIGHT_TILE_COUNTS`), then, for each slot, the light tiles the cull gave it, the ones the compaction has placed so far and the
 * place its tiles begin at in the compacted list — the slots of the lights first, then the types'. The compacted list
 * (`compactedLightTiles`) holds the tiles of a slot one after the other: its entry is the tile's page and tile word as the update's
 * list holds it, then the light's word (`TILE_LIGHT_RANK_BITS` of rank, `TILE_LIGHT_STANDALONE` over it); the list of each
 * tile (`imprintTileLights`) holds, in the order the cull picked them, the light's word and the place of the light tile in the
 * compacted list, which is the index of its shadow mask. The arguments of the dispatches (`lightTileArgsWords`, three words an
 * entry) are those of the compaction, of the slots of the lights together and of each slot.
 */
export const BATCHABLE_LIGHT_TYPES = 3
/** The words of a light tile in the lists the cull and the compaction make. */
export const LIGHT_TILE_WORDS = 2
/** The words of a tile in `imprintTileOffsets`: where its lights begin in the list of the tiles' lights, and how many it keeps. */
export const IMPRINT_TILE_OFFSET_WORDS = 2
/** The counters before the slots' in the counters' buffer. */
export const LIGHT_TILE_COUNTS = { allocator: 0, imprintTileAllocator: 1, head: 2 } as const
/** The slots a scene of `lights` lights needs, raised to a power of two: the batchable types' and a slot a light. */
export const lightSlotsOf = (lights: number) => nextPow2(BATCHABLE_LIGHT_TYPES + lights)
/** The words of the counters' buffer for `slots` slots: the three arrays of counters follow the head. */
export const lightTileCountsWords = (slots: number) => LIGHT_TILE_COUNTS.head + 3 * slots
/** The entries of the dispatch arguments before the slots': the compaction's, and the slots of the lights together. */
export const LIGHT_TILE_ARGS = { compaction: 0, lights: 1, slots: 2 } as const
export const LIGHT_TILE_ARGS_WORDS = 3
/** The words of the buffer of the dispatch arguments for `slots` slots. */
export const lightTileArgsWords = (slots: number) =>
  LIGHT_TILE_ARGS_WORDS * (LIGHT_TILE_ARGS.slots + slots)

/**
 * THE SHADOW MASKS of the direct light. A tile of 8 × 8 texels keeps, for each light it is lit by, a mask of
 * `shadowMaskOf(format).tileWords` words: a texel is a byte (`'grey'`) — the light's factor on 7 bits (the light pattern and
 * the clouds' shade, then the ray's answer) — or, with the light patterns' coloured atlas (`'colour'`), two bytes — the factor of
 * each of its three colour channels on 5 bits —; the top bit of the byte or the two bytes says whether the texel is settled. The texels whose mask is not
 * settled are listed as shadow traces: one word each after the count that opens the buffer, the light tile in the low
 * `SHADOW_TRACE.lightTileBits`, then the texel along x and along y in 3 bits each and the downsample
 * level in the bits above. The light tiles are the compacted ones (`LIGHT_TILE_WORDS` words each: the tile's page and tile
 * word as the update's list holds it, the light's rank), so that a trace finds its texel from its light tile alone. The tiles of the physical atlas keep, a
 * word of 256 lights a light's bit, whether every texel of the tile saw the light, or none did, at its last
 * update (`SHADOW_FACTOR_TILE_WORDS` words a tile).
 */
export const SHADOW_TEXELS = IMPRINT_TILE_SIZE * IMPRINT_TILE_SIZE
const TRACE_COORD_BITS = Math.log2(IMPRINT_TILE_SIZE)
const TRACE_LIGHT_TILE_BITS = 24
const TRACE_DOWNSAMPLE_BITS = 2
/** The bits a texel's mask takes: 8 in the grey format, 16 in the colour one. */
const RAY_BITS = { grey: 8, colour: 16 } as const satisfies Record<AtlasFormat, number>
/** The shape of a mask in `format`: the bits of a texel, those of its factor (all but the one that says it is settled) and the
 *  words of a tile's mask. */
export const shadowMaskOf = (format: AtlasFormat) => {
  const rayBits = RAY_BITS[format]
  return {
    rayBits,
    factorBits: rayBits - 1,
    tileWords: (SHADOW_TEXELS * rayBits) / 32,
  }
}
/** The quads of four texels a tile holds. */
export const SHADOW_QUADS = SHADOW_TEXELS / 4
export const SHADOW_TRACE = {
  least: 1024,
  lightTileBits: TRACE_LIGHT_TILE_BITS,
  /** Where the texel along x and along y and the downsample level begin in a trace word. */
  xShift: TRACE_LIGHT_TILE_BITS,
  yShift: TRACE_LIGHT_TILE_BITS + TRACE_COORD_BITS,
  downsampleShift: TRACE_LIGHT_TILE_BITS + 2 * TRACE_COORD_BITS,
  /** The masks of a texel's coordinate, of the coordinate of the first texel of its quad, and of the downsample level. */
  coordMask: IMPRINT_TILE_SIZE - 1,
  quadMask: IMPRINT_TILE_SIZE - 2,
  downsampleMask: 2 ** TRACE_DOWNSAMPLE_BITS - 1,
} as const
export const SHADOW_FACTOR_TILE_WORDS = 8

/**
 * THE LIGHT PATTERNS THAT HOLD NO SLOT OF THE ATLAS, which the masks evaluate in their own program (`standaloneMaskWgsl.ts`): a light
 * that wears one the atlas does not hold (the atlas is off, or the cache is not among its readers, or a limit left the light
 * out) is marked in the word that names it in its tile's list, the top bit, over the rank in its low `TILE_LIGHT_RANK_BITS`.
 * The masks of the tiles that keep such a light are made by the program of its material, a dispatch over its slot, and the
 * program of every other light leaves them alone.
 */
export const TILE_LIGHT_RANK_BITS = 14
/** The bits a light's place among its tile's lights takes in a culled light tile's word, after the rank: 8, the most a tile's texels pick (64 texels of 4 samples). */
export const TILE_LIGHT_PLACE_BITS = 8
export const TILE_LIGHT_STANDALONE = 2 ** 31

/** The words of each buffer the shadows keep for `lightTiles` light tiles (a tile of the direct list's, a
 *  light of its), their masks in `format`: what they are made at and what the device must hold. The masks are
 *  `shadowMaskOf(format).tileWords` a light tile; the traces are one word for each texel of each, at least
 *  `SHADOW_TRACE.least`, after the count. */
export const tracedShadowWords = (lightTiles: number, format: AtlasFormat) => ({
  masks: lightTiles * shadowMaskOf(format).tileWords,
  traces: 1 + Math.max(SHADOW_TEXELS * lightTiles, SHADOW_TRACE.least),
})
/** The words of the factor atlas of a physical atlas of `side` texels. */
export const shadowFactorWords = (side: number) =>
  (side / IMPRINT_TILE_SIZE) ** 2 * SHADOW_FACTOR_TILE_WORDS

/** The bits of the parameters' flags. */
export const LIGHTING_FLAG = {
  direct: 1,
  radiosity: 2,
  prioritizeFrustum: 4,
  filter: 8,
  temporal: 16,
  planeWeighting: 32,
  historyValid: 64,
  freezeUpdateFrame: 128,
  adaptiveShadowTracing: 256,
  forceTwoSided: 512,
  feedback: 1024,
  cullToTileDepthRange: 2048,
  probeOcclusion: 4096,
  lightTilesPerType: 8192,
  stochastic: 16384,
  stochasticTemporal: 32768,
  stochasticHistory: 65536,
  fieldShadows: 131072,
} as const

/** How a radiosity ray through the scene's triangles avoids the geometry it starts on, the setting
 *  `surfaceAtlasHardwareRayTracingAvoidSelfIntersections` as it is: the back faces of the primitives that are not two-sided
 *  culled, the ray traced again from past a near back face or two-sided hit, or such hits passed as the ray travels — and 3,
 *  the best the traversal allows, passes them too, the scene trace's traversal being inline. */
export const SELF_INTERSECTION = { cull: 0, retrace: 1, skip: 2 } as const

/** The parameters of an image's lighting passes: the atlas and the pages, the update clock, the lists' places and
 *  capacities, the eye, the frustum (five planes, outward, in centimetres from the eye) and, for a second view whose imprints
 *  the cache keeps (`otherEye`, in centimetres, its fourth word 1 where there is one, and its `otherFrustum`), the exposure the lights are strengthened
 *  under, the direct light's numbers and the
 *  radiosity's, those of its rays through the scene's triangles among them (the biases, how far a hit is read from the imprints and
 *  how near it lights nothing, in centimetres, and the way the ray avoids self-intersections). */
export const LIGHTING_PARAMS = fieldLayout('LightingParams', [
  ['atlasSide', 'u32'],
  ['frame', 'u32'],
  ['noiseFrame', 'u32'],
  ['pages', 'u32'],
  ['flags', 'u32'],
  ['directTiles', 'u32'],
  ['indirectTiles', 'u32'],
  ['directAt', 'u32'],
  ['indirectAt', 'u32'],
  ['radiosityAt', 'u32'],
  ['directPagesAt', 'u32'],
  ['indirectPagesAt', 'u32'],
  ['radiosityTiles', 'u32'],
  ['firstClipmapRcp', 'f32'],
  ['frustumDistance', 'f32'],
  ['preExposure', 'f32'],
  ['shadowBias', 'f32'],
  ['maxTrace', 'f32'],
  ['spacing', 'u32'],
  ['spacingShift', 'u32'],
  ['hemisphere', 'u32'],
  ['filterKernel', 'u32'],
  ['planeDepthScale', 'f32'],
  ['maxFrames', 'u32'],
  ['fixedJitter', 'i32'],
  ['maxRayIntensity', 'f32'],
  ['surfaceBias', 'f32'],
  ['minTrace', 'f32'],
  ['traceRayBias', 'f32'],
  ['traceEndBias', 'f32'],
  ['radiosityRayBias', 'f32'],
  ['radiosityNormalBias', 'f32'],
  ['imprintDepthBias', 'f32'],
  ['imprintMinDistance', 'f32'],
  ['selfIntersections', 'u32'],
  ['probeOcclusionStrength', 'f32'],
  ['exposure', 'f32'],
  ['stochasticSamples', 'u32'],
  ['stochasticMinWeight', 'f32'],
  ['stochasticMaxFrames', 'f32'],
  ['stochasticClampScale', 'f32'],
  ['camera', 'vec4f'],
  ['eye', 'vec4f'],
  ['frustum', vec4Array(5)],
  ['otherEye', 'vec4f'],
  ['otherFrustum', vec4Array(5)],
] as const)
