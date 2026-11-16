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
type Groups = ReturnType<typeof subsurfaceGroups>

interface Kernels {
  encoder?: GPUCommandEncoder
  view?: SubsurfaceView
  groups?: Groups
  pass?: GPUComputePassEncoder
}
/** The kernels' encoder, view, groups and open compute pass, rewritten by each image that scatters: the plain functions below read
 *  them, so an image makes no closure nor record of its own. */
const kernels: Kernels = frameRecord({})

/** `pipeline` bound in the open pass over the image's groups, its textures `textures`. */
function bind(pipeline: GPUComputePipeline, textures: GPUBindGroup) {
  const pass = kernels.pass!,
    g = kernels.groups!
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, g.common)
  pass.setBindGroup(1, textures)
  pass.setBindGroup(2, g.tiles)
}

/** A kernel dispatched over `x` by `y` groups; skipped while not compiled, the frame held for it (`pipelinesCompiling`). */
function dispatch(stage: Stage, textures: GPUBindGroup, x: number, y: number) {
  const pipeline = stage.get()
  if (!pipeline) return
  bind(pipeline, textures)
  kernels.pass!.dispatchWorkgroups(x, y)
}

/** A kernel dispatched from the arguments' buffer at its `slot`; skipped while not compiled. */
function dispatchIndirect(stage: Stage, textures: GPUBindGroup, slot: number) {
  const pipeline = stage.get()
  if (!pipeline) return
  bind(pipeline, textures)
  kernels.pass!.dispatchWorkgroupsIndirect(kernels.view!.buffers.dispatch, slot * 12)
}

/**
 * A kernel that writes the arguments' buffer, ending its compute pass: its group binds that buffer as writable storage, which a
 * dispatch that reads its arguments from it may not see bound in its own scope, so the dispatches after it run in a pass of their
 * own, where it is bound no more. Skipped while not compiled.
 */
function build(stage: Stage) {
  const pipeline = stage.get()
  if (!pipeline) return
  bind(pipeline, kernels.groups!.none)
  const pass = kernels.pass!
  pass.setBindGroup(3, kernels.groups!.arguments)
  pass.dispatchWorkgroups(1)
  pass.end()
  kernels.pass = kernels.encoder!.beginComputePass(PASS)
}

/** The compute passes, one after another (`build`): classification, clears, setup, mips, the scatterings and the variance update. */
export function encodeKernels(
  encoder: GPUCommandEncoder,
  view: SubsurfaceView,
  g: Groups,
  p: Pipelines,
  shape: { forceSeparable: boolean; half: boolean },
  history: number,
  image: SubsurfaceImage,
) {
  kernels.encoder = encoder
  kernels.view = view
  kernels.groups = g
  kernels.pass = encoder.beginComputePass(PASS)
  const tilesX = image.tiles[0],
    tilesY = image.tiles[1]
  dispatch(p.mark, g.clearSetup, tilesX, tilesY)
  dispatch(p.lists, g.clearSetup, ceilDiv(tilesX, SSS_TILE), ceilDiv(tilesY, SSS_TILE))
  build(p.argsTiles)
  dispatch(p.clear, g.clearSetup, tilesX, tilesY)
  if (shape.half) dispatchIndirect(p.clear, g.clearPassTwo, SSS_ARGS.clearPassTwo)
  dispatchIndirect(p.setupMain, g.setupMain, T.nonPassthrough)
  dispatchIndirect(p.setupPass, g.setupPass, T.passthrough)
  if (!shape.forceSeparable) {
    build(p.argsScatter)
    for (let at = 0; at < g.mips.length; at++)
      dispatchIndirect(p.mip, g.mips[at], SSS_ARGS.mip + at)
  }
  dispatchIndirect(p.clear, g.clearPassOne, SSS_ARGS.clearPassOne)
  const separable = shape.forceSeparable ? T.nonPassthrough : T.separable
  if (!shape.forceSeparable) dispatchIndirect(p.sampled, g.sampled[history], T.sampled)
  dispatchIndirect(p.horizontal, g.horizontal, separable)
  dispatchIndirect(p.vertical, g.vertical, separable)
  if (!shape.forceSeparable) dispatchIndirect(p.variance, g.variance[history], T.sampled)
  kernels.pass.end()
}

/** Tile quads drawn indirect over the `all` list into `target` by `stage`, its textures `textures`; skipped while not compiled. */
function drawTiles(
  encoder: GPUCommandEncoder,
  view: SubsurfaceView,
  g: Groups,
  target: GPUTextureView,
  stage: { get(): GPURenderPipeline | undefined },
  textures: GPUBindGroup,
) {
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

/** The recombine into the view's own image, then the copy back onto the lit image (`drawTiles`). */
export function drawRecombine(
  encoder: GPUCommandEncoder,
  view: SubsurfaceView,
  g: Groups,
  p: Pipelines,
  lit: GPUTextureView,
) {
  drawTiles(encoder, view, g, view.textures.recombined, p.recombineTile, g.recombine)
  drawTiles(encoder, view, g, lit, p.copyTile, g.copy)
}
