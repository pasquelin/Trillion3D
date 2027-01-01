import { RIPPLE_GROUP } from '../ripples/layout.ts'
import { ripplesGroup } from '../ripples/ripples.ts'
import { feedbackAttachment } from '../../../frame/prepare/attachments.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import { bindForwardReflection } from '../../../lighting/reflections/group.ts'
import {
  WATER_COPY_PASS,
  WATER_MASK_PASS,
  WATER_PASS,
  WATER_COMPOSITE_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import { drawBlendRuns } from '../../../blend/draw.ts'
import type { RankedPipelines } from '../../../blend/stagePipelines.ts'
import { waterBlendGroup } from '../waterBlendGroups.ts'
import { WATER_GROUP, WATER_TILE_DRAWS, WATER_VIEW_VERTEX } from '../waterLayout.ts'
import { drawWaterFogCopy } from './waterFogCopy.ts'
import { waterBedMoves } from './waterPlaced.ts'
import type { WaterFrame } from './waterFrame.ts'
import { waterViewOf } from '../waterView.ts'
import { waterCompositeGroup } from './waterGroups.ts'
import { copySceneDepth, encodeVelocity, velocityInPrepass } from './waterDepthPhases.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import {
  clearedAttachment,
  clearedColourTarget,
  loadedAttachment,
  loadedColourTarget,
} from '../../../gpu/core/passTargets.ts'

/** What the target of the water shaded apart holds where no water was shaded (`fsWaterColorLaid`): an alpha no water writes. */
const UNSHADED: GPUColor = { r: 0, g: 0, b: 0, a: -1 }

/** The passes' descriptors, held: their views set at each image. */
const SCENE_COPY = frameRecord(clearedColourTarget(WATER_COPY_PASS)),
  TILED_COPY = frameRecord(loadedColourTarget(WATER_COPY_PASS)),
  COLOUR_LAID = frameRecord(loadedColourTarget(WATER_COPY_PASS)),
  MASK = frameRecord(clearedColourTarget(WATER_MASK_PASS)),
  COMPOSITE = frameRecord(loadedColourTarget(WATER_COMPOSITE_PASS))

/** The scene without the water: its linear depth, at the refraction's downsample; none where the water reads
 *  the scene itself (`tiled`). Returns the draws encoded. */
export function encodeSceneDepth(f: WaterFrame) {
  const pipeline = f.stages.depthCopy.pipeline.get()
  if (f.tiled || !pipeline) return 0
  SCENE_COPY.target.view = f.targets.views.sceneDepth!
  const pass = f.encoder.beginRenderPass(SCENE_COPY.descriptor)
  pass.setViewport(0, 0, f.copyWidth, f.copyHeight, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, f.scene.copy)
  pass.draw(3)
  pass.end()
  return 1
}

/** The scene's colour, over the image or over the listed tiles alone, then the fog that lies behind the water (`waterFogCopyWgsl.ts`): the image
 *  lays its fog up to the water alone, once the water is shaded. Where the water reads the scene itself (`tiled`), that fog alone
 *  (`encodeSkyFog`). Returns the draws encoded. */
export function encodeColourCopy(f: WaterFrame) {
  if (f.tiled) return encodeSkyFog(f)
  const { stages, targets, tiledCopy } = f
  const pipeline = (tiledCopy ? stages.colorTiled : stages.color).pipeline.get()
  if (!pipeline) return 0
  const copy = tiledCopy ? TILED_COPY : SCENE_COPY
  copy.target.view = targets.views.sceneColor
  const pass = f.encoder.beginRenderPass(copy.descriptor)
  pass.setViewport(0, 0, f.copyWidth, f.copyHeight, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, f.scene.copy)
  if (tiledCopy) pass.drawIndirect(targets.tileArgs, 0)
  else pass.draw(3)
  // Over the tiles that hold water wherever they are listed by now, though the copy is whole: but for the fog of the beds, which the
  // water may read beyond its tiles, and a copy smaller than the image, whose reads mix the texels of the tile beside.
  const tiled = tiledCopy || (f.listed && f.prepass && !f.fogsBeds && targets.factor === 1)
  if (f.fogCopy) drawWaterFogCopy(f.device, pass, f.fogCopy, targets, f.scene, tiled)
  pass.end()
  return f.fogCopy ? 2 : 1
}

