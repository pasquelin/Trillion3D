import { length3 } from '../../../../math/src/vector/vector.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import {
  readHeterogeneousVolumeSetting,
  type HeterogeneousVolumeField,
} from '../../../../sdk-core/src/contracts/heterogeneousVolumeOptions.ts'
import { type ResolvedHeterogeneousVolume } from '../../../../sdk-core/src/scene/heterogeneousVolume/contracts.ts'
import { type EngineCamera } from '../../camera/engineCamera.ts'
import { cameraForward } from '../../camera/forward.ts'
import { type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { fogReadOf } from '../../frame/render/localFogGpu.ts'
import { directLightResources } from '../../frame/prepare/contractLight.ts'
import { writeClipDepth } from '../../gpu/core/selectionProjection.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { TAA_VIEW_BYTES } from '../../post/taa/bindingsWgsl.ts'
import { velocityTargetOf } from '../../post/taa/volumeVelocity.ts'
import { clearVolumeHoldout, volumeHoldoutOf } from '../../post/volumeHoldout.ts'
import { vsmOrStandIns } from '../../lighting/shadows/vsm/frame/vsmConsumers.ts'
import { publishHeterogeneousCamera } from './cameraMap.ts'
import { createVolumeImage, downsampledSize } from './liveShadingGpu.ts'
import { beerFormatOf } from './beerShadowMapGpu.ts'
import { gridDebugModeOf, usesVoxelGrids } from './voxelGridSettings.ts'
import { storageBuffersOf } from './liveShadingResources.ts'
import { shadowSetup } from './liveShadingShadows.ts'
import {
  type State,
  ensureStandIns,
  compiledOf,
  dropHeld,
  type placementOf,
  placeVolumes,
  playbackSeconds,
  bufferOf,
  dropIdleScene,
  releaseViewVolumes,
  sceneOf,
  states,
  stepImage,
} from './liveShadingState.ts'
import { type SparseVolumes } from './file/sparseVolumeLoad.ts'
import { publishHeterogeneousShadowBuffer } from './volumeShadowRead.ts'
import { volumesDrawn, volumesUnderTransparents } from './wanted.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** A setting of the heterogeneous volumes, as a number. */
type Settings = (field: HeterogeneousVolumeField) => number

/** The numbers of the camera the passes of an image share, rebuilt in place by each: the inverse of the matrix the depth was drawn with (the temporal jitter
 *  in it: the ray through a pixel centre is the jittered one), the camera's forward and the depth's law. */
export const frameView = {
  inverse: new Float64Array(16),
  forward: new Float64Array(3),
  depthMap: [0, 0] as [number, number],
}

/** Rebuilds `frameView` for the camera `cam`. */
function writeFrameView(cam: EngineCamera) {
  invertMatrix4(frameView.inverse, viewProj)
  cameraForward(frameView.forward, cam.world)
  writeClipDepth(frameView.depthMap, cam.projection)
}

/** Everything the passes of one image of the volumes share: the resources of the runtime, the settings and what they decide, the volumes placed, and the
 *  progress of the image (`first` while no volume has been drawn, `ping` the image of the two the next volume reads). */
export interface FrameContext {
  readonly rt: WebgpuPagesRuntime
  readonly device: GPUDevice
  readonly encoder: GPUCommandEncoder
  readonly cam: EngineCamera
  readonly held: State
  readonly sparse: SparseVolumes
  readonly shadowed: boolean
  readonly settings: Settings
  readonly target: NonNullable<State['targets']>
  readonly scaled: readonly [number, number]
  readonly factor: number
  readonly clocks: { time: number; realTime: number }
  readonly pre: ReturnType<typeof preExposureOf>
  readonly gi: NonNullable<WebgpuPagesRuntime['gpu']['translucencyGi']>['published'] | undefined
  readonly giView: GPUTextureView | undefined
  readonly scalability: number
  readonly fogMode: number
  readonly indirectMode: number
  readonly fogRead: NonNullable<ReturnType<typeof fogReadOf>>
  readonly vsm: ReturnType<typeof vsmOrStandIns>
  readonly velocity: ReturnType<typeof velocityTargetOf>
  readonly taaStand: GPUBuffer
  readonly shadow: ReturnType<typeof shadowSetup>
  readonly placed: ReturnType<typeof placementOf>[]
  readonly holdoutTarget: ReturnType<typeof volumeHoldoutOf>
  readonly useExistence: boolean
  readonly cameraMaps: [GPUTexture, GPUTexture] | undefined
  readonly beerFormat: GPUTextureFormat
  first: boolean
  ping: number
}

/** The store of the volumes this image draws, where the module and the settings let it draw them (`volumesDrawn`); none otherwise. */
const drawnVolumes = (rt: WebgpuPagesRuntime) =>
  volumesDrawn(rt) ? rt.context.sceneHeterogeneousVolumes : undefined

/** The state of the runtime for this image, none (and everything let go) where the scene has no volume, its module is off or the settings turn them off, or while the sparse
 *  volumes' file is read. */
function heldStateOf(rt: WebgpuPagesRuntime, phase: 'shadows' | 'image') {
  const { gpu } = rt
  // The camera map is the image's own: made again by the image, or none.
  if (phase === 'image') publishHeterogeneousCamera(gpu, undefined)
  let found = states.get(viewKey(gpu))
  // Every image of every view ticks the keeping delay of a scene part no view holds any more, whichever way its last holder left.
  dropIdleScene(rt)
  const store = drawnVolumes(rt)
  if (!store) {
    // The scene's part is freed with the last view that held it, not by the first that turns the volumes off.
    releaseViewVolumes(gpu)
    return undefined
  }
  const reader = rt.context.sparseVolumesFile
  const { device } = gpu
  if (!reader || !device || !gpu.hdrTexture || !gpu.hdrView || !gpu.depthView || !rt.lights.buffer)
    return undefined
  // A device made again (lost, recreated) leaves nothing of the old one to reuse: the scene's part is made again, and the view's state, which names the old part, is destroyed at once with the old device and rebuilt on the new part.
  const scene = sceneOf(rt, device)
  if (found && (found.device !== device || found.scene !== scene)) {
    releaseViewVolumes(gpu, found.device !== device)
    found = undefined
  }
  const held: State = found ?? {
    device,
    scene,
    caches: new Map(),
    buffers: new Map(),
    steps: new Map(),
    maps: [],
    animated: 0,
    released: 0,
  }
  states.set(viewKey(gpu), held)
  scene.holders.add(viewKey(gpu))
  if (!held.scene.reading && !held.scene.failed)
    held.scene.reading = reader()
      .then((sparse) => {
        if (scene.closed) return
        scene.sparse = sparse
        rt.run.gate.resourcesChanged(CAUSE.volumeGrid)
      })
      .catch((error: unknown) => {
        if (scene.closed) return
        scene.failed = true
        rt.diag.diagnosticFailure('sparse-volumes-load-failed', error)
      })
  return held.scene.sparse ? { held, sparse: held.scene.sparse, store } : undefined
}

/** Lets go of the maps the last image built for the volumes' shadows. */
function forgetShadows(rt: WebgpuPagesRuntime, held: State) {
  held.maps = []
  held.packedMaps = undefined
  publishHeterogeneousShadowBuffer(rt.gpu, undefined)
}

/** The held keys of the shadows' lists, of their beer maps, of the preshading's baked textures and
 *  boxes, and of the existence masks: what `releaseSwitchedOff` lets go of by its option. The beer
 *  maps' patterns are made once, where each test made its two. */
const BEER_STEP = /^beer \d/
const BEER_MAP = /^beer map (\d|pack)/
const listKey = (key: string) => key.startsWith('avsm ')
const beerMapKey = (key: string) =>
  BEER_STEP.test(key) || BEER_MAP.test(key) || key === 'beer maps packed'
const preshadingKey = (key: string) =>
  key.startsWith('bake:') || key.startsWith('min:') || key.includes(' sparse ')
const maskKey = (key: string) => key.startsWith('mask:') || key.startsWith('dilated:')

/** The options this image finds off (`releaseSwitchedOff`), written before `dropHeld` reads them
 *  through `switchedOff`: one predicate made once, where each image made a closure over them. */
const off = {
  grids: false,
  shadows: false,
  lists: false,
  camera: false,
  preshading: false,
  masks: false,
}
const switchedOff = (key: string) =>
  (off.grids && key.startsWith('grid ')) ||
  (off.shadows && beerMapKey(key)) ||
  (off.lists && listKey(key)) ||
  (off.camera && key.startsWith('camera beer')) ||
  (off.preshading && preshadingKey(key)) ||
  (off.masks && maskKey(key))

/** The options `off` finds off, a bit each (`State.released`). */
const offMask = () =>
  (off.grids ? 1 : 0) |
  (off.shadows ? 2 : 0) |
  (off.lists ? 4 : 0) |
  (off.camera ? 8 : 0) |
  (off.preshading ? 16 : 0) |
  (off.masks ? 32 : 0)

/**
 * Lets go of what an option that is now off left held: the baked textures and the boxes' hierarchy of the preshading, the voxel grids and the lists of the
 * shadows, the existence masks. The held resources are walked only at the image an option turned off (`State.released`, the options last let go of): while
 * it stays off nothing makes what it named, so the images after walk nothing — where every image with an option off, as the defaults leave the shadows,
 * the translucency and the preshading, walked all of them. (The occlusion's texture is let go of by its own pass.)
 */
function releaseSwitchedOff(held: State, settings: Settings, rt: WebgpuPagesRuntime) {
  off.grids = !usesVoxelGrids(settings) && gridDebugModeOf(rt.run.diagnostic, settings) === 0
  off.shadows = !settings('heterogeneousVolumesShadows')
  // The lists are the adaptive map's: off with the shadows, or with another type of map.
  off.lists = off.shadows || settings('heterogeneousVolumesShadowsType') !== 0
  off.camera = !volumesUnderTransparents(rt)
  off.preshading = !settings('heterogeneousVolumesPreshading')
  off.masks = !settings('heterogeneousVolumesUseExistenceMask')
  if (off.grids) held.voxelGrids = undefined
  const mask = offMask()
  if (mask & ~held.released) dropHeld(held, switchedOff)
  held.released = mask
}

/** The two images of the volumes at the downsampled size, made again where it moved. */
function ensureTargets(
  held: State,
  device: GPUDevice,
  scaled: readonly [number, number],
  factor: number,
) {
  if (!held.targets || held.targets.size[0] !== scaled[0] || held.targets.size[1] !== scaled[1]) {
    // The image being encoded may still name them.
    if (held.targets) for (const image of held.targets.images) retire(device, image)
    held.targets = {
      size: scaled,
      factor,
      images: [
        createVolumeImage(device, scaled, 'Trillion3D heterogeneous volumes A'),
        createVolumeImage(device, scaled, 'Trillion3D heterogeneous volumes B'),
      ],
    }
  }
  return held.targets
}

/** The modes the scalability decides: below the highest the fog's in-scattering is the linear approximation and the indirect light the cache's (level 2) or none. */
function scalabilityModes(
  settings: Settings,
  scalability: number,
  giView: GPUTextureView | undefined,
) {
  const fogMode = scalability < 3 ? 2 : settings('heterogeneousVolumesFogInscattering')
  const indirectMode = !giView
    ? 0
    : scalability === 3
      ? settings('heterogeneousVolumesIndirectLightingMode')
      : scalability === 2
        ? 1
        : 0
  return { fogMode, indirectMode }
}

/** The volumes nearest first, where the setting sorts them, placed for this image. */
function placedVolumes(
  c: {
    held: State
    sparse: SparseVolumes
    values: Iterable<ResolvedHeterogeneousVolume>
    eye: ArrayLike<number>
    clocks: { time: number }
  },
  settings: Settings,
) {
  const volumes = [...c.values].filter(
    (volume) => volume.visible && volume.graph && c.sparse.volumeOfNode(volume.source),
  )
  const distance = (volume: ResolvedHeterogeneousVolume) => {
    const m = volume.matrix
    return length3(m[12] - c.eye[0], m[13] - c.eye[1], m[14] - c.eye[2])
  }
  if (settings('heterogeneousVolumesDepthSort')) volumes.sort((a, b) => distance(a) - distance(b))
  const dt = playbackSeconds(c.held.scene, c.clocks, volumes.length > 0)
  return placeVolumes(c.held, c.sparse, volumes, dt)
}

/** The holdout the volumes that hold out add to, cleared once before the first of them: where the alpha holdout is in effect, a volume holds out and the
 *  device lets the program bind its fifth storage texture. */
function holdoutOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  placed: readonly ReturnType<typeof placementOf>[],
  shadowed: boolean,
) {
  const target =
    !shadowed &&
    placed.some((item) => item.volume.holdout) &&
    device.limits.maxStorageTexturesPerShaderStage >= 5
      ? volumeHoldoutOf(rt, device)
      : undefined
  if (target) clearVolumeHoldout(encoder, target)
  return target
}

