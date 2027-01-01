import { length3 } from '../../../../math/src/vector/vector.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import {
  readDensityVolumeSetting,
  type DensityVolumeField,
} from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import { type ResolvedDensityVolume } from '../../../../sdk-core/src/scene/densityVolume/contracts.ts'
import type { SceneDensityVolumeStore } from '../../../../sdk-core/src/scene/densityVolume/store.ts'
import { type EngineCamera } from '../../camera/engineCamera.ts'
import { cameraForward } from '../../camera/forward.ts'
import { type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { fogReadOf } from '../../frame/render/fogSphereGpu.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { writeClipDepth } from '../../gpu/core/selectionProjection.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { TAA_VIEW_BYTES } from '../../post/taa/bindingsWgsl.ts'
import { velocityTargetOf } from '../../post/taa/volumeVelocity.ts'
import { clearVolumeHoldout, volumeHoldoutOf } from '../../post/volumeHoldout.ts'
import {
  pagedShadowConsumerResources,
  pagedShadowOrStandIns,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowConsumers.ts'
import { publishDensityVolumeCamera } from './cameraMap.ts'
import { createVolumeImage, downsampledSize } from './liveShadingGpu.ts'
import { beerFormatOf } from './beerShadowMapGpu.ts'
import { calcLod, type LodBounds } from './volumeLod.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { gridDebugModeOf, usesVoxelGrids } from './voxelGridSettings.ts'
import { dropGoneVolumes, storageBuffersOf } from './liveShadingResources.ts'
import { shadowSetup, type ShadowSetup } from './liveShadingShadows.ts'
import {
  type State,
  ensureStandIns,
  compiledOf,
  dropHeld,
  type Placement,
  placeVolumes,
  playbackSeconds,
  bufferOf,
  dropIdleScene,
  dropUploads,
  releaseViewVolumes,
  sceneOf,
  states,
  stepImage,
} from './liveShadingState.ts'
import { type SparseVolumes } from './file/sparseVolumeLoad.ts'
import { publishDensityVolumeShadowBuffer } from './volumeShadowRead.ts'
import { volumesDrawn, volumesUnderTransparents } from './wanted.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** A setting of the density volumes, as a number. */
type Settings = (field: DensityVolumeField) => number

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
  readonly gi: NonNullable<WebgpuPagesRuntime['gpu']['translucentBounce']>['published'] | undefined
  readonly giView: GPUTextureView | undefined
  readonly scalability: number
  readonly fogMode: number
  readonly indirectMode: number
  readonly fogRead: NonNullable<ReturnType<typeof fogReadOf>>
  readonly pagedShadow: ReturnType<typeof pagedShadowOrStandIns>
  readonly velocity: ReturnType<typeof velocityTargetOf>
  readonly taaStand: GPUBuffer
  readonly shadow: ShadowSetup
  readonly placed: Placement[]
  readonly holdoutTarget: ReturnType<typeof volumeHoldoutOf>
  readonly useExistence: boolean
  readonly cameraMaps: [GPUTexture, GPUTexture] | undefined
  readonly beerFormat: GPUTextureFormat
  first: boolean
  ping: number
}

/** The store of the volumes this image draws, where the module and the settings let it draw them (`volumesDrawn`); none otherwise. */
const drawnVolumes = (rt: WebgpuPagesRuntime) =>
  volumesDrawn(rt) ? rt.context.sceneDensityVolumes : undefined

/** The state of the runtime for this image, none (and everything let go) where the scene has no volume, its module is off or the settings turn them off, or while the sparse
 *  volumes' file is read: its scene's part holds the volumes read then (`SceneState.sparse`). */
function heldStateOf(rt: WebgpuPagesRuntime, phase: 'shadows' | 'image') {
  const { gpu } = rt
  // The camera map is the image's own: made again by the image, or none.
  if (phase === 'image') publishDensityVolumeCamera(gpu, undefined)
  let found = states.get(viewKey(gpu))
  // Every image of every view ticks the keeping delay of a scene part no view holds any more, whichever way its last holder left.
  dropIdleScene(rt)
  const reader = rt.context.sparseVolumesFile
  if (!drawnVolumes(rt) || !reader?.announced()) {
    // The scene's part is freed with the last view that held it, not by the first that turns the volumes off.
    releaseViewVolumes(gpu)
    return undefined
  }
  const { device } = gpu
  if (!device || !gpu.hdrTexture || !gpu.hdrView || !gpu.depthView || !rt.lights.buffer)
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
    placed: [],
  }
  states.set(viewKey(gpu), held)
  scene.holders.add(viewKey(gpu))
  if (scene.filesRead !== reader.revision()) readSparse(rt, scene, reader)
  return scene.sparse ? held : undefined
}

