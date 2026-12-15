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
import { bladeTileThreads, writeBladeSeed, type BladeSeedValues } from './seed.ts'
import {
  BLADE_ARGS_BINDINGS,
  BLADE_ARGS_WGSL,
  BLADE_SEED,
  BLADE_SEED_BINDINGS,
  BLADE_SEED_WGSL,
} from './seedWgsl.ts'

/** The labels of the seeding's passes and programs open with this. */
const GRASS_BLADES_PASS_PREFIX = 'Trillion3D grass blades '
/** The seeding's compute pass: tiles, their dispatch, cells, the draws' arguments. */
export const GRASS_BLADES_SEED_PASS = `${GRASS_BLADES_PASS_PREFIX}seed`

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
]

/** The layout of the arguments' program (`BLADE_ARGS_BINDINGS`). */
const argsLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(BLADE_ARGS_BINDINGS.uni, { minBindingSize: 4 * BLADE_SEED.words }),
  computeStorageEntry(BLADE_ARGS_BINDINGS.counters, false),
  computeStorageEntry(BLADE_ARGS_BINDINGS.args, true),
]

/** The seeding's four stages on a device, prepared off the frame, and their two layouts. */
export const bladeSeedPrograms = oncePerDevice((device: GPUDevice) => {
  const seed = labelledProgramParts(
    device,
    GRASS_BLADES_SEED_PASS,
    bladeSeedLayoutEntries(),
    BLADE_SEED_WGSL,
  )
  const args = labelledProgramParts(
    device,
    `${GRASS_BLADES_PASS_PREFIX}arguments`,
    argsLayoutEntries(),
    BLADE_ARGS_WGSL,
  )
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

/** What the seeding reads that the frame holds: the variety's ground clipmap, this image's depth
 *  and its pyramid (`GpuHiz.depth`), the surfaces' base colour (`colours[base]`). */
export interface BladeSeedTargets {
  readonly ground: GroundClipmap
  readonly depth: HizDepth
  readonly albedo: GPUTextureView
}

/** The bind groups of `lists`: the seeding's, made again where one of what it names changed — a
 *  resize, a terrain's clipmap, the tiles grown —; the arguments', made once. */
const groups = new WeakMap<
  BladeLists,
  { seed: ReturnType<typeof createCachedGroup>; args?: GPUBindGroup }
>()
/** What the seeding's group names, written in place at each image. */
const seedResources: unknown[] = []

function groupsOf(lists: BladeLists) {
  let held = groups.get(lists)
  if (!held) groups.set(lists, (held = { seed: createCachedGroup() }))
  return held
}

function seedGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  lists: BladeLists,
  { ground, depth, albedo }: BladeSeedTargets,
) {
  const [view, pyramid, levels] = depth.resources
  seedResources[0] = ground
  seedResources[1] = view
  seedResources[2] = pyramid
  seedResources[3] = levels.buffer
  seedResources[4] = albedo
  seedResources[5] = lists.tiles
  return groupsOf(lists).seed(
    device,
    layout,
    seedResources,
    () => [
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
    ],
    GRASS_BLADES_SEED_PASS,
  )
}

function argsGroup(device: GPUDevice, layout: GPUBindGroupLayout, lists: BladeLists) {
  const held = groupsOf(lists)
  return (held.args ??= device.createBindGroup({
    label: `${GRASS_BLADES_PASS_PREFIX}arguments`,
    layout,
    entries: bufferEntries([lists.uniform.buffer, lists.counters, lists.args]),
  }))
}

/**
 * The blades of one variety sown for this image into `lists` (`ensureBladeLists`, with room for
 * `bladeTileThreads(values)` tiles), on `encoder`: the uniform written from `values`, the counters
 * emptied, then one compute pass — the tiles of every ring tested (`bladeTiles`, a fixed count of
 * threads), the second pass's dispatch written (`bladeTileArgs`), the listed tiles' cells sown and
 * placed by range (`bladeCells`, indirect), the three draws' arguments written (`bladeDrawArgs`).
 * Whether it ran: nothing while a stage compiles, and the draws then draw nothing of `lists` this
 * image. Allocates nothing once its bind groups are made.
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
  const pass = encoder.beginComputePass({ label: GRASS_BLADES_SEED_PASS })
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
