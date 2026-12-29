/**
 * THE BYTES THE SHADOW RASTER'S LISTS TAKE on a device: the numbers its parameters, counters,
 * tiers, bins and indirect arguments are laid by, its view passes' parameter slots, its dummy
 * target, its lists' sizes and their growth. The raster's programs and passes read them here
 * (`../../../../modules/shadows/pagedShadow/render/`), and the GPU memory plan funds a set by them (`../frame/pagedShadowBeside.ts`) without
 * loading a pass or a program text.
 */
import { grownLength } from '../../../../../../math/src/sequence/resized.ts'
import { fieldLayout } from '../../../../gpu/core/fieldLayout.ts'
import { textureBytesOf } from '../../../../gpu/core/textureBytes.ts'
import { RENDER_LABEL } from '../../../../diagnostic/time/stage/passLabels.ts'
import { uniformSlots, type UniformSlots } from '../../../../session/memory/pools.ts'
import { WINDOW_PAGE_SIDE } from '../../../../visibility/tessellation/contract.ts'
import {
  PAGED_SHADOW_PAGE_TEXELS,
  PAGED_SHADOW_RENDER_CANDIDATE_BYTES,
  PAGED_SHADOW_RENDER_LIGHT_BYTES,
  PAGED_SHADOW_RENDER_RECORD_BYTES,
} from '../constants.ts'

/** The raster's corner tiers: tier t of a family draws `PAGED_SHADOW_RENDER_TIER_CORNERS << t` corners a
 *  record, a row taking the least tier that holds its corners (`pagedShadowRenderTierOf`) — at most 256
 *  triangles a row, 768 corners, the last tier's. The hardware raster's tiers come in three
 *  families of `PAGED_SHADOW_RENDER_CORNER_TIERS` (`PAGED_SHADOW_RENDER_FAMILY`): the one-sided rows', whose pipelines
 *  cull the back faces; the two-sided rows' (`FLAG_DOUBLE`), no face culled, a row drawn once, its
 *  corners its index count (`PAGED_SHADOW_RENDER_DOUBLE_BIT`); and the voxel rows' (`FLAG_VOXEL`), their
 *  records drawn by the voxel raster (`renderVoxelWgsl.ts`) — a page's bricks' boxes, one-sided, 36
 *  corners a brick, 756 for its 21 at most: no record launches more than twice the corners its page
 *  draws, nor fewer than 96 (`PAGED_SHADOW_RENDER_VOXEL_BIT`). The two-sided tiers' pipelines are compiled with the
 *  one-sided ones, the voxel tiers' only where the session holds voxel bricks; the tiers of those
 *  two families are drawn only on a frame whose table holds a row of the family
 *  (`pagedShadowRenderTiersDrawn`). A candidate says its family by the bit of it in its corners, above any
 *  count a row draws; a voxel row's wins. */
export const PAGED_SHADOW_RENDER_CORNER_TIERS = 4
export const PAGED_SHADOW_RENDER_TIER_CORNERS = 96
export const PAGED_SHADOW_RENDER_DOUBLE_BIT = 0x4000
export const PAGED_SHADOW_RENDER_VOXEL_BIT = 0x8000
export const PAGED_SHADOW_RENDER_FAMILY = { oneSided: 0, twoSided: 1, voxel: 2 } as const
export const PAGED_SHADOW_RENDER_TIERS =
  Object.keys(PAGED_SHADOW_RENDER_FAMILY).length * PAGED_SHADOW_RENDER_CORNER_TIERS
/** The bins: the hardware tiers and the software raster's two. */
export const PAGED_SHADOW_RENDER_BINS = PAGED_SHADOW_RENDER_TIERS + 2
/** The software raster's bins (`renderSoftwareWgsl.ts`), the last two, after the hardware tiers:
 *  the records of the clusters small enough in their map's mip view (`pagedShadowRenderSoftware`), each a window of
 *  `PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE` pages a side, rastered in compute, the dynamic layer's in the
 *  first bin and the static layer's in the second (the second dispatch launches a group for the
 *  static layer's alone). Their records lie first in the sorted list, their counts in the list's
 *  word past the capacity (`pagedShadowRenderBin`), the views of the maps they are drawn in, where the stage
 *  does not bind the projection data, after it (`PAGED_SHADOW_RENDER_SOFTWARE_VIEWS_WGSL`). */
