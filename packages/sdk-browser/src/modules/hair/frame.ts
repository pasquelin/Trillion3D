import { readHairStrandsSetting } from '../../../../sdk-core/src/contracts/hairStrandsOptions.ts'
import { readShadowSetting } from '../../../../sdk-core/src/contracts/shadowOptions.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { cameraForward } from '../../camera/forward.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { taaRenderProjection } from '../../post/taa/frame.ts'
import type {
  HairFrameInputsWritable,
  HairSkyLightingSettings,
  HairVoxelSettings,
} from './inputs.ts'
import { HAIR_COMPONENT } from '../../lighting/direct/hairBsdfWgsl.ts'
import { createHairTable, hairLutFor, type HairTableSettings } from './hairLutPass.ts'
import {
  deepShadowLights,
  type HairDeepShadowSettings,
  type StrandLight,
} from './deepShadowMath.ts'
import { voxelPageResolution } from './voxelMath.ts'
import { HAIR_RASTER_DEFAULTS } from './rasterModes.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { createHairScene, encodeHairScene, planHairView } from './scene.ts'
import type { HairFrameState } from './frameState.ts'
import type { HairShadowInputs, HairShadowLight } from './shadowCasters.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { frameLights } from '../../lighting/shadows/pagedShadow/frame/pagedShadowCastingLights.ts'
import { pagedMapShadowed } from '../../lighting/shadows/pagedShadow/seenLights.ts'
import { hairFlagsOf } from './visibilityBlocks.ts'
import { createHairViewGpu, type HairViewGpu, type HairVisibilityView } from './viewGpu.ts'
import { armHairEnvironment } from './environment.ts'
import { encodeHairVisibility } from './visibility.ts'
import { armHairCullTrace } from './debugCull.ts'
import { disposeHairDebug } from './debugView.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { hairWanted } from './wanted.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

// THE HAIR STRANDS IN THE FRAME. While the strands are on (`hairStrands`) and the cache carries
// some (`EngineContext.hairStrandsFile`), the first image asks the file and the image that finds it read
// puts its groups on the GPU (`createHairScene`); each image after, after the surfaces are drawn and
// before the shadows' pages are marked, encodes the strands' work for its view: the tangents of the
// groups that have none, the visible instances gathered into macro groups (`encodeHairScene`), and
// the bounds and voxel sizes of those, and then their visibility (`encodeHairVisibility`): the
// transmittance, the tiles, the samples of a pixel and their compaction.
//
// What is the scene's — the file read, the groups, the instances and the tangents — is on the
// runtime (`HairFrameState`, `./frameState.ts`). What depends on the camera is the view's
// (`HairViewGpu`, `gpu.hair`), one for each view drawn, switched with it (`VIEW_GPU_KEYS`): a view
// drawn aside has strands of its own, or none. The image's strands are what `encodeHairStrands` returns, valid for that image alone;
// the passes of the frame that come after read them as `gpu.hair.visible`.
// Switched off, the strands' buffers are given back.

/** Asks the strands of the cache and puts them on `device` when read. A throw while they are put
 *  there is told as a failed read is. */
function startReading(rt: WebgpuPagesRuntime, state: HairFrameState, device: GPUDevice) {
  state.reading ??= rt.context.hairStrandsFile!()
    .then((strands) => {
      // Switched off or closed while the file was read: nothing to put on the GPU.
      if (rt.hair !== state || !strands.groups.length) return
      state.scene = createHairScene(device, strands)
      // A held image is drawn again to carry the strands.
      rt.run.gate.resourcesChanged(CAUSE.hairStrands)
    })
    .catch((error: unknown) => {
      // Let go while it was read — the module stopped, its read aborted — or closed: none to tell.
      if (rt.hair !== state) return
      state.failed = true
      rt.diag.diagnosticFailure('hair-strands-load-failed', error)
    })
}