/** The sparse volumes' file read for the scene's part (`SceneState.sparse`), the view drawn again
 *  once it lands. Apart from `heldStateOf`: the closures that hear the read capture what they write,
 *  and a call holding them made its scope at each image, the file read or not. */
function readSparse(
  rt: WebgpuPagesRuntime,
  scene: State['scene'],
  reader: NonNullable<WebgpuPagesRuntime['context']['sparseVolumesFile']>,
) {
  const asked = (scene.filesRead = reader.revision())
  const late = () => scene.closed || scene.filesRead !== asked
  reader()
    .then((sparse) => {
      if (late()) return
      scene.sparse = sparse
      // A cache gone from the scene leaves no frame of its volumes on the GPU.
      dropUploads(scene, (_, { entry }) => !sparse.volumes.includes(entry))
      rt.run.gate.resourcesChanged(CAUSE.volumeGrid)
    })
    .catch((error: unknown) => {
      if (late()) return
      rt.diag.diagnosticFailure('sparse-volumes-load-failed', error)
    })
}

/** Lets go of the maps the last image built for the volumes' shadows. */
function forgetShadows(rt: WebgpuPagesRuntime, held: State) {
  // An empty list kept: none made where there was none to forget.
  if (held.maps.length) held.maps = []
  held.packedMaps = undefined
  publishDensityVolumeShadowBuffer(rt.gpu, undefined)
}

/** The held keys of the shadows' lists, of their beer maps, of the preshading's baked textures and
 *  boxes, and of the existence masks: what `releaseSwitchedOff` lets go of by its option. The beer
 *  maps' patterns are made once, where each test made its two. */
const BEER_STEP = /^beer \d/
const BEER_MAP = /^beer map (\d|pack)/
const listKey = (key: string) => key.startsWith('adaptive volume shadow map ')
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
  off.shadows = !settings('densityVolumesShadows')
  // The lists are the adaptive map's: off with the shadows, or with another type of map.
  off.lists = off.shadows || settings('densityVolumesShadowsType') !== 0
  off.camera = !volumesUnderTransparents(rt)
  off.preshading = !settings('densityVolumesPreshading')
  off.masks = !settings('densityVolumesUseExistenceMask')
  if (off.grids) held.voxelGrids = undefined
  const mask = offMask()
  if (mask & ~held.released) dropHeld(held, switchedOff)
  held.released = mask
}

/** The two images of the volumes at `factor` times fewer pixels a side than `size` (`downsampledSize`), made again where that moved. */
function ensureTargets(
  held: State,
  device: GPUDevice,
  size: readonly [number, number],
  factor: number,
) {
  const width = ceilDiv(size[0], factor),
    height = ceilDiv(size[1], factor)
  if (!held.targets || held.targets.size[0] !== width || held.targets.size[1] !== height) {
    // The image being encoded may still name them.
    if (held.targets) for (const image of held.targets.images) retire(device, image)
    const scaled = downsampledSize(size, factor)
    held.targets = {
      size: scaled,
      factor,
      images: [
        createVolumeImage(device, scaled, 'Trillion3D density volumes A'),
        createVolumeImage(device, scaled, 'Trillion3D density volumes B'),
      ],
    }
  }
  return held.targets
}

/** The context of a view's images (`FrameContext`), written again at each: the volumes the store holds that are placed this image, by index, and
 *  their distances to the eye where the setting sorts them; the two images of the camera's beer map. */
interface HeldFrame extends Mutable<FrameContext> {
  readonly volumes: ResolvedDensityVolume[]
  readonly distances: number[]
  readonly cameraPair: [GPUTexture, GPUTexture]
  /** The revision of the store the view last swept the volumes gone of (`dropGoneVolumes`). */
  swept: number
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] }