export const PAGED_SHADOW_RENDER_SOFTWARE_BIN = PAGED_SHADOW_RENDER_BINS - 2
export const PAGED_SHADOW_RENDER_SOFTWARE_STATIC_BIN = PAGED_SHADOW_RENDER_BINS - 1
/** The corners a record of tier `tier` draws. */
export const pagedShadowRenderTierCorners = (tier: number) =>
  PAGED_SHADOW_RENDER_TIER_CORNERS << (tier % PAGED_SHADOW_RENDER_CORNER_TIERS)
/** The family of a hardware tier (`PAGED_SHADOW_RENDER_FAMILY`). */
export const pagedShadowRenderTierFamily = (tier: number) =>
  Math.floor(tier / PAGED_SHADOW_RENDER_CORNER_TIERS)
/** The raster's families a frame draws: the two-sided rows' where the session holds a two-sided
 *  surface (`FLAG_DOUBLE` on its rows), the voxel rows' where it holds voxel bricks. */
export interface CompiledTiers {
  twoSided: boolean
  voxels: boolean
}
/** The bits of a frame's key into `TIERS_DRAWN`: the table holds a two-sided row, a voxel row. */
const DRAWN_TWO_SIDED = 1
const DRAWN_VOXEL = 2
const drawnKey = (twoSided: boolean, voxels: boolean) =>
  (twoSided ? DRAWN_TWO_SIDED : 0) | (voxels ? DRAWN_VOXEL : 0)
const TIERS_DRAWN = Array.from({ length: drawnKey(true, true) + 1 }, (_, held) =>
  [
    PAGED_SHADOW_RENDER_FAMILY.oneSided,
    ...(held & DRAWN_TWO_SIDED ? [PAGED_SHADOW_RENDER_FAMILY.twoSided] : []),
    ...(held & DRAWN_VOXEL ? [PAGED_SHADOW_RENDER_FAMILY.voxel] : []),
  ].flatMap((family) =>
    Array.from(
      { length: PAGED_SHADOW_RENDER_CORNER_TIERS },
      (_, t) => family * PAGED_SHADOW_RENDER_CORNER_TIERS + t,
    ),
  ),
)
/** The hardware tiers a frame draws: the one-sided rows', and those of the two-sided and the voxel
 *  rows while the table holds a row of each. */
export const pagedShadowRenderTiersDrawn = ({ twoSided, voxels }: CompiledTiers) =>
  TIERS_DRAWN[drawnKey(twoSided, voxels)]!
/** The pages a side of the window a record draws spans: the raster windows, the cull
 *  emitting a record a window of a caster's page rect and the raster drawing it over a viewport of
 *  that many pages (`renderRasterWgsl.ts`): the hardware raster's (`PAGED_SHADOW_RASTER_WINDOW_PAGES`, 4) and
 *  the software raster's (8, the page table cache side: the page table entries its group
 *  keeps in its own memory, `renderSoftwareWgsl.ts`). */
export const PAGED_SHADOW_RENDER_WINDOW_PAGES = 4
export const PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE = WINDOW_PAGE_SIDE
/** Words of a view pass's indirect arguments: the cull's 3; the bin's 3, a thread a record
 *  (`pagedShadowRenderBin`); then a draw of 4 a tier; then the software raster's 3 a layer, a group a record
 *  of the layer (the dynamic layer's, then the static layer's), and 3 for both layers at once, a group
 *  a record of either (`pagedShadowSoftwareMerged`). */