/** Composited with the translucency, the march also writes the beer map of the camera (two images that alternate like the volumes' own), which the
 *  composition reads the transmittance at the scene's depth from (`HeterogeneousVolumesComposite.usf:26-35`, `:209`). */
function cameraMapsOf(
  held: State,
  device: GPUDevice,
  scaled: readonly [number, number],
  beerFormat: GPUTextureFormat,
  rt: WebgpuPagesRuntime,
  shadowed: boolean,
) {
  return !shadowed && volumesUnderTransparents(rt) && beerFormat === 'rgba16float'
    ? ([0, 1].map((i) => stepImage(held, device, `camera beer ${i}`, scaled, beerFormat)) as [
        GPUTexture,
        GPUTexture,
      ])
    : undefined
}

/** What the passes read of the scene besides the volumes: the fog, the lights' shadow maps, the velocity vectors where the image writes them (the highest
 *  scalability alone, `LiveShadingPipeline.usf:396`) and the stand-in of the velocity's view. */
function sceneInputs(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  held: State,
  settings: Settings,
  scalability: number,
  shadowed: boolean,
) {
  const placeholders = rt.gpu.deferred!.placeholders
  return {
    fogRead: fogReadOf(rt) ?? placeholders.fog,
    vsm: vsmOrStandIns(directLightResources(rt).vsm, placeholders),
    velocity:
      scalability === 3 && !shadowed && settings('heterogeneousVolumesVelocity')
        ? velocityTargetOf(rt)
        : undefined,
    taaStand: bufferOf(
      held,
      device,
      'velocity view stand-in',
      TAA_VIEW_BYTES,
      GPUBufferUsage.UNIFORM,
    ),
  }
}