/** The contexts of the views, by their state: one record a view, its settings' reader made once. */
const frames = new WeakMap<State, HeldFrame>()

/** The context of the view `held`, made at its first image (`newFrame`, apart: its settings' reader
 *  captures the record, and a call holding it made its scope at each image, the record standing or
 *  not). */
function frameOf(held: State) {
  let c = frames.get(held)
  if (!c) frames.set(held, (c = newFrame(held)))
  return c
}

/** The record of `frameOf`: every field the images write named, none of them yet. */
function newFrame(held: State) {
  const none = undefined as never
  const made: HeldFrame = {
    rt: none,
    device: none,
    encoder: none,
    cam: none,
    held,
    sparse: none,
    shadowed: false,
    settings: none,
    target: none,
    scaled: none,
    factor: 1,
    clocks: none,
    pre: none,
    gi: undefined,
    giView: undefined,
    scalability: 0,
    fogMode: 0,
    indirectMode: 0,
    fogRead: none,
    pagedShadow: none,
    velocity: undefined,
    taaStand: none,
    shadow: none,
    placed: held.placed,
    holdoutTarget: undefined,
    useExistence: false,
    cameraMaps: undefined,
    beerFormat: 'rgba16float',
    first: true,
    ping: 0,
    volumes: [],
    distances: [],
    cameraPair: [none, none],
    swept: -1,
  }
  made.settings = (field) => readDensityVolumeSetting(made.rt, field) as number
  return made
}

/** The world's distance of a volume's origin from `eye`. */
function distanceOf(volume: ResolvedDensityVolume, eye: ArrayLike<number>) {
  const m = volume.matrix
  return length3(m[12] - eye[0], m[13] - eye[1], m[14] - eye[2])
}

/** The first `count` volumes of `c` and their distances sorted nearest first, in place, the order of two at the same distance kept. */
function sortByDistance(c: HeldFrame, count: number) {
  const { volumes, distances } = c
  for (let k = 1; k < count; k++) {
    const volume = volumes[k],
      distance = distances[k]
    let at = k
    for (; at > 0 && distances[at - 1] > distance; at--) {
      volumes[at] = volumes[at - 1]
      distances[at] = distances[at - 1]
    }
    volumes[at] = volume
    distances[at] = distance
  }
}

/** The volumes of `values` drawn, nearest first where the setting sorts them, placed for this image into the view's records (`placeVolumes`): the list
 *  written by index and cut to their count only where it changed. */
function placedVolumes(c: HeldFrame, values: readonly ResolvedDensityVolume[]) {
  const { volumes, distances, sparse, cam } = c
  const sorts = !!c.settings('densityVolumesDepthSort')
  let count = 0
  for (let k = 0; k < values.length; k++) {
    const volume = values[k]
    if (!volume.visible || !volume.graph || !sparse.volumeOfNode(volume.source, volume.cache))
      continue
    if (sorts) distances[count] = distanceOf(volume, cam.eye)
    volumes[count++] = volume
  }
  if (volumes.length !== count) volumes.length = count
  if (distances.length > count) distances.length = count
  if (sorts) sortByDistance(c, count)
  const dt = playbackSeconds(c.held.scene, c.clocks, count > 0)
  c.placed = placeVolumes(c.held, sparse, volumes, dt)
}

/** The holdout the volumes that hold out add to, cleared once before the first of them: where the alpha holdout is in effect, a volume holds out and the
 *  device lets the program bind its fifth storage texture. */
function holdoutOf(c: HeldFrame) {
  const { rt, device, placed } = c
  let holds = false
  for (let k = 0; !holds && k < placed.length; k++) holds = placed[k].volume.holdout
  const target =
    !c.shadowed && holds && device.limits.maxStorageTexturesPerShaderStage >= 5
      ? volumeHoldoutOf(rt, device)
      : undefined
  if (target) clearVolumeHoldout(c.encoder, target)
  return target
}

/** The held keys of the two images of the camera's beer map. */
const CAMERA_BEER = ['camera beer 0', 'camera beer 1'] as const

/** Composited with the translucency, the march also writes the beer map of the camera (two images that alternate like the volumes' own), which the
 * composition reads the transmittance at the scene's depth from: the pair the view holds,
 *  written in place. */
