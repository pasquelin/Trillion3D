import { RIPPLE_GROUP } from '../ripples/layout.ts'
import { ripplesGroup } from '../ripples/ripples.ts'
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { feedbackAttachment } from '../../../frame/prepare/attachments.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import { litImageShown } from '../../../frame/prepare/lit.ts'
import { bindForwardReflection } from '../../../lighting/reflections/group.ts'
import { REFLECTION_GROUP } from '../../../lighting/rays/view/viewLayout.ts'
import {
  WATER_COPY_PASS,
  WATER_DEPTH_PASS,
  WATER_MASK_PASS,
  WATER_PASS,
  WATER_SUN_SHADOW_PASS,
  WATER_COMPOSITE_PASS,
  WATER_TILES_PASS,
  WATER_VELOCITY_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import { shadowsCode, type PagedShadowWaterSunSource } from '../../shadows/engine.ts'
import { drawBlendRuns } from '../../../blend/draw.ts'
import { waterBlendGroup } from '../waterBlendGroups.ts'
import { emptyGroup } from '../../../blend/transmission/distortionGroups.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { WATER_AT, WATER_GROUP, WATER_TILE_PIXELS } from '../waterLayout.ts'
import type { WaterFrame } from './waterFrame.ts'
import { waterViewOf } from '../waterView.ts'
import { waterCompositeGroup, waterIdsGroup, waterSunShadowGroup } from './waterGroups.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { depthOnlyPass } from '../../../gpu/core/passTargets.ts'
import { encodeWaterMovers } from './waterMovers.ts'
import { waterBedMoves } from './waterPlaced.ts'

const WATER_VELOCITY_PASS_DESCRIPTOR: GPUComputePassDescriptor = { label: WATER_VELOCITY_PASS }
const WATER_TILES_PASS_DESCRIPTOR: GPUComputePassDescriptor = { label: WATER_TILES_PASS }

const CLEARED: GPUColor = { r: 0, g: 0, b: 0, a: 0 }
const colour = (view: GPUTextureView, clear = true): GPURenderPassColorAttachment => ({
  view,
  loadOp: clear ? 'clear' : 'load',
  clearValue: CLEARED,
  storeOp: 'store',
})

const velocityRun = new ComputeRun()
const sunShadowRun = new ComputeRun()

/** Copies the scene's depth into the water's depth texture, whole: a depth texture is copied no other way. */
const copySceneDepth = (f: WaterFrame) =>
  f.encoder.copyTextureToTexture(
    { texture: f.depthTexture },
    { texture: f.targets.waterDepth },
    f.targets.extent,
  )

/** The water's velocity (`thinWaterVelocityOutputPass`): the vectors of the texels it covers, and their
 *  identifiers cleared so that the temporal pass reads them as a surface that moves with the camera alone.
 *  Returns the passes encoded. */
function encodeVelocity(f: WaterFrame) {
  const { rt, encoder, targets } = f
  const velocity = rt.gpu.velocity?.measured ? rt.gpu.velocity : undefined
  const ids = f.stages.ids.get()
  if (!velocity || !rt.vis.visView || !ids) return 0
  // The vectors and the identifiers follow one another: one compute pass, but on a frame timed per pass.
  const steps = velocityRun.begin(encoder)
  encodeWaterMovers(f, steps)
  velocity.encodeWater(steps, targets.views.waterDepth)
  const pass = steps.pass(WATER_VELOCITY_PASS_DESCRIPTOR)
  pass.setPipeline(ids)
  pass.setBindGroup(0, waterIdsGroup(f.device, targets, f.depthView, rt.vis.visView))
  pass.dispatchWorkgroups(ceilDiv(f.width, WATER_TILE_PIXELS), ceilDiv(f.height, WATER_TILE_PIXELS))
  steps.end()
  return 1
}

/** The velocity pass of the depth pass, when `thinWaterVelocityOutputPass` asks for it there. */
const velocityInPrepass = (f: WaterFrame) =>
  f.prepass && f.settings.thinWaterVelocityOutputPass === 'depthPrepass'

/** The depth pass's descriptor, held: the copy of the scene's depth loaded and stored, its view the image's. */
const DEPTH_PREPASS = frameRecord(depthOnlyPass(WATER_DEPTH_PASS))

/** The water's depth: the scene's copied, the water drawn into the copy. Returns the draws encoded. */
export function encodeDepthPrepass(f: WaterFrame) {
  if (!f.prepass) return 0
  const { encoder, rt, device, width, height } = f
  copySceneDepth(f)
  DEPTH_PREPASS.depthStencilAttachment.view = f.targets.views.waterDepth
  const pass = encoder.beginRenderPass(DEPTH_PREPASS)
  pass.setViewport(0, 0, width, height, 0, 1)
  // The variant for a world with exclusion volumes reads the table in the depth pass: the table's group alone at the water's place, an
  // empty one at the reflection's (the depth runs before the lights, the reflection may not be made).
  if (f.exclusions) {
    pass.setBindGroup(REFLECTION_GROUP, emptyGroup(device))
    pass.setBindGroup(WATER_GROUP, f.exclusions.table)
  }
  const drawn = drawBlendRuns(
    rt,
    device,
    pass,
    { at: (rank) => f.pipelines.depth(rank) },
    { water: 'only', reflected: false },
  )
  pass.end()
  return drawn + (velocityInPrepass(f) ? encodeVelocity(f) : 0)
}

/** The scene without the water: its linear depth, at the refraction's downsample. Returns the draws encoded. */
export function encodeSceneDepth(f: WaterFrame) {
  const pipeline = f.stages.depthCopy.pipeline.get()
  if (!pipeline) return 0
  const pass = f.encoder.beginRenderPass({
    label: WATER_COPY_PASS,
    colorAttachments: [colour(f.targets.views.sceneDepth)],
  })
  pass.setViewport(0, 0, f.copyWidth, f.copyHeight, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, f.scene.copy)
  pass.draw(3)
  pass.end()
  return 1
}

/** With the depth pass, the tiles that hold water, marked then listed. Returns the passes encoded. */
export function encodeTileList(f: WaterFrame) {
  return f.listed && f.prepass ? listTiles(f, f.scene.kernels) : 0
}

/** Without the depth pass, the tiles that hold water, listed once it is shaded (the scene's depth then holds it),
 *  then the water's depth kept: the sun's shadow and the composite run over that list. Returns the passes encoded. */
export function encodeShadedTiles(f: WaterFrame) {
  if (f.prepass) return 0
  const listed = f.listed ? listTiles(f, f.scene.shaded) : 0
  copySceneDepth(f)
  return listed
}

function listTiles(f: WaterFrame, kernels: GPUBindGroup) {
  const { encoder, targets, stages } = f
  // The subgroup variant, started ahead (`startWaterWaved`): the plain list, the same tiles, until it
  // is ready, no frame waiting for it.
  const waved = f.settings.thinWaterWaveOps ? stages.waved()?.start() : undefined
  const marks = stages.marks.get(),
    lists = (waved?.ready ? waved : stages.lists).get()
  const dispatchArgs = stages.dispatch.get()
  if (!marks || !lists || !dispatchArgs) return 0
  const across = ceilDiv(f.width, WATER_TILE_PIXELS),
    down = ceilDiv(f.height, WATER_TILE_PIXELS)
  encoder.clearBuffer(targets.tileMask)
  encoder.clearBuffer(targets.tileArgs, 4, 4)
  const tiles = encoder.beginComputePass(WATER_TILES_PASS_DESCRIPTOR)
  tiles.setBindGroup(0, kernels)
  tiles.setPipeline(marks)
  tiles.dispatchWorkgroups(across, down)
  tiles.setPipeline(lists)
  tiles.dispatchWorkgroups(ceilDiv(across, WATER_TILE_PIXELS), ceilDiv(down, WATER_TILE_PIXELS))
  // The list's count becomes the arguments of the indirect dispatch the passes over the listed tiles run by.
  tiles.setPipeline(dispatchArgs)
  tiles.dispatchWorkgroups(1)
  tiles.end()
  return 3
}

/** The scene's colour, over the image or over the listed tiles alone. Returns the draws encoded. */
export function encodeColourCopy(f: WaterFrame) {
  const { stages, targets } = f
  const { tiledCopy } = f
  const pipeline = (tiledCopy ? stages.colorTiled : stages.color).pipeline.get()
  if (!pipeline) return 0
  const pass = f.encoder.beginRenderPass({
    label: WATER_COPY_PASS,
    colorAttachments: [colour(targets.views.sceneColor, !tiledCopy)],
  })
  pass.setViewport(0, 0, f.copyWidth, f.copyHeight, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, f.scene.copy)
  if (tiledCopy) pass.drawIndirect(targets.tileArgs, 0)
  else pass.draw(3)
  pass.end()
  return 1
}

/** The height fog laid on the colour copy at the depths of the copy's linear depth (`thinWaterUnderwaterFogWhenCameraIsAboveWater`): the
 *  fog behind the water, the copy being what the water refracts. Not with the camera under the water, whose fog is laid before the water
 *  (`encodeBlend`): it would be laid twice. Returns the draws encoded. */
export function encodeFogBehindWater(f: WaterFrame) {
  const { rt, targets } = f
  const deferred = rt.gpu.deferred
  if (!f.settings.thinWaterUnderwaterFogWhenCameraIsAboveWater || !deferred) return 0
  if (waterViewOf(rt).stage !== 'after') return 0
  if (
    !litImageShown(rt) ||
    !(rt.lights.store.environment?.fog || (rt.gpu.fogSphere?.plan.count ?? 0) > 0)
  )
    return 0
  deferred.fogBehindWater(
    f.encoder,
    targets.views.sceneColor,
    targets.views.sceneDepth,
    f.copyWidth,
    f.copyHeight,
  )
  return 1
}

/** The clouds laid on the colour copy, for a camera that may intersect the water without being under it (`waterViewOf`): the copy is what the
 *  water refracts, and the clouds are composed over the image only once the water is shaded, so a refraction of the sky would show none.
 *  Nothing where the image has no clouds held for the water. Returns the draws encoded. */
export function encodeCloudsBehindWater(f: WaterFrame) {
  const { rt, targets } = f
  const view = waterViewOf(rt)
  const held = rt.gpu.clouds?.deferred
  if (view.stage !== 'after' || view.intersection !== 'possibly' || held?.stage !== 'water')
    return 0
  held.behindWater(
    targets.views.sceneColor,
    targets.views.sceneDepth,
    f.copyWidth,
    f.copyHeight,
    targets.factor,
  )
  return 1
}

/** The mask of the refraction, where a culling asks for it. Returns the draws encoded. */
export function encodeRefractionMask(f: WaterFrame) {
  const pipeline = f.stages.mask.pipeline.get()
  const { mask } = f.targets.views
  if (!mask || !pipeline) return 0
  const pass = f.encoder.beginRenderPass({
    label: WATER_MASK_PASS,
    colorAttachments: [colour(mask)],
  })
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, f.scene.mask)
  pass.draw(3)
  pass.end()
  return 1
}