/** The record of an image's inputs, for the camera `cam`; `fillInputs` writes its values. */
function createInputs(cam: EngineCamera): HairFrameInputsWritable {
  return {
    camera: cam,
    size: [0, 0],
    allocated: [0, 0],
    depthView: undefined,
    viewProjection: new Float64Array(16),
    inverseViewProjection: new Float64Array(16),
    forward: new Float64Array(3),
    pixelSize: [0, 0],
    sizeInPixel: 1,
    pageResolution: 1,
    samplesPerPixel: 1,
    meanSamplesPerPixel: 1,
    rasterizationScale: 1,
    stableRasterizationScale: 1,
    flags: 0,
    sortByDepth: false,
    hardwareRaster: true,
    fullCoverage: 1,
    // The surfaces are handed by each image that lights the strands (`fillInputs`).
    surfaces: undefined,
    emissionLayer: 0,
    shadow: undefined,
  }
}

/** The lights the frame shadows, refilled in place by each image (`shadowInputs`), and the record that
 *  names them. */
const castingLights: HairShadowLight[] = frameRecord([])
const shadowRecord: { lights: readonly HairShadowLight[]; distance: number } = {
  lights: castingLights,
  distance: 0,
}

/** The lights the frame shadows for the view of `cam` and the distance their grooms out of view are
 *  tested at; none while shadows are off or the grooms out of view do not cast. The lights are the
 *  shadow maps' own (`frameLights`, `pagedMapShadowed`): those that cast and that a point the view lights may
 *  be in reach of, a local light the view's draw range leaves out (`lightDrawn`) or its shadow gates
 *  take away keeping no groom. The record is refilled in place, valid for the image. */
function shadowInputs(rt: WebgpuPagesRuntime, cam: EngineCamera): HairShadowInputs | undefined {
  if (
    rt.lights.store.unlit ||
    !readHairStrandsSetting(rt, 'hairCastShadowWhenOutOfView') ||
    readShadowSetting(rt, 'shadowQuality') <= 0
  )
    return undefined
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const lights = frameLights(rt, 'plan', cam)
  let n = 0
  for (let k = 0; k < lights.length; k++)
    if (pagedMapShadowed(lights[k])) castingLights[n++] = lights[k].light
  if (castingLights.length !== n) castingLights.length = n
  if (!n) return undefined
  shadowRecord.distance = readHairStrandsSetting(rt, 'hairOutOfViewShadowDistance')
  return shadowRecord
}

/** The jitter modes of the voxels' rays by name: none, a new one each frame, one for good. */
const JITTER_MODES = { none: 0, randomized: 1, constant: 2 } as const

/** The deep shadows' settings, refilled in place by each image. */
const deepSettings: { -readonly [K in keyof HairDeepShadowSettings]: HairDeepShadowSettings[K] } = {
  resolution: 0,
  minResolution: 0,
  maxHalfFov: 0,
  aabbScale: 1,
  rasterizationScale: 1,
  kernelType: 0,
  kernelAperture: 0,
  densityScale: 0,
  depthBiasScale: 0,
}
/** The deep shadows' record, refilled by each image: its lights, records written in place
 *  (`deepShadowLights`), are the session's until its close puts it back (`frameRecord`). */
const deepShadow = frameRecord({
  settings: deepSettings,
  lights: [] as StrandLight[],
})
/** The records of the deep shadows' lights, kept past an image with fewer (`deepShadowLights`'s `pool`). */
const deepShadowPool: StrandLight[] = frameRecord([])

/** The deep shadows of the frame for the view of `cam`: the lights that draw one and the settings; none
 *  where no light does or the voxels give the transmittance and the shadow alone. */
