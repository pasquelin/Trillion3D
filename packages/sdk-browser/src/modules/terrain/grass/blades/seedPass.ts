import { frameRecord } from '../../../../frame/frameRecord.ts'
import { GRASS_BLADES_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import {
  COMPUTE,
  computeStorageEntry,
  computeTextureEntry,
  bufferEntries,
  computeUniformEntry,
  sequentialEntries,
} from '../../../../gpu/core/computeBindings.ts'
import { labelledProgramParts, moduleStageOver } from '../../../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import {
  dispatchRows,
  groupWidth,
  groupWidthConstants,
  WORKGROUP_THREADS,
} from '../../../../gpu/dispatch/grid.ts'
import {
  hizDepthBindEntries,
  hizDepthEntries,
} from '../../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { HizDepth } from '../../../../visibility/hiz/gpu/types.ts'
import type { GroundClipmap } from './groundClipmap.ts'
import { groundClipmapLayoutEntries, groundRangesLayoutEntry } from './groundClipmapWgsl.ts'
import type { BladeLists } from './bladeLists.ts'
import { noUnderside, type UndersideBound } from './underside.ts'
import { undersideLayoutEntries } from './undersideWgsl.ts'
import { bladeTileThreads, writeBladeSeed, type BladeSeedValues } from './seed.ts'
import {
  BLADE_ARGS_BINDINGS,
  BLADE_ARGS_WGSL,
  BLADE_SEED,
  BLADE_SEED_BINDINGS,
  BLADE_SEED_WGSL,
} from './seedWgsl.ts'

/** @internal The seeding's compute pass: tiles, their dispatch, cells, the draws' arguments. */
export const GRASS_BLADES_SEED_PASS = `${GRASS_BLADES_PASS_PREFIX}seed`
/** The arguments' program and group. */
const ARGUMENTS_LABEL = `${GRASS_BLADES_PASS_PREFIX}arguments`

/** The seeding pass's descriptor, made once. */
const SEED_PASS: GPUComputePassDescriptor = { label: GRASS_BLADES_SEED_PASS }

/** The layout of the seeding's two passes (`BLADE_SEED_BINDINGS`). */
const bladeSeedLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(BLADE_SEED_BINDINGS.uni, { minBindingSize: 4 * BLADE_SEED.words }),
  ...groundClipmapLayoutEntries(BLADE_SEED_BINDINGS.ground),
  ...hizDepthEntries(BLADE_SEED_BINDINGS.hiz, COMPUTE),
  computeTextureEntry(BLADE_SEED_BINDINGS.albedo, 'unfilterable-float'),
  computeStorageEntry(BLADE_SEED_BINDINGS.tiles, true),
  computeStorageEntry(BLADE_SEED_BINDINGS.counters, true),
  computeStorageEntry(BLADE_SEED_BINDINGS.records, true),
  groundRangesLayoutEntry(BLADE_SEED_BINDINGS.ranges),
  ...undersideLayoutEntries(BLADE_SEED_BINDINGS.underside),
]

/** The layout of the arguments' program (`BLADE_ARGS_BINDINGS`). */
const argsLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(BLADE_ARGS_BINDINGS.uni, { minBindingSize: 4 * BLADE_SEED.words }),
  computeStorageEntry(BLADE_ARGS_BINDINGS.counters, false),
  computeStorageEntry(BLADE_ARGS_BINDINGS.args, true),
]