/** The colour targets of the shading: the image, the request, the surface and the separated sun. */
function shadeAttachments(f: WaterFrame) {
  const { views } = f.targets
  return [
    colour(f.hdrView, false),
    f.rt.vis.writesFeedback ? feedbackAttachment(f.rt) : null,
    colour(views.normals),
    colour(views.specular),
    ...(f.separated ? [colour(views.sun!)] : []),
  ]
}

/** The water shaded over the scene: volume and lights, its surface written beside. Without the depth
 *  pass the scene's depth is kept before and after it. Returns the draws encoded. */
export function encodeShading(f: WaterFrame) {
  const { encoder, targets, prepass } = f
  if (!prepass) copySceneDepth(f)
  // The temporal pass takes the bed where the shading read it.
  const placed = targets.paramWords[WATER_AT.refraction + 3]
  if (placed) {
    const { inputs } = f.rt.gpu.temporal!
    inputs.place = targets.views.normals
    inputs.placeVaries = placed === 1
    inputs.bedMoves = waterBedMoves(f)
  }
  const pass = encoder.beginRenderPass({
    label: WATER_PASS,
    colorAttachments: shadeAttachments(f),
    depthStencilAttachment: prepass
      ? { view: targets.views.waterDepth, depthReadOnly: true }
      : { view: f.depthView, depthLoadOp: 'load', depthStoreOp: 'store' },
  })
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setBindGroup(WATER_GROUP, f.exclusions?.shade ?? targets.shadeGroup)
  if (f.pipelines.ripples) pass.setBindGroup(RIPPLE_GROUP, ripplesGroup(f.rt, f.device))
  let drawn = drawBlendRuns(
    f.rt,
    f.device,
    pass,
    { at: (rank) => f.pipelines.shade(rank, !prepass, f.separated) },
    // The part of the blend group the shading reads (`waterBlendLayout`).
    { water: 'only', group: waterBlendGroup(f.rt, f.device, 'shade') },
  )
  pass.end()
  if (f.settings.thinWaterVelocityOutputPass !== 'none' && !velocityInPrepass(f))
    drawn += encodeVelocity(f)
  return drawn
}