function deepShadowInputs(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  if (readHairStrandsSetting(rt, 'hairVoxelForceTransmittanceAndShadow')) return undefined
  deepShadowLights(frameLights(rt, 'plan', cam), cam.eye, deepShadow.lights, deepShadowPool)
  if (!deepShadow.lights.length) return undefined
  deepSettings.resolution = readHairStrandsSetting(rt, 'hairDeepShadowResolution')
  deepSettings.minResolution = readHairStrandsSetting(rt, 'hairDeepShadowMinResolution')
  deepSettings.maxHalfFov =
    readHairStrandsSetting(rt, 'hairDeepShadowMaxFrustumAngle') * DEG2RAD * 0.5
  deepSettings.aabbScale = readHairStrandsSetting(rt, 'hairDeepShadowAabbScale')
  const shadowScale = readHairStrandsSetting(rt, 'hairShadowRasterizationScale')
  deepSettings.rasterizationScale =
    shadowScale || readHairStrandsSetting(rt, 'hairRasterizationScale')
  deepSettings.kernelType = readHairStrandsSetting(rt, 'hairDeepShadowKernelType')
  deepSettings.kernelAperture = readHairStrandsSetting(rt, 'hairDeepShadowKernelAperture')
  deepSettings.densityScale = readHairStrandsSetting(rt, 'hairDeepShadowDensityScale')
  deepSettings.depthBiasScale = readHairStrandsSetting(rt, 'hairDeepShadowDepthBiasScale')
  return deepShadow
}

/** The filter and the jitter of the shadow the strands cast on the surfaces, refilled in place by each image. */
const surfaceShadow = { kernelType: 4, randomType: 2 }

/** The environment's integration, refilled in place by each image. */
const skySettings: { -readonly [K in keyof HairSkyLightingSettings]: HairSkyLightingSettings[K] } =
  {
    integration: 'sh',
    sampleCount: 1,
    distanceThreshold: 0,
    screenTrace: false,
  }

/** How the strands take the environment's light (`hairEnvironmentIntegration` and its settings, distances in metres). */
function skyLightingOf(rt: WebgpuPagesRuntime): HairSkyLightingSettings {
  skySettings.integration = readHairStrandsSetting(rt, 'hairEnvironmentIntegration')
  skySettings.sampleCount = readHairStrandsSetting(rt, 'hairSkyLightingSampleCount')
  skySettings.distanceThreshold =
    readHairStrandsSetting(rt, 'hairSkyLightingDistanceThreshold') * CENTIMETRE
  skySettings.screenTrace = readHairStrandsSetting(rt, 'hairSkyLightingScreenTraceOcclusion')
  return skySettings
}

/** The table's settings, refilled in place by each image. */
const lutSettings: { -readonly [K in keyof HairTableSettings]: HairTableSettings[K] } = {
  angles: 0,
  roughnesses: 0,
  absorptions: 0,
  sampleScale: 1,
}

/** The components of the fibre's BSDF the settings switch on. */
function componentsOf(rt: WebgpuPagesRuntime) {
  return (
    componentBit(rt, 'hairComponentR', HAIR_COMPONENT.r) |
    componentBit(rt, 'hairComponentTT', HAIR_COMPONENT.tt) |
    componentBit(rt, 'hairComponentTRT', HAIR_COMPONENT.trt) |
    componentBit(rt, 'hairComponentLocalScattering', HAIR_COMPONENT.localScattering) |
    componentBit(rt, 'hairComponentGlobalScattering', HAIR_COMPONENT.globalScattering) |
    componentBit(rt, 'hairComponentTTModel', HAIR_COMPONENT.ttModel)
  )
}

/** `bit` where the setting `name` switches its component on, else 0: a function of the module, where a closure of `rt` was
 *  made at each call. */
const componentBit = (
  rt: WebgpuPagesRuntime,
  name: Parameters<typeof readHairStrandsSetting>[1],
  bit: number,
) => (readHairStrandsSetting(rt, name) ? bit : 0)

/** The centimetres of the settings, in metres. */
const CENTIMETRE = 0.01

