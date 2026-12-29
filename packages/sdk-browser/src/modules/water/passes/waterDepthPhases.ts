// THE WATER'S DEPTH AND ITS TILES: the depth pass, the lists of the tiles that hold water, the scene's depth
// put under the water's there, the water's velocity, and the water's depth handed to the scene. The water family's code.
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { REFLECTION_GROUP } from '../../../lighting/rays/view/viewLayout.ts'
import {
  WATER_COPY_PASS,
  WATER_DEPTH_PASS,
  WATER_TILES_PASS,
  WATER_VELOCITY_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import { drawBlendRuns } from '../../../blend/draw.ts'
import type { RankedPipelines } from '../../../blend/stagePipelines.ts'
import { emptyGroup } from '../../../blend/transmission/distortionGroups.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { DEPTH_CLEAR } from '../../../camera/depthConvention.ts'
import {
  WATER_GROUP,
  WATER_TILE_ARGS,
  WATER_TILE_DRAWS,
  WATER_TILE_PIXELS,
} from '../waterLayout.ts'
import type { WaterFrame } from './waterFrame.ts'
import { waterIdsGroup } from './waterGroups.ts'
import { waterTileRect } from '../waterShown.ts'
import { encodeWaterMovers } from './waterMovers.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { depthOnlyPass } from '../../../gpu/core/passTargets.ts'

const WATER_VELOCITY_PASS_DESCRIPTOR: GPUComputePassDescriptor = { label: WATER_VELOCITY_PASS }
const WATER_TILES_PASS_DESCRIPTOR: GPUComputePassDescriptor = { label: WATER_TILES_PASS }
const velocityRun = new ComputeRun()

/** The depth pass over the scene's depth copied, or over none of it; and a depth laid on tiles of another: held, their view the image's. */
const DEPTH_PREPASS = frameRecord(depthOnlyPass(WATER_DEPTH_PASS))
const DEPTH_ALONE = frameRecord(depthOnlyPass(WATER_DEPTH_PASS, DEPTH_CLEAR))
const DEPTH_LAID = frameRecord(depthOnlyPass(WATER_COPY_PASS))

/** The depth pass's pipelines, of the frame it draws. */
const DEPTH_RANKS = frameRecord({
  frame: undefined as WaterFrame | undefined,
  at: (rank: number): GPURenderPipeline | undefined => DEPTH_RANKS.frame!.pipelines.depth(rank),
}) satisfies RankedPipelines
const DEPTH_RUNS = { water: 'only', reflected: false } as const

/** Copies the scene's depth into the water's depth texture, whole: a depth texture is copied no other way. */
export const copySceneDepth = (f: WaterFrame) =>
  f.encoder.copyTextureToTexture(
    { texture: f.depthTexture },
    { texture: f.targets.waterDepth },
    f.targets.extent,
  )

/** The depth `group` reads laid over `view` on the tiles of the list whose draw is at word `draw` of `tileDraws`, the nearest of the two kept. */
function layDepth(f: WaterFrame, view: GPUTextureView, group: GPUBindGroup, draw: number) {
  DEPTH_LAID.depthStencilAttachment.view = view
  const pass = f.encoder.beginRenderPass(DEPTH_LAID)
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setPipeline(f.stages.depthLaid.pipeline.get()!)
  pass.setBindGroup(0, group)
  pass.drawIndirect(f.targets.tileDraws, draw * 4)
  pass.end()
}

/** The water's velocity (`thinWaterVelocityOutputPass`): the vectors of the texels it covers, and their
 *  identifiers cleared so that the temporal pass reads them as a surface that moves with the camera alone.
 *  Returns the passes encoded. */
export function encodeVelocity(f: WaterFrame) {
  const { rt, encoder, targets, tiled } = f
  const velocity = rt.gpu.velocity?.measured ? rt.gpu.velocity : undefined
  const ids = (tiled ? f.stages.tileIds : f.stages.ids).get()
  if (!velocity || !rt.vis.visView || !ids) return 0
  // The vectors and the identifiers follow one another: one compute pass, but on a frame timed per pass.
  const steps = velocityRun.begin(encoder)
  encodeWaterMovers(f, steps)
  velocity.encodeWater(steps, targets.views.waterDepth, targets, tiled)
  const pass = steps.pass(WATER_VELOCITY_PASS_DESCRIPTOR)
  pass.setPipeline(ids)
  pass.setBindGroup(0, waterIdsGroup(f.device, targets, f.depthView, rt.vis.visView))
  if (tiled) pass.dispatchWorkgroupsIndirect(targets.tileDispatch, 0)
  else
    pass.dispatchWorkgroups(
      ceilDiv(f.width, WATER_TILE_PIXELS),
      ceilDiv(f.height, WATER_TILE_PIXELS),
    )
  steps.end()
  return 1
}

/** The velocity pass of the depth pass, when `thinWaterVelocityOutputPass` asks for it there. */
export const velocityInPrepass = (f: WaterFrame) =>
  f.prepass && f.settings.thinWaterVelocityOutputPass === 'depthPrepass'

/** The water's depth. Over the tiles (`tiled`): the water drawn alone, its tiles listed, then the scene's depth put under it on them and
 *  about them. Else the scene's copied whole, the water drawn into the copy. Without the
 *  depth pass, only where the fog behind the water is laid, which reads it before the shading writes it. Returns the draws encoded. */
export function encodeDepthPrepass(f: WaterFrame) {
  if (!f.prepass && !f.fogCopy) return 0
  const { encoder, rt, device, width, height } = f
  if (!f.tiled) copySceneDepth(f)
  const descriptor = f.tiled ? DEPTH_ALONE : DEPTH_PREPASS
  descriptor.depthStencilAttachment.view = f.targets.views.waterDepth
  const pass = encoder.beginRenderPass(descriptor)
  pass.setViewport(0, 0, width, height, 0, 1)
  // The variant for a world with exclusion volumes reads the table in the depth pass: the table's group alone at the water's place, an
  // empty one at the reflection's (the depth runs before the lights, the reflection may not be made).
  if (f.exclusions) {
    pass.setBindGroup(REFLECTION_GROUP, emptyGroup(device))
    pass.setBindGroup(WATER_GROUP, f.exclusions.table)
  }
  DEPTH_RANKS.frame = f
  let drawn = drawBlendRuns(rt, device, pass, DEPTH_RANKS, DEPTH_RUNS)
  pass.end()
  if (f.tiled) {
    drawn += listTiles(f, f.scene.kernels) + 1
    layDepth(f, f.targets.views.waterDepth, f.scene.under, WATER_TILE_DRAWS.grown)
  }
  return drawn + (velocityInPrepass(f) ? encodeVelocity(f) : 0)
}

/** With the depth pass over a whole copy, the tiles that hold water, marked then listed. Returns the passes encoded. */
export function encodeTileList(f: WaterFrame) {
  return f.listed && f.prepass && !f.tiled ? listTiles(f, f.scene.kernels) : 0
}

/** Without the depth pass, the tiles that hold water, listed once it is shaded (the scene's depth then holds it),
 *  then the water's depth kept: the sun's shadow and the composite run over that list. Returns the passes encoded. */
export function encodeShadedTiles(f: WaterFrame) {
  if (f.prepass) return 0
  const listed = f.listed ? listTiles(f, f.scene.shaded) : 0
  copySceneDepth(f)
  return listed
}

/** The tiles that hold water marked and listed, those beside them too where the passes draw over them (`tiled`), and what draws and
 *  dispatches over the lists. Returns the passes encoded. */
function listTiles(f: WaterFrame, kernels: GPUBindGroup) {
  const { encoder, targets, stages } = f
  // The subgroup variant, started ahead (`startWaterWaved`): the plain list, the same tiles, until it
  // is ready, no frame waiting for it.
  const waved = f.settings.thinWaterWaveOps ? stages.waved()?.start() : undefined
  const marks = stages.marks.get(),
    lists = (waved?.ready ? waved : stages.lists).get()
  const grow = f.tiled ? stages.grow.get() : undefined
  const dispatchArgs = stages.dispatch.get()
  if (!marks || !lists || !dispatchArgs) return 0
  const across = ceilDiv(f.width, WATER_TILE_PIXELS),
    down = ceilDiv(f.height, WATER_TILE_PIXELS)
  const groupsAcross = ceilDiv(across, WATER_TILE_PIXELS),
    groupsDown = ceilDiv(down, WATER_TILE_PIXELS)
  encoder.clearBuffer(targets.tileMask)
  // Both counts, and the zeros between them.
  encoder.clearBuffer(targets.tileArgs, WATER_TILE_ARGS.count * 4)
  const tiles = encoder.beginComputePass(WATER_TILES_PASS_DESCRIPTOR)
  tiles.setBindGroup(0, kernels)
  tiles.setPipeline(marks)
  const [x, y, endX, endY] = waterTileRect(f.rt)
  if (endX > x && endY > y) tiles.dispatchWorkgroups(endX - x, endY - y)
  tiles.setPipeline(lists)
  tiles.dispatchWorkgroups(groupsAcross, groupsDown)
  if (grow) {
    tiles.setPipeline(grow)
    tiles.dispatchWorkgroups(groupsAcross, groupsDown)
  }
  // The lists' counts become the arguments of the indirect dispatch and draws the passes over the listed tiles run by.
  tiles.setPipeline(dispatchArgs)
  tiles.dispatchWorkgroups(1)
  tiles.end()
  return 3
}

/** The water's depth is the scene's from here on, so that every layer drawn after is hidden by it: laid on its tiles, or copied whole. */
export function handOverDepth(f: WaterFrame) {
  if (!f.prepass) return
  if (f.tiled) return layDepth(f, f.depthView, f.scene.over, WATER_TILE_DRAWS.listed)
  f.encoder.copyTextureToTexture(
    { texture: f.targets.waterDepth },
    { texture: f.depthTexture },
    f.targets.extent,
  )
}