export const PAGED_SHADOW_RENDER_ARGS_CULL = 0
export const PAGED_SHADOW_RENDER_ARGS_BIN = 3
export const PAGED_SHADOW_RENDER_ARGS_DRAW = 6
export const PAGED_SHADOW_RENDER_ARGS_SOFTWARE =
  PAGED_SHADOW_RENDER_ARGS_DRAW + 4 * PAGED_SHADOW_RENDER_TIERS
export const PAGED_SHADOW_RENDER_ARGS_SOFTWARE_STATIC = PAGED_SHADOW_RENDER_ARGS_SOFTWARE + 3
export const PAGED_SHADOW_RENDER_ARGS_SOFTWARE_ALL = PAGED_SHADOW_RENDER_ARGS_SOFTWARE_STATIC + 3
/** And the post cull's: a thread a caster the descent's post pass found, a listed map a z. */
export const PAGED_SHADOW_RENDER_ARGS_POST = PAGED_SHADOW_RENDER_ARGS_SOFTWARE_ALL + 3
const PAGED_SHADOW_RENDER_ARGS_WORDS = PAGED_SHADOW_RENDER_ARGS_POST + 3
/** Counter words: [0] the candidates; [1] the pages the shadow views' descent listed within its
 *  room, which the casters' kernel runs over, [2] the first of them the running pass of the descent
 *  listed (none in the main pass), [3] the casters found before the descent's post pass,
 *  [4] the pages the descent asked past its room, which it dropped; then the
 *  view pass's own, cleared before each pass from `PAGED_SHADOW_RENDER_COUNT_PASS`: [5] the maps the GPU
 *  listed — those with a page to draw —, a group each, [6] the mip views listed in the groups' runs (`renderViewsWgsl.ts`),
 *  [7] the records the cull stored to be drawn, [8] the places it asked of the list — the records
 *  to draw and those it holds back, past the capacity too —, [9] the records the occlusion's first
 *  cull held back, stored from the list's end (`pagedShadowRenderHold`), and each bin's records and cursor
 *  (`PAGED_SHADOW_RENDER_TIER_RECORDS`, `_CURSOR` + bin). */
export const PAGED_SHADOW_RENDER_COUNT_LISTED = 1
export const PAGED_SHADOW_RENDER_COUNT_LISTED_FIRST = 2
/** The casters found before the descent's post pass: where the post cull's candidates start. */
export const PAGED_SHADOW_RENDER_COUNT_CAST_FIRST = 3
/** The pages the descent asked past its room: their casters have no shadow, and the overflow says so. */
export const PAGED_SHADOW_RENDER_COUNT_LISTED_PAST = 4
export const PAGED_SHADOW_RENDER_COUNT_PASS = 5
export const PAGED_SHADOW_RENDER_COUNT_VIEWS = 5
export const PAGED_SHADOW_RENDER_COUNT_RUNS = 6
export const PAGED_SHADOW_RENDER_COUNT_RECORDS = 7
export const PAGED_SHADOW_RENDER_COUNT_TAKEN = 8
export const PAGED_SHADOW_RENDER_COUNT_HELD = 9
export const PAGED_SHADOW_RENDER_TIER_RECORDS = 10
export const PAGED_SHADOW_RENDER_TIER_CURSOR =
  PAGED_SHADOW_RENDER_TIER_RECORDS + PAGED_SHADOW_RENDER_BINS
export const PAGED_SHADOW_RENDER_COUNT_WORDS =
  PAGED_SHADOW_RENDER_TIER_CURSOR + PAGED_SHADOW_RENDER_BINS
/** The counters' words with `feedbackWords` words of feedback past them (none: the counters alone). */
export const pagedShadowCountWords = (feedbackWords = 0) =>
  PAGED_SHADOW_RENDER_COUNT_WORDS + feedbackWords
/** The compute throttle's cluster counts past the counters: a header of the totals, then an entry
 *  for each map slot (`../../../../modules/shadows/pagedShadow/render/renderParamsWgsl.ts`,
 *  `PAGED_SHADOW_FEEDBACK_WGSL`). */