function cameraMapsOf(c: HeldFrame) {
  if (c.shadowed || !volumesUnderTransparents(c.rt) || c.beerFormat !== 'rgba16float')
    return undefined
  const pair = c.cameraPair
  for (let k = 0; k < 2; k++)
    pair[k] = stepImage(c.held, c.device, CAMERA_BEER[k], c.scaled, c.beerFormat)
  return pair
}

/** The modes the scalability decides: below the highest the fog's in-scattering is the linear approximation and the indirect light the cache's (level 2) or none. */
function writeScalabilityModes(c: HeldFrame) {
  const { settings, scalability } = c
  c.fogMode = scalability < 3 ? 2 : settings('densityVolumesFogInscattering')
  c.indirectMode = !c.giView
    ? 0
    : scalability === 3
      ? settings('densityVolumesIndirectLightingMode')
      : scalability === 2
        ? 1
        : 0
}

/** What the passes read of the scene besides the volumes: the fog, the lights' shadow maps, the velocity vectors where the image writes them (the highest
 * scalability alone) and the stand-in of the velocity's view. The maps are read alone, as the lit passes take them where the image is lit
 * (`wantsContractLighting`), as the air reads them: a resolve of every resource the lit passes bind (`directLightResources`) rewrote at each
 * image the record they read, the one every session's frame shares (`heldDirectLightResources`). */
function writeSceneInputs(c: HeldFrame) {
  const { rt, settings } = c
  const placeholders = rt.gpu.deferred!.placeholders
  c.fogRead = fogReadOf(rt) ?? placeholders.fog
  c.pagedShadow = pagedShadowOrStandIns(
    wantsContractLighting(rt) ? pagedShadowConsumerResources(rt) : undefined,
    placeholders,
  )
  c.velocity =
    c.scalability === 3 && !c.shadowed && settings('densityVolumesVelocity')
      ? velocityTargetOf(rt)
      : undefined
  c.taaStand = bufferOf(
    c.held,
    c.device,
    'velocity view stand-in',
    TAA_VIEW_BYTES,
    GPUBufferUsage.UNIFORM,
  )
}

/**
 * Whether the shadows may be made as adaptive maps: the program that builds them binds one more storage buffer than the others, which a textured volume
 * on a device with 8 storage buffers a stage cannot. Where one volume cannot, every map of the image is a Beer map (the setting's fallback), and the
 * engine's diagnostics say so.
 */
function adaptiveFits(c: HeldFrame) {
  if (c.settings('densityVolumesShadowsType') !== 0) return true
  const most = c.device.limits.maxStorageBuffersPerShaderStage
  let fits = true
  for (let k = 0; fits && k < c.placed.length; k++) {
    const compiled = compiledOf(c.placed[k].volume)
    fits = !compiled || storageBuffersOf(compiled.uses.textures, 'adaptiveVolumeShadow') <= most
  }
  if (!fits)
    c.rt.diag.diagnosticFailure(
      'density-volume-adaptive-shadows-unavailable',
      new Error(
        'the device binds too few storage buffers a stage for the adaptive shadow map of a textured volume: the Beer map is used',
      ),
    )
  return fits
}

/** What the level of detail of a placed volume reads (`calcLod`), written for each: one record, where each volume made its own; let
 *  go at a session's close. */
const lodAsk = frameRecord({
  view: {
    eye: [0, 0, 0] as ArrayLike<number>,
    viewProjection: [] as ArrayLike<number>,
    tanHalfFov: 1,
    orthographic: false,
    viewWidth: 1,
    downsample: 1,
    near: 0,
  },
  bounds: undefined as unknown as LodBounds,
  voxelsMin: 1,
  mipBias: 0,
  bias: 0,
  enabled: false,
})

/** The level of detail of each placed volume in the image (`Placement.lod`), from the camera, its world box and its fewest voxels along an axis: one
 *  for the volume's every pass of the image, the voxel grids' and the image's alike. */
