import { LIGHT_KIND } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { alignUp } from '../../../../../math/src/scalar/integers.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'

/**
 * Paged shadow map constants: layout, page and kernel sizes, and the defaults of the tunables.
 * Each value is derived from another one where it can be; otherwise it is declared: what it
 * stands for, and what moving it does (its sensitivity). None is tuned on a scene.
 *
 * UNITS. The world unit is the metre, but the clipmap's level arithmetic is in centimetres. Every
 * distance below is converted explicitly (the centimetre value is in the comment). Clipmap levels
 * are log2 of a distance IN CENTIMETRES (`pagedShadowClipmapLevelRadiusCm`, clipmap.ts): a level's radius
 * is 2^(level + 1) cm, a power of two of the centimetre, which no power of two of the metre gives
 * (100 is none), so the unit is part of the cascades' sizes. Unitless values (ratios, texels,
 * pages, frames, level biases) are kept as they are.
 */

/** Centimetres per world unit (metre). */
export const PAGED_SHADOW_CM_PER_UNIT = 100
/** World units per centimetre. */
export const PAGED_SHADOW_UNIT_PER_CM = 1 / PAGED_SHADOW_CM_PER_UNIT

// ---- Page and table geometry -----------------------------------------------------------------
/** Declared: a page is 128 × 128 texels, 64 KiB of 32-bit depth, the unit the pool allocates, the
 *  raster draws and the cache keeps. Half of it quadruples the table entries and the per-page work
 *  for the same area; twice it quadruples what a page partly covered wastes. */
export const PAGED_SHADOW_LOG2_PAGE = 7
export const PAGED_SHADOW_PAGE_TEXELS = 1 << PAGED_SHADOW_LOG2_PAGE // 128
const PAGED_SHADOW_PAGE_TEXEL_MASK = PAGED_SHADOW_PAGE_TEXELS - 1
/** The texels of a side of a tile of the pool's edge bounds (`edgeBoundsWgsl.ts`). */
export const PAGED_SHADOW_EDGE_TILE_TEXELS = 4
/** The edge bounds' tiles across a page. */
export const PAGED_SHADOW_EDGE_TILES_ACROSS =
  PAGED_SHADOW_PAGE_TEXELS / PAGED_SHADOW_EDGE_TILE_TEXELS
/** The bytes of a page's edge bounds: two words a tile, an eighth of the page's own — a size the
 *  memory budget reads (`layoutBytes.ts`) with no shader text. */
export const PAGED_SHADOW_EDGE_PAGE_BYTES =
  PAGED_SHADOW_EDGE_TILES_ACROSS * PAGED_SHADOW_EDGE_TILES_ACROSS * 2 * 4
/** Declared: level 0 of a map is 128 pages a side. Derived from it: the mips down to one page
 *  (log2 128 + 1 = 8) and the map's width in texels (128 pages of 128 texels = 16384). */
const PAGED_SHADOW_LOG2_LEVEL0_PAGES = 7
export const PAGED_SHADOW_LEVEL0_PAGES = 1 << PAGED_SHADOW_LOG2_LEVEL0_PAGES // 128
export const PAGED_SHADOW_MIPS = PAGED_SHADOW_LOG2_LEVEL0_PAGES + 1 // 8
export const PAGED_SHADOW_LEVEL0_TEXELS = PAGED_SHADOW_LEVEL0_PAGES * PAGED_SHADOW_PAGE_TEXELS // 16384
/** The raster marks: a word per pool page in each of six slices, the bits the raster marks a
 *  page with (`pagedShadowRasterMarkBits`): dynamic drawn, static drawn, dynamic invalidated, static
 *  invalidated, an offset allowed, a level of detail behind; folded into the page's metadata after the
 *  raster. One word follows the slices: the frame's count of deferred invalidations carried out. */
export const PAGED_SHADOW_DIRTY_SLICES = 6
/** The occlusion pyramid's levels (`occlusion/`): a page's halvings from half its side to one
 *  texel, 64 to 1 texels a page — log2 of the page side. */
