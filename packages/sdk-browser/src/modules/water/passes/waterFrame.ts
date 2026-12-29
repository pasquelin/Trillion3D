import { viewState } from '../../../frame/backend/state/viewState.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { litBlendPipelines } from '../../../blend/draw.ts'
import type { ContractKey } from '../../../lighting/deferred/contractCuts.ts'
import type { WaterPipelines } from '../waterPipelines.ts'
import { waterFogCopy, waterFogsOf } from './waterFogCopy.ts'
import { waterScenePipelines } from './waterSceneStages.ts'
import { waterShadeLanded } from './waterProgramSet.ts'
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { shadowsCode, type ForwardFieldSun } from '../../shadows/engine.ts'
import { waterExclusionsOf } from '../waterExclusions.ts'
import { writeWaterParams } from './waterGroups.ts'
import { waterSceneGroups } from './waterSceneGroups.ts'
import { waterViewOf } from '../waterView.ts'
import { waterPlaced } from './waterPlaced.ts'
import {
  waterFieldAsked,
  waterKeepsSun,
  waterProjectionAsked,
  waterTilesAllowed,
  waterWanted,
} from '../waterAsked.ts'
import { waterTargetsOf, type WaterSettings, type WaterTargets } from '../waterTargets.ts'
import { waterRectShare, waterShown } from '../waterShown.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** Whether the image may draw water: the setting is on, the plan holds a water item and the program
 *  has the pipelines for it. */
const mayDrawWater = (rt: WebgpuPagesRuntime) => waterWanted(rt) && !!rt.vis.blendPipelines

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
  /** The fog that lies behind the water, laid on the copy of the scene; none where the image lays none after the water. */
  fogCopy: ReturnType<typeof waterFogCopy>
  /** That fog lies on the surfaces behind the water too, which a bent ray may read beyond the water's tiles. */
  fogsBeds: boolean
  /** The water's depth is drawn before the shading (`thinWaterDepthPrepass`). */
  prepass: boolean
  /** The reflection composite is drawn: the water reflects something. */
  reflects: boolean
  /** The shading writes the sky's share of its colour, for the fog the image draws into textures of its own. */
  skyShare: boolean
  /** What the water tells the temporal pass of its bed (`waterPlaced`), 0 nothing. */
  placed: number
  /** The sun is kept apart from the shading, for a shadow this image lays on it. */
  separated: boolean
  /** The layer of the projection's mask that holds the forward sun, where the sun's shadow on the water is the projection's
   *  (`thinWaterPagedShadowFiltering`) and the image projects it; −1 else. */
  sunLayer: number
  /** The layer of the field mask that holds the forward sun, where the sun's shadow on the water is the classic distance-field cascade's
   *  (`thinWaterFieldShadow`) and the image traced it; −1 else. */
  fieldSunLayer: number
  /** The forward sun's field shadow, resolved once for the image (`fieldSunLayer` is its layer), none where `fieldSunLayer` is −1. */
  fieldSun: ForwardFieldSun | undefined
  /** The tiles that hold water are listed, for the colour copy, the composite or the sun's shadow. */
  listed: boolean
  /** The water's passes touch the tiles that hold water alone, and those about them (`drawsOverTiles`): the scene is read where it was
   *  lit, and what is written on it is laid on the tiles. The scene is copied nowhere. */
  tiled: boolean
  /** The colour copy, where the scene is copied, and the composite are drawn over the listed tiles alone. */
  tiledCopy: boolean
  tiledComposite: boolean
}

/** The share of the image past which the rectangles about the waters (`waterRectShare`) make whole copies the cheaper way: the scene's depths turned at
 *  each read, the water shaded apart and laid back cost what the copies do at a sixteenth of the view, more at a quarter. */
const TILED_SHARE = 0.2

/** Whether the water's passes touch its tiles alone (`WaterFrame.tiled`): the water is a part of the view (`TILED_SHARE`), the settings let them (`waterTilesAllowed`), and nothing is laid
 *  on a whole copy of the scene for the water to refract: neither a fog over the surfaces (`fogs`, `waterFogsOf`; that of the sky is
 *  laid without one, `encodeSkyFog`) nor the clouds of a camera that may cross the surface (`encodeCloudsBehindWater`). */
const drawsOverTiles = (rt: WebgpuPagesRuntime, fogs: ArrayLike<number>) =>
  waterTilesAllowed(rt) &&
  !fogs[1] &&
  waterViewOf(rt).intersection !== 'possibly' &&
  waterRectShare(rt) <= TILED_SHARE

