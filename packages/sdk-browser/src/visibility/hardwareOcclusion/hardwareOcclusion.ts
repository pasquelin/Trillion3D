import { clamp } from '../../../../math/src/scalar/reals.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { DEPTH_CLEAR, DEPTH_COMPARE_OR_EQUAL } from '../../camera/depthConvention.ts'
import {
  HARDWARE_OCCLUSION_BOX_PASS,
  HARDWARE_OCCLUSION_SMALL_DEPTH_PASS,
  HARDWARE_OCCLUSION_VERDICT_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { composeGroup, heldGroup } from '../../gpu/bind/bindIdentity.ts'
import { liveBuffer } from '../../gpu/bind/liveEntries.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { autoKernel } from '../../gpu/core/computeStages.ts'
import { dispatchRows, WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import {
  fullscreenDescriptor,
  preparedPipeline,
  UNCULLED_TRIANGLES,
} from '../../lighting/deferred/fullscreen.ts'
import { depthOnlyPass } from '../../gpu/core/passTargets.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { DEPTH_FORMAT, DEPTH_WRITTEN_WHOLE, sceneDepthState } from '../../scene/targetFormats.ts'
import {
  BOX_VERTICES,
  MAX_QUERIES,
  OCCLUSION_BOX_ENTRY,
  OCCLUSION_BOX_WGSL,
  OCCLUSION_VERDICT_ENTRY,
  OCCLUSION_VERDICT_WGSL,
  QUERY_BATCH,
  SMALL_DEPTH_ENTRY,
  SMALL_DEPTH_WGSL,
  smallDepthSize,
} from './hardwareOcclusionWgsl.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** The boxes' vertex stage on its own layout, prepared off the frame once a device: depth tested against the depth the image drew, nothing written, no face culled. */
const boxPipeline = oncePerDevice((device: GPUDevice) =>
  preparedPipeline(device, {
    label: HARDWARE_OCCLUSION_BOX_PASS,
    layout: 'auto',
    vertex: {
      module: device.createShaderModule({
        label: HARDWARE_OCCLUSION_BOX_PASS,
        code: OCCLUSION_BOX_WGSL,
      }),
      entryPoint: OCCLUSION_BOX_ENTRY,
    },
    primitive: UNCULLED_TRIANGLES,
    depthStencil: sceneDepthState(false, DEPTH_COMPARE_OR_EQUAL),
  }),
)
/** The image's depth reduced to its farthest square by square, into the smaller depth the boxes are tested against. */
const smallDepthPipeline = oncePerDevice((device: GPUDevice) => {
  const module = device.createShaderModule({
    label: HARDWARE_OCCLUSION_SMALL_DEPTH_PASS,
    code: SMALL_DEPTH_WGSL,
  })
  return preparedPipeline(device, {
    ...fullscreenDescriptor(
      device,
      module,
      'auto',
      SMALL_DEPTH_ENTRY,
      [],
      HARDWARE_OCCLUSION_SMALL_DEPTH_PASS,
    ),
    depthStencil: DEPTH_WRITTEN_WHOLE,
  })
})
const verdictKernel = autoKernel(
  HARDWARE_OCCLUSION_VERDICT_PASS,
  OCCLUSION_VERDICT_WGSL,
  OCCLUSION_VERDICT_ENTRY,
)

/** What a session holds of the queries: the set, the counts they resolve to and the groups of the two passes. */
export interface HardwareQueries {
  readonly set: GPUQuerySet
  readonly samples: GPUBuffer
  readonly boxGroup: ReturnType<typeof heldGroup>
  readonly verdictGroup: ReturnType<typeof heldGroup>
  readonly buffers: HardwareBuffers
  /** The smaller depth the boxes are tested against, made with the first image that asks for it and again when the image's size changes. */
  small: SmallDepth | undefined
}

/** The depth reduced `SMALL_DEPTH_FACTOR` times on each side: its texture and view, the drawn size less one the reduction clamps its reads to, and its group. */
interface SmallDepth {
  readonly texture: GPUTexture
  readonly view: GPUTextureView
  readonly last: GPUBuffer
  readonly group: GPUBindGroup
  readonly source: GPUTextureView
  readonly size: readonly [number, number]
}

/** The queries for `capacity` roots at most (one query a group of `QUERY_BATCH`, `MAX_QUERIES` the most: roots past them are never queried, so never hidden). */
export function createHardwareQueries(
  device: GPUDevice,
  capacity: number,
  buffers: HardwareBuffers,
): HardwareQueries {
  const count = clamp(ceilDiv(capacity, QUERY_BATCH), 1, MAX_QUERIES)
  return {
    set: device.createQuerySet({ type: 'occlusion', count }),
    samples: device.createBuffer({
      label: 'Trillion3D hardware occlusion counts',
      size: count * 8,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.STORAGE,
    }),
    boxGroup: heldGroup(),
    verdictGroup: heldGroup(),
    buffers,
    small: undefined,
  }
}

/** The queries let go. */
export function destroyHardwareQueries(queries: HardwareQueries) {
  queries.set.destroy()
  queries.samples.destroy()
  destroySmallDepth(queries)
}

function destroySmallDepth(queries: HardwareQueries) {
  queries.small?.texture.destroy()
  queries.small?.last.destroy()
  queries.small = undefined
}

/** The smaller depth for an image drawn at `size` out of `source`: the one held while both are the same, else made over. */
function smallDepthFor(
  device: GPUDevice,
  queries: HardwareQueries,
  source: GPUTextureView,
  size: readonly [number, number],
  pipeline: GPURenderPipeline,
) {
  const { small } = queries
  if (small?.source === source && small.size[0] === size[0] && small.size[1] === size[1])
    return small
  destroySmallDepth(queries)
  const [width, height] = smallDepthSize(size)
  const texture = device.createTexture({
    label: HARDWARE_OCCLUSION_SMALL_DEPTH_PASS,
    size: { width, height },
    format: DEPTH_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })
  const last = uniformBuffer(device, 'Trillion3D hardware occlusion small depth clamp', 8)
  device.queue.writeBuffer(last, 0, new Uint32Array([size[0] - 1, size[1] - 1]))
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: sequentialEntries([source, { buffer: last }]),
  })
  return (queries.small = { texture, view: texture.createView(), last, group, source, size })
}

