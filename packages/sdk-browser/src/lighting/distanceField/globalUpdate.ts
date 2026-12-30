import { writeSplitDouble } from '../../../../math/src/float/splitDouble.ts'
import { alignUp, ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import {
  clipmapMipResolution,
  WORLD_FIELD_MAX_CLIPMAPS as MAX,
  WORLD_FIELD_MIP_PROPAGATION_STEPS as MIP_STEPS,
} from '../../../../sdk-core/src/lighting/worldField.ts'
import type { WorldFieldSettings } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { wordsOf } from '../../gpu/core/wordViews.ts'
import { dispatchCubes, dispatchRows, WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { ALLOCATE_ENTRIES } from './allocateWgsl.ts'
import { SETTLE_ENTRY } from './allocateOrderedWgsl.ts'
import { ARGS, CLIP_BLOCK, CLIP_BLOCK_BYTES, CONTROL } from './clipmapBlock.ts'
import { writeClipmapBlock, writePackedClipmap, writeUpdateBounds } from './clipmapUniforms.ts'
import { COMPOSE_ENTRY } from './composeWgsl.ts'
import { COVERAGE_ENTRY } from './coverageWgsl.ts'
import { OBJECT_GRID_ENTRY } from './objectGridWgsl.ts'
import { CULL_BLOCK, CULL_ENTRIES, OBJECT_COUNTS } from './cullWgsl.ts'
import type { GlobalGroups } from './globalGroups.ts'
import type { GlobalPipelines, StageKey } from './globalPipelines.ts'
import { UPDATE_BOUND_CAPACITY, type GlobalResources } from './globalResources.ts'
import { MIP_BLOCK, MIP_BLOCK_BYTES, MIP_ENTRIES } from './mipWgsl.ts'
import { CACHE_FULL, CACHE_STATIC } from './objectTracker.ts'
import type { Vec3 } from './regionBounds.ts'
import type { ClipmapPlan, RegionPlan } from './updateRegions.ts'

const RESET_PASS: GPUComputePassDescriptor = { label: 'Trillion3D world field reset' }
const STATIC_PASS: GPUComputePassDescriptor = {
  label: 'Trillion3D world field update, static',
}
const MOVABLE_PASS: GPUComputePassDescriptor = {
  label: 'Trillion3D world field update, movable',
}

/**
 * ONE FRAME OF THE WORLD FIELD'S UPDATE, encoded. Given the plan of the clipmaps
 * (`updateRegions.ts`), it writes the blocks, regions and records the passes read, then for each
 * cache — the static meshes first, then the movable ones over them — one compute pass whose
 * dispatches follow the stages in this order: the placements culled to the clipmaps,
 * the update regions turned into page tiles and culling cells, the placements culled to the cells,
 * the pages allocated, the free pages returned, the pages composited, their coverage written and flagged
 * (while a ray is marched through the field) and their object grid composited (while a pass reads it),
 * and, for the last cache, the coarse mip propagated, over the box of it each clipmap's plan names
 * (`ClipmapPlan.mipBox`), or whole. Each stage is one dispatch for every clipmap the pass updates,
 * however many: the pass binds their blocks as one array and their tiles share one list, each naming
 * its clipmap (`clipmapCommonWgsl.ts`); a stage costs the GPU its dispatch once, not once a clipmap.
 * When the plan says the field begins again, the page tables are filled with no page and the free
 * list made first.
 */

/** What an update is encoded from. */
export interface UpdateContext {
  readonly device: GPUDevice
  readonly res: GlobalResources
  readonly pipelines: GlobalPipelines
  readonly groups: GlobalGroups
  readonly scene: GPUBindGroup
  readonly settings: WorldFieldSettings
  readonly plan: RegionPlan
  /** The camera, centimetres. */
  readonly origin: Vec3
  /** The placements the scene holds. */
  readonly objects: number
  /** Whether rays are marched through the field: the pages composed have their coverage written and flagged
   *  where only two-sided meshes reach them (`coverageWgsl.ts`). */
  readonly traced: boolean
  /** Whether a pass reads the object grid: the pages composed have their object grid composited
   *  (`objectGridWgsl.ts`). */
  readonly grid: boolean
}

const blockOffset = (cache: number, rank: number) => (cache * MAX + rank) * CLIP_BLOCK_BYTES
const stage = (ctx: UpdateContext, key: StageKey, entry: string) => ctx.pipelines.stage(key, entry)

// The words of a clipmap's block and of its regions, of a cache's culling records, of its culling
// block and of a mip block, each written then sent within one call: `writeBuffer` copies what it is
// given.
const block = new Float32Array(CLIP_BLOCK.words)
const blockInts = wordsOf(block)
let regions = new Float32Array(0)
const packed = new Float32Array(MAX * 12)
const packedInts = wordsOf(packed)
const cullWords = new Float32Array(CULL_BLOCK.words)
const cullInts = wordsOf(cullWords)
const mipWords = new Float32Array(MIP_BLOCK.words)
const mipInts = wordsOf(mipWords)

/** Writes everything one cache's passes read, for its active clipmaps. A block's every word and a
 *  region's are written for each clipmap; the records past the active clipmaps' are zero. */
function writeInputs(ctx: UpdateContext, cache: number, active: readonly ClipmapPlan[]) {
  const { device, res, settings } = ctx
  packed.fill(0, active.length * 12)
  const parent = settings.worldFieldCacheMostlyStaticSeparately && cache === CACHE_FULL
  for (let rank = 0; rank < active.length; rank++) {
    const plan = active[rank]
    const boundsBase = (cache * MAX + rank) * UPDATE_BOUND_CAPACITY
    writeClipmapBlock(block, blockInts, 0, {
      settings,
      plan,
      rank,
      maxPages: res.maxPages,
      objectStride: res.objectStride,
      boundsBase,
      parent,
    })
    device.queue.writeBuffer(res.blocks, blockOffset(cache, rank), block)
    const regionWords = plan.updates.length * 8
    regions = resized(regions, regionWords)
    writeUpdateBounds(regions, plan)
    device.queue.writeBuffer(res.bounds, boundsBase * 32, regions, 0, regionWords)
    writePackedClipmap(packed, packedInts, rank * 12, settings, plan, ctx.origin)
  }
  device.queue.writeBuffer(res.packed, cache * MAX * 48, packed)
  writeCullBlock(ctx, cache, active.length)
}

/** The block of the culling of the placements to a cache's clipmaps. */
function writeCullBlock(ctx: UpdateContext, cache: number, clipmaps: number) {
  const at = CULL_BLOCK.at
  const separately = ctx.settings.worldFieldCacheMostlyStaticSeparately
  cullInts[at.acceptMobility] = !separately ? 2 : cache === CACHE_FULL ? 1 : 0
  cullInts[at.clipmaps] = clipmaps
  cullInts[at.objectStride] = ctx.res.objectStride
  cullInts[at.packedBase] = cache * MAX
  for (let k = 0; k < 3; k++)
    writeSplitDouble(cullWords, at.translationHigh + k, at.translationLow + k, -ctx.origin[k])
  ctx.device.queue.writeBuffer(ctx.res.cullBlocks, cache * CLIP_BLOCK_BYTES, cullWords)
}

/** The clears a cache's passes start from: the counters and the list of culled placements. The
 *  culling grids' headers are not: a stage reads the header of a cell it lists alone, which the
 *  culling to the grid writes first. */
function clearCache(encoder: GPUCommandEncoder, ctx: UpdateContext) {
  const { res } = ctx
  // Every word but the free list's allocator and the pages composited this image by all the caches (`CONTROL.updated`).
  encoder.clearBuffer(res.control, 4, (CONTROL.updated - 1) * 4)
  if (res.objects) encoder.clearBuffer(res.objects, 0, OBJECT_COUNTS * 4)
}

/** The page tables and the free list made anew. */
function encodeReset(encoder: GPUCommandEncoder, ctx: UpdateContext, offset: number) {
  const pass = encoder.beginComputePass(RESET_PASS)
  pass.setPipeline(stage(ctx, 'fill', MIP_ENTRIES.fill))
  for (const { group, size } of ctx.groups.fill) {
    pass.setBindGroup(0, group)
    dispatchCubes(pass, size[0], size[1], size[2])
  }
  pass.setPipeline(stage(ctx, 'lists', ALLOCATE_ENTRIES.init))
  pass.setBindGroup(0, ctx.groups.lists.updates, [offset])
  dispatchRows(pass, ceilDiv(ctx.res.maxPages, WORKGROUP_THREADS))
  pass.end()
}

/** The stages from the placements' culling to the allocation of the pages, each one dispatch for
 *  the `count` clipmaps of `cache` the pass updates, whose blocks it binds at `offset`. */
function encodeCulling(
  pass: GPUComputePassEncoder,
  ctx: UpdateContext,
  cache: number,
  count: number,
  offset: readonly number[],
) {
  const { groups, res } = ctx
  if (ctx.objects > 0) {
    pass.setPipeline(stage(ctx, 'cull', CULL_ENTRIES.clipmap))
    pass.setBindGroup(0, ctx.scene)
    pass.setBindGroup(1, groups.cull, [cache * CLIP_BLOCK_BYTES])
    dispatchRows(pass, ceilDiv(ctx.objects, WORKGROUP_THREADS))
  }
  // Every clipmap's cells, one clipmap above the other.
  const { cells } = res.sizes
  pass.setPipeline(stage(ctx, 'tiles', CULL_ENTRIES.tiles))
  pass.setBindGroup(0, groups.tiles, offset)
  pass.dispatchWorkgroups(cells, cells, cells * count)
  pass.setPipeline(stage(ctx, 'lists', ALLOCATE_ENTRIES.updateArgs))
  pass.setBindGroup(0, groups.lists.updates, offset)
  pass.dispatchWorkgroups(1)
  // Every cell listed has its header written, however few placements: the stages after it read none other.
  pass.setPipeline(stage(ctx, 'grid', CULL_ENTRIES.grid))
  pass.setBindGroup(0, ctx.scene)
  pass.setBindGroup(1, groups.grid, offset)
  pass.dispatchWorkgroupsIndirect(res.args, ARGS.cells * 4)
}

/** The stages from the allocation of the pages to their composition, each one dispatch for every
 *  clipmap of `cache` the pass updates, whose blocks it binds at `offset`. */
function encodeComposition(
  pass: GPUComputePassEncoder,
  ctx: UpdateContext,
  cache: number,
  offset: readonly number[],
) {
  const { groups, res } = ctx
  const own = cache === CACHE_STATIC ? groups.static : groups.full
  pass.setPipeline(stage(ctx, 'allocate', ALLOCATE_ENTRIES.allocate))
  pass.setBindGroup(0, ctx.scene)
  pass.setBindGroup(1, own.allocate, offset)
  pass.dispatchWorkgroupsIndirect(res.args, ARGS.pages * 4)
  if (ctx.pipelines.ordered) {
    pass.setPipeline(stage(ctx, 'allocate', SETTLE_ENTRY))
    pass.dispatchWorkgroups(1)
  }
  pass.setPipeline(stage(ctx, 'lists', ALLOCATE_ENTRIES.returnArgs))
  pass.setBindGroup(0, groups.lists.returned, offset)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(stage(ctx, 'lists', ALLOCATE_ENTRIES.returnPages))
  pass.setBindGroup(0, groups.lists.idle, offset)
  pass.dispatchWorkgroupsIndirect(res.returnArgs, ARGS.returned * 4)
  pass.setPipeline(stage(ctx, 'lists', ALLOCATE_ENTRIES.composeArgs))
  pass.setBindGroup(0, groups.lists.updates, offset)
  pass.dispatchWorkgroups(1)
  if (ctx.objects === 0) return
  pass.setPipeline(stage(ctx, 'compose', COMPOSE_ENTRY))
  pass.setBindGroup(0, ctx.scene)
  pass.setBindGroup(1, own.compose, offset)
  pass.dispatchWorkgroupsIndirect(res.args, ARGS.compose * 4)
  for (const [key, entry, bound, wanted] of [
    ['coverage', COVERAGE_ENTRY, own.coverage, ctx.traced],
    ['objectGrid', OBJECT_GRID_ENTRY, own.objectGrid, ctx.grid],
  ] as const) {
    if (!wanted) continue
    pass.setPipeline(stage(ctx, key, entry))
    pass.setBindGroup(0, ctx.scene)
    pass.setBindGroup(1, bound, offset)
    pass.dispatchWorkgroupsIndirect(res.args, ARGS.perPage * 4)
  }
}

/** The first voxel of the coarse mip `plan` propagates along axis `k`, and how many: its box
 *  (`ClipmapPlan.mipBox`), or the whole mip of `size` voxels along. */
const mipFirst = (plan: ClipmapPlan, k: number) => plan.mipBox?.[k] ?? 0
const mipSpan = (plan: ClipmapPlan, k: number, size: number) =>
  plan.mipBox ? plan.mipBox[3 + k] - plan.mipBox[k] : size

/** @internal One dispatch of a mip step for the clipmaps of `active`, their mips `size` voxels along: where
 *  each one's box starts along the dispatch's third axis — one box above the other, each from a
 *  multiple of the group's 4 rows —, and the dispatch's voxels along each axis, the widest box's
 *  across, every box's rows along the third; nothing to dispatch where no box holds a voxel. */
export function mipRows(active: readonly ClipmapPlan[], size: number) {
  const zFirst: number[] = []
  let across = 0,
    down = 0,
    rows = 0
  for (const plan of active) {
    zFirst.push(rows)
    const [x, y, z] = [0, 1, 2].map((k) => mipSpan(plan, k, size))
    if (!(x > 0 && y > 0 && z > 0)) continue
    across = Math.max(across, x)
    down = Math.max(down, y)
    rows += alignUp(z, 4)
  }
  return { zFirst, size: [across, down, rows] as const, empty: !(across && down && rows) }
}

/** The coarse mip of the clipmaps: five propagations, the first from the pages, over the box each
 *  plan names, or the whole mip, each one dispatch for them all (`mipRows`). */
function encodeMips(
  pass: GPUComputePassEncoder,
  ctx: UpdateContext,
  active: readonly ClipmapPlan[],
) {
  const { settings, res, groups } = ctx
  const size = clipmapMipResolution(settings)
  const factor = settings.worldFieldMipFactor
  const rows = mipRows(active, size)
  if (rows.empty) return
  const at = MIP_BLOCK.at
  // The words every block of the call shares, then each block's own.
  mipInts[at.resolution] = size
  mipInts[at.pagesAlong] = res.pages
  mipWords[at.invResolution] = 1 / size
  mipWords[at.scale] = 1 / factor
  mipWords[at.bias] = 0.5 - 0.5 / factor
  mipInts[at.plans] = active.length
  active.forEach((plan, rank) => {
    mipInts[at.clipmap] = plan.index
    mipInts[at.offsetZ] = plan.index * size
    mipInts[at.zFirst] = rows.zFirst[rank]
    for (let k = 0; k < 3; k++) {
      mipWords[at.scroll + k] = plan.scroll[k] / (2 * plan.extent)
      mipInts[at.first + k] = mipFirst(plan, k)
      mipInts[at.size + k] = mipSpan(plan, k, size)
    }
    for (let readPages = 0; readPages < 2; readPages++) {
      mipInts[at.readPages] = readPages
      ctx.device.queue.writeBuffer(
        res.mipBlocks,
        (readPages * MAX + rank) * MIP_BLOCK_BYTES,
        mipWords,
      )
    }
  })
  pass.setPipeline(stage(ctx, 'mip', MIP_ENTRIES.propagate))
  for (let step = 0; step < MIP_STEPS; step++) {
    pass.setBindGroup(0, step % 2 === 0 ? groups.mip.intoMip : groups.mip.intoTemp, [
      (step === 0 ? MAX : 0) * MIP_BLOCK_BYTES,
    ])
    dispatchCubes(pass, rows.size[0], rows.size[1], rows.size[2])
  }
}

/** The caches in the order their passes run: the static meshes first where they are kept apart. */
const CACHES_APART = [CACHE_STATIC, CACHE_FULL]
const CACHES_TOGETHER = [CACHE_FULL]

/** Whether a clipmap has regions to composite. */
const updated = (plan: ClipmapPlan) => plan.updates.length > 0

/** The first of `caches` with a clipmap to composite; -1 for none. */
function firstUpdated(plan: RegionPlan, caches: readonly number[]) {
  for (const cache of caches) if (plan.caches[cache].some(updated)) return cache
  return -1
}

/**
 * Encodes the frame's update on `encoder`: the passes of the caches that have regions to composite.
 * Returns whether any pass was encoded.
 */
export function encodeGlobalUpdate(encoder: GPUCommandEncoder, ctx: UpdateContext) {
  const separately = ctx.settings.worldFieldCacheMostlyStaticSeparately
  const caches = separately ? CACHES_APART : CACHES_TOGETHER
  // The pages the caches composite this image are added up in one word, from nothing, whether or not any cache has regions.
  encoder.clearBuffer(ctx.res.control, CONTROL.updated * 4, 4)
  const first = firstUpdated(ctx.plan, caches)
  if (first < 0) return false
  if (ctx.plan.reset) encodeReset(encoder, ctx, blockOffset(first, 0))
  for (const cache of caches) {
    const active = ctx.plan.caches[cache].filter(updated)
    if (!active.length) continue
    writeInputs(ctx, cache, active)
    clearCache(encoder, ctx)
    const pass = encoder.beginComputePass(cache === CACHE_STATIC ? STATIC_PASS : MOVABLE_PASS)
    // The cache's clipmaps' blocks, one array.
    const offset = [blockOffset(cache, 0)]
    encodeCulling(pass, ctx, cache, active.length, offset)
    encodeComposition(pass, ctx, cache, offset)
    if (cache === CACHE_FULL) encodeMips(pass, ctx, active)
    pass.end()
  }
  return true
}