export const PAGED_SHADOW_PYRAMID_MIPS = Math.log2(PAGED_SHADOW_PAGE_TEXELS)
/** Texels a row of the kept stale rects (`occlusion/occlusionResources.ts`, rgba32uint): 4096
 *  bytes, a whole number of the 256-byte rows a buffer-to-texture copy takes. */
export const PAGED_SHADOW_KEPT_RECTS_WIDTH = 256
const PAGED_SHADOW_LOG2_COVER_CELLS = 3
const PAGED_SHADOW_COVER_CELL_MASK = 3
/** One full map's page table block: `PAGED_SHADOW_LEVEL0_PAGES` wide, 128 + 64 tall (mip tail below level 0). */
export const PAGED_SHADOW_PAGE_TABLE_BLOCK_HEIGHT =
  PAGED_SHADOW_LEVEL0_PAGES + PAGED_SHADOW_LEVEL0_PAGES / 2 // 192

// Flags of a projection record: one bit each, in a row.
export const PAGED_SHADOW_MAP_UNCACHED = 1 << 0
export const PAGED_SHADOW_MAP_UNSEEN = 1 << 1
export const PAGED_SHADOW_MAP_COARSE = 1 << 2
export const PAGED_SHADOW_MAP_COVERAGE = 1 << 3
/** A map's coarse pages keep their dynamic layer from frame to frame: neither the receiver cover
 *  nor a mover's box redraws it (`invalidationWgsl.ts`, `poolPagesWgsl.ts`); a static change,
 *  which stales both layers, alone draws them again. */
export const PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC = 1 << 4
/** A map of a sun's first-person clipmap: only the objects that stand for a first-person one are drawn
 *  into it, and the regular maps leave them out. */
export const PAGED_SHADOW_MAP_FIRST_PERSON = 1 << 5
/** A local light's map of one page, its last mip alone: the light is distant (`pagedShadowDistantOf`: the
 *  distant mode asks it, or asks it of the lights whose finest mip is the last). Bit 6 is the
 *  prefiltered distant shadow's (`PAGED_SHADOW_MAP_PREFILTERED_DISTANT`). */
export const PAGED_SHADOW_MAP_DISTANT = 1 << 7

// The page counters the engine reads back (`enginePagedShadow.ts` readPagedShadowStats), one word each, in a row.
export const PAGED_SHADOW_COUNT_WANTED = 0
export const PAGED_SHADOW_COUNT_STATIC_KEPT = 1
export const PAGED_SHADOW_COUNT_DYNAMIC_KEPT = 2
export const PAGED_SHADOW_COUNT_CLEARED = 3
export const PAGED_SHADOW_COUNT_GRANTED = 4
/** Pool pages left with no word, free for the next grant. */
export const PAGED_SHADOW_COUNT_EMPTY_PAGES = 5
/** Held pages that an offset is allowed on, cached whole: not drawn, but their dynamic layer is
 *  considered by the raster's cull. */
export const PAGED_SHADOW_COUNT_WPO_CONSIDERED = 6
/** Pages cleared to be drawn for a map drawn uncached (`PAGED_SHADOW_MAP_UNCACHED`), counted here and not in
 *  `PAGED_SHADOW_COUNT_CLEARED`: the pages drawn are the two words' sum, and the maps' settle reads the first
 *  alone (`pagedShadowSettle.ts`) — a map that keeps nothing draws on every frame, and the first frame of
 *  one that keeps its pages is drawn again, counted, as its maps turn cached. */
export const PAGED_SHADOW_COUNT_CLEARED_UNCACHED = 7
/** The counters of the stats buffer, which the word after them follows: the frame's overflow flags
 *  (`PAGED_SHADOW_OVERFLOW_*`), written whatever the counters say and read back every frame. A shader names
 *  that word `PAGED_SHADOW_OVERFLOW_FLAGS` (`overflowWgsl.ts`). */