/** The voxel volume's settings, refilled in place by each image. */
const voxel: { -readonly [K in keyof HairVoxelSettings]: HairVoxelSettings[K] } = {
  worldSize: 0,
  pageResolution: 2,
  pageCountPerDim: 1,
  aabbScale: 1,
  adaptive: false,
  gpuDriven: true,
  invalidateEmptyPageIndex: true,
  densityScaleTransmittance: 0,
  depthBiasScaleTransmittance: 0,
  steppingScaleTransmittance: 1,
  jitterMode: 1,
  superSampling: false,
  mipTraversal: true,
  densityScaleAO: 0,
  steppingScaleEnvironment: 1,
  depthBiasScaleEnvironment: 0,
  densityScaleEnvironment: 0,
  densityScaleRaytracing: 0,
  steppingScaleRaytracing: 1,
  densityScaleShadow: 0,
  depthBiasScaleShadow: 0,
  steppingScaleShadow: 1,
  correctionSpeed: 0,
  correctionThreshold: 0,
  minPageIndexResolution: 1,
  maxPageIndexResolution: 1,
  injectOpaqueDepth: false,
  biasCount: 0,
  markCount: 0,
}

type HairSettingKey = Parameters<typeof readHairStrandsSetting>[1]

/** The setting `key`, or the global one `global` where it is negative. */
const ownOrGlobal = (rt: WebgpuPagesRuntime, key: HairSettingKey, global: HairSettingKey) => {
  const own = readHairStrandsSetting(rt, key) as number
  return own >= 0 ? own : (readHairStrandsSetting(rt, global) as number)
}

/** A density scale of the volume: the setting `key`, or the global one (`hairVoxelDensityScale`) where it is negative. */
const voxelDensityScale = (rt: WebgpuPagesRuntime, key: HairSettingKey) =>
  Math.max(0, ownOrGlobal(rt, key, 'hairVoxelDensityScale'))

/** A stepping scale of the volume: the setting `key`, or the global one (`hairVoxelSteppingScale`) where it is negative, held to 1..10. */
const voxelSteppingScale = (rt: WebgpuPagesRuntime, key: HairSettingKey) =>
  clamp(ownOrGlobal(rt, key, 'hairVoxelSteppingScale'), 1, 10)

/** The voxel volume's settings of the frame (`hairVoxel*`), lengths in metres. */
function voxelSettings(rt: WebgpuPagesRuntime): HairVoxelSettings {
  voxel.worldSize = readHairStrandsSetting(rt, 'hairVoxelWorldSize') * CENTIMETRE
  voxel.pageResolution = voxelPageResolution(readHairStrandsSetting(rt, 'hairVoxelPageResolution'))
  voxel.pageCountPerDim = readHairStrandsSetting(rt, 'hairVoxelPageCountPerDim')
  voxel.aabbScale = readHairStrandsSetting(rt, 'hairVoxelizationAabbScale')
  voxel.adaptive = readHairStrandsSetting(rt, 'hairVoxelAdaptive')
  voxel.densityScaleTransmittance = voxelDensityScale(rt, 'hairVoxelDensityScaleTransmittance')
  voxel.depthBiasScaleTransmittance = readHairStrandsSetting(
    rt,
    'hairVoxelDepthBiasScaleTransmittance',
  )
  voxel.steppingScaleTransmittance = voxelSteppingScale(rt, 'hairVoxelSteppingScaleTransmittance')
  voxel.densityScaleAO = voxelDensityScale(rt, 'hairVoxelDensityScaleAO')
  voxel.densityScaleShadow = voxelDensityScale(rt, 'hairVoxelDensityScaleShadow')
  voxel.depthBiasScaleShadow = readHairStrandsSetting(rt, 'hairVoxelDepthBiasScaleShadow')
  voxel.steppingScaleShadow = voxelSteppingScale(rt, 'hairVoxelSteppingScaleShadow')
  voxel.densityScaleEnvironment = voxelDensityScale(rt, 'hairVoxelDensityScaleEnvironment')
  voxel.steppingScaleEnvironment = voxelSteppingScale(rt, 'hairVoxelSteppingScaleEnvironment')
  voxel.densityScaleRaytracing = voxelDensityScale(rt, 'hairVoxelDensityScaleRaytracing')
  voxel.steppingScaleRaytracing = voxelSteppingScale(rt, 'hairVoxelSteppingScaleRaytracing')
  voxel.depthBiasScaleEnvironment = readHairStrandsSetting(rt, 'hairVoxelDepthBiasScaleEnvironment')
  voxel.jitterMode = JITTER_MODES[readHairStrandsSetting(rt, 'hairVoxelJitter')]
  voxel.superSampling = readHairStrandsSetting(rt, 'hairTransmittanceSuperSampling')
  voxel.mipTraversal = readHairStrandsSetting(rt, 'hairTransmittanceMipTraversal')
  voxel.gpuDriven = readHairStrandsSetting(rt, 'hairVoxelGpuDriven')
  voxel.invalidateEmptyPageIndex = readHairStrandsSetting(rt, 'hairVoxelInvalidateEmptyPageIndex')
  voxel.correctionSpeed = readHairStrandsSetting(rt, 'hairVoxelAdaptiveCorrectionSpeed')
  voxel.correctionThreshold = readHairStrandsSetting(rt, 'hairVoxelAdaptiveCorrectionThreshold')
  voxel.minPageIndexResolution = readHairStrandsSetting(
    rt,
    'hairVoxelGpuDrivenMinPageIndexResolution',
  )
  voxel.maxPageIndexResolution = readHairStrandsSetting(
    rt,
    'hairVoxelGpuDrivenMaxPageIndexResolution',
  )
  voxel.injectOpaqueDepth = readHairStrandsSetting(rt, 'hairVoxelInjectOpaqueDepth')
  voxel.biasCount = readHairStrandsSetting(rt, 'hairVoxelInjectOpaqueBiasCount')
  voxel.markCount = readHairStrandsSetting(rt, 'hairVoxelInjectOpaqueMarkCount')
  return voxel
}