/**
 * Whether the shadows may be made as adaptive maps: the program that builds them binds one more storage buffer than the others, which a textured volume
 * on a device with 8 storage buffers a stage cannot. Where one volume cannot, every map of the image is a Beer map (the setting's fallback), and the
 * engine's diagnostics say so.
 */
function adaptiveFits(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  placed: readonly ReturnType<typeof placementOf>[],
  settings: Settings,
) {
  if (settings('heterogeneousVolumesShadowsType') !== 0) return true
  const fits = placed.every((item) => {
    const compiled = compiledOf(item.volume)
    return (
      !compiled ||
      storageBuffersOf(compiled.uses.textures, 'avsm') <=
        device.limits.maxStorageBuffersPerShaderStage
    )
  })
  if (!fits)
    rt.diag.diagnosticFailure(
      'heterogeneous-volume-adaptive-shadows-unavailable',
      new Error(
        'the device binds too few storage buffers a stage for the adaptive shadow map of a textured volume: the Beer map is used',
      ),
    )
  return fits
}

/** The volumes one image of `phase` encodes, placed, with the state, the settings and the clocks
 *  they are read with (`beginFrame`); none where the scene holds none to draw, the settings cast no
 *  shadow and build no voxel grid in the shadows' phase, or none is placed. */
function frameVolumes(rt: WebgpuPagesRuntime, cam: EngineCamera, phase: 'shadows' | 'image') {
  const entered = heldStateOf(rt, phase)
  if (!entered) return undefined
  const { held, sparse, store } = entered
  const shadowed = phase === 'shadows'
  const settings: Settings = (field) => readHeterogeneousVolumeSetting(rt, field) as number
  if (shadowed) forgetShadows(rt, held)
  // The maps of the volumes' shadows are made where the setting asks them.
  // (The voxel grids are built whatever the volumes cast: a diagnostic view of their transmittance reads them.)
  if (shadowed && !settings('heterogeneousVolumesShadows') && !usesVoxelGrids(settings))
    return undefined
  releaseSwitchedOff(held, settings, rt)
  const clocks = rt.run.graphClocks ?? { time: 0, realTime: 0 }
  const placed = placedVolumes(
    { held, sparse, values: store.values, eye: cam.eye, clocks },
    settings,
  )
  if (!placed.length) return undefined
  return { held, sparse, shadowed, settings, clocks, placed }
}

