/**
 * THE SHADOW CHANGES' STALE OF A FRAME SET (`castInvalidation.ts`), and what it holds while the set
 * lives: its two kernels (`castInvalidationWgsl.ts`) — the dispatch sized from the list's count and
 * the CPU's boxes', the stale over the previous frame's tables —, its buffers, and its groups, their
 * entries read live (`liveEntries.ts`), each made again when a buffer it names moved
 * (`composeGroup`).
 *
 * Cache invalidation (step 7): one stale reads every change against the previous frame's maps
 * before `encodePagedShadowPageCarry`, atomically OR-ing STALE_STATIC_MARK / STALE_DYNAMIC_MARK into
 * `res.prev.pageRequests`, which the page address update folds into the page metadata. Light moves
 * and cache key changes are not here: the cache entry is invalidated on the CPU
 * (`PagedShadowLightCache.updateCommon`), so the map is set up uncached (PAGED_SHADOW_MAP_UNCACHED) and its next map
 * drops PAGED_SHADOW_NEXT_KEEPS_PAGES; the maps sent skip such entries (`pagedShadowCastMaps`, through
 * `mayHoldCachedPages`).
 */
import { COMPUTE, computeBufferEntry } from '../../../../gpu/core/computeBindings.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'
import { composeGroup, heldGroup, type HeldGroup } from '../../../../gpu/bind/bindIdentity.ts'
import { bufferEntry } from '../../../../gpu/bind/liveEntries.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { CAST_BOX_WORDS, type PagedShadowCastBoxes } from './castBoxes.ts'
import {
  CAST_ARGS_ENTRY,
  CAST_ARGS_WGSL,
  CAST_INVALIDATION_ENTRY,
  castInvalidationWgsl,
} from './castInvalidationWgsl.ts'
import { PAGED_SHADOW_CAST_PARAMS_BYTES } from '../../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import { PAGED_SHADOW_INVALIDATION_SPECS } from '../invalidationWgsl.ts'
import { frameParity, pagedShadowOcclusionEntries } from '../occlusion/occlusionPass.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowComputePipe } from '../../../../lighting/shadows/pagedShadow/passKit.ts'
import {
  pagedShadowBindGroupLayoutEntries,
  pagedShadowFrameSetHeld,
  pagedShadowPerFrameSet,
  pagedShadowSpecGroup,
  type PagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { uniformBuffer } from '../../../../gpu/core/uniformBlock.ts'
import { arrayView } from '../../../../gpu/core/textureViews.ts'

/** The pass that stales the shadow changes, its two kernels in it. */
const CAST_LABEL = `${PAGED_SHADOW_PASS_PREFIX}invalidateCastPages`
const CAST_PASS: GPUComputePassDescriptor = { label: CAST_LABEL }

/** The stale's kernels for `layout`, made once a device and source. */
export function pagedShadowCastPipes(device: GPUDevice, layout: PagedShadowLayout) {
  const [uniform, read, write] = (['uniform', 'read-only-storage', 'storage'] as const).map(
    (type) => (binding: number) => computeBufferEntry(binding, type),
  )
  return {
    args: pagedShadowComputePipe(device, CAST_LABEL, CAST_ARGS_WGSL, CAST_ARGS_ENTRY, [
      [uniform(0), read(1), write(2)],
    ]),
    stale: pagedShadowComputePipe(
      device,
      CAST_LABEL,
      castInvalidationWgsl(layout),
      CAST_INVALIDATION_ENTRY,
      [
        pagedShadowBindGroupLayoutEntries(PAGED_SHADOW_INVALIDATION_SPECS, COMPUTE),
        [uniform(0), read(1), read(2), read(3)],
        // The previous frame's pyramid and kept tables, where the layout holds them.
        ...(layout.occlusion ? [pagedShadowOcclusionEntries()] : []),
      ],
    ),
  }
}

/** What the stale of a set holds (`PagedShadowResources.invalidation`): its kernels, its group over the
 *  set's tables, its buffers — the parameters, the maps, the CPU's boxes, the indirect arguments —,
 *  the list the frame hands it, and its own groups over them. */
export interface PagedShadowCastState {
  device: GPUDevice
  pipes: ReturnType<typeof pagedShadowCastPipes>
  tables: PagedShadowPerFrameSet<GPUBindGroup>
  /** The pyramid and the previous frame's kept tables, group 2 over the tables of a frame set. */
  hzb: PagedShadowPerFrameSet<GPUBindGroup>
  params: GPUBuffer
  maps?: GPUBuffer
  boxes?: GPUBuffer
  args?: GPUBuffer
  list?: GPUBuffer
  groups: { sizing: HeldGroup; stale: HeldGroup }
}

/** The stale of `res`, made at its first use: its groups' entries made once, each reading its
 *  buffer from the state when the group is composed. */
function castState(device: GPUDevice, res: PagedShadowResources) {
  if (res.invalidation) return res.invalidation
  const state: PagedShadowCastState = (res.invalidation = {
    device,
    pipes: pagedShadowCastPipes(device, res.layout),
    tables: pagedShadowFrameSetHeld(),
    hzb: pagedShadowFrameSetHeld(),
    params: uniformBuffer(device, `${CAST_LABEL}.params`, PAGED_SHADOW_CAST_PARAMS_BYTES),
    groups: { sizing: heldGroup(), stale: heldGroup() },
  })
  const params = bufferEntry(0, () => state.params)
  state.groups.sizing.identity.entries[0] = [
    params,
    bufferEntry(1, () => state.list),
    bufferEntry(2, () => state.args),
  ]
  state.groups.stale.identity.entries[0] = [
    params,
    bufferEntry(1, () => state.maps),
    bufferEntry(2, () => state.list),
    bufferEntry(3, () => state.boxes),
  ]
  return state
}

/** Group 0 of the stale over the tables of `res.current`. */
const tablesGroup = (res: PagedShadowResources, state: PagedShadowCastState) =>
  pagedShadowSpecGroup(
    state.device,
    state.pipes.stale.groups[0],
    res,
    PAGED_SHADOW_INVALIDATION_SPECS,
  )

/** Group 2 of the stale over the tables of `res.current`: the pyramid, and the kept tables of the
 *  previous frame set, the ones the raster's first cull reads. */
const hzbGroup = (res: PagedShadowResources, state: PagedShadowCastState) => {
  const kept = res.kept![1 - frameParity(res)]
  return state.device.createBindGroup({
    layout: state.pipes.stale.groups[2]!,
    entries: [
      { binding: 0, resource: arrayView(res.occlusion!.pyramid) },
      { binding: 1, resource: kept.table.createView() },
      { binding: 2, resource: kept.marks.createView() },
      { binding: 3, resource: kept.rects.createView() },
    ],
  })
}

/** The parameters' words: the maps' count, the CPU's boxes' count, whether the pages are tested
 *  against the pyramid, then padding. */
const paramsImage = new Uint32Array(PAGED_SHADOW_CAST_PARAMS_BYTES / 4)

/**
 * Records the stale of `res`'s previous frame's `maps` (`pagedShadowCastMaps`) into `encoder`, its buffers
 * written: the arguments' kernel over the `list`'s count and the CPU's `boxes`', then the stale over
 * the dispatch it sized, the list's records then the boxes'; `hzb` (`shadowCacheInvalidateUseHzb`):
 * with the previous frame's pyramid kept, a page a box is hidden on is not staled.
 */
export function encodeCastStale(
  steps: ComputeRun,
  res: PagedShadowResources,
  device: GPUDevice,
  maps: Uint32Array,
  boxes: PagedShadowCastBoxes | null,
  list: GPUBuffer,
  hzb: boolean,
) {
  const state = castState(device, res),
    { pipes, groups, params } = state,
    boxCount = boxes?.count ?? 0
  const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  state.maps = sizedBuffer(device, state.maps, maps.byteLength, storage, `${CAST_LABEL}.maps`)
  // `pagedShadowCastMaps`'s words, a view of its own buffer.
  device.queue.writeBuffer(state.maps, 0, maps as Uint32Array<ArrayBuffer>)
  // A record at least: the stale's group binds the boxes on a frame that has none.
  const words = boxCount * CAST_BOX_WORDS
  state.boxes = sizedBuffer(
    device,
    state.boxes,
    Math.max(words, CAST_BOX_WORDS) * 4,
    storage,
    `${CAST_LABEL}.boxes`,
  )
  if (boxCount) device.queue.writeBuffer(state.boxes, 0, boxes!.words, 0, words)
  paramsImage[0] = maps.length
  paramsImage[1] = boxCount
  paramsImage[2] = hzb && res.kept && res.occlusion?.prevKept ? 1 : 0
  device.queue.writeBuffer(params, 0, paramsImage)
  const indirect = GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT
  state.args = sizedBuffer(device, state.args, 16, indirect, `${CAST_LABEL}.args`)
  state.list = list
  const argsPipeline = pipes.args.pipeline
  const stalePipeline = pipes.stale.pipeline
  if (!argsPipeline || !stalePipeline) return
  composeGroup(device, groups.sizing, argsPipeline)
  composeGroup(device, groups.stale, stalePipeline, 1)
  const pass = steps.pass(CAST_PASS)
  pass.setPipeline(argsPipeline)
  pass.setBindGroup(0, groups.sizing.group!)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(stalePipeline)
  pass.setBindGroup(0, pagedShadowPerFrameSet(state.tables, res, tablesGroup, state))
  pass.setBindGroup(1, groups.stale.group!)
  if (res.kept) pass.setBindGroup(2, pagedShadowPerFrameSet(state.hzb, res, hzbGroup, state))
  pass.dispatchWorkgroupsIndirect(state.args, 0)
}