const projection = new Float64Array(16)

/** The curve raster's settings, refilled in place by each image that runs it. */
const curveDrawing = { binners: 0, rasterizers: 0, minCoverage: 0 }

/** Refills `inputs` with what the frame holds for the image of `cam`: the one place the passes'
 *  inputs are read from the runtime. */
function fillInputs(rt: WebgpuPagesRuntime, cam: EngineCamera, inputs: HairFrameInputsWritable) {
  const { gpu } = rt
  inputs.camera = cam
  inputs.size = gpu.targetSize
  inputs.allocated = gpu.allocatedSize
  inputs.depthView = gpu.depthView
  taaRenderProjection(rt, cam, projection)
  multiplyMatrix4(inputs.viewProjection as Float64Array, projection, cam.viewRelative)
  invertMatrix4(inputs.inverseViewProjection as Float64Array, inputs.viewProjection)
  cameraForward(inputs.forward as Float64Array, cam.world)
  inputs.pixelSize = readHairStrandsSetting(rt, 'hairVisibilityResolutionScaleAware')
    ? gpu.targetSize
    : gpu.displaySize
  inputs.sizeInPixel = readHairStrandsSetting(rt, 'hairVoxelSizeInPixel')
  inputs.pageResolution = readHairStrandsSetting(rt, 'hairVoxelPageResolution')
  inputs.samplesPerPixel = readHairStrandsSetting(rt, 'hairVisibilitySamplesPerPixel')
  inputs.meanSamplesPerPixel = readHairStrandsSetting(rt, 'hairVisibilityMeanSamplesPerPixel')
  inputs.rasterizationScale = readHairStrandsSetting(rt, 'hairRasterizationScale')
  inputs.stableRasterizationScale = readHairStrandsSetting(rt, 'hairStableRasterizationScale')
  const scatterScene = readHairStrandsSetting(rt, 'hairScatterSceneLighting')
  inputs.scatterSceneLighting = scatterScene
  inputs.sky = skyLightingOf(rt)
  inputs.surfaceShadow = surfaceShadow
  surfaceShadow.kernelType = readHairStrandsSetting(rt, 'hairDeepShadowMaskKernelType')
  surfaceShadow.randomType = readHairStrandsSetting(rt, 'hairDeepShadowRandomType')
  inputs.flags = hairFlagsOf(
    scatterScene,
    readHairStrandsSetting(rt, 'hairStableRasterization'),
    readHairStrandsSetting(rt, 'hairCastContactShadow'),
    readHairStrandsSetting(rt, 'hairRenderMarkedDepth'),
  )
  inputs.sortByDepth = readHairStrandsSetting(rt, 'hairVisibilitySortByDepth')
  inputs.hardwareRaster = !readHairStrandsSetting(rt, 'hairVisibilityComputeRaster')
  inputs.forwardRaster = readHairStrandsSetting(rt, 'hairVisibilityComputeRasterForward')
  inputs.coverageMapping = readHairStrandsSetting(rt, 'hairVisibilityCoverageMapping')
  const raster = (inputs.raster ??= { ...HAIR_RASTER_DEFAULTS })
  raster.naive = readHairStrandsSetting(rt, 'hairVisibilityNaiveRaster')
  raster.tileCompaction = readHairStrandsSetting(rt, 'hairVisibilityTileCompaction')
  raster.classification = readHairStrandsSetting(rt, 'hairVisibilityClassification')
  raster.tileSize = readHairStrandsSetting(rt, 'hairVisibilityComputeRasterTileSize')
  raster.maxTiles = readHairStrandsSetting(rt, 'hairVisibilityComputeRasterMaxTiles')
  raster.numClassifiers = readHairStrandsSetting(rt, 'hairVisibilityNumClassifiers')
  raster.numBinners = readHairStrandsSetting(rt, 'hairVisibilityComputeRasterNumBinners')
  raster.numRasterizers = readHairStrandsSetting(rt, 'hairVisibilityComputeRasterNumRasterizers')
  raster.numRasterizersNaive = readHairStrandsSetting(
    rt,
    'hairVisibilityComputeRasterNumRasterizersNaive',
  )
  if (
    readHairStrandsSetting(rt, 'curveDrawing') &&
    readHairStrandsSetting(rt, 'curveDrawingSoftwareRaster')
  ) {
    curveDrawing.binners = readHairStrandsSetting(rt, 'curveDrawingBinnerCount')
    curveDrawing.rasterizers = readHairStrandsSetting(rt, 'curveDrawingRasterizerCount')
    curveDrawing.minCoverage = readHairStrandsSetting(rt, 'curveDrawingMinCoverage')
    inputs.curveDrawing = curveDrawing
  } else inputs.curveDrawing = undefined
  inputs.markedDepthCoverage = readHairStrandsSetting(rt, 'hairRenderMarkedDepth')
    ? readHairStrandsSetting(rt, 'hairMarkedDepthCoverageThreshold')
    : undefined
  inputs.fullCoverage = readHairStrandsSetting(rt, 'hairVisibilityFullCoverageThreshold')
  // The strands are lit over the surfaces they cover (`encodeHairLighting`): those wholly under them are emptied.
  const surfaces = rt.lights.store.unlit ? undefined : gpu.surfaces
  inputs.surfaces = surfaces?.stores()
  inputs.emissionLayer = surfaces ? surfaces.layers & 0xff : 0
  inputs.shadow = shadowInputs(rt, cam)
  inputs.voxel = readHairStrandsSetting(rt, 'hairVoxelization') ? voxelSettings(rt) : undefined
  inputs.deepShadow = deepShadowInputs(rt, cam)
  lutSettings.angles = readHairStrandsSetting(rt, 'hairTableIncidentAngleCount')
  lutSettings.roughnesses = readHairStrandsSetting(rt, 'hairTableRoughnessCount')
  lutSettings.absorptions = readHairStrandsSetting(rt, 'hairTableAbsorptionCount')
  lutSettings.sampleScale = readHairStrandsSetting(rt, 'hairTableSampleCountScale')
  inputs.lut = lutSettings
  inputs.components = componentsOf(rt)
}