/** The targets of one image of the volumes at the downsample factor the settings ask, and the
 *  stand-ins of the beer maps' format (`beginFrame`). */
function targetsOf(
  held: State,
  device: GPUDevice,
  size: readonly [number, number],
  settings: Settings,
) {
  const factor = settings('heterogeneousVolumesDownsampleFactor')
  const scaled = downsampledSize(size, factor)
  const target = ensureTargets(held, device, scaled, factor)
  const beerFormat = beerFormatOf(settings('heterogeneousVolumesShadowsPrecision'))
  ensureStandIns(held, device, beerFormat)
  return { factor, scaled, target, beerFormat }
}

/**
 * The context of one image of the volumes, none where there is nothing to encode: the state, the volumes placed, the camera's numbers (`frameView`),
 * the shadows' set-up, the holdout the volumes that hold out add to (cleared once before the first of them, where the alpha holdout is in effect and
 * the device lets the program bind its fifth storage texture) and, composited with the translucency, the two images of the camera's beer map.
 */
export function beginFrame(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  phase: 'shadows' | 'image',
): FrameContext | undefined {
  const { gpu } = rt
  const volumes = frameVolumes(rt, cam, phase)
  if (!volumes) return undefined
  const { held, sparse, shadowed, settings, clocks, placed } = volumes
  const { factor, scaled, target, beerFormat } = targetsOf(held, device, gpu.targetSize, settings)
  // The translucency volume of this image, where one is made (a view without lighting makes none): the indirect light is read from it.
  const gi = rt.views.active.overrides.lighting ? gpu.translucencyGi?.published : undefined
  const scalability = settings('heterogeneousVolumesScalability')
  writeFrameView(cam)
  const holdoutTarget = holdoutOf(rt, device, encoder, placed, shadowed)
  const cameraMaps = cameraMapsOf(held, device, scaled, beerFormat, rt, shadowed)
  return {
    rt,
    device,
    encoder,
    cam,
    held,
    sparse,
    shadowed,
    settings,
    target,
    scaled,
    factor,
    clocks,
    pre: preExposureOf(rt),
    gi,
    giView: gi?.fogView,
    scalability,
    ...scalabilityModes(settings, scalability, gi?.fogView),
    ...sceneInputs(rt, device, held, settings, scalability, shadowed),
    shadow: shadowSetup(
      held,
      device,
      rt,
      shadowed ? placed : undefined,
      settings,
      beerFormat,
      adaptiveFits(rt, device, placed, settings),
    ),
    placed,
    holdoutTarget,
    useExistence: !!settings('heterogeneousVolumesUseExistenceMask'),
    cameraMaps,
    beerFormat,
    first: true,
    ping: 0,
  }
}