/** The buffers the passes read and write: the uniform and the corners the roots' pass wrote, the bits of the roots it never rejects and the verdict. */
export type HardwareBuffers = {
  params: () => GPUBuffer | undefined
  corners: () => GPUBuffer | undefined
  unculled: () => GPUBuffer | undefined
  verdict: () => GPUBuffer | undefined
}

/** The small depth's pass, held: it clears the reduced depth to the far depth and stores it; its view the image's. */
const SMALL_DEPTH = frameRecord(depthOnlyPass(HARDWARE_OCCLUSION_SMALL_DEPTH_PASS, DEPTH_CLEAR))

/**
 * THE ROOTS' BOXES UNDER HARDWARE OCCLUSION QUERIES, encoded after the corners pass: sixteen roots' boxes to a query, each group drawn depth tested against the image's depth
 * with the samples it lets through counted, the counts resolved, and a verdict a root from them — hidden where its group let none through. Nothing till the two pipelines compile;
 * whether the verdicts were written.
 */
export function encodeHardwareQueries(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  queries: HardwareQueries,
  roots: number,
  downsampled: boolean,
) {
  const sceneDepth = rt.gpu.depthView
  const box = boxPipeline(device).get(),
    verdict = verdictKernel(device).get(),
    reduce = downsampled ? smallDepthPipeline(device).get() : undefined
  if (!sceneDepth || !box || !verdict || (downsampled && !reduce)) return false
  const { targetSize } = rt.gpu
  // The boxes are tested against the image's depth, or against its reduction (the small depth) at the reduced size.
  const small = reduce && smallDepthFor(device, queries, sceneDepth, targetSize, reduce)
  const depth = small?.view ?? sceneDepth
  const size = small ? smallDepthSize(targetSize) : targetSize
  if (small) {
    SMALL_DEPTH.depthStencilAttachment.view = small.view
    drawFullscreenTriangle(encoder, SMALL_DEPTH, reduce, small.group, size[0], size[1])
  }
  const groups = Math.min(MAX_QUERIES, ceilDiv(roots, QUERY_BATCH))
  composeQueryGroups(device, queries, box, verdict)
  encodeBoxQueries(encoder, queries, box, depth, size, groups)
  encoder.resolveQuerySet(queries.set, 0, groups, queries.samples, 0)
  const compute = encoder.beginComputePass({ label: HARDWARE_OCCLUSION_VERDICT_PASS })
  compute.setPipeline(verdict)
  compute.setBindGroup(0, queries.verdictGroup.group!)
  dispatchRows(compute, ceilDiv(roots, WORKGROUP_THREADS))
  compute.end()
  rt.run.gpuComputeDispatches++
  return true
}

/** The two passes' groups: their entries named with the first image, then composed for this one. */
function composeQueryGroups(
  device: GPUDevice,
  queries: HardwareQueries,
  box: GPURenderPipeline,
  verdict: GPUComputePipeline,
) {
  const { buffers } = queries
  queries.boxGroup.identity.entries[0] ??= sequentialEntries([
    liveBuffer(buffers.params),
    liveBuffer(buffers.corners),
  ])
  queries.verdictGroup.identity.entries[0] ??= sequentialEntries([
    liveBuffer(buffers.params),
    liveBuffer(buffers.corners),
    liveBuffer(buffers.unculled),
    liveBuffer(() => queries.samples),
    liveBuffer(buffers.verdict),
  ])
  composeGroup(device, queries.boxGroup, box)
  composeGroup(device, queries.verdictGroup, verdict)
}

/** The boxes' pass: `groups` queries of `QUERY_BATCH` boxes each, drawn at `size` against `depth`. */
function encodeBoxQueries(
  encoder: GPUCommandEncoder,
  queries: HardwareQueries,
  box: GPURenderPipeline,
  depth: GPUTextureView,
  size: readonly [number, number],
  groups: number,
) {
  const pass = encoder.beginRenderPass({
    label: HARDWARE_OCCLUSION_BOX_PASS,
    colorAttachments: [],
    depthStencilAttachment: { view: depth, depthReadOnly: true },
    occlusionQuerySet: queries.set,
  })
  pass.setPipeline(box)
  pass.setBindGroup(0, queries.boxGroup.group!)
  pass.setViewport(0, 0, size[0], size[1], 0, 1)
  for (let group = 0; group < groups; group++) {
    pass.beginOcclusionQuery(group)
    pass.draw(BOX_VERTICES, QUERY_BATCH, 0, group * QUERY_BATCH)
    pass.endOcclusionQuery()
  }
  pass.end()
}