/** Encodes the strands' work for this image on `encoder`, in the frame's order: after the base pass,
 *  before the shadows' pages are marked (the pass slots' `afterToneTable` point, `./hairCode.ts`).
 *  Returns the strands of the image, none when it has none to show; none drawn and all given back
 *  once while the image may draw none (`hairWanted`). */
export function encodeHairStrands(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
): HairVisibilityView | undefined {
  if (!hairWanted(rt)) {
    // Given back once: the images after find nothing to give, and walk no view for it.
    if (rt.hair) releaseHairStrands(rt)
    return undefined
  }
  const state = (rt.hair ??= { failed: false })
  if (state.failed) return undefined
  if (!state.scene) {
    startReading(rt, state, device)
    return undefined
  }
  let view: HairViewGpu | undefined = rt.gpu.hair
  if (view?.scene !== state.scene) {
    view?.dispose()
    view = rt.gpu.hair = createHairViewGpu(device, state.scene, createInputs(cam))
  }
  fillInputs(rt, cam, view.inputs)
  ensureHairTable(device, encoder, view)
  const { instances } = state.scene
  armHairCullTrace(
    view.lists.plan.trace,
    readHairStrandsSetting(rt, 'hairCastShadowWhenOutOfViewDebug'),
  )
  const macroGroups = planHairView(instances, view.bounds.update, view.lists, view.inputs)
  encodeHairScene(device, encoder, state.scene, view.bounds)
  const fail = (state.visibilityFail ??= visibilityFailOf(rt))
  const visible = encodeHairVisibility(device, encoder, view, macroGroups, fail)
  // The view probes' pass lights the strands from the probe cache when it casts (`armHairEnvironment`).
  armHairEnvironment(rt, device, view)
  return visible
}

