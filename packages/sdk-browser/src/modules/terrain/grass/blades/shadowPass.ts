import { frameRecord } from '../../../../frame/frameRecord.ts'
import {
  GRASS_BLADES_PASS_PREFIX,
  GRASS_BLADES_SHADOW_PASS,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import {
  COMPUTE,
  computeStorageEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../../../gpu/core/computeBindings.ts'
import { moduleStageOver } from '../../../../gpu/core/computeStages.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { uniformBlock, type UniformBlock } from '../../../../gpu/core/uniformBlock.ts'
import { groupWidth, groupWidthConstants } from '../../../../gpu/dispatch/grid.ts'
import {
  pagedShadowBindGroupEntries,
  pagedShadowBindGroupLayoutEntries,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { BLADE_DRAW } from './bladeWgsl.ts'
import type { GroundClipmap } from './groundClipmap.ts'
import { groundClipmapLayoutEntries, groundRangesLayoutEntry } from './groundClipmapWgsl.ts'
import type { PushField } from './pushers.ts'
import { pushReadGroup, pushReadLayout } from './pushPass.ts'
import type { BladeSeedValues } from './seed.ts'
import { bladeSideListsOf, ensureBladeSideLists, type BladeSideLists } from './bladeLists.ts'
import { BLADE_SEED } from './seedWgsl.ts'
import { noUnderside, type UndersideBound } from './underside.ts'
import { undersideLayoutEntries } from './undersideWgsl.ts'
import { writeBladeShadow, writeBladeShadowSeed, type BladeShadowValues } from './shadow.ts'
import {
  BLADE_SHADOW,
  BLADE_SHADOW_BINDINGS,
  BLADE_SHADOW_CELLS_SPECS,
  BLADE_SHADOW_CELLS_WGSL,
  BLADE_SHADOW_COUNTERS,
  BLADE_SHADOW_ITEM_BYTES,
  BLADE_SHADOW_MAPS_GROUP,
  BLADE_SHADOW_PAGES_SPECS,
  BLADE_SHADOW_PAGES_WGSL,
  BLADE_SHADOW_PHASE_COUNT,
  BLADE_SHADOW_PHASE_FAR,
  BLADE_SHADOW_PHASE_MARK,
  BLADE_SHADOW_PHASE_MOVING,
  BLADE_SHADOW_PHASE_NEAR,
  BLADE_SHADOW_PHASE_SPILLED,
  BLADE_SHADOW_PHASE_STILL,
  BLADE_SHADOW_PHASE_UNCACHED_FIRST,
  BLADE_SHADOW_PHASE_UNCACHED_LAST,
  BLADE_SHADOW_PUSH_GROUP,
  BLADE_SHADOW_ROOM,
} from './shadowWgsl.ts'

/**
 * THE BLADES' SHADOWS ON THE DEVICE (`shadowWgsl.ts` says what they draw): each variety that
 * casts has its uniforms written and its counters emptied, then one compute pass for them all —
 * the pages' phases' dispatch written once from the pages the image clears, then for each the phases
 * (`BLADE_SHADOW_PHASE_*`: the pages decided and the moving ones admitted, the still ones listed,
 * then the moving ones), the cells' dispatch written, the cells sown and rastered into the pool.
 * Run by the shadow maps between their raster and their pages' merge, over the pages the image
 * clears (`PagedShadowResources.pagesToClear`): a frame that clears none lists nothing and draws
 * nothing, its phases dispatched empty.
 * Each view holds, for each variety, two uniforms, the items (`BLADE_SHADOW_ROOM` of
 * `BLADE_SHADOW_ITEM_BYTES`, 80 kB), the counters and the pool's pages' records (a word a page,
 * `BLADE_SHADOW_RECORD_*`), beside the lists it is sown into (`bladeLists.ts`): made at its first
 * image, the same after — the records made again where the pool's pages change —, let go with the
 * view or the variety, destroyed at once where the device was replaced.
 */

/** The shadows' compute pass (filed with the shadows, `GRASS_BLADES_SHADOW_PASS`), and its programs'
 *  labels. */
const PAGES_LABEL = `${GRASS_BLADES_PASS_PREFIX}shadow pages`,
  CELLS_LABEL = `${GRASS_BLADES_PASS_PREFIX}shadow cells`
const SHADOW_PASS: GPUComputePassDescriptor = { label: GRASS_BLADES_SHADOW_PASS }

/** Group 0's entries both passes share: the seeding's uniform, the clipmap, the draw's, the
 *  wind's and the shadows' uniforms. */
const sharedEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(BLADE_SHADOW_BINDINGS.uni, { minBindingSize: 4 * BLADE_SEED.words }),
  ...groundClipmapLayoutEntries(BLADE_SHADOW_BINDINGS.ground),
  computeUniformEntry(BLADE_SHADOW_BINDINGS.draw, { minBindingSize: 4 * BLADE_DRAW.words }),
  computeUniformEntry(BLADE_SHADOW_BINDINGS.wind),
  computeUniformEntry(BLADE_SHADOW_BINDINGS.shade, { minBindingSize: 4 * BLADE_SHADOW.words }),
]

/** The two programs' layouts and modules on `device`: each one's own group and its maps', and the
 *  pages' pass's empty group 1 and its dispatch's. */
function bladeShadowLayouts(device: GPUDevice) {
  const layout = (label: string, entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label, entries })
  const pages = {
    own: layout(PAGES_LABEL, [
      ...sharedEntries(),
      computeStorageEntry(BLADE_SHADOW_BINDINGS.items, true),
      computeStorageEntry(BLADE_SHADOW_BINDINGS.counters, true),
      groundRangesLayoutEntry(BLADE_SHADOW_BINDINGS.ranges),
      computeStorageEntry(BLADE_SHADOW_BINDINGS.records, true),
    ]),
    maps: layout(PAGES_LABEL, pagedShadowBindGroupLayoutEntries(BLADE_SHADOW_PAGES_SPECS, COMPUTE)),
    module: device.createShaderModule({ label: PAGES_LABEL, code: BLADE_SHADOW_PAGES_WGSL }),
  }
  const cells = {
    own: layout(CELLS_LABEL, [
      ...sharedEntries(),
      computeStorageEntry(BLADE_SHADOW_BINDINGS.items, false),
      computeStorageEntry(BLADE_SHADOW_BINDINGS.counters, false),
      ...undersideLayoutEntries(BLADE_SHADOW_BINDINGS.underside),
    ]),
    maps: layout(CELLS_LABEL, pagedShadowBindGroupLayoutEntries(BLADE_SHADOW_CELLS_SPECS, COMPUTE)),
    module: device.createShaderModule({ label: CELLS_LABEL, code: BLADE_SHADOW_CELLS_WGSL }),
  }
  // The pages' pass binds no push field: its group 1 is empty for the phases, the phases' dispatch
  // for the kernel that writes it.
  const empty = layout(PAGES_LABEL, []),
    pagesArgsOut = layout(PAGES_LABEL, [computeStorageEntry(0, true)])
  return { pages, cells, empty, pagesArgsOut }
}

/** The stage of `entry` of `module` on `device` over `layouts`, its `constants` set. */
const shadowStage = (
  device: GPUDevice,
  layouts: GPUBindGroupLayout[],
  module: GPUShaderModule,
  entry: string,
  constants?: Record<string, number>,
) =>
  moduleStageOver(device, layouts, module, entry, `${GRASS_BLADES_PASS_PREFIX}${entry}`, constants)

/** The two programs, their three layouts each and their four stages on a device, prepared off the
 *  frame. */
export const bladeShadowPrograms = oncePerDevice((device: GPUDevice) => {
  const { pages, cells, empty, pagesArgsOut } = bladeShadowLayouts(device)
  const widthConstants = groupWidthConstants(groupWidth(device.limits))
  const pagesLayouts = [pages.own, empty, pages.maps],
    cellsLayouts = [cells.own, pushReadLayout(device), cells.maps]
  const phases = PHASE_ORDER.map((phase) =>
    shadowStage(device, pagesLayouts, pages.module, 'bladeShadowPages', {
      BLADE_SHADOW_PHASE: phase,
    }),
  )
  // Bound alone with the maps: none of a variety's.
  const pagesArgs = shadowStage(
    device,
    [empty, pagesArgsOut, pages.maps],
    pages.module,
    'bladeShadowPagesArgs',
    widthConstants,
  )
  const args = shadowStage(device, pagesLayouts, pages.module, 'bladeShadowArgs', widthConstants),
    sow = shadowStage(device, cellsLayouts, cells.module, 'bladeShadowCells')
  return {
    ...{ pages, cells, empty, pagesArgsOut },
    ...{ phases, pagesArgs, args, sow },
    /** Every stage, as an image binds them. */
    stages: [...phases, pagesArgs, args, sow],
  }
})

/** Every stage of the shadows asked ahead, as a frame's entry asks the programs its next image
 *  binds. */
export function askBladeShadowPrograms(device: GPUDevice) {
  for (const stage of bladeShadowPrograms(device).stages) stage.ask()
}

/** What a variety casts from at an image: the seeding's values the image sowed it with
 *  (`bladeSeedValuesOf`), the draw's uniform it was drawn with, its ground clipmap, the objects'
 *  undersides over its terrain (none: a map of nothing), and its shadows' values. */
export interface BladeShadowVariety {
  readonly values: BladeSeedValues
  readonly draw: GPUBuffer
  readonly ground: GroundClipmap
  readonly underside?: UndersideBound
  readonly shadow: BladeShadowValues
}

/** What every variety's shadows read of the image: the world's wind and the view's push field. */
export interface BladeShadowImage {
  readonly wind: GPUBuffer
  readonly field: PushField
}

/** A variety's lists of shadows for a view (above), held beside its sown ones
 *  (`ensureBladeSideLists`). */
interface ShadowLists extends BladeSideLists {
  readonly device: GPUDevice
  readonly seed: UniformBlock
  readonly shade: UniformBlock
  readonly items: GPUBuffer
  readonly counters: GPUBuffer
  /** The cast its counters were last emptied and written at (`bladeShadowCasts`), 0 before any:
   *  an image the pass does not run for the variety leaves them as they were. */
  castAt: number
  /** Which lists these are, every view's and variety's counted from 1 (`listsMade`): lists
   *  made again hold records made again at zero. */
  readonly made: number
  /** The variety's casts in the view so far (`BLADE_SHADOW`'s `turn`). */
  turns: number
  /** The pool's pages' records (`BLADE_SHADOW_RECORD_*`), a word a page of a pool of `pages`. */
  records: GPUBuffer | undefined
  pages: number
  bytes: number
  readonly groups: {
    pages: ReturnType<typeof createCachedGroup>
    pagesMaps: ReturnType<typeof createCachedGroup>
    cells: ReturnType<typeof createCachedGroup>
    cellsMaps: ReturnType<typeof createCachedGroup>
  }
}

/** Bytes a variety's lists hold beside their records (`bladeShadowRecordsBytes`), and before.
 *  @internal */
export const BLADE_SHADOW_LISTS_BYTES =
  4 * (BLADE_SEED.words + BLADE_SHADOW.words + BLADE_SHADOW_COUNTERS) +
  BLADE_SHADOW_ROOM * BLADE_SHADOW_ITEM_BYTES

/** @internal Bytes the records of a pool of `pages` pages hold: a word a page, one at least. */
export const bladeShadowRecordsBytes = (pages: number) => 4 * Math.max(pages, 1)

/** The lists made so far (`ShadowLists.made`). */
let listsMade = 0

function createLists(device: GPUDevice): ShadowLists {
  return {
    device,
    made: ++listsMade,
    bytes: BLADE_SHADOW_LISTS_BYTES,
    retire: retireLists,
    // Made at the first image, for its pool (`fitRecords`).
    records: undefined,
    pages: -1,
    castAt: 0,
    turns: 0,
    seed: uniformBlock(device, `${GRASS_BLADES_PASS_PREFIX}shadow seed`, 4 * BLADE_SEED.words),
    shade: uniformBlock(device, `${GRASS_BLADES_PASS_PREFIX}shadow`, 4 * BLADE_SHADOW.words),
    items: device.createBuffer({
      label: `${GRASS_BLADES_PASS_PREFIX}shadow items`,
      size: BLADE_SHADOW_ROOM * BLADE_SHADOW_ITEM_BYTES,
      usage: GPUBufferUsage.STORAGE,
    }),
    counters: device.createBuffer({
      label: `${GRASS_BLADES_PASS_PREFIX}shadow counters`,
      size: 4 * BLADE_SHADOW_COUNTERS,
      // Read back by a proof once its image landed (`BLADE_SHADOW_WORD`, `castAt`).
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.INDIRECT |
        GPUBufferUsage.COPY_DST |
        GPUBufferUsage.COPY_SRC,
    }),
    groups: {
      pages: createCachedGroup(),
      pagesMaps: createCachedGroup(2),
      cells: createCachedGroup(),
      cellsMaps: createCachedGroup(2),
    },
  }
}

/** Its lists retired with the image that may name them; at once where their device was replaced. */
function retireLists(this: ShadowLists, replaced: boolean) {
  const { device } = this
  retire(device, this.seed.buffer, replaced)
  retire(device, this.shade.buffer, replaced)
  retire(device, this.items, replaced)
  retire(device, this.counters, replaced)
  if (this.records) retire(device, this.records, replaced)
}

/** `lists`' records fitted to a pool of `pages` pages: made again, zero — every page's static
 *  layer holding its blades, none recorded moving —, where the pool's pages changed — the maps then draw every page anew, each static layer decided again —, the old ones
 *  retired with the image that may name them. */
function fitRecords(lists: ShadowLists, pages: number) {
  if (lists.pages === pages) return
  if (lists.records) retire(lists.device, lists.records)
  lists.records = lists.device.createBuffer({
    label: `${GRASS_BLADES_PASS_PREFIX}shadow records`,
    size: bladeShadowRecordsBytes(pages),
    usage: GPUBufferUsage.STORAGE,
  })
  lists.pages = pages
  lists.bytes = BLADE_SHADOW_LISTS_BYTES + bladeShadowRecordsBytes(pages)
}

/** The lists of variety `key` for the view of `gpu` on `device`, held beside its sown ones
 *  (`ensureBladeSideLists`: made at the first ask, found again at no allocation, kept while asked
 *  at each image, let go with the variety and the view, made again on a replaced device).
 *  @internal */
export const ensureBladeShadowLists = (device: GPUDevice, gpu: { viewKey?: object }, key: object) =>
  ensureBladeSideLists(device, gpu, key, createLists)

let casts = 0
/** @internal The varieties' casts so far, every view's (`castAt`). */
export const bladeShadowCasts = () => casts

/** The counters of variety `key`'s shadows for the view of `gpu`, the cast that wrote them
 *  (`castAt`) and which lists they are (`made`), if it holds lists: found without asking them, so a
 *  proof's read keeps none alive. */
export const bladeShadowCastOf = (
  gpu: { viewKey?: object },
  key: object,
): Pick<ShadowLists, 'counters' | 'castAt' | 'made'> | undefined =>
  bladeSideListsOf<ShadowLists>(gpu, key)

/** What the group being made names, set in place before each ask, so that an image allocates
 *  nothing; let go once the image cast (`forgetNaming`). */
const naming = frameRecord({
  lists: undefined as unknown as ShadowLists,
  variety: undefined as unknown as BladeShadowVariety,
  image: undefined as unknown as BladeShadowImage,
  res: undefined as unknown as PagedShadowResources,
  underside: undefined as unknown as UndersideBound,
})
/** What the groups were made of let go, and the groups bound (`bound`), once an image cast: no
 *  session's maps nor variety held. */
function forgetNaming() {
  naming.lists = undefined as unknown as ShadowLists
  naming.variety = undefined as unknown as BladeShadowVariety
  naming.image = undefined as unknown as BladeShadowImage
  naming.res = undefined as unknown as PagedShadowResources
  naming.underside = undefined as unknown as UndersideBound
  bound.own = bound.cells = bound.pagesMaps = bound.cellsMaps = undefined as unknown as GPUBindGroup
}
/** The resources each group names, of fixed length and written in place: an array emptied by
 *  `length = 0` gives its store back (`cachedGroup.ts`). Cleared after the image, holding nothing. */
const pagesResources: unknown[] = frameRecord([undefined, undefined, undefined, undefined])
const cellsResources: unknown[] = frameRecord([undefined, undefined, undefined, undefined])
const mapsResources: unknown[] = frameRecord([undefined])

/** Group 0's entries both passes share. */
function shared(): GPUBindGroupEntry[] {
  const { lists, variety, image } = naming,
    { ground } = variety
  return [
    { binding: BLADE_SHADOW_BINDINGS.uni, resource: { buffer: lists.seed.buffer } },
    ...sequentialEntries(
      [{ buffer: ground.block }, ground.heightsView, ground.wordsView],
      BLADE_SHADOW_BINDINGS.ground,
    ),
    { binding: BLADE_SHADOW_BINDINGS.draw, resource: { buffer: variety.draw } },
    { binding: BLADE_SHADOW_BINDINGS.wind, resource: { buffer: image.wind } },
    { binding: BLADE_SHADOW_BINDINGS.shade, resource: { buffer: lists.shade.buffer } },
    { binding: BLADE_SHADOW_BINDINGS.items, resource: { buffer: lists.items } },
    { binding: BLADE_SHADOW_BINDINGS.counters, resource: { buffer: lists.counters } },
  ]
}
const pagesEntries = (): GPUBindGroupEntry[] => [
  ...shared(),
  { binding: BLADE_SHADOW_BINDINGS.ranges, resource: naming.variety.ground.rangesView },
  { binding: BLADE_SHADOW_BINDINGS.records, resource: { buffer: naming.lists.records! } },
]
const cellsEntries = (): GPUBindGroupEntry[] => {
  const under = naming.underside
  return [
    ...shared(),
    ...sequentialEntries(
      [{ buffer: under.block }, under.heightsView, under.edgesView, under.blocksView],
      BLADE_SHADOW_BINDINGS.underside,
    ),
  ]
}
const pagesMapsEntries = () => pagedShadowBindGroupEntries(naming.res, BLADE_SHADOW_PAGES_SPECS)
const cellsMapsEntries = () => pagedShadowBindGroupEntries(naming.res, BLADE_SHADOW_CELLS_SPECS)

/** The pages' pass's phases (`BLADE_SHADOW_PHASE_*`) in their order, and their pipelines of the
 *  image, held in place: an image allocates nothing. */
const PHASE_ORDER = [
  BLADE_SHADOW_PHASE_MARK,
  BLADE_SHADOW_PHASE_COUNT,
  BLADE_SHADOW_PHASE_UNCACHED_FIRST,
  BLADE_SHADOW_PHASE_UNCACHED_LAST,
  BLADE_SHADOW_PHASE_NEAR,
  BLADE_SHADOW_PHASE_FAR,
  BLADE_SHADOW_PHASE_STILL,
  BLADE_SHADOW_PHASE_MOVING,
  BLADE_SHADOW_PHASE_SPILLED,
] as const
const PHASES = PHASE_ORDER.length
const phases: (GPUComputePipeline | undefined)[] = frameRecord(
  Array.from({ length: PHASES }, () => undefined),
)

/** The empty group of the pages' pass's group 1, once a device. */
const emptyGroup = oncePerDevice((device: GPUDevice) =>
  device.createBindGroup({
    label: PAGES_LABEL,
    layout: bladeShadowPrograms(device).empty,
    entries: [],
  }),
)

/** The pages' phases' dispatch (`bladeShadowPagesArgs`), three words, and its group, once a device:
 *  written at the head of each pass from the pages its image clears, before any phase reads it —
 *  apart from the counters the phases write, which a dispatch cannot both write and read from. */
const pagesArgsOf = oncePerDevice((device: GPUDevice) => {
  const buffer = device.createBuffer({
    label: `${GRASS_BLADES_PASS_PREFIX}shadow pages' dispatch`,
    size: 12,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
  })
  const group = device.createBindGroup({
    label: PAGES_LABEL,
    layout: bladeShadowPrograms(device).pagesArgsOut,
    entries: [{ binding: 0, resource: { buffer } }],
  })
  return { buffer, group }
})

/** The pages' phases' dispatch made on `device` (`pagesArgsOf`) retired and forgotten — the
 *  session that drew on it given back, or its device `replaced` (destroyed at once then) —: the
 *  next image on it makes one again. Whether there was one. */
export function releaseBladeShadowDispatch(device: GPUDevice, replaced = false) {
  const made = pagesArgsOf.known(device)
  if (!made) return false
  pagesArgsOf.forget(device)
  retire(device, made.buffer, replaced)
  return true
}

/** Whether a variety's shadows ask no page to move at an image: neither the wind nor the push moves
 *  a level (`windLevel` and `pushLevel` at most 0). `bladeShadowLevels` then answers no moving level
 *  (-1) for every map, the push's alike, so no static layer a clipmap's level (0 at least) clears
 *  asks to move (`bladeShadowDecide`), and the admission's phases (`BLADE_SHADOW_PHASE_NEAR`,
 *  `_FAR`) find none asking: they write nothing, and are not dispatched.
 *  @internal */
export const bladeShadowNoneMoves = (shadow: BladeShadowValues) =>
  shadow.windLevel <= 0 && (shadow.pushLevel ?? -1) <= 0

/** Whether phase `phase` is the admission's: none of it written where nothing moves
 *  (`bladeShadowNoneMoves`). */
const admits = (phase: number) =>
  phase === BLADE_SHADOW_PHASE_NEAR || phase === BLADE_SHADOW_PHASE_FAR

/** The lists of the varieties an image casts, in their order, held in place: an image allocates
 *  nothing once the most it cast is reached; emptied after the image. */
const castLists: (ShadowLists | undefined)[] = frameRecord([])

/**
 * The shadows of `varieties` (their first `count`) cast into the pages the shadow maps `res` clear
 * at this image, for the view of `gpu`, on `encoder`: every variety's counters emptied, then one
 * compute pass for them all — the phases' dispatch written once from the count of the pages the
 * image clears (`bladeShadowPagesArgs`), each variety's pages' phases dispatched from it, none at an
 * image that clears none. Whether it ran:
 * nothing while a stage compiles — the pages then hold no blade this image, as before the blades'
 * code arrived. Allocates nothing once its lists and groups are made: the same varieties, the same
 * maps, an image makes no buffer, no group and no entry.
 */
export function encodeBladeShadows(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: { viewKey?: object },
  res: PagedShadowResources,
  image: BladeShadowImage,
  varieties: readonly { key: object; variety: BladeShadowVariety }[],
  count: number,
) {
  const programs = bladeShadowPrograms(device)
  if (
    !readyStages(programs) ||
    count === 0 ||
    writeCasting(device, encoder, gpu, res, varieties, count) === 0
  ) {
    forgetStages()
    return false
  }
  const empty = emptyGroup(device),
    push = pushReadGroup(image.field),
    phasesArgs = pagesArgsOf(device)
  naming.image = image
  naming.res = res
  const pass = encoder.beginComputePass(SHADOW_PASS)
  let first = true
  for (let v = 0; v < count; v++) {
    const lists = castLists[v]
    if (!lists) continue
    bindVariety(device, programs, lists, varieties[v]!.variety)
    castVariety(pass, lists, empty, push, phasesArgs, first)
    first = false
  }
  pass.end()
  castLists.fill(undefined)
  pagesResources.fill(undefined)
  cellsResources.fill(undefined)
  forgetStages()
  mapsResources[0] = undefined
  forgetNaming()
  return true
}

/** The stages of the image but the phases (`phases`), held in place: let go after it. */
const stages = frameRecord({
  pagesArgs: undefined as GPUComputePipeline | undefined,
  args: undefined as GPUComputePipeline | undefined,
  sow: undefined as GPUComputePipeline | undefined,
})

/** The stages the image asked (`readyStages`) let go. */
function forgetStages() {
  phases.fill(undefined)
  stages.pagesArgs = stages.args = stages.sow = undefined
}

/** Every stage of `programs` asked into `phases` and `stages`: whether all are compiled. */
function readyStages(programs: ReturnType<typeof bladeShadowPrograms>) {
  stages.pagesArgs = programs.pagesArgs.get()
  stages.args = programs.args.get()
  stages.sow = programs.sow.get()
  for (let k = 0; k < PHASES; k++) phases[k] = programs.phases[k]!.get()
  return phases.every(Boolean) && !!stages.pagesArgs && !!stages.args && !!stages.sow
}

/** Every casting variety of the first `count` of `varieties` — one whose shadows reach a level —:
 *  its lists (`castLists`) fitted to the pool of `res`, its uniforms written and its counters
 *  emptied before the one pass. How many cast. */
function writeCasting(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: { viewKey?: object },
  res: PagedShadowResources,
  varieties: readonly { key: object; variety: BladeShadowVariety }[],
  count: number,
) {
  let casting = 0
  for (let v = 0; v < count; v++) {
    const { key, variety } = varieties[v]!
    if (variety.shadow.lastLevel < 0) continue
    const lists = ensureBladeShadowLists(device, gpu, key)
    fitRecords(lists, res.layout.poolPages)
    writeBladeShadowSeed(lists.seed.words.u.buffer, variety.values)
    lists.seed.send()
    writeBladeShadow(lists.shade.words.u.buffer, variety.shadow, lists.turns++)
    lists.shade.send()
    encoder.clearBuffer(lists.counters)
    lists.castAt = ++casts
    castLists[v] = lists
    casting++
  }
  return casting
}

/** The groups a variety's cast binds, found for it in place (`bindVariety`): let go after the
 *  image. */
const bound = frameRecord({
  own: undefined as unknown as GPUBindGroup,
  cells: undefined as unknown as GPUBindGroup,
  pagesMaps: undefined as unknown as GPUBindGroup,
  cellsMaps: undefined as unknown as GPUBindGroup,
})

/** The groups `variety`'s cast from `lists` binds (`bound`), of the image's `naming`. */
function bindVariety(
  device: GPUDevice,
  programs: ReturnType<typeof bladeShadowPrograms>,
  lists: ShadowLists,
  variety: BladeShadowVariety,
) {
  const underside = variety.underside ?? noUnderside(device)
  naming.lists = lists
  naming.variety = variety
  naming.underside = underside
  pagesResources[0] = cellsResources[0] = variety.ground
  pagesResources[1] = cellsResources[1] = variety.draw
  pagesResources[2] = cellsResources[2] = naming.image.wind
  pagesResources[3] = lists.records
  cellsResources[3] = underside
  mapsResources[0] = naming.res.current
  const { groups } = lists
  bound.own = groups.pages(device, programs.pages.own, pagesResources, pagesEntries, PAGES_LABEL)
  bound.cells = groups.cells(device, programs.cells.own, cellsResources, cellsEntries, CELLS_LABEL)
  bound.pagesMaps = groups.pagesMaps(
    device,
    programs.pages.maps,
    mapsResources,
    pagesMapsEntries,
    PAGES_LABEL,
  )
  bound.cellsMaps = groups.cellsMaps(
    device,
    programs.cells.maps,
    mapsResources,
    cellsMapsEntries,
    CELLS_LABEL,
  )
}

/** A variety's cast from `lists` encoded on `pass`, its groups `bound`: the phases' dispatch first
 *  where it is the `first`, its pages' phases, its cells' dispatch, its cells sown. */
function castVariety(
  pass: GPUComputePassEncoder,
  lists: ShadowLists,
  empty: GPUBindGroup,
  push: GPUBindGroup,
  phasesArgs: ReturnType<typeof pagesArgsOf>,
  first: boolean,
) {
  pass.setBindGroup(BLADE_SHADOW_MAPS_GROUP, bound.pagesMaps)
  if (first) {
    // The phases' dispatch, the same for every variety: the pages the image clears.
    pass.setBindGroup(0, empty)
    pass.setBindGroup(BLADE_SHADOW_PUSH_GROUP, phasesArgs.group)
    pass.setPipeline(stages.pagesArgs!)
    pass.dispatchWorkgroups(1)
  }
  pass.setBindGroup(0, bound.own)
  pass.setBindGroup(BLADE_SHADOW_PUSH_GROUP, empty)
  const still = bladeShadowNoneMoves(naming.variety.shadow)
  for (let k = 0; k < PHASES; k++) {
    if (still && admits(PHASE_ORDER[k]!)) continue
    pass.setPipeline(phases[k]!)
    pass.dispatchWorkgroupsIndirect(phasesArgs.buffer, 0)
  }
  pass.setPipeline(stages.args!)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(stages.sow!)
  pass.setBindGroup(0, bound.cells)
  pass.setBindGroup(BLADE_SHADOW_PUSH_GROUP, push)
  pass.setBindGroup(BLADE_SHADOW_MAPS_GROUP, bound.cellsMaps)
  pass.dispatchWorkgroupsIndirect(lists.counters, 4)
}