export const PAGED_SHADOW_FEEDBACK_HEADER_WORDS = 2
export const PAGED_SHADOW_FEEDBACK_ENTRY_WORDS = 2
/** The words of the counts of `mapSlots` map slots. */
export const pagedShadowFeedbackWords = (mapSlots: number) =>
  PAGED_SHADOW_FEEDBACK_HEADER_WORDS + PAGED_SHADOW_FEEDBACK_ENTRY_WORDS * mapSlots

/** The views of the maps a view pass draws, laid after the sorted list's counts word
 *  (`pagedShadowRenderLayViews`) for the software raster to read in place of the projection data it does not
 *  bind (`pagedShadowViewsLaid`; `renderSoftwareWgsl.ts`): `PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS` records a map,
 *  from the pass's first map: the four columns of its shifted-to-map matrix, then its origin shift's
 *  high part with the offsets' threshold, then its low part. One pair writes and reads them, as the
 *  fields of the projection record that the corners are placed by. */
export const PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS = 6

/** The storage buffers a stage of the software raster binds with one pool slice: the page rows' five, the
 *  sorted records, the page table and the slice. */
const SOFTWARE_STORAGE = 8

/** Whether the software raster rasters both layers' records in one dispatch: a
 *  device that grants one storage buffer more than `SOFTWARE_STORAGE` a stage binds both pool slices, and
 *  the dynamic layer's records and the static layer's go to the slice of their layer
 *  (`renderSoftwareWgsl.ts`). A device that grants no more binds one slice a dispatch: the dynamic
 *  layer's records, then the static layer's, the same pixels. */
export const pagedShadowSoftwareMerged = (device: Pick<GPUDevice, 'limits'>) =>
  device.limits.maxStorageBuffersPerShaderStage > SOFTWARE_STORAGE

/** Whether the software raster reads the views of the maps a pass draws from the sorted list, laid
 *  there for it (`PAGED_SHADOW_RENDER_SOFTWARE_VIEWS_WGSL`): a device with no storage buffer past those the stage's
 *  two pool slices take (`SOFTWARE_STORAGE` + 2) binds the page table in the place of the projection
 *  data. A device that has one binds the projection data and reads the record of the map, the same
 *  words. */
export const pagedShadowViewsLaid = (device: Pick<GPUDevice, 'limits'>) =>
  device.limits.maxStorageBuffersPerShaderStage < SOFTWARE_STORAGE + 2

/** Whether the software raster counts the draws of each texel (`layout.overdraw`): the stage binds the overdraw slice beside what it binds on the device (the eight, the second pool slice where it
 *  is merged, the projection data where the views are not laid), so a device that grants a buffer past those. The hardware raster counts on every device. */
export const pagedShadowSoftwareOverdraw = (device: Pick<GPUDevice, 'limits'>, overdraw: boolean) =>
  overdraw &&
  device.limits.maxStorageBuffersPerShaderStage >=
    SOFTWARE_STORAGE +
      1 +
      (pagedShadowSoftwareMerged(device) ? 1 : 0) +
      (pagedShadowViewsLaid(device) ? 0 : 1)