/** The visibility's failure said to `rt`'s diagnostics (`HairFrameState.visibilityFail`). A function of its own: the closure
 *  reads its argument, which would put it in a context every image made. */
const visibilityFailOf = (rt: WebgpuPagesRuntime) => (error: unknown) =>
  rt.diag.diagnosticFailure('hair-strands-visibility-failed', error)

/** @internal The table of the fibre's scattering the strands are lit with, made once for the settings that decide it and
 *  made again when they change: the view's, given back with it. None until the strands are lit. */
export function ensureHairTable(device: GPUDevice, encoder: GPUCommandEncoder, view: HairViewGpu) {
  const { inputs } = view
  if (!inputs.surfaces || !inputs.lut) return
  if (!hairLutFor(view.lut, inputs.lut)) {
    const made = createHairTable(device, encoder, inputs.lut)
    if (made) {
      view.lut?.dispose()
      view.lut = made
    }
  }
}

/** Gives the strands' buffers of the view whose share of the GPU group is `gpu` back — a view
 *  parked or let go (`PassSlotCode.releaseView`), or every view at a stop —, each retired with the
 *  image that may still name it. Whether it held any. */
export function releaseHairView(gpu: { viewKey?: object; hair?: HairViewGpu }) {
  const held = !!gpu.hair
  gpu.hair?.dispose()
  gpu.hair = undefined
  return held
}

/** Gives the strands' buffers back — the module's stop (`PassSlotCode.release`), a session's close
 *  and an image that may draw none —: the scene's, those of every view, the drawn view's, the main
 *  view's and the persistent views' (`releaseEveryView`), and the debug views' passes, each retired
 *  with the image that may still name it, the file's read under way left to land on nothing.
 *  Whether it held any. */
function releaseHairStrands(rt: Pick<WebgpuPagesRuntime, 'hair' | 'gpu' | 'views'>) {
  let held = !!rt.hair
  held = releaseEveryView(rt, releaseHairView) || held
  held = disposeHairDebug(rt) || held
  rt.hair?.scene?.dispose()
  rt.hair = undefined
  return held
}

/** The hair module stopped, or a session closing (`PassSlotCode.release`): the strands' buffers
 *  given back (`releaseHairStrands`), and the file the session's reader read let go
 *  (`HairStrandsReader.forget`) — the parsed groups are views into the whole file, which a module
 *  off holds no more —, so the start reads and verifies it again. Not an image that may draw none
 *  while the module runs (the setting off): the file stays read for the setting's return. Whether
 *  the strands held any buffer. */
export function stopHairStrands(rt: WebgpuPagesRuntime) {
  rt.context.hairStrandsFile?.forget()
  return releaseHairStrands(rt)
}