function writeLods(c: HeldFrame) {
  const { cam, placed } = c
  const { view } = lodAsk
  view.eye = cam.eye
  view.viewProjection = cam.viewProjection
  view.tanHalfFov = 1 / Math.abs(cam.projection[0])
  view.orthographic = cam.perspective === 0
  view.viewWidth = c.rt.gpu.targetSize[0]
  view.downsample = c.factor
  view.near = cam.near
  lodAsk.bias = c.settings('densityVolumesCLODBias')
  lodAsk.enabled = !!c.settings('densityVolumesCLOD')
  for (let k = 0; k < placed.length; k++) {
    const item = placed[k]
    const resolution = item.entry.resolution
    lodAsk.bounds = item.world
    lodAsk.voxelsMin = Math.min(resolution[0], resolution[1], resolution[2])
    lodAsk.mipBias = item.volume.streamingMipBias
    calcLod(lodAsk, item.lod)
  }
}

/** The volumes one image of `c`'s phase encodes, placed, with the state, the settings and the clocks they are read with (`beginFrame`); none where
 *  the settings cast no shadow and build no voxel grid in the shadows' phase, or none is placed. */
function frameVolumes(c: HeldFrame, store: SceneDensityVolumeStore) {
  const { rt, held, shadowed, settings } = c
  if (shadowed) forgetShadows(rt, held)
  // The maps of the volumes' shadows are made where the setting asks them.
  // (The voxel grids are built whatever the volumes cast: a diagnostic view of their transmittance reads them.)
  if (shadowed && !settings('densityVolumesShadows') && !usesVoxelGrids(settings)) return false
  releaseSwitchedOff(held, settings, rt)
  // What the view holds of volumes the store holds no more, let go once it changed.
  if (c.swept !== store.revision) {
    dropGoneVolumes(held, store.values)
    c.swept = store.revision
  }
  c.clocks = rt.run.graphClocks
  placedVolumes(c, store.values)
  return c.placed.length > 0
}

/** The targets of one image of the volumes at the downsample factor the settings ask, and the stand-ins of the beer maps' format (`beginFrame`). */
function writeTargets(c: HeldFrame) {
  const { held, device, settings } = c
  c.factor = settings('densityVolumesDownsampleFactor')
  c.target = ensureTargets(held, device, c.rt.gpu.targetSize, c.factor)
  c.scaled = c.target.size
  c.beerFormat = beerFormatOf(settings('densityVolumesShadowsPrecision'))
  ensureStandIns(held, device, c.beerFormat)
}

/**
 * The context of one image of the volumes, none where there is nothing to encode: the state, the volumes placed and their levels of detail, the
 * camera's numbers (`frameView`), the shadows' set-up, the holdout the volumes that hold out add to (cleared once before the first of them, where the
 * alpha holdout is in effect and the device lets the program bind its fifth storage texture) and, composited with the translucency, the two images of
 * the camera's beer map. The view's one record, written again at each image (`frameOf`): an image makes nothing once its records stand.
 */
export function beginFrame(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  phase: 'shadows' | 'image',
): FrameContext | undefined {
  const held = heldStateOf(rt, phase)
  if (!held) return undefined
  const c = frameOf(held)
  c.rt = rt
  c.device = device
  c.encoder = encoder
  c.cam = cam
  c.sparse = held.scene.sparse!
  c.shadowed = phase === 'shadows'
  if (!frameVolumes(c, rt.context.sceneDensityVolumes!)) return undefined
  const { settings } = c
  writeTargets(c)
  writeLods(c)
  // The translucent light volume of this image, where one is made (a view without lighting makes none): the indirect light is read from it.
  c.gi = rt.views.active.overrides.lighting ? rt.gpu.translucentBounce?.published : undefined
  c.giView = c.gi?.fogView
  c.scalability = settings('densityVolumesScalability')
  writeFrameView(cam)
  c.holdoutTarget = holdoutOf(c)
  c.cameraMaps = cameraMapsOf(c)
  c.pre = preExposureOf(rt)
  writeScalabilityModes(c)
  writeSceneInputs(c)
  const shadowed = c.shadowed ? c.placed : undefined
  c.shadow = shadowSetup(held, device, rt, shadowed, settings, c.beerFormat, adaptiveFits(c))
  c.useExistence = !!settings('densityVolumesUseExistenceMask')
  c.first = true
  c.ping = 0
  return c
}
