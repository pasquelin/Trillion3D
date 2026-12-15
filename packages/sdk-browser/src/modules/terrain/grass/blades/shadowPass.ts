import {
  GRASS_BLADES_PASS_PREFIX,
  GRASS_BLADES_SHADOW_PASS,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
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
import {
  dispatchRows,
  groupWidth,
  groupWidthConstants,
  WORKGROUP_THREADS,
} from '../../../../gpu/dispatch/grid.ts'
import {
  pagedShadowBindGroupEntries,
  pagedShadowBindGroupLayoutEntries,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { BLADE_DRAW } from './bladeWgsl.ts'
import type { GroundClipmap } from './groundClipmap.ts'
import { groundClipmapLayoutEntries, groundRangesLayoutEntry } from './groundClipmapWgsl.ts'
import type { PushField } from './pushers.ts'
import { pushFieldLayoutEntries } from './pushWgsl.ts'
import type { BladeSeedValues } from './seed.ts'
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
  BLADE_SHADOW_PUSH_GROUP,
  BLADE_SHADOW_ROOM,
} from './shadowWgsl.ts'

/**
 * THE BLADES' SHADOWS ON THE DEVICE (`shadowWgsl.ts` says what they draw): for each variety that
 * casts, its uniforms written, its counters emptied, then one compute pass — the moving pages
 * listed, the still ones after, the cells' dispatch written, the cells sown and rastered into the
 * pool. Run by the shadow maps between their raster and their pages' merge, over the pages the image
 * clears (`PagedShadowResources.pagesToClear`): a frame that clears none lists nothing and draws
 * nothing. Each view holds, for each variety, two uniforms, the items (`BLADE_SHADOW_ROOM` of
 * `BLADE_SHADOW_ITEM_BYTES`, 80 kB) and the counters: made at its first image, the same after, let
 * go with the view or the variety, destroyed at once where the device was replaced.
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

/** The two programs, their three layouts each and their four stages on a device, prepared off the
 *  frame. */
export const bladeShadowPrograms = oncePerDevice((device: GPUDevice) => {
  const layout = (label: string, entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label, entries })
  const pages = {
    own: layout(PAGES_LABEL, [
      ...sharedEntries(),
      computeStorageEntry(BLADE_SHADOW_BINDINGS.items, true),
      computeStorageEntry(BLADE_SHADOW_BINDINGS.counters, true),
      groundRangesLayoutEntry(BLADE_SHADOW_BINDINGS.ranges),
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
    push: layout(
      CELLS_LABEL,
      pushFieldLayoutEntries().map((entry) => ({ ...entry, visibility: COMPUTE })),
    ),
    maps: layout(CELLS_LABEL, pagedShadowBindGroupLayoutEntries(BLADE_SHADOW_CELLS_SPECS, COMPUTE)),
    module: device.createShaderModule({ label: CELLS_LABEL, code: BLADE_SHADOW_CELLS_WGSL }),
  }
  // The pages' pass binds no push field: its group 1 is empty.
  const empty = layout(PAGES_LABEL, [])
  const pagesLayouts = [pages.own, empty, pages.maps],
    cellsLayouts = [cells.own, cells.push, cells.maps]
  const stage = (
    layouts: GPUBindGroupLayout[],
    module: GPUShaderModule,
    entry: string,
    constants?: Record<string, number>,
  ) =>
    moduleStageOver(
      device,
      layouts,
      module,
      entry,
      `${GRASS_BLADES_PASS_PREFIX}${entry}`,
      constants,
    )
  return {
    pages,
    cells,
    empty,
    moving: stage(pagesLayouts, pages.module, 'bladeShadowPages', { BLADE_SHADOW_PHASE: 0 }),
    still: stage(pagesLayouts, pages.module, 'bladeShadowPages', { BLADE_SHADOW_PHASE: 1 }),
    args: stage(
      pagesLayouts,
      pages.module,
      'bladeShadowArgs',
      groupWidthConstants(groupWidth(device.limits)),
    ),
    sow: stage(cellsLayouts, cells.module, 'bladeShadowCells'),
  }
})

/** Every stage of the shadows asked ahead, as a frame's entry asks the programs its next image
 *  binds. */
export function askBladeShadowPrograms(device: GPUDevice) {
  const programs = bladeShadowPrograms(device)
  programs.moving.ask()
  programs.still.ask()
  programs.args.ask()
  programs.sow.ask()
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

/** A variety's lists of shadows for a view (above). */
interface ShadowLists {
  readonly device: GPUDevice
  readonly seed: UniformBlock
  readonly shade: UniformBlock
  readonly items: GPUBuffer
  readonly counters: GPUBuffer
  readonly groups: {
    pages: ReturnType<typeof createCachedGroup>
    pagesMaps: ReturnType<typeof createCachedGroup>
    cells: ReturnType<typeof createCachedGroup>
    cellsMaps: ReturnType<typeof createCachedGroup>
  }
  /** Asked at the last image (`sweepBladeShadows`). */
  asked: boolean
}

/** Bytes a variety's lists hold. */
export const BLADE_SHADOW_LISTS_BYTES =
  4 * (BLADE_SEED.words + BLADE_SHADOW.words + BLADE_SHADOW_COUNTERS) +
  BLADE_SHADOW_ROOM * BLADE_SHADOW_ITEM_BYTES

function createLists(device: GPUDevice): ShadowLists {
  return {
    device,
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
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
    }),
    groups: {
      pages: createCachedGroup(),
      pagesMaps: createCachedGroup(2),
      cells: createCachedGroup(),
      cellsMaps: createCachedGroup(2),
    },
    asked: false,
  }
}

/** `lists` retired with the image that may name them; at once where their device was replaced. */
function retireLists(lists: ShadowLists, replaced = false) {
  const { device } = lists
  retire(device, lists.seed.buffer, replaced)
  retire(device, lists.shade.buffer, replaced)
  retire(device, lists.items, replaced)
  retire(device, lists.counters, replaced)
}

/** A view's lists by the key its caller holds each variety by. */
type ViewLists = Map<object, ShadowLists>

const views = viewState<ViewLists>(
  (all) => {
    all.forEach((lists) => retireLists(lists))
    all.clear()
  },
  (all) => all.size * BLADE_SHADOW_LISTS_BYTES,
)

/** The lists of variety `key` for the view of `gpu` on `device`: made at the first ask, found again
 *  at no allocation; made again on a replaced device, the old ones destroyed at once. */
export function ensureBladeShadowLists(device: GPUDevice, gpu: { viewKey?: object }, key: object) {
  let all = views.get(gpu)
  if (!all) views.set(gpu, (all = new Map()))
  let lists = all.get(key)
  if (lists && lists.device !== device) {
    retireLists(lists, true)
    lists = undefined
  }
  if (!lists) all.set(key, (lists = createLists(device)))
  lists.asked = true
  return lists
}

let sweeping: ViewLists | undefined
function sweepLists(lists: ShadowLists, key: object) {
  if (!lists.asked) {
    retireLists(lists)
    sweeping!.delete(key)
  }
  lists.asked = false
}

/** The view of `gpu`'s lists after an image cast every variety: those not asked at this image
 *  (`ensureBladeShadowLists`) let go — a variety that casts no more, a grass that ended —, retired
 *  with the image that may name them. Allocates nothing. */
export function sweepBladeShadows(gpu: { viewKey?: object }) {
  const all = views.get(gpu)
  if (!all) return
  sweeping = all
  all.forEach(sweepLists)
  sweeping = undefined
}

/** Every list of the view of `gpu` let go: whether it held any. */
export const releaseBladeShadowsView = (gpu: { viewKey?: object }) => views.release(gpu)

/** The bytes the view of `gpu`'s lists hold. */
export function bladeShadowBytes(gpu: { viewKey?: object }) {
  const all = views.get(gpu)
  return all ? all.size * BLADE_SHADOW_LISTS_BYTES : 0
}

/** What the group being made names, set in place before each ask, so that an image allocates
 *  nothing; let go once the image cast (`forgetNaming`). */
const naming = {
  lists: undefined as unknown as ShadowLists,
  variety: undefined as unknown as BladeShadowVariety,
  image: undefined as unknown as BladeShadowImage,
  res: undefined as unknown as PagedShadowResources,
  underside: undefined as unknown as UndersideBound,
}
/** What the groups were made of let go, once an image cast: no session's maps nor variety held. */
function forgetNaming() {
  naming.lists = undefined as unknown as ShadowLists
  naming.variety = undefined as unknown as BladeShadowVariety
  naming.image = undefined as unknown as BladeShadowImage
  naming.res = undefined as unknown as PagedShadowResources
  naming.underside = undefined as unknown as UndersideBound
}
/** The resources each group names, of fixed length and written in place: an array emptied by
 *  `length = 0` gives its store back (`cachedGroup.ts`). Cleared after the image, holding nothing. */
const pagesResources: unknown[] = [undefined, undefined, undefined]
const cellsResources: unknown[] = [undefined, undefined, undefined, undefined]
const mapsResources: unknown[] = [undefined]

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

/** The empty group of the pages' pass's group 1, once a device. */
const emptyGroup = oncePerDevice((device: GPUDevice) =>
  device.createBindGroup({
    label: PAGES_LABEL,
    layout: bladeShadowPrograms(device).empty,
    entries: [],
  }),
)

/** The compute twin of the field's read group (`pushReadGroup`), by the textures' turn: four at
 *  most a field, each made once. */
const pushGroups = new WeakMap<PushField, (GPUBindGroup | undefined)[]>()
function pushGroup(device: GPUDevice, field: PushField) {
  let held = pushGroups.get(field)
  if (!held) pushGroups.set(field, (held = []))
  const at = field.now * 2 + field.then
  return (held[at] ??= device.createBindGroup({
    label: CELLS_LABEL,
    layout: bladeShadowPrograms(device).cells.push,
    entries: [
      { binding: 0, resource: { buffer: field.view.buffer } },
      { binding: 1, resource: field.views[field.now] },
      { binding: 2, resource: field.views[field.then] },
    ],
  }))
}

/**
 * The shadows of `varieties` (their first `count`) cast into the pages the shadow maps `res` clear
 * at this image, for the view of `gpu`, on `encoder`: one compute pass. Whether it ran: nothing while
 * a stage compiles — the pages then hold no blade this image, as before the blades' code arrived.
 * Allocates nothing once its lists and groups are made: the same varieties, the same maps, an
 * image makes no buffer, no group and no entry.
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
  const moving = programs.moving.get(),
    still = programs.still.get(),
    args = programs.args.get(),
    sow = programs.sow.get()
  if (!moving || !still || !args || !sow || count === 0) return false
  const threads = ceilDiv(2 * res.layout.poolPages, WORKGROUP_THREADS),
    width = groupWidth(device.limits)
  const empty = emptyGroup(device),
    push = pushGroup(device, image.field)
  let pass: GPUComputePassEncoder | undefined
  for (let v = 0; v < count; v++) {
    const { key, variety } = varieties[v]!
    if (variety.shadow.lastLevel < 0) continue
    const lists = ensureBladeShadowLists(device, gpu, key)
    writeBladeShadowSeed(lists.seed.words.u.buffer, variety.values)
    lists.seed.send()
    writeBladeShadow(lists.shade.words.u.buffer, variety.shadow)
    lists.shade.send()
    if (pass) pass.end()
    encoder.clearBuffer(lists.counters)
    const underside = variety.underside ?? noUnderside(device)
    naming.lists = lists
    naming.variety = variety
    naming.image = image
    naming.res = res
    naming.underside = underside
    pagesResources[0] = cellsResources[0] = variety.ground
    pagesResources[1] = cellsResources[1] = variety.draw
    pagesResources[2] = cellsResources[2] = image.wind
    cellsResources[3] = underside
    mapsResources[0] = res.current
    const own = lists.groups.pages(
      device,
      programs.pages.own,
      pagesResources,
      pagesEntries,
      PAGES_LABEL,
    )
    const cells = lists.groups.cells(
      device,
      programs.cells.own,
      cellsResources,
      cellsEntries,
      CELLS_LABEL,
    )
    const pagesMaps = lists.groups.pagesMaps(
      device,
      programs.pages.maps,
      mapsResources,
      pagesMapsEntries,
      PAGES_LABEL,
    )
    const cellsMaps = lists.groups.cellsMaps(
      device,
      programs.cells.maps,
      mapsResources,
      cellsMapsEntries,
      CELLS_LABEL,
    )
    pass = encoder.beginComputePass(SHADOW_PASS)
    pass.setBindGroup(0, own)
    pass.setBindGroup(BLADE_SHADOW_PUSH_GROUP, empty)
    pass.setBindGroup(BLADE_SHADOW_MAPS_GROUP, pagesMaps)
    pass.setPipeline(moving)
    dispatchRows(pass, threads, 1, width)
    pass.setPipeline(still)
    dispatchRows(pass, threads, 1, width)
    pass.setPipeline(args)
    pass.dispatchWorkgroups(1)
    pass.setPipeline(sow)
    pass.setBindGroup(0, cells)
    pass.setBindGroup(BLADE_SHADOW_PUSH_GROUP, push)
    pass.setBindGroup(BLADE_SHADOW_MAPS_GROUP, cellsMaps)
    pass.dispatchWorkgroupsIndirect(lists.counters, 4)
  }
  pass?.end()
  pagesResources.fill(undefined)
  cellsResources.fill(undefined)
  mapsResources[0] = undefined
  forgetNaming()
  return pass !== undefined
}
