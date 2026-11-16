import { DEPTH_FORMAT } from '../../scene/targetFormats.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { FULLSCREEN_ENTRY } from '../../gpu/shader/fullscreenTriangle.ts'
import { MARKED_DEPTH_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { boundGroups } from '../../gpu/bind/boundGroups.ts'
import type { MarkedDepthTargets } from './markedDepthTargets.ts'
import { MARKED_DEPTH_EMIT_WGSL, CUSTOM_STENCIL_FORMAT } from './markedDepthWgsl.ts'

const module = oncePerDevice((device) =>
  device.createShaderModule({ label: MARKED_DEPTH_PASS, code: MARKED_DEPTH_EMIT_WGSL }),
)

/** The emission's pipeline: `emitDepth` alone, or `emitDepthStencil` into the stencil target. Written over any depth, the pass clearing every pixel before. */
const pipelines = oncePerDevice((device) => {
  const code = module(device)
  const make = (entryPoint: string, targets: GPUColorTargetState[]) =>
    preparedPipeline(device, {
      label: `${MARKED_DEPTH_PASS} ${entryPoint}`,
      layout: 'auto',
      vertex: { module: code, entryPoint: FULLSCREEN_ENTRY },
      fragment: { module: code, entryPoint, targets },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'always' },
    })
  return {
    depth: make('emitDepth', []),
    depthStencil: make('emitDepthStencil', [{ format: CUSTOM_STENCIL_FORMAT }]),
  }
})

/** What the emission reads: the identifiers and the depth of the view that drew the objects asking for the marked depth, its page records and the placements' records. */
export interface MarkedDepthInputs {
  readonly ids: GPUTextureView
  readonly drawn: GPUTextureView
  readonly pages: GPUBuffer
  readonly placements: GPUBuffer
}

/** The bind group of a pipeline over the inputs, kept while they stay; the depth alone leaves the placements out, which it does not read. */
const groups = (withPlacements: boolean) =>
  boundGroups<GPUTextureView, GPUTextureView, GPUBuffer, GPUBuffer>(
    1,
    (device, pipeline, ids, drawn, pages, placements) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: sequentialEntries([
          ids,
          drawn,
          { buffer: pages },
          ...(withPlacements ? [{ buffer: placements }] : []),
        ]),
      }),
  )

/** The groups of the two pipelines over one session's inputs. */
const sessionGroups = () => ({ depth: groups(false), depthStencil: groups(true) })

/** The emission's pass descriptors, the depth alone and with the stencil target: kept, their views
 *  written in place at each image and let go once the pass begun, so an image makes none and they
 *  hold no target. */
const depthAttachment: GPURenderPassDepthStencilAttachment = {
  view: undefined!,
  depthLoadOp: 'clear',
  depthClearValue: 0,
  depthStoreOp: 'store',
}
const stencilAttachment: GPURenderPassColorAttachment = {
  view: undefined!,
  loadOp: 'clear',
  clearValue: [0, 0, 0, 0],
  storeOp: 'store',
}
const depthPass: GPURenderPassDescriptor = {
  label: MARKED_DEPTH_PASS,
  colorAttachments: [],
  depthStencilAttachment: depthAttachment,
}
const stencilPass: GPURenderPassDescriptor = {
  label: MARKED_DEPTH_PASS,
  colorAttachments: [stencilAttachment],
  depthStencilAttachment: depthAttachment,
}

/**
 * The marked depth emission of one session (`../../frame/render/encodeMarkedDepth.ts`): its bind
 * groups belong to the inputs they bind, the session's, so they are held by it — made at its first
 * emission, let go at its close or while its view is parked (`release`), and never made again for
 * the inputs of another session drawn between two. Only the group the image binds names the inputs:
 * an image that emits nothing lets both go, one that binds a variant lets the other's go.
 *
 * `encode` writes the marked depth of an image into `targets` (made, `createMarkedDepthTargets`): the
 * depth of each pixel that shows a cluster, the far elsewhere, and with a stencil target the value of
 * its object (`MARKED_DEPTH_EMIT_WGSL`). With no `inputs` the image drew no cluster and the targets
 * are only cleared; while the pipeline compiles they keep the clear.
 */
export function createMarkedDepthEmit() {
  let held: ReturnType<typeof sessionGroups> | undefined
  /** The variant whose group names the inputs, the one the last image that emitted bound; none
   *  once an image emitted nothing. */
  let named: ReturnType<typeof groups> | undefined
  return {
    encode(
      device: GPUDevice,
      encoder: GPUCommandEncoder,
      targets: MarkedDepthTargets,
      inputs: MarkedDepthInputs | undefined,
    ) {
      const { depthView, stencilView, size } = targets
      if (!depthView) return
      const set = pipelines(device)
      const draw = inputs && (stencilView ? set.depthStencil : set.depth).get()
      depthAttachment.view = depthView
      if (stencilView) stencilAttachment.view = stencilView
      const pass = encoder.beginRenderPass(stencilView ? stencilPass : depthPass)
      depthAttachment.view = stencilAttachment.view = undefined!
      if (!inputs) {
        named?.clear()
        named = undefined
      } else if (draw) {
        held ??= sessionGroups()
        const groupOf = stencilView ? held.depthStencil : held.depth
        // The variant this image does not bind keeps nothing: a mode switch leaves no group naming
        // the inputs it last bound. Let go once, as it stops being bound, not at each image.
        if (named !== groupOf) named?.clear()
        named = groupOf
        const bind = groupOf(
          device,
          draw,
          inputs.ids,
          inputs.drawn,
          inputs.pages,
          inputs.placements,
        )
        pass.setViewport(0, 0, size[0], size[1], 0, 1)
        pass.setPipeline(draw)
        pass.setBindGroup(0, bind)
        pass.draw(3)
      }
      pass.end()
    },
    /** The session closed, or its view parked: its groups, and the inputs they name, let go. */
    release() {
      held = named = undefined
    },
  }
}

/** A session's marked depth emission (`createMarkedDepthEmit`). */
export type MarkedDepthEmit = ReturnType<typeof createMarkedDepthEmit>