export const PAGED_SHADOW_COUNTERS = 8
/** The word after the overflow flags: the most casters one view pass's casters kernel found this
 *  frame, counted past the casters' room (`renderCandidatesWgsl.ts`), read back with the flags
 *  (`feedbackReadback.ts`): what the room follows (`../casters/casterRoom.ts`). A shader names it
 *  `PAGED_SHADOW_CASTERS_FOUND` (`overflowWgsl.ts`). */
export const PAGED_SHADOW_CASTERS_FOUND = PAGED_SHADOW_COUNTERS + 1
/** Words of the stats buffer: the counters, the overflow flags and the casters found. */
export const PAGED_SHADOW_STATS_WORDS = PAGED_SHADOW_CASTERS_FOUND + 1
/** The overflow flags, one bit each: the one-pass projection's lights past its mask, the page pool,
 *  the casters' list past its room and the raster's records list past its room. */
export const PAGED_SHADOW_OVERFLOW_ONE_PASS_MAX_LIGHTS = 1 << 0
export const PAGED_SHADOW_OVERFLOW_PAGE_POOL = 1 << 1
export const PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES = 1 << 2
export const PAGED_SHADOW_OVERFLOW_RECORDS = 1 << 3
/** Set by the host's plan, not a pass: lights refused for want of map slots. */
export const PAGED_SHADOW_OVERFLOW_MAP_SLOTS = 1 << 4
/** The descent's list of pages past its room: no caster of the pages it dropped was ever found. */
export const PAGED_SHADOW_OVERFLOW_LISTED_PAGES = 1 << 5
/** The overflow kinds in the order of their bits. */
export const PAGED_SHADOW_OVERFLOW_KINDS = 6
/** Bits of a map's id in the records the cull emits, so the map slots a set holds: at most `1 << PAGED_SHADOW_RECORD_MAP_ID_BITS`. */
const PAGED_SHADOW_RECORD_MAP_ID_BITS = 16
/** The map ids a record names: the most maps a frame holds. */
export const PAGED_SHADOW_RECORD_MAP_COUNT = 1 << PAGED_SHADOW_RECORD_MAP_ID_BITS
/** The ids reserved for the maps of one page (the distant lights'), from id 0: the full maps' ids start past them, so that a light
 *  coming or going among the distant ones moves no full map's id. */
export const PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS = 1024 * 8
export const PAGED_SHADOW_FEEDBACK_POOL = 0
/** Bytes of the status feedback message (`res.feedback`): the message id (`PAGED_SHADOW_FEEDBACK_POOL`), the free
 *  pages (i32) and the pressure bias (f32 bits), a word each. */
export const FEEDBACK_MESSAGE_BYTES = 12

/**
 * Bytes of a map's projection record (`projection/projectionData.ts`, `PagedShadowProjectionRecord`): its four 4×4
 * float matrices (the fourth the occlusion's previous clip matrix), five rows of 16 bytes (four of a
 * 3-vector and a word, the previous view's depth terms) and sixteen words (four scalars, the
 * two-word corner, the range, the table's origin, a sun's far-shadow distance, the threshold its
 * offsets are left out past, the previous id, table origin and finest mip, the view slot and the
 * two-word dynamic depth range), at the 16-byte alignment its matrices give the struct.
 */
export const PAGED_SHADOW_PROJECTION_RECORD_BYTES = 4 * 64 + 5 * 16 + alignUp(16 * 4, 16) // 400
/** Byte size of `PagedShadowUniforms` (`uniforms.ts`, uniform address space). */
export const PAGED_SHADOW_UNIFORMS_BYTES = 224

/** Bytes of one candidate of the raster's cull (`PagedShadowRenderCandidate`, `render/renderParamsWgsl.ts`)
 *  and of one record it emits (vec4u, `render/renderCullWgsl.ts`). */
export const PAGED_SHADOW_RENDER_CANDIDATE_BYTES = 256
export const PAGED_SHADOW_RENDER_RECORD_BYTES = 16
/** Bytes of a light of the frame in the raster's table (`pagedShadowWriteLights`): its first map's id, its map count and
 *  its light groups, padded to a `vec4u`. */