/** The seeding's four stages on a device, prepared off the frame, and their two layouts. */
const bladeSeedPrograms = oncePerDevice((device: GPUDevice) => {
  const seed = labelledProgramParts(
    device,
    GRASS_BLADES_SEED_PASS,
    bladeSeedLayoutEntries(),
    BLADE_SEED_WGSL,
  )
  const args = labelledProgramParts(device, ARGUMENTS_LABEL, argsLayoutEntries(), BLADE_ARGS_WGSL)
  const stage = (parts: typeof seed, entry: string, constants?: Record<string, number>) =>
    moduleStageOver(
      device,
      [parts.layout],
      parts.module,
      entry,
      `${GRASS_BLADES_PASS_PREFIX}${entry}`,
      constants,
    )
  return {
    seedLayout: seed.layout,
    argsLayout: args.layout,
    tiles: stage(seed, 'bladeTiles'),
    cells: stage(seed, 'bladeCells'),
    tileArgs: stage(args, 'bladeTileArgs', groupWidthConstants(groupWidth(device.limits))),
    drawArgs: stage(args, 'bladeDrawArgs'),
  }
})

/** The seeding's four stages on `device`, in the order an image runs them (`bladeSeedPrograms`).
 *  @internal */
export function bladeSeedStages(device: GPUDevice) {
  const { tiles, cells, tileArgs, drawArgs } = bladeSeedPrograms(device)
  return [tiles, tileArgs, cells, drawArgs]
}

/** Asks every stage of the seeding (`PassSlotCode.ask`): the frames wait for them. */
export function askBladeSeedPrograms(device: GPUDevice) {
  for (const stage of bladeSeedStages(device)) stage.ask()
}

/** What the seeding reads that the frame holds: the variety's ground clipmap, this image's depth
 *  and its pyramid (`GpuHiz.depth`), the surfaces' base colour (`colours[base]`), and the objects'
 *  undersides over its terrain (`ensureUndersideMap`) — none, a map of nothing (`noUnderside`),
 *  read by no blade while the values leave `BLADE_UNDERSIDE` off. */
export interface BladeSeedTargets {
  readonly ground: GroundClipmap
  readonly depth: HizDepth
  readonly albedo: GPUTextureView
  readonly underside?: UndersideBound
}

/** The bind groups of `lists`, each made again where one of what it names changed — a resize, a
 *  terrain's clipmap, the tiles or the records grown, a replaced device. */
const groups = new WeakMap<
  BladeLists,
  { seed: ReturnType<typeof createCachedGroup>; args: ReturnType<typeof createCachedGroup> }
>()
/** What the seeding's group and the arguments' name, written in place at each image and let go once
 *  its group is found (`forgetNaming`): a view ended or a grass stopped is held by none. */
const seedResources: unknown[] = frameRecord([])
const argsResources: unknown[] = frameRecord([])

/** What the group being made names, set in place before each ask and let go after it
 *  (`forgetNaming`): the entries' one function reads them, made once, so that an image allocates
 *  nothing. */
const naming = frameRecord({
  lists: undefined as unknown as BladeLists,
  targets: undefined as unknown as BladeSeedTargets,
  underside: undefined as unknown as UndersideBound,
})
const seedEntries = (): GPUBindGroupEntry[] => {
  const { lists, underside: under } = naming,
    { ground, depth, albedo } = naming.targets
  return [
    { binding: BLADE_SEED_BINDINGS.uni, resource: { buffer: lists.uniform.buffer } },
    ...sequentialEntries(
      [{ buffer: ground.block }, ground.heightsView, ground.wordsView],
      BLADE_SEED_BINDINGS.ground,
    ),
    ...hizDepthBindEntries(BLADE_SEED_BINDINGS.hiz, depth),
    { binding: BLADE_SEED_BINDINGS.albedo, resource: albedo },
    { binding: BLADE_SEED_BINDINGS.tiles, resource: { buffer: lists.tiles } },
    { binding: BLADE_SEED_BINDINGS.counters, resource: { buffer: lists.counters } },
    { binding: BLADE_SEED_BINDINGS.records, resource: { buffer: lists.records } },
    { binding: BLADE_SEED_BINDINGS.ranges, resource: ground.rangesView },
    ...sequentialEntries(
      [{ buffer: under.block }, under.heightsView, under.edgesView, under.blocksView],
      BLADE_SEED_BINDINGS.underside,
    ),
  ]
}
const argsEntries = () =>
  bufferEntries([naming.lists.uniform.buffer, naming.lists.counters, naming.lists.args])

