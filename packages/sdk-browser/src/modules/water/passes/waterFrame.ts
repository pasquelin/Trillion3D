import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { litBlendPipelines } from '../../../blend/draw.ts'
import type { ContractKey } from '../../../lighting/deferred/contractCuts.ts'
import type { WaterPipelines } from '../waterPipelines.ts'
import { waterScenePipelines } from './waterSceneStages.ts'
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { shadowsCode, type ForwardFieldSun } from '../../shadows/engine.ts'
import { waterExclusionsOf } from '../waterExclusions.ts'
import { waterViewOf } from '../waterView.ts'
import { waterSceneGroups } from './waterSceneGroups.ts'
import {
  waterFiltersField,
  waterFiltersSun,
  waterSeparated,
  writeWaterParams,
} from './waterGroups.ts'
import {
  waterTargetsOf,
  waterWanted,
  type WaterSettings,
  type WaterTargets,
} from '../waterTargets.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** Whether the image draws water: the setting is on, the plan holds a water item and the program
 *  has the pipelines for it. */
const drawsWater = (rt: WebgpuPagesRuntime) =>
  waterWanted(rt) && !!rt.vis.blendPipelines && !!rt.blendState.runCount

/** By each frame entry once the water's own programs landed (its code's `ask`, `./waterCode.ts`,
 *  which asks them only where the scene holds water and its programs cut it, `WaterPipelines`):
 *  the subgroup variant of the water's tile list, started where the setting asks it and the device
 *  grants subgroups. No frame waits for it: the plain list draws the same tiles meanwhile
 *  (`listTiles`). */
export function startWaterWaved(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (readThinWaterSetting(rt, 'thinWaterWaveOps')) waterScenePipelines(device).waved()?.start()
}

/** Everything the passes of one image of water share: the runtime, the encoder, the scene's targets, the
 *  water's own targets, programs and groups, the settings read once, and the choices they make. */
export interface WaterFrame {
  rt: WebgpuPagesRuntime
  device: GPUDevice
  encoder: GPUCommandEncoder
  hdrView: GPUTextureView
  depthView: GPUTextureView
  depthTexture: GPUTexture
  pipelines: WaterPipelines
  /** The groups that name the exclusion volumes' table, in the variant of the programs for a world that holds some (`waterExclusionsOf`). */
  exclusions: ReturnType<typeof waterExclusionsOf> | undefined
  targets: WaterTargets
  stages: ReturnType<typeof waterScenePipelines>
  scene: ReturnType<typeof waterSceneGroups>
  settings: WaterSettings
  /** The image's size, in the corner of the targets, and that of the copy of the scene at `1 / factor` of it. */
  width: number
  height: number
  copyWidth: number
  copyHeight: number
  /** The water's depth is drawn before the shading (`thinWaterDepthPrepass`). */
  prepass: boolean
  /** The reflection composite is drawn: the water reflects something. */
  reflects: boolean
  /** The sun is kept apart from the shading. */
  separated: boolean
  /** The layer of the projection's mask that holds the forward sun, where the sun's shadow on the water is the projection's
   *  (`thinWaterPagedShadowFiltering`) and the image projects it; −1 else. */
  sunLayer: number
  /** The layer of the field mask that holds the forward sun, where the sun's shadow on the water is the classic distance-field cascade's
   *  (`thinWaterFieldShadow`) and the image traced it; −1 else. */
  fieldSunLayer: number
  /** The forward sun's field shadow, resolved once for the image (`fieldSunLayer` is its layer), none where `fieldSunLayer` is −1. */
  fieldSun: ForwardFieldSun | undefined
  /** The refraction is masked. */
  masked: boolean
  /** The tiles that hold water are listed, for the colour copy, the composite or the sun's shadow. */
  listed: boolean
  /** The water's passes touch the tiles that hold water alone, and those about them (`drawsOverTiles`): the scene is read where it was
   *  lit, and what is written on it is laid on the tiles. The scene is copied nowhere. */
  tiled: boolean
  /** The colour copy, where the scene is copied, and the composite are drawn over the listed tiles alone. */
  tiledCopy: boolean
  tiledComposite: boolean
}

/** Whether the water's passes touch its tiles alone (`WaterFrame.tiled`): `thinWaterTiledSceneColorCopy` asks it, with the depth pass that
 *  says where the water is. The scene is copied whole where the water does not see it as it was lit: a copy at half its size
 *  (`thinWaterRefractionDownsample`), the fog laid behind the water (`thinWaterUnderwaterFogWhenCameraIsAboveWater`), or a camera that may
 *  cross the surface, behind which the clouds are laid (`encodeCloudsBehindWater`). The same answer all through an image: the depth pass
 *  may be drawn before the lights. */
const drawsOverTiles = (rt: WebgpuPagesRuntime, settings: WaterSettings, factor: number) =>
  settings.thinWaterDepthPrepass &&
  settings.thinWaterTiledSceneColorCopy &&
  factor === 1 &&
  !settings.thinWaterUnderwaterFogWhenCameraIsAboveWater &&
  waterViewOf(rt).intersection !== 'possibly'

/** The frame of water the passes share, one record for all the images, written again at each. */
const held = frameRecord({} as WaterFrame)

/** Writes into `f`, whose other fields are, which passes run over the tiles that hold water, listed from the water's depth (before the
 *  shading with the depth pass, after it without). */