export const PAGED_SHADOW_RENDER_LIGHT_BYTES = 16
/** Words of a light in that table, and in the shadow views' descent's `work`, which it is copied into
 *  (`traversal/traversalPass.ts`). */
export const PAGED_SHADOW_LIGHT_WORDS = PAGED_SHADOW_RENDER_LIGHT_BYTES / 4
/** The records one list of the raster holds: the cut's cap of visible clusters times the raster's
 *  indirection multiplier, never under 1 (`shadowRasterIndirectionMultiplier`, 1.5). */
export const pagedShadowRecordCapacity = (visibleCap: number, indirectionMultiplier: number) =>
  Math.floor(visibleCap * Math.max(1, indirectionMultiplier))

// Flags of the next-frame data of a map.
export const PAGED_SHADOW_NEXT_KEEPS_PAGES = 1 << 0
/** The previous id has a next id: the record names where its map went. */
export const PAGED_SHADOW_NEXT_ID_VALID = 1 << 1

// ---- Page marks (hierarchical, OR-combined): what a page request or a mapped page says -------
const PAGED_SHADOW_PAGE_WANTED = 1 << 0
const PAGED_SHADOW_PAGE_DYNAMIC_STALE = 1 << 1
const PAGED_SHADOW_PAGE_STATIC_STALE = 1 << 2
export const PAGED_SHADOW_PAGE_FINE = 1 << 3
/** The page marks' bits: the four above. */
const PAGED_SHADOW_PAGE_MARK_BITS = 4
const PAGED_SHADOW_PAGE_MARK_MASK = (1 << PAGED_SHADOW_PAGE_MARK_BITS) - 1
const PAGED_SHADOW_PAGE_ANY_STALE = PAGED_SHADOW_PAGE_DYNAMIC_STALE | PAGED_SHADOW_PAGE_STATIC_STALE
const PAGED_SHADOW_PAGE_TEST_ANY = PAGED_SHADOW_PAGE_ANY_STALE | PAGED_SHADOW_PAGE_WANTED

// The pool page info's own bits (never in the page-mark pyramid), above the page marks.
const PAGED_SHADOW_META_DYNAMIC_CLEARED = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 0)
const PAGED_SHADOW_META_STATIC_CLEARED = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 1)
const PAGED_SHADOW_META_DYNAMIC_DRAWN = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 2)
const PAGED_SHADOW_META_STATIC_DRAWN = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 3)
const PAGED_SHADOW_META_DYNAMIC_STALE = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 4)
const PAGED_SHADOW_META_STATIC_STALE = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 5)
const PAGED_SHADOW_META_VIEW_UNCACHED = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 6)
const PAGED_SHADOW_META_UNSEEN = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 7)
/** A page an offset is allowed on, considered by the raster's cull though cached whole (the next frame
 *  only), and a page a cluster was drawn into for want of its finer level: it waits for that level. */
const PAGED_SHADOW_META_FORCE_CACHED = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 8)
const PAGED_SHADOW_META_DEFERRED = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 9)
/** The finer level of a cluster over the page came in: a page that waited for one is drawn again. */
const PAGED_SHADOW_META_FINER = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 11)
/** A page this frame's occlusion pyramid was built over (`occlusion/occlusionWgsl.ts`): a later build
 *  of the frame lists it again only where the raster drew it since. The keep rule leaves it off the
 *  next frame's words, as it leaves the drawn bits. */
const PAGED_SHADOW_META_PYRAMID_BUILT = 1 << (PAGED_SHADOW_PAGE_MARK_BITS + 10)
const PAGED_SHADOW_META_ANY_CLEARED =
  PAGED_SHADOW_META_DYNAMIC_CLEARED | PAGED_SHADOW_META_STATIC_CLEARED
const PAGED_SHADOW_META_ANY_STALE = PAGED_SHADOW_META_DYNAMIC_STALE | PAGED_SHADOW_META_STATIC_STALE