/** The forward sun's share multiplied into the separated sun, over the listed tiles, from the layer of `mask` the frame's sun is. */
function drawSunShadow(f: WaterFrame, pipeline: GPURenderPipeline, mask: GPUTextureView) {
  const sun = f.targets.views.sun
  const pass = f.encoder.beginRenderPass({
    label: WATER_SUN_SHADOW_PASS,
    colorAttachments: [colour(sun!, false)],
  })
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, waterSunShadowGroup(f.device, f.targets, mask))
  pass.drawIndirect(f.targets.tileArgs, 0)
  pass.end()
}

/** What the sun's shadow on the water reads of the image's targets (`encodeSunShadow`), written again at each image: the passes read it as
 *  they are encoded; a frame record, a closed session's targets let go (`frameRecord`). */
const sunSource: PagedShadowWaterSunSource = frameRecord({
  depth: undefined as never,
  normals: undefined as never,
  tiles: undefined as never,
  count: undefined as never,
  dispatch: undefined as never,
})

/** The sun's shadow on the water, over the listed tiles: the suns projected onto its surface from the shadow maps (the projection of
 *  the shadow maps, input `water`) and, with the classic shadows, the sun's distance-field cascade traced on the water's depth and
 *  upsampled over the tiles (`thinWaterFieldShadow`); each multiplies the forward sun's share into the separated sun.
 *  Returns the passes encoded. */