/** Which passes run over the tiles that hold water, listed from the water's depth (before the shading with the
 *  depth pass, after it without); `tiled` whether they all do, `copyable` whether the colour copy may be tiled, `composited` whether the composite is drawn,
 *  `shadowed` whether the sun's shadow is projected over them. */
function tilingOf(
  settings: WaterSettings,
  tiled: boolean,
  copyable: boolean,
  composited: boolean,
  shadowed: boolean,
) {
  const { thinWaterDepthPrepass: prepass, thinWaterTiledSceneColorCopy: asked } = settings,
    copiesTiled = !tiled && prepass && asked && copyable
  const compositeTiled = settings.thinWaterTiledComposite && composited
  // Without the depth pass the list is made once the water is shaded: the colour copy before it cannot use it.
  const listed = tiled || shadowed || compositeTiled || copiesTiled
  return { tiled, listed, tiledCopy: copiesTiled, tiledComposite: compositeTiled }
}

/** The forward sun's shadows on the water of the image, refilled at each image (`writeWaterSun`). */
const waterSun: Pick<
  WaterFrame,
  'separated' | 'sunLayer' | 'fieldSunLayer' | 'fieldSun' | 'placed'
> = frameRecord({
  separated: false,
  sunLayer: -1,
  fieldSunLayer: -1,
  fieldSun: undefined,
  placed: 0,
})

/** The forward sun's shadows on the water, where a filter asks one (`waterKeepsSun`) and the shading that writes the sun apart is
 *  compiled, into `waterSun`, the sun kept apart only where this image has one to lay on it: the layer of the projection's
 *  mask that holds it, the classic distance-field cascade's (the water's sun mask let go where the water uses none); the water's
 *  parameters written with the one layer both masks are read at (`writeWaterParams`). */
function writeWaterSun(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  targets: WaterTargets,
  settings: WaterSettings,
  pipelines: WaterPipelines,
  fogs: ReturnType<typeof waterFogsOf>,
  tiled: boolean,
) {
  // Asked beside the shadow's own programs, so that they compile together.
  const landed = waterKeepsSun(rt) && waterShadeLanded(device, pipelines, rt.run.gate, true, false)
  // The sun's shadow is projected over the listed tiles (from the water's depth, before or after the shading).
  // The shadows' code projects them, none while it is absent: no light takes a shadow then.
  const shadows = shadowsCode()
  const projected = waterProjectionAsked(rt) ? (shadows?.waterSunLayer(rt, device) ?? -1) : -1,
    traced = waterFieldAsked(rt) ? shadows?.forwardFieldSun(rt, device) : undefined
  const sunLayer = landed ? projected : -1,
    fieldSun = landed ? traced : undefined
  // Both masks are read at the one layer of the water's uniform (`filters.z`): the field cascade is traced into the layer the projection's mask holds the forward sun at,
  // else the sun's own rank in the frame's projected suns, so a cascade whose rank differs from the projection's is still laid.
  const fieldSunLayer = fieldSun ? (sunLayer >= 0 ? sunLayer : fieldSun.entry.layer) : -1
  // The water's sun mask lives only while the water uses the field shadow.
  if (!fieldSun) shadows?.releaseFieldWaterMask(rt.gpu)
  const separated = sunLayer >= 0 || !!fieldSun
  if (fogs[0] === 2 && !waterShadeLanded(device, pipelines, rt.run.gate, separated, true))
    fogs[0] = 1
  const told = waterPlaced(rt, targets, settings)
  waterSun.placed =
    told && waterShadeLanded(device, pipelines, rt.run.gate, separated, fogs[0] === 2, true)
      ? told
      : 0
  waterSun.separated = separated
  waterSun.sunLayer = sunLayer
  waterSun.fieldSunLayer = fieldSunLayer
  waterSun.fieldSun = fieldSun
  // Both masks have a layer a sun of the frame, so the one layer names the forward sun in either. Only the projection of the shadow maps
  // replaces the water's own shadow of the sun: the distance-field mask is multiplied on top of the water's own cascades.
  const sun = {
    layer: fieldSunLayer >= 0 ? fieldSunLayer : sunLayer,
    projected: sunLayer >= 0,
  }
  writeWaterParams(rt, device, targets, settings, separated, sun, fogs, waterSun.placed, tiled)
}

/** The targets a view beside the main one drew water in, for as long as the view lives: let go, it leaves them to the main one. */
const drawnBeside = viewState<WaterTargets>((targets) => {
  targets.besideMain = false
})