/** Lets go of what the last group asked named, in place: the lists and the frame's targets of an
 *  image are held by their bind groups alone, never past their view by this module. */
function forgetNaming() {
  seedResources.fill(undefined)
  argsResources.fill(undefined)
  naming.lists = undefined as unknown as BladeLists
  naming.targets = undefined as unknown as BladeSeedTargets
  naming.underside = undefined as unknown as UndersideBound
}

function groupsOf(lists: BladeLists) {
  let held = groups.get(lists)
  if (!held) groups.set(lists, (held = { seed: createCachedGroup(), args: createCachedGroup() }))
  return held
}

function seedGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  lists: BladeLists,
  targets: BladeSeedTargets,
) {
  const resources = targets.depth.resources
  seedResources[0] = targets.ground
  seedResources[1] = resources[0]
  seedResources[2] = resources[1]
  seedResources[3] = resources[2].buffer
  seedResources[4] = targets.albedo
  seedResources[5] = lists.tiles
  seedResources[6] = lists.records
  const underside = targets.underside ?? noUnderside(device)
  seedResources[7] = underside
  naming.lists = lists
  naming.targets = targets
  naming.underside = underside
  const group = groupsOf(lists).seed(
    device,
    layout,
    seedResources,
    seedEntries,
    GRASS_BLADES_SEED_PASS,
  )
  forgetNaming()
  return group
}

function argsGroup(device: GPUDevice, layout: GPUBindGroupLayout, lists: BladeLists) {
  argsResources[0] = lists.args
  naming.lists = lists
  const group = groupsOf(lists).args(device, layout, argsResources, argsEntries, ARGUMENTS_LABEL)
  forgetNaming()
  return group
}

/**
 * The blades of one variety sown for this image into `lists` (`ensureBladeLists`, with room for
 * `values` — its own, `bladeSeedValuesOf`), on `encoder`: the uniform written from `values`, the counters
 * emptied, then one compute pass — the tiles of every ring tested (`bladeTiles`, a fixed count of
 * threads), the second pass's dispatch written (`bladeTileArgs`), the listed tiles' cells sown and
 * placed by range (`bladeCells`, indirect), the seven draws' arguments written (`bladeDrawArgs`).
 * Whether it ran: nothing while a stage compiles, and the draws then draw nothing of `lists` this
 * image. Allocates nothing once its bind groups are made: the targets and the lists the same, an
 * image makes no group and no entry.
 */
export function encodeBladeSeed(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  lists: BladeLists,
  values: BladeSeedValues,
  targets: BladeSeedTargets,
) {
  const programs = bladeSeedPrograms(device)
  const tiles = programs.tiles.get(),
    cells = programs.cells.get(),
    tileArgs = programs.tileArgs.get(),
    drawArgs = programs.drawArgs.get()
  if (!tiles || !cells || !tileArgs || !drawArgs) return false
  writeBladeSeed(lists.uniform.words.u.buffer, values)
  lists.uniform.send()
  encoder.clearBuffer(lists.counters)
  const seed = seedGroup(device, programs.seedLayout, lists, targets),
    args = argsGroup(device, programs.argsLayout, lists)
  const pass = encoder.beginComputePass(SEED_PASS)
  pass.setPipeline(tiles)
  pass.setBindGroup(0, seed)
  dispatchRows(
    pass,
    ceilDiv(bladeTileThreads(values), WORKGROUP_THREADS),
    1,
    groupWidth(device.limits),
  )
  pass.setPipeline(tileArgs)
  pass.setBindGroup(0, args)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(cells)
  pass.setBindGroup(0, seed)
  pass.dispatchWorkgroupsIndirect(lists.args, 0)
  pass.setPipeline(drawArgs)
  pass.setBindGroup(0, args)
  pass.dispatchWorkgroups(1)
  pass.end()
  return true
}
