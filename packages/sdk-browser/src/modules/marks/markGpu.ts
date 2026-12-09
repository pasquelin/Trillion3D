import { TRANSMIT } from '../../materials/surface/materialBlending.ts'
import type { MarkStore } from '../../../../sdk-core/src/modules/marks/ring/markStore.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import { uniformBlock } from '../../gpu/core/uniformBlock.ts'
import { pipelineLayoutOf, preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { loadedAttachment } from '../../gpu/core/passTargets.ts'
import {
  askedWhileLoading,
  swappedPipeline,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { SURFACE_COLOURS_FORMAT } from '../../materials/surface/surfaceOutputs.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { MARK_BINDINGS, MARK_BOX_VERTICES, MARK_VIEW, markWgsl } from './markWgsl.ts'
import { copyHeads, nodeCopy, sendNodes, type NodeCopy } from './markCopy.ts'

/** The label of the marks' pass and its resources. */
const LABEL = 'Trillion3D tyre marks'

/** The device's layout: the view, the ring's nodes, the heads, the scene's depth, the surfaces'
 *  flags. */
const layouts = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeUniformEntry(MARK_BINDINGS.view, {}, GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT),
      computeBufferEntry(MARK_BINDINGS.nodes, 'read-only-storage', GPUShaderStage.VERTEX),
      computeBufferEntry(MARK_BINDINGS.heads, 'read-only-storage', GPUShaderStage.VERTEX),
      computeTextureEntry(MARK_BINDINGS.depth, 'depth', '2d', GPUShaderStage.FRAGMENT),
      computeTextureEntry(MARK_BINDINGS.flags, 'uint', '2d', GPUShaderStage.FRAGMENT),
    ],
  }),
)

/** The surface targets' blend, the blend constant the rubber's colour then its roughness: the base
 *  colour `src · rubber + dst · (1 − src.a)` — the program's colour the rubber's share `a`, its
 *  alpha the share `s` of the ground it covers (`1 − (1 − a)(1 − print)`) —, the metalness the
 *  target times that; the roughness `src.a · rubber + dst · (1 − src.a)`, the normal kept. Layers
 *  of rubber alone give the same whatever their order (`s = a`); with a print, two layers of
 *  rubber `a1`, `a2` covering `s1`, `s2` give the same either way only where `a1 · s2 = a2 · s1`.
 *  The instances are drawn in one fixed order — the ring's, then the heads' —, so a pixel composes
 *  its layers alike from one image to the next and never flickers. */