// Page table entry bits ([0:9] phys X, [10:19] phys Y, [20:25] coarser levels).
export const PAGED_SHADOW_ENTRY_DRAWABLE_BIT = 0x40000000
export const PAGED_SHADOW_ENTRY_MAPPED_BIT = 0x80000000
/** Where an entry's coarser-level count lies: six bits from bit 20. */
export const PAGED_SHADOW_ENTRY_COARSER_SHIFT = 20,
  PAGED_SHADOW_ENTRY_COARSER_MASK = 0x3f

/** Kernel group sizes. */
export const PAGED_SHADOW_GROUP_WIDTH = 256
/** Pixels a side of a projection group: 8, a power of two. */
export const PAGED_SHADOW_PROJECTION_GROUP_SIZE = 8

/** The persistent lists of pool pages (`freePagesWgsl.ts`) and their index in the buffer: the
 *  pool in last frame's order, the pages to take from, the pages left with no word, the pages asked. */
export const PAGED_SHADOW_PAGE_LIST = { lru: 0, available: 1, empty: 2, requested: 3 } as const
export const PAGED_SHADOW_PAGE_LISTS = Object.keys(PAGED_SHADOW_PAGE_LIST).length

/** Pool array slices: 0 dynamic, 1 static (with caching). The slice past them (index `PAGED_SHADOW_POOL_SLICES`) is made only for the overdraw view: the shadow raster's count of draws a texel (`layout.overdraw`). */
export const PAGED_SHADOW_POOL_SLICES = 2

/**
 * Declared: the width, in texels, of a row of the page pool and of the page tables. The tables
 * are storage buffers with no 2D limit, so it only sets the layout: 16384 / 128 = 128 pool pages and
 * 16384 / 2 / 128 = 64 page tables a row; the pool is rounded up to whole rows (`pagedShadowLayout`), the
 * one place it costs memory.
 */
export const PAGED_SHADOW_TABLE_ROW_WIDTH = 16384

/** Declared: the depth term given to a projection without one (M[3][2] = 0), so that the
 *  perspective depth's 1 / M[3][2] stays finite. */
const PAGED_SHADOW_ZERO_DEPTH_TERM = 0.00000001
/**
 * The guard taken off the w term of a perspective depth (`pagedShadowWriteDepthFromDeviceZ`): the infinitely
 * far (device depth 0 of an infinite far plane) gets the finite depth near · 10^13. Below half a unit
 * in the last place of 1/depth for every depth up to 2^19 m (524 km), it changes no f32 depth there;
 * the shadows reach 83.9 km (the last clipmap level).
 */
const PAGED_SHADOW_FAR_DEPTH_GUARD = 1e-13
/**
 * Writes at `out[at]` the four words a shader turns a reverse-Z device depth into a view depth with
 * (`pagedShadowViewDepthOfDeviceZ`), from the view-to-clip `m` of a view looking down +z, column-major:
 * M[2][2] = `m[10]`, M[3][2] = `m[14]`. A perspective's words are 1 / M[3][2] and M[2][2] / M[3][2]
 * less the far guard; an orthographic one's 1 / M[2][2] and 1 − M[3][2] / M[2][2]. A depth term of 0
 * is `PAGED_SHADOW_ZERO_DEPTH_TERM` where a perspective divides by it; an orthographic view never divides by it,
 * so one whose far plane is at the eye keeps its exact 0.
 */
export function pagedShadowWriteDepthFromDeviceZ(
  out: Float32Array,
  at: number,
  m: ArrayLike<number>,
  perspective: boolean,
) {
  const depthMul = m[10]
  const depthAdd = m[14] === 0 ? PAGED_SHADOW_ZERO_DEPTH_TERM : m[14]
  if (perspective) {
    out[at] = 0
    out[at + 1] = 0
    out[at + 2] = 1 / depthAdd
    out[at + 3] = depthMul / depthAdd - PAGED_SHADOW_FAR_DEPTH_GUARD
  } else {
    out[at] = 1 / depthMul
    out[at + 1] = -m[14] / depthMul + 1
    out[at + 2] = 0
    out[at + 3] = 1
  }
}
/** The mip level of a local light's footprint. `extraBias` must be >= 0. `mipMode` limits the
 *  mips: 0 all eight, 1 the even ones, 2 the odd ones (`shadowMarkPixelPagesMipModeLocal`), applied
 *  after the clamp to the last mip, as the marking's WGSL does. */