/** Without a copy of the scene, the fog that lies behind the water laid on the sky of the image itself, which the water reads: its listed
 *  tiles are kept first in the target the water is shaded in, so that what no water covers there is laid back as it was (`encodeShading`).
 *  Returns the draws encoded. */
function encodeSkyFog(f: WaterFrame) {
  if (!f.fogCopy) return 0
  const { encoder, targets, scene } = f
  layOnTiles(f, targets.views.sceneColor, scene.copy)
  COLOUR_LAID.target.view = f.hdrView
  const pass = encoder.beginRenderPass(COLOUR_LAID.descriptor)
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  drawWaterFogCopy(f.device, pass, f.fogCopy, targets, scene, true)
  pass.end()
  return 2
}

/** The colour `group` reads laid texel for texel over `view`, on the listed tiles. */
function layOnTiles(f: WaterFrame, view: GPUTextureView, group: GPUBindGroup) {
  COLOUR_LAID.target.view = view
  const pass = f.encoder.beginRenderPass(COLOUR_LAID.descriptor)
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setPipeline(f.stages.colorLaid.pipeline.get()!)
  pass.setBindGroup(0, group)
  pass.drawIndirect(f.targets.tileDraws, WATER_TILE_DRAWS.listed * 4)
  pass.end()
}

/** The clouds laid on the colour copy, for a camera that may intersect the water without being under it (`waterViewOf`): the copy is what the
 *  water refracts, and the clouds are composed over the image only once the water is shaded, so a refraction of the sky would show none.
 *  Nothing where the image has no clouds held for the water. Returns the draws encoded. */
export function encodeCloudsBehindWater(f: WaterFrame) {
  const { rt, targets } = f
  const view = waterViewOf(rt)
  const held = rt.gpu.clouds?.deferred
  if (
    f.tiled ||
    view.stage !== 'after' ||
    view.intersection !== 'possibly' ||
    held?.stage !== 'water'
  )
    return 0
  held.behindWater(
    targets.views.sceneColor,
    targets.views.sceneDepth!,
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
  MASK.target.view = mask
  const pass = f.encoder.beginRenderPass(MASK.descriptor)
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, f.scene.mask)
  if (f.tiled) pass.drawIndirect(f.targets.tileDraws, WATER_TILE_DRAWS.listed * 4)
  else pass.draw(3, 1, WATER_VIEW_VERTEX)
  pass.end()
  return 1
}

/** The colour targets of the shading: the image, or the target the water is shaded apart in, cleared or holding
 *  what the image showed under it (`encodeSkyFog`); the request, the surface and the separated sun. */
const SHADE_TARGETS = frameRecord({
  image: loadedAttachment(),
  apart: clearedAttachment(UNSHADED),
  kept: loadedAttachment(),
  normals: clearedAttachment(),
  specular: clearedAttachment(),
  sun: clearedAttachment(),
})
type ShadeAttachments = (GPURenderPassColorAttachment | null)[]
/** The shading's depth: the water's own, drawn before, only tested; or the scene's, written. */
const SHADE_DEPTH = frameRecord({
  tested: { view: undefined as never, depthReadOnly: true } as GPURenderPassDepthStencilAttachment,
  written: {
    view: undefined as never,
    depthLoadOp: 'load',
    depthStoreOp: 'store',
  } as GPURenderPassDepthStencilAttachment,
})
const shadePass = (count: number) => ({
  label: WATER_PASS,
  colorAttachments: Array.from({ length: count }, () => null) as ShadeAttachments,
  depthStencilAttachment: SHADE_DEPTH.tested,
})
const SHADE = frameRecord(shadePass(4)),
  SHADE_SEPARATED = frameRecord(shadePass(5))