/**
 * A view pass's parameters (one slot each, the device's `uniformStride` apart, the same frame values
 * in every slot), in one table: the struct the kernels read and the words the host writes
 * (`pagedShadowWriteRenderParams`, `renderParams.ts`). The main view gives the casters what a shadow takes of
 * the view: its eye (split double), for the draw distances and the size of an object on it;
 * `threshold` is the error in a map's pixels a cluster drawn in it may show, the cut's threshold
 * scaled by the shadows' level-of-detail bias (`shadowGeometryLodBias`); `worldLinks`, the cold word
 * its cut's world links start at, zero for a cut that follows no world, whose switch the casters obey
 * (`PagedShadowRenderScene.world`); `drawDistances`, the draw distances the casters take, from the main view's eye and scaled by
 * `viewDistanceScale` (`pagedShadowRenderOutsideDrawDistance`): bit 0 those of the objects of their own,
 * bit 1 those of the instances of an instanced mesh, 0 when none does; `filterBase`, the
 * word of the bits the main view's filter holds (`pagedShadowRenderFilteredOut`) its candidates read in their
 * group 1, zero for a view that filters none. A slot belongs to one view pass
 * (`renderViewPasses.ts`): `viewFirst` and `viewCount` are the ids of its maps (`pagedShadowRenderViews`: the groups, a map each at most,
 * are listed in the first `viewCount` places of its list, and the mip views begin after them); `lightCount`, the
 * lights of the frame (its table);
 * `recordCapacity`, the records its list holds; `tessellated`, the kinds of light whose maps take a
 * displaced surface's tessellated shape (`PAGED_SHADOW_RENDER_TESSELLATE_*`), zero for none;
 *
 * `hardwareEdge`, the edge in a map's pixels past which a cluster is the hardware raster's
 * (`hardwareRasterEdgePixels`, the camera's rule), zero where the software raster is off
 * (`softwareRaster`): every cluster is then the hardware raster's; `viewCap`, the views the shadow
 * views' descent lists at most, a view a map and a mip of it (`../../../../modules/shadows/pagedShadow/traversal/`).
 *
 * The candidates read the rest: `listedBase`, the word of the shadow views' descent's flags its
 * listed pages start at (`../../../../modules/shadows/pagedShadow/traversal/`), which they run a thread each over; `casterCap`, the
 * candidates the lists hold room for; `pageCount`, the width of the residency bits the cold
 * records follow (`CutTables.pages`); `eye0` and `eye1`, the main view's eye as three doubles'
 * words (`translationAtEye`'s), the eye the cut's worlds are brought to.
 */
export const PAGED_SHADOW_RENDER_PARAMS = fieldLayout('PagedShadowRenderParams', [
  ['eyeHigh', 'vec3f'],
  ['threshold', 'f32'],
  ['eyeLow', 'vec3f'],
  ['viewCount', 'u32'],
  ['viewFirst', 'u32'],
  ['lightCount', 'u32'],
  ['recordCapacity', 'u32'],
  ['worldLinks', 'u32'],
  ['drawDistances', 'u32'],
  ['viewDistanceScale', 'f32'],
  ['filterBase', 'u32'],
  ['tessellated', 'u32'],
  ['casterCap', 'u32'],
  ['listedBase', 'u32'],
  ['pageCount', 'u32'],
  ['eye0', 'vec4u'],
  ['eye1', 'vec4u'],
  ['hardwareEdge', 'f32'],
  ['viewCap', 'u32'],
] as const)
/** The view passes' parameter slots on a device of `limits`, as many as a frame's passes (`offset`
 *  makes each the first time it is asked). */
export const pagedShadowRenderParamSlots = (limits: Parameters<typeof uniformSlots>[0]) =>
  uniformSlots(limits, 0, PAGED_SHADOW_RENDER_PARAMS.words, true)

/** The dummy attachment: one window. */
export const PAGED_SHADOW_RENDER_TARGET_FORMAT: GPUTextureFormat = 'depth16unorm'
const PAGED_SHADOW_RENDER_TARGET_TEXELS =
  PAGED_SHADOW_RENDER_WINDOW_PAGES * PAGED_SHADOW_PAGE_TEXELS

/** The raster's dummy target (`context`): one window of depth. */
export const renderTarget = () => ({
  label: `${RENDER_LABEL}.dummyTarget`,
  size: [PAGED_SHADOW_RENDER_TARGET_TEXELS, PAGED_SHADOW_RENDER_TARGET_TEXELS],
  format: PAGED_SHADOW_RENDER_TARGET_FORMAT,
  usage: GPUTextureUsage.RENDER_ATTACHMENT,
})

/** The lists the raster holds, by name: the view passes' parameters, the views the GPU lists, the
 *  frame's lights, the candidates, the counters, the records the cull emits and the same sorted by
 *  tier (`renderBinWgsl.ts`), the indirect arguments. */