const BASE: GPUBlendState = {
  color: { srcFactor: 'constant', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  alpha: TRANSMIT,
}
const ROUGH: GPUBlendState = {
  color: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
  alpha: { srcFactor: 'constant', dstFactor: 'one-minus-src-alpha', operation: 'add' },
}

/** @internal The pass's targets: the base colour and metalness, then the normal and roughness, the
 *  roughness alone written (`GPUColorWrite.ALPHA`). */
export const markTargets = (): GPUColorTargetState[] => [
  { format: SURFACE_COLOURS_FORMAT, blend: BASE, writeMask: 15 },
  { format: SURFACE_COLOURS_FORMAT, blend: ROUGH, writeMask: 8 },
]

/** The pass's record, its views refilled in place for each image (`frameRecord`). */
const layPass = frameRecord({
  label: LABEL,
  colorAttachments: [loadedAttachment(), loadedAttachment()],
})
/** The blend constant, written in place for each image: the rubber's grey, its roughness. */
const rubber = frameRecord({ r: 0, g: 0, b: 0, a: 0 })
/** The view of a pass's target no image named yet, or let go. */
const NO_VIEW = undefined as unknown as GPUTextureView

/** The targets and resources an image of the marks reads. */
export interface MarkTargets {
  readonly base: GPUTextureView
  readonly normal: GPUTextureView
  readonly depth: GPUTextureView
  readonly flags: GPUTextureView
  readonly size: readonly [number, number]
}

/** The marks' one pipeline on `device`, prepared off the frame, owned by `owner`, which lets it go
 *  (`releasePipelines`). */
function markPipeline(device: GPUDevice, layout: GPUBindGroupLayout, owner: object) {
  const module = device.createShaderModule({ label: LABEL, code: markWgsl() })
  return preparedPipeline(
    device,
    {
      label: LABEL,
      layout: pipelineLayoutOf(device, [layout]),
      vertex: { module, entryPoint: 'markVs' },
      fragment: { module, entryPoint: 'markLay', targets: markTargets() },
      primitive: { topology: 'triangle-list' },
    },
    owner,
  )
}

/** The group over the view's uniform `view`, the nodes' and the heads' `copy`, the depth and the
 *  flags: `of` the one of an image's targets, made again where one of them or a copy moved;
 *  `forget` lets it go. */
function markGroup(device: GPUDevice, layout: GPUBindGroupLayout, view: GPUBuffer, copy: NodeCopy) {
  const identity = createWebgpuBindIdentity()
  let group: GPUBindGroup | undefined
  return {
    of(targets: MarkTargets) {
      const { next } = identity
      next[0] = copy.ring
      next[1] = copy.heads
      next[2] = targets.depth
      next[3] = targets.flags
      next.length = 4
      if (identity.moved() || !group)
        group = device.createBindGroup({
          label: LABEL,
          layout,
          entries: [
            { binding: MARK_BINDINGS.view, resource: { buffer: view } },
            { binding: MARK_BINDINGS.nodes, resource: { buffer: copy.ring! } },
            { binding: MARK_BINDINGS.heads, resource: { buffer: copy.heads! } },
            { binding: MARK_BINDINGS.depth, resource: targets.depth },
            { binding: MARK_BINDINGS.flags, resource: targets.flags },
          ],
        })
      return group
    },
    forget: () => void (group = undefined),
  }
}

/** The ring's nodes and the heads, `instances` of them, laid over `targets` by `program` through
 *  `group`, the blend constant the rubber's `colour` and `roughness`: the pass encoded. */
function encodeMarks(
  encoder: GPUCommandEncoder,
  program: GPURenderPipeline,
  group: GPUBindGroup,
  targets: MarkTargets,
  instances: number,
  colour: number,
  roughness: number,
) {
  layPass.colorAttachments[0].view = targets.base
  layPass.colorAttachments[1].view = targets.normal
  const pass = encoder.beginRenderPass(layPass)
  pass.setViewport(0, 0, targets.size[0], targets.size[1], 0, 1)
  pass.setScissorRect(0, 0, targets.size[0], targets.size[1])
  rubber.r = rubber.g = rubber.b = colour
  rubber.a = roughness
  pass.setBlendConstant(rubber)
  pass.setPipeline(program)
  pass.setBindGroup(0, group)
  pass.draw(MARK_BOX_VERTICES, instances)
  pass.end()
}

/**
 * The tyre marks on WebGPU (`markWgsl.ts`): their one program, compiled off the frame — until it
 * lands no mark is drawn, its landing drawing the view again (`ready`) —, the view's uniform, the
 * nodes' and the heads' copies (`nodeCopy`) and their group (`markGroup`). `draw` lays every
 * segment of the ring and every head over the surfaces' base and normal targets in one instanced
 * draw.
 * `release` lets all of it go: the marks module stopped.
 */
export function createMarkGpu(device: GPUDevice) {
  const layout = layouts(device)
  const view = uniformBlock(device, `${LABEL} view`, MARK_VIEW.words * 4)
  const owner = {}
  const pipeline = markPipeline(device, layout, owner)
  const copy = nodeCopy(device, LABEL)
  const group = markGroup(device, layout, view.buffer, copy)
  return {
    /** The view's uniform, which the frame writes once an image (`MARK_VIEW`). */
    view,
    /** The program, known ahead of the image that draws it (`askedWhileLoading`). */
    ahead: () => void (pipeline.ready || askedWhileLoading(device, pipeline)),
    /** The program where it is compiled, none while it is swapped in, its landing telling `gate`. */
    ready: (gate: LandingGate) => swappedPipeline(device, pipeline, gate),
    /** The heads of `store`'s strips under way written into the heads' copy (`copyHeads`); how
     *  many it holds. */
    heads: (store: MarkStore) => copyHeads(copy, store),
    /** `store`'s nodes laid since the last image sent, then `heads` heads (`sendNodes`). */
    send: (store: MarkStore, heads: number) => sendNodes(device, copy, store, heads),
    /** The ring's nodes and the heads, `instances` of them, laid over `targets` by `program`, the
     *  blend constant the rubber's `colour` and `roughness` (`encodeMarks`): the draws encoded. */
    draw(
      encoder: GPUCommandEncoder,
      program: GPURenderPipeline,
      targets: MarkTargets,
      instances: number,
      colour: number,
      roughness: number,
    ) {
      encodeMarks(encoder, program, group.of(targets), targets, instances, colour, roughness)
      return 1
    },
    /** Lets go of all it holds — the program and its pipeline, the view's uniform, the nodes' and
     *  the heads' copies and their group —, each buffer retired with the image that may still name
     *  it, and the targets the pass's record last named. */
    release() {
      releasePipelines(owner)
      retire(device, view.buffer)
      copy.release()
      group.forget()
      for (const target of layPass.colorAttachments) target.view = NO_VIEW
    },
  }
}

/** The marks' GPU state of a device (`createMarkGpu`). */
export type MarkGpu = ReturnType<typeof createMarkGpu>