export function encodeSunShadow(f: WaterFrame) {
  if (f.sunLayer < 0 && f.fieldSunLayer < 0) return 0
  const { rt, device, encoder, targets } = f
  const pipeline = f.stages.sunShadow.pipeline.get()
  if (!pipeline || !targets.views.sun) return 0
  // The count of the list, read by the projection as a uniform.
  encoder.copyBufferToBuffer(targets.tileArgs, 4, targets.tileCount, 0, 4)
  sunSource.depth = targets.views.waterDepth
  sunSource.normals = targets.views.normals
  sunSource.tiles = targets.tileList
  sunSource.count = targets.tileCount
  sunSource.dispatch = targets.tileDispatch
  let drawn = 0
  if (f.sunLayer >= 0) {
    const steps = sunShadowRun.begin(encoder)
    const mask = shadowsCode()?.encodeWaterSun(rt, steps, sunSource)
    steps.end()
    if (mask) {
      drawSunShadow(f, pipeline, mask)
      drawn += 2
    }
  }
  if (f.fieldSun) {
    const mask = shadowsCode()?.encodeFieldWaterSun(
      device,
      encoder,
      f.fieldSun,
      f.fieldSunLayer,
      sunSource,
    )
    if (mask) {
      drawSunShadow(f, pipeline, mask)
      drawn += 3
    }
  }
  return drawn
}

/** The reflection of the water's surface added over the water, over the image or the listed tiles.
 *  Returns the draws encoded. */
export function encodeComposite(f: WaterFrame) {
  if (!(f.reflects || f.separated)) return 0
  const { rt, device, targets } = f
  const pipeline = f.pipelines.composite(f.tiledComposite)
  if (!pipeline) return 0
  const pass = f.encoder.beginRenderPass({
    label: WATER_COMPOSITE_PASS,
    colorAttachments: [colour(f.hdrView, false)],
  })
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setBindGroup(0, waterBlendGroup(rt, device, 'composite'))
  bindForwardReflection(pass, rt, skyLightReadOf(rt))
  pass.setBindGroup(WATER_GROUP, waterCompositeGroup(device, targets))
  pass.setPipeline(pipeline)
  if (f.tiledComposite) pass.drawIndirect(targets.tileArgs, 0)
  else pass.draw(3)
  pass.end()
  return 1
}

/** The water's depth is the scene's from here on, so that every layer drawn after is hidden by it. */
export function handOverDepth(f: WaterFrame) {
  if (!f.prepass) return
  f.encoder.copyTextureToTexture(
    { texture: f.targets.waterDepth },
    { texture: f.depthTexture },
    f.targets.extent,
  )
}
