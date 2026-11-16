import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { SUBSURFACE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { subsurfaceGroups } from './groups.ts'
import { SSS_ARGS, SSS_TILE, SSS_TILE_TYPE as T } from './layout.ts'
import type { SubsurfaceImage } from './params.ts'
import type { ShapePipelines as Pipelines } from './pipelines.ts'
import type { SubsurfaceView } from './view.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

const PASS: GPUComputePassDescriptor = { label: SUBSURFACE_PASS }
/** The tile draws' descriptor, held: the target they draw into is rewritten in place. */
const drawTarget = frameRecord({ loadOp: 'load', storeOp: 'store' } as GPURenderPassColorAttachment)
const DRAW: GPURenderPassDescriptor = { label: SUBSURFACE_PASS, colorAttachments: [drawTarget] }

/** A kernel's stage, its pipeline once compiled. */
type Stage = { get(): GPUComputePipeline | undefined }

/**
 * The kernels' dispatches, one compute pass after another: `run` dispatches a kernel over the image's groups — directly, or indirectly
 * from the arguments' buffer —, `build` a kernel that writes those arguments, and `end` closes the last pass. A build ends its pass: its
 * group binds the arguments' buffer as writable storage, which a dispatch that reads its arguments from that buffer may not see bound in
 * its own scope, so the dispatches after it run in a pass of their own, where it is bound no more. A stage not compiled is skipped, the
 * frame held for it (`pipelinesCompiling`).
 */
function kernelPasses(encoder: GPUCommandEncoder, view: SubsurfaceView, g: ReturnType<typeof subsurfaceGroups>) {
  let pass = encoder.beginComputePass(PASS)
  const bind = (pipeline: GPUComputePipeline, textures: GPUBindGroup) => {
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, g.common)
    pass.setBindGroup(1, textures)
    pass.setBindGroup(2, g.tiles)
  }
  return {
    run(stage: Stage, textures: GPUBindGroup, args?: { slot: number } | { x: number; y: number }) {
      const pipeline = stage.get()
      if (!pipeline) return
      bind(pipeline, textures)
      if (args && 'slot' in args) pass.dispatchWorkgroupsIndirect(view.buffers.dispatch, args.slot * 12)
      else if (args) pass.dispatchWorkgroups(args.x, args.y)
    },
    build(stage: Stage) {
      const pipeline = stage.get()
      if (!pipeline) return
      bind(pipeline, g.none)
      pass.setBindGroup(3, g.arguments)
      pass.dispatchWorkgroups(1)
      pass.end()
      pass = encoder.beginComputePass(PASS)
    },
    end: () => pass.end(),
  }
}

/** The compute passes: classification, clears, setup, mips, the scatterings and the variance update (`kernelPasses`). */
export function encodeKernels(
  encoder: GPUCommandEncoder,
  view: SubsurfaceView,
  g: ReturnType<typeof subsurfaceGroups>,
  p: Pipelines,
  shape: { forceSeparable: boolean; half: boolean },
  history: number,
  image: SubsurfaceImage,
) {
  const { run, build, end } = kernelPasses(encoder, view, g)
  const [tilesX, tilesY] = image.tiles
  run(p.mark, g.clearSetup, { x: tilesX, y: tilesY })
  run(p.lists, g.clearSetup, { x: ceilDiv(tilesX, SSS_TILE), y: ceilDiv(tilesY, SSS_TILE) })
  build(p.argsTiles)
  run(p.clear, g.clearSetup, { x: tilesX, y: tilesY })
  if (shape.half) run(p.clear, g.clearPassTwo, { slot: SSS_ARGS.clearPassTwo })
  run(p.setupMain, g.setupMain, { slot: T.nonPassthrough })
  run(p.setupPass, g.setupPass, { slot: T.passthrough })
  if (!shape.forceSeparable) {
    build(p.argsScatter)
    g.mips.forEach((mip, at) => run(p.mip, mip, { slot: SSS_ARGS.mip + at }))
  }
  run(p.clear, g.clearPassOne, { slot: SSS_ARGS.clearPassOne })
  const separable = shape.forceSeparable ? T.nonPassthrough : T.separable
  if (!shape.forceSeparable) run(p.sampled, g.sampled[history], { slot: T.sampled })
  run(p.horizontal, g.horizontal, { slot: separable })
  run(p.vertical, g.vertical, { slot: separable })
  if (!shape.forceSeparable) run(p.variance, g.variance[history], { slot: T.sampled })
  end()
}

/** The recombine into the view's own image, then the copy back onto the lit image: tile quads drawn indirect over the `all` list. */
export function drawRecombine(
  encoder: GPUCommandEncoder,
  view: SubsurfaceView,
  g: ReturnType<typeof subsurfaceGroups>,
  p: Pipelines,
  lit: GPUTextureView,
) {
  const draw = (
    target: GPUTextureView,
    stage: { get(): GPURenderPipeline | undefined },
    textures: GPUBindGroup,
  ) => {
    const pipeline = stage.get()
    if (!pipeline) return
    drawTarget.view = target
    const pass = encoder.beginRenderPass(DRAW)
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, g.common)
    pass.setBindGroup(1, textures)
    pass.setBindGroup(2, g.rasterLists)
    pass.drawIndirect(view.buffers.draw, T.all * 16)
    pass.end()
  }
  draw(view.textures.recombined, p.recombineTile, g.recombine)
  draw(lit, p.copyTile, g.copy)
}