function putTiling(f: WaterFrame) {
  const { settings, prepass, tiled } = f
  f.tiledComposite = settings.thinWaterTiledComposite && (f.reflects || f.separated)
  // Of a whole copy, the texels the refraction mask lets the water read alone. Without the depth pass the list is made once the
  // water is shaded: the colour copy before it cannot use it.
  f.tiledCopy =
    !tiled && prepass && settings.thinWaterTiledSceneColorCopy && f.masked && f.targets.factor === 1
  f.listed = tiled || f.sunLayer >= 0 || f.fieldSunLayer >= 0 || f.tiledComposite || f.tiledCopy
}

/** The forward sun's shadows on the water of the image, refilled at each image (`writeWaterSun`). */
const waterSun = frameRecord({
  sunLayer: -1,
  fieldSunLayer: -1,
  fieldSun: undefined as ForwardFieldSun | undefined,
  /** The one layer both masks are read at (−1 none), and whether the projection lays the sun's shadow. */
  layer: -1,
  projected: false,
})

/** The forward sun's shadows on the water, where the sun is kept apart (`separated`), into `waterSun`: the layer of the projection's
 *  mask that holds it, the classic distance-field cascade's (the water's sun mask let go where the water uses none); the water's
 *  parameters written with the one layer both masks are read at. Whether the refraction is masked (`writeWaterParams`). */
function writeWaterSun(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  targets: WaterTargets,
  settings: WaterSettings,
  separated: boolean,
  tiled: boolean,
) {
  // The sun's shadow is projected over the listed tiles (from the water's depth, before or after the shading).
  // The shadows' code projects them, none while it is absent: no light takes a shadow then.
  const shadows = shadowsCode()
  const sunLayer =
    separated && waterFiltersSun(settings) ? (shadows?.waterSunLayer(rt, device) ?? -1) : -1
  const fieldSun =
    separated && waterFiltersField(settings, !!rt.distanceFields)
      ? shadows?.forwardFieldSun(rt, device)
      : undefined
  // Both masks are read at the one layer of the water's uniform (`filters.z`): the field cascade is traced into the layer the projection's mask holds the forward sun at,
  // else the sun's own rank in the frame's projected suns, so a cascade whose rank differs from the projection's is still laid.
  const fieldSunLayer = fieldSun ? (sunLayer >= 0 ? sunLayer : fieldSun.entry.layer) : -1
  // The water's sun mask lives only while the water uses the field shadow.
  if (!fieldSun) shadows?.releaseFieldWaterMask(rt.gpu)
  waterSun.sunLayer = sunLayer
  waterSun.fieldSunLayer = fieldSunLayer
  waterSun.fieldSun = fieldSun
  // Both masks have a layer a sun of the frame, so the one layer names the forward sun in either. Only the projection of the shadow maps
  // replaces the water's own shadow of the sun: the distance-field mask is multiplied on top of the water's own cascades.
  waterSun.layer = fieldSunLayer >= 0 ? fieldSunLayer : sunLayer
  waterSun.projected = sunLayer >= 0
  return writeWaterParams(rt, device, targets, settings, separated, waterSun, tiled)
}

/** The frame of water of this image, or none where the image draws no water or lacks what it needs. */
export function openWaterFrame(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  key?: Partial<ContractKey>,
): WaterFrame | undefined {
  if (!drawsWater(rt)) {
    shadowsCode()?.releaseFieldWaterMask(rt.gpu)
    return undefined
  }
  const { gpu, blendState } = rt
  const pipelines = litBlendPipelines(rt, device, key).water
  if (!pipelines || !gpu.hdrView || !gpu.depthView || !gpu.depthTexture || !blendState.argsBuffer) {
    shadowsCode()?.releaseFieldWaterMask(gpu)
    return undefined
  }
  return waterFrameOf(rt, device, encoder, pipelines, gpu.hdrView, gpu.depthView, gpu.depthTexture)
}

/** The frame of water of an image that draws water with `pipelines` over the scene's colour `hdrView` and depth: its targets, the
 *  settings read once and the choices they make. One record, written again at each image. */
function waterFrameOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pipelines: WaterPipelines,
  hdrView: GPUTextureView,
  depthView: GPUTextureView,
  depthTexture: GPUTexture,
): WaterFrame {
  const targets = waterTargetsOf(rt, device)
  // The settings of the image, one reading; the sun kept apart where the programs hold it and a setting asks.
  const settings = targets.watch.read(rt.context)
  const separated = pipelines.separate && !!waterSeparated(settings, !!rt.distanceFields)
  const tiled = drawsOverTiles(rt, settings, targets.factor)
  const f = held
  f.masked = writeWaterSun(rt, device, targets, settings, separated, tiled)
  f.sunLayer = waterSun.sunLayer
  f.fieldSunLayer = waterSun.fieldSunLayer
  f.fieldSun = waterSun.fieldSun
  f.rt = rt
  f.device = device
  f.encoder = encoder
  f.hdrView = hdrView
  f.depthView = depthView
  f.depthTexture = depthTexture
  f.pipelines = pipelines
  f.targets = targets
  f.stages = waterScenePipelines(device)
  f.scene = waterSceneGroups(device, targets, hdrView, depthView, tiled)
  f.exclusions = pipelines.exclusion ? waterExclusionsOf(rt, device, targets, f.scene) : undefined
  f.settings = settings
  f.width = rt.gpu.targetSize[0]
  f.height = rt.gpu.targetSize[1]
  f.copyWidth = ceilDiv(f.width, targets.factor)
  f.copyHeight = ceilDiv(f.height, targets.factor)
  f.prepass = settings.thinWaterDepthPrepass
  f.reflects = settings.thinWaterReflection !== 'disabled'
  f.separated = separated
  f.tiled = tiled
  putTiling(f)
  return f
}