export function pagedShadowLocalMipLevel(
  footprint: number,
  mapBias: number,
  pressureBias: number,
  extraBias = 0,
  mipMode = 0,
) {
  const mipLevelFloat = Math.log2(footprint) + mapBias + pressureBias + extraBias
  let mipLevel = Math.max(Math.floor(mipLevelFloat), 0) >>> 0
  mipLevel = Math.min(mipLevel, PAGED_SHADOW_MIPS - 1)
  if (mipMode === 1) mipLevel &= ~1
  else if (mipMode === 2) mipLevel |= 1
  return mipLevel
}

// ---- Defaults of the tunables ----------------------------------------------------------------
/** Declared: the pool's pool pages by default, 4096 of 64 KiB per slice (the default quality
 *  level's): the pool the setting's default asks. The shadows' GPU share is declared apart
 *  (`SHADOW_POOL_BYTES`, `session/memory/shadowBudgetBytes.ts`), and its test holds it equal to the
 *  maps of this pool summed from their layout: more pages, more memory and fewer coarser fallbacks
 *  under load; fewer, the global resolution bias rises sooner. */
export const PAGED_SHADOW_POOL_PAGES = 4096
// The traces.
/** The depth samples the screen ray takes (`pagedShadowScreenRayFrom`): more catch thinner occluders on
 *  screen, each a texel read a light and pixel; four are one batch of independent reads. */
export const PAGED_SHADOW_SCREEN_RAY_SAMPLES = 4
/** The least normal offset of a receiver, 0.02 cm, near the eye. */
const PAGED_SHADOW_NORMAL_OFFSET_FLOOR = 0.02 * PAGED_SHADOW_UNIT_PER_CM
/** The steepest slope of the receiver's plane (map depth over map UV, a sun level's depth range
 *  being what it is) that a sun ray's start dither follows: past it a grazing receiver would lift
 *  its rays off the surface. */
const PAGED_SHADOW_TRACE_PLANE_SLOPE_SUN = 0.05
/** The steepest a receiver's plane climbs towards its light, per unit across the light, that a
 *  filtered read (`traceFilteredWgsl.ts`) carries over its window: the tangent of 87°, whatever the
 *  texel. A plane closer to the light's direction, carried further, would rise over its occluders;
 *  one so close is all but unlit. */
const PAGED_SHADOW_PCF_STEEPEST = 20

// Clipmap (levels are log2 centimetres): the levels, their depth range, the coarse pages and the
// resolution biases are the view's shadow settings (`shadowMapOptions.ts`, `mapSettings.ts`).
/** Declared: a cached level stays valid while |ΔcentreZ| + radius <= 0.9 · cached depth radius: the
 *  tenth left is the margin before a caster leaves the depth range. */
export const PAGED_SHADOW_SUN_DEPTH_KEEP = 0.9

// Local lights.
/** Point/spot face near plane: a reversed-Z perspective of half field π/4, width and height 1, near 1 cm, far the light's radius. */
export const PAGED_SHADOW_LOCAL_NEAR_PLANE = 1 * PAGED_SHADOW_UNIT_PER_CM

// Cache and budget. The ages and the dynamic resolution's limits are the view's shadow settings
// (`shadowMapOptions.ts`); the global resolution bias, past the pool's load, rises (coarser) by half
// the gap to its target a frame and falls by a tenth of it after 10 calm frames, its target the
// bias where the asks take a margin under the load (`PAGED_SHADOW_PRESSURE_MARGIN`), each move a quantum at
// least (`PAGED_SHADOW_PRESSURE_BIAS_STEP`).
/** The views whose instance cache state a map reads: a word holds a bit each, the cached-as-dynamic
 *  ones then the transitioned ones (`casters/castDiffWgsl.ts`). */