/** Keeps ready what the image the water enters in reads, none of it in view now: its targets, kept or made at this size — the
 *  session's one set, left at the size of the view that draws the water: a view beside the main one makes none, nor the main one while
 *  a view beside it was the last to draw there —, the programs of the fog behind the water, and those of the
 *  sun's shadow on it and of the shading that keeps it apart, which start only as an image asks for that shadow; the field
 *  shadow's mask goes as soon as none is asked.
 *  Nothing is encoded. */
function readyWater(rt: WebgpuPagesRuntime, device: GPUDevice, pipelines: WaterPipelines) {
  const { waterTargets } = rt.blendState
  if (!waterTargets || (rt.views.active === rt.views.main && !waterTargets.besideMain))
    waterTargetsOf(rt, device)
  waterFogCopy(rt, device)
  const shadows = shadowsCode()
  const apart = waterKeepsSun(rt)
  if (apart) waterShadeLanded(device, pipelines, rt.run.gate, true, false)
  if (rt.gpu.fogSeparate?.look) waterShadeLanded(device, pipelines, rt.run.gate, apart, true)
  // Each setting read alone: the targets' own watch (`WaterTargets.watch`) tells its moves to the next image drawn.
  if (waterProjectionAsked(rt)) shadows?.waterSunLayer(rt, device)
  if (waterFieldAsked(rt)) shadows?.forwardFieldSun(rt, device)
  else shadows?.releaseFieldWaterMask(rt.gpu)
}

/** The frame of water of this image, or none where the image draws no water, shows none (`waterShown`) or lacks what it needs. */
export function openWaterFrame(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  key?: Partial<ContractKey>,
): WaterFrame | undefined {
  if (!mayDrawWater(rt)) {
    shadowsCode()?.releaseFieldWaterMask(rt.gpu)
    return undefined
  }
  const { gpu, blendState } = rt
  const pipelines = litBlendPipelines(rt, device, key).water
  if (!pipelines || !gpu.hdrView || !gpu.depthView || !gpu.depthTexture || !blendState.argsBuffer) {
    shadowsCode()?.releaseFieldWaterMask(gpu)
    return undefined
  }
  if (!waterShown(rt)) {
    readyWater(rt, device, pipelines)
    return undefined
  }
  if (!blendState.runCount) return undefined
  return waterFrameOf(rt, device, encoder, pipelines, gpu.hdrView, gpu.depthView, gpu.depthTexture)
}

/** The frame of water of an image that draws water with `pipelines` over the scene's colour `hdrView` and depth: its targets, the
 *  settings read once and the choices they make. */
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
  targets.besideMain = rt.views.active !== rt.views.main
  if (targets.besideMain) drawnBeside.set(rt.gpu, targets)
  // The settings of the image, one reading.
  const settings = targets.watch.read(rt.context)
  const fogs = waterFogsOf(rt, settings)
  const tiled = drawsOverTiles(rt, fogs)
  writeWaterSun(rt, device, targets, settings, pipelines, fogs, tiled)
  const { separated, sunLayer, fieldSunLayer, fieldSun, placed } = waterSun
  const [width, height] = rt.gpu.targetSize
  // Its programs are asked with the water's own, whether a fog shows or not.
  const fogCopy = waterFogCopy(rt, device)
  const reflects = settings.thinWaterReflection !== 'disabled'
  const tiling = tilingOf(
    settings,
    tiled,
    !!targets.mask && targets.factor === 1,
    reflects || separated,
    sunLayer >= 0 || fieldSunLayer >= 0,
  )
  const scene = waterSceneGroups(device, targets, hdrView, depthView, tiled, rt.run.frame)
  return {
    rt,
    device,
    encoder,
    hdrView,
    depthView,
    depthTexture,
    pipelines,
    exclusions: pipelines.exclusion ? waterExclusionsOf(rt, device, targets, scene) : undefined,
    targets,
    stages: waterScenePipelines(device),
    scene,
    settings,
    fogCopy: fogs[0] || fogs[1] ? fogCopy : undefined,
    fogsBeds: fogs[1] !== 0,
    skyShare: fogs[0] === 2,
    placed,
    width,
    height,
    copyWidth: ceilDiv(width, targets.factor),
    copyHeight: ceilDiv(height, targets.factor),
    prepass: settings.thinWaterDepthPrepass,
    reflects,
    separated,
    sunLayer,
    fieldSunLayer,
    fieldSun,
    ...tiling,
  }
}