const shadePipeline = (
  { pipelines, prepass, separated, skyShare, placed }: WaterFrame,
  rank: number,
) => pipelines.shade(rank, !prepass, separated, skyShare, placed > 0)
/** The shading's pipelines, of the frame it draws. */
const SHADE_RANKS = frameRecord({
  frame: undefined as WaterFrame | undefined,
  at: (rank: number): GPURenderPipeline | undefined => shadePipeline(SHADE_RANKS.frame!, rank),
}) satisfies RankedPipelines
/** The part of the blend group the shading reads (`waterBlendLayout`). */
const SHADE_RUNS = frameRecord({
  water: 'only' as const,
  group: undefined as GPUBindGroup | undefined,
})

/** The shading's descriptor, on the image's views: the water shaded into the image, or apart (`tiled`). */
function shadeDescriptor(f: WaterFrame) {
  const { views } = f.targets
  const held = f.separated ? SHADE_SEPARATED : SHADE
  const into = f.tiled
    ? f.fogCopy
      ? SHADE_TARGETS.kept
      : SHADE_TARGETS.apart
    : SHADE_TARGETS.image
  into.view = f.tiled ? views.sceneColor : f.hdrView
  SHADE_TARGETS.normals.view = views.normals
  SHADE_TARGETS.specular.view = views.specular
  const attachments = held.colorAttachments
  attachments[0] = into
  attachments[1] = f.rt.vis.writesFeedback ? feedbackAttachment(f.rt) : null
  attachments[2] = SHADE_TARGETS.normals
  attachments[3] = SHADE_TARGETS.specular
  if (f.separated) {
    SHADE_TARGETS.sun.view = views.sun!
    attachments[4] = SHADE_TARGETS.sun
  }
  const depth = f.prepass ? SHADE_DEPTH.tested : SHADE_DEPTH.written
  depth.view = f.prepass ? views.waterDepth : f.depthView
  held.depthStencilAttachment = depth
  return held
}

/** The water shaded over the scene: volume and lights, its surface written beside. Without the depth
 *  pass the scene's depth is kept before and after it. Over the tiles (`tiled`) the water reads the scene where it was lit, so it is
 *  shaded apart, then laid over the image. Returns the draws encoded. */
export function encodeShading(f: WaterFrame) {
  const { encoder, prepass } = f
  if (!prepass) copySceneDepth(f)
  // The temporal pass takes the bed where the shading read it.
  if (f.placed) {
    const { inputs } = f.rt.gpu.temporal!
    inputs.place = f.targets.views.normals
    inputs.placeVaries = f.placed === 1
    inputs.bedMoves = waterBedMoves(f)
  }
  const pass = encoder.beginRenderPass(shadeDescriptor(f))
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setBindGroup(WATER_GROUP, f.exclusions?.shade ?? f.scene.shade)
  if (f.pipelines.ripples) pass.setBindGroup(RIPPLE_GROUP, ripplesGroup(f.rt, f.device))
  SHADE_RANKS.frame = f
  SHADE_RUNS.group = waterBlendGroup(f.rt, f.device, 'shade')
  let drawn = drawBlendRuns(f.rt, f.device, pass, SHADE_RANKS, SHADE_RUNS)
  pass.end()
  if (f.tiled) {
    layOnTiles(f, f.hdrView, f.scene.over)
    drawn++
  }
  if (f.settings.thinWaterVelocityOutputPass !== 'none' && !velocityInPrepass(f))
    drawn += encodeVelocity(f)
  return drawn
}

/** The reflection of the water's surface added over the water, over the image or the listed tiles.
 *  Returns the draws encoded. */
export function encodeComposite(f: WaterFrame) {
  if (!(f.reflects || f.separated)) return 0
  const { rt, device, targets } = f
  const pipeline = f.pipelines.composite(f.tiledComposite)
  if (!pipeline) return 0
  COMPOSITE.target.view = f.hdrView
  const pass = f.encoder.beginRenderPass(COMPOSITE.descriptor)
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