export const PAGED_SHADOW_VIEW_SLOTS = 16
export const PAGED_SHADOW_PRESSURE_RISE = 0.5
/** A float constant: the f32 nearest a tenth. */
export const PAGED_SHADOW_PRESSURE_FALL = Math.fround(0.1)
/** The global resolution bias under which it is none, and is set to 0: under this bound a bias
 *  leaves every level the CPU and the GPU's marking compute where it was
 *  (`resolutionLodBiasStall.test.ts`). */
export const PAGED_SHADOW_PRESSURE_BIAS_NONE = 2 ** -54
/**
 * The least move of the global resolution bias, in levels (`PagedShadowCacheManager.readPoolFeedback`).
 * The marking floors a continuous sum, the level of a pixel's footprint plus the biases
 * (`pagedShadowMarkedLevel`, `pagedShadowLocalMipLevel`): any move of the bias shifts every level's edge, the pages
 * of a band that wide changing level, so the code holds no move small enough to change no page —
 * above `PAGED_SHADOW_PRESSURE_BIAS_NONE`, one f32 step can. The quantum is chosen: under the targets' model
 * (the asks halve a level coarser: `target = bias + log2(share / fit)`), a sixteenth of a level
 * changes the asks by 1 − 2^(−1/16) ≈ 4 %, under the band's margin (`PAGED_SHADOW_PRESSURE_MARGIN`,
 * log2 16/15 ≈ 0.093 of a level), so a target within a quantum of the bias is one the band calls no
 * change, and is taken silently. A move is a quantum at least, or lands on its target: a fall from
 * a bias `b` ends in at most ⌊b × 16⌋ + 1 moves, 33 from the default limit (2), each drawing every
 * view once. Exact in binary.
 */
export const PAGED_SHADOW_PRESSURE_BIAS_STEP = 1 / 16
export const PAGED_SHADOW_PRESSURE_CALM_FRAMES = 10
/** The band under the pool's load (`PagedShadowCacheManager.readPoolFeedback`, kept per view): the bias
 *  aims where the asks take a sixteenth less than the load, and a view whose last overflow holds
 *  keeps a fall at the bias that overflow raised it to until it asks a sixteenth less than it was
 *  measured asking there or at the overflow's own bias. A sixteenth moves the bias's target by about a tenth of a level
 *  (log2 16/15 ≈ 0.093), wider than a page's rounding of the count (one page of the pool) and than a still view's frame-to-frame sway, and
 *  narrow enough that a pool a quarter free under the default load (0.85) still falls. Exact in
 *  binary. */
export const PAGED_SHADOW_PRESSURE_MARGIN = 1 / 16