export type PagedShadowListName =
  'params' | 'views' | 'lights' | 'candidates' | 'counts' | 'records' | 'sorted' | 'args'

/** Bytes of each list, by name. */
export type PagedShadowListSizes = Record<PagedShadowListName, number>

/** Bytes a list holds at least: a binding is never empty. */
export const LIST_FLOOR = 256

/** The records the sorted list holds past the record list's capacity: the software counts' word and,
 *  where the views of the maps are laid in it (`laid`: `pagedShadowViewsLaid`), the views of `maps` maps a
 *  view pass holds at most (`PAGED_SHADOW_RENDER_SOFTWARE_VIEWS_WGSL`). */
export const pagedShadowSortedExtraRecords = (maps: number, laid: boolean) =>
  1 + (laid ? PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS * maps : 0)

/** Bytes of the candidates' list for `casters` casters: the widest list the casters' room sizes
 *  (`../../casters/casterRoom.ts`). */
export const pagedShadowCandidateBytes = (casters: number) =>
  casters * PAGED_SHADOW_RENDER_CANDIDATE_BYTES

/** The sizes of the lists of a frame of `passes` view passes, of at most `mostMaps` maps and `mostMips`
 *  mip views each, for
 *  `lights` lights, `casters` candidates and `records` records a pass, the parameters' slots
 *  `slots` apart, the counters followed by `feedbackWords` words of the compute throttle's counts
 *  (`pagedShadowFeedbackWords`, none by default): rewritten in place in `into`. `laid`: the sorted list holds
 *  the views of the maps too. */
export function pagedShadowListSizes(
  into: PagedShadowListSizes,
  slots: UniformSlots,
  passes: number,
  mostMaps: number,
  mostMips: number,
  lights: number,
  casters: number,
  records: number,
  feedbackWords = 0,
  laid = false,
) {
  into.params = passes * slots.stride
  // A group a map and a view a map and a mip, four words each.
  into.views = 4 * (mostMaps + mostMips) * 4
  into.lights = lights * PAGED_SHADOW_RENDER_LIGHT_BYTES
  into.candidates = pagedShadowCandidateBytes(casters)
  into.counts = pagedShadowCountWords(feedbackWords) * 4
  into.records = records * PAGED_SHADOW_RENDER_RECORD_BYTES
  into.sorted =
    (records + pagedShadowSortedExtraRecords(mostMaps, laid)) * PAGED_SHADOW_RENDER_RECORD_BYTES
  into.args = PAGED_SHADOW_RENDER_ARGS_WORDS * 4
  return into
}

/** Bytes the device is asked for when `buffers` grow to `sizes` (`sizedBuffer`): each one short of
 *  its size made anew, whole, while the one it held still lives — retired after the frame's submit. */
export function pagedShadowListGrowth(
  buffers: Partial<Record<string, GPUBuffer>>,
  sizes: Record<string, number>,
) {
  let total = 0
  for (const name in sizes) {
    const held = buffers[name]?.size ?? 0,
      size = Math.max(sizes[name], LIST_FLOOR)
    if (held < size) total += grownLength(held, size)
  }
  return total
}

/** The least bytes the raster's context takes beside a new set (`pagedShadowGrant.ts`): its dummy target and
 *  its lists for `casters` candidates and `records` records, the room then always holding one view
 *  pass's lists. */
export function pagedShadowRenderFloorBytes(
  slots: UniformSlots,
  passes: number,
  mostMaps: number,
  mostMips: number,
  lights: number,
  casters: number,
  records: number,
  laid: boolean,
) {
  if (casters <= 0 || lights + mostMaps <= 0) return 0
  const sizes = pagedShadowListSizes(
    {} as PagedShadowListSizes,
    slots,
    passes,
    mostMaps,
    mostMips,
    lights,
    casters,
    records,
    0,
    laid,
  )
  return textureBytesOf(renderTarget())! + pagedShadowListGrowth({}, sizes)
}