/** WGSL mirror of the constants every paged shadow map shader needs. */
export const PAGED_SHADOW_CONSTANTS_WGSL = wgslBlock(
  'PAGED_SHADOW_CONSTANTS_WGSL',
  [],
  `
${wgslConsts({
  PAGED_SHADOW_LOG2_PAGE,
  PAGED_SHADOW_PAGE_TEXELS,
  PAGED_SHADOW_PAGE_TEXEL_MASK,
  PAGED_SHADOW_LOG2_LEVEL0_PAGES,
  PAGED_SHADOW_LEVEL0_PAGES,
  PAGED_SHADOW_MIPS,
  PAGED_SHADOW_LEVEL0_TEXELS,
  PAGED_SHADOW_DIRTY_SLICES,
  PAGED_SHADOW_LOG2_COVER_CELLS,
  PAGED_SHADOW_COVER_CELL_MASK,
  PAGED_SHADOW_PAGE_TABLE_BLOCK_HEIGHT,
  PAGED_SHADOW_MAP_UNCACHED,
  PAGED_SHADOW_MAP_UNSEEN,
  PAGED_SHADOW_MAP_COARSE,
  PAGED_SHADOW_MAP_COVERAGE,
  PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC,
  PAGED_SHADOW_MAP_FIRST_PERSON,
  PAGED_SHADOW_MAP_DISTANT,
  PAGED_SHADOW_NEXT_KEEPS_PAGES,
  PAGED_SHADOW_NEXT_ID_VALID,
  PAGED_SHADOW_PAGE_WANTED,
  PAGED_SHADOW_PAGE_DYNAMIC_STALE,
  PAGED_SHADOW_PAGE_STATIC_STALE,
  PAGED_SHADOW_PAGE_FINE,
  PAGED_SHADOW_PAGE_MARK_MASK,
  PAGED_SHADOW_PAGE_ANY_STALE,
  PAGED_SHADOW_PAGE_TEST_ANY,
  PAGED_SHADOW_META_DYNAMIC_CLEARED,
  PAGED_SHADOW_META_STATIC_CLEARED,
  PAGED_SHADOW_META_DYNAMIC_DRAWN,
  PAGED_SHADOW_META_STATIC_DRAWN,
  PAGED_SHADOW_META_DYNAMIC_STALE,
  PAGED_SHADOW_META_STATIC_STALE,
  PAGED_SHADOW_META_VIEW_UNCACHED,
  PAGED_SHADOW_META_UNSEEN,
  PAGED_SHADOW_META_FORCE_CACHED,
  PAGED_SHADOW_META_DEFERRED,
  PAGED_SHADOW_META_FINER,
  PAGED_SHADOW_META_PYRAMID_BUILT,
  PAGED_SHADOW_META_ANY_CLEARED,
  PAGED_SHADOW_META_ANY_STALE,
  PAGED_SHADOW_ENTRY_DRAWABLE_BIT,
  PAGED_SHADOW_ENTRY_MAPPED_BIT,
  PAGED_SHADOW_ENTRY_COARSER_SHIFT,
  PAGED_SHADOW_ENTRY_COARSER_MASK,
  // The lights' one kind numbering (`LIGHT_KIND`), the lighting's and the maps' alike.
  LIGHT_KIND_DIRECTIONAL: LIGHT_KIND.directional,
  LIGHT_KIND_SPOT: LIGHT_KIND.spot,
  LIGHT_KIND_RECT: LIGHT_KIND.rect,
  PAGED_SHADOW_GROUP_WIDTH,
})}
const PAGED_SHADOW_CM_PER_UNIT:f32=${wgslF32(PAGED_SHADOW_CM_PER_UNIT)};
const PAGED_SHADOW_NORMAL_OFFSET_FLOOR:f32=${wgslF32(PAGED_SHADOW_NORMAL_OFFSET_FLOOR)};
const PAGED_SHADOW_TRACE_PLANE_SLOPE_SUN:f32=${wgslF32(PAGED_SHADOW_TRACE_PLANE_SLOPE_SUN)};
const PAGED_SHADOW_PCF_STEEPEST:f32=${wgslF32(PAGED_SHADOW_PCF_STEEPEST)};
/** The normal bias length of a receiver \`distance\` from the eye (along the view axis under an
 *  orthographic camera): \`normalBias\` times the distance over the inverse tangent of the half
 *  field of view (1 under an orthographic camera), held to the floor (0.02 cm). The one rule of the
 *  projection and of the lighting that reads a shadow map. */
fn pagedShadowNormalOffsetLength(normalBias:f32,distance:f32,inverseTangent:f32)->f32{
 return max(PAGED_SHADOW_NORMAL_OFFSET_FLOOR,normalBias*distance/inverseTangent);
}
`,
)

/** The stale rect of map `id`'s mip `mip`, of its static layer's pages or of its dynamic layer's:
 *  two a (map, mip), each layer's pages bounding its own casters' commands (`pagedShadowStaleRects`). */
export const PAGED_SHADOW_STALE_RECT_INDEX_WGSL = wgslBlock(
  'PAGED_SHADOW_STALE_RECT_INDEX_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL],
  `fn pagedShadowStaleRectIndex(id:u32,mip:u32,staticLayer:bool)->u32{return 2u*(id*PAGED_SHADOW_MIPS+mip)+select(0u,1u,staticLayer);}`,
)
