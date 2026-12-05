/**
 * THE SAMPLED LIGHTING'S VOLUMES IN THE FRAME: the fog's volume is sampled, traced and hashed once an image (`encodeSampledVolume`) by a pass of its own, before the fog is built and apart from it, whenever the fog or the
 * translucent light volume sharing its samples needs it; the fog's scatter (`sampledVolumeFog`, `./sampledOutputs.ts`) and the translucent light volume's injection read it. Where the translucent light volume has samples of its own
 * (`sampledLightsVolumeUnified` off) they are drawn in the injection's compute pass, over its cascades as it placed them (`sampleTranslucencyCells`).
 * An image makes nothing: what it hands the volumes is written into records held here.
 */
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { TRANSLUCENT_LIGHT_VOLUME_RULES } from '../../../../sdk-core/src/contracts/translucentLightVolumeOptions.ts'
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { cameraForward } from '../../camera/forward.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { NO_CAMERA, previousCameraOf } from '../../frame/backend/state/previousCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { directLightResources } from '../../frame/prepare/contractLight.ts'
import type { CloudShadowSet } from '../../lighting/atmosphere/cloudShadowRead.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import { lightPatternResources } from '../lightPatterns/engine.ts'
import { opaquePyramidOf } from '../../lighting/reflections/frame.ts'
import { surfaceFieldOf } from '../../lighting/surfaceAtlas/frame.ts'
import type { Cascade } from '../translucentLightVolume/engine.ts'
import { translucentLightVolumeOn } from '../translucentLightVolume/world/engine.ts'
import { powerOf } from './frame.ts'
import { followSampledLights } from './sampledRead.ts'
import { holdVolumeFog, sampledVolumeFog } from './sampledOutputs.ts'
import { findRecord, partOf, viewRecord } from './release.ts'
import {
  createSampledVolume,
  type SampledTranslucencyImage,
  type SampledVolumeBinding,
  type SampledVolumeImage,
} from './volume.ts'
import {
  createVolumeGroups,
  createVolumePrograms,
  encodeVolumePass,
  volumePassReady,
  type VolumePassInputs,
} from './volumeProgram.ts'

/** What a view keeps of its volumes: their history and the groups that name it. */
export interface ViewVolumes {
  /** The camera-cut revision the last volume was drawn under. */
  lastRevision?: number
  readonly volume: ReturnType<typeof createSampledVolume>
  readonly fogGroups: ReturnType<typeof createVolumeGroups>
  readonly cellGroups: ReturnType<typeof createVolumeGroups>
}
interface DeviceVolumes {
  readonly programs: ReturnType<typeof createVolumePrograms>
}
const devices = new WeakMap<GPUDevice, DeviceVolumes>()

/**
 * What the frame gives the volumes that other modules of the frame own, written by the frame before the fog's volume is drawn (`volumeFrameInputsOf`, `encodeSampledVolume`) and read again by the translucent light volume's injection after it: the columns and rows of the light grid, the pre-exposure, the clouds' shade, and the fog's scale of the inverse square's bias per cell.
 */
export interface VolumeFrameInputs {
  readonly lightCells: [number, number]
  preExposure: number
  cloudShadow: CloudShadowSet
  lampSoftening: number
}
/** What a runtime's images write for its volumes, in place: what the frame gives them, the pass's
 *  inputs, each domain's image and the camera they are placed by. The runtime's own, so a closed
 *  session's resources go with it. */
interface HeldFrame {
  readonly inputs: VolumeFrameInputs
  readonly passIn: VolumePassInputs
  readonly fogImage: SampledVolumeImage
  readonly cellsImage: SampledTranslucencyImage
  readonly cascades: SampledTranslucencyImage['cascades']
  readonly camera: SampledVolumeImage['camera']
  readonly inverse: Float64Array
  readonly forward: Float64Array
}
const frames = new WeakMap<WebgpuPagesRuntime, HeldFrame>()

/** The runtime's record, made at its first image. */
function frameOf(rt: WebgpuPagesRuntime): HeldFrame {
  let held = frames.get(rt)
  if (held) return held
  const inverse = new Float64Array(16)
  const forward = new Float64Array(3)
  const cascades: SampledTranslucencyImage['cascades'] = [
    { corner: inverse, cell: 0 },
    { corner: inverse, cell: 0 },
  ]
  held = {
    inputs: {
      lightCells: [0, 0],
      preExposure: 0,
      cloudShadow: undefined as unknown as CloudShadowSet,
      lampSoftening: 0,
    },
    passIn: {
      lights: undefined as unknown as GPUBuffer,
      tiles: undefined as unknown as GPUBuffer,
      lightPattern: undefined as unknown as GPUTextureView,
      cloudShadow: undefined as unknown as CloudShadowSet,
    },
    fogImage: {} as SampledVolumeImage,
    cellsImage: { cascades } as SampledTranslucencyImage,
    cascades,
    camera: {
      eye: inverse,
      forward,
      viewProj: inverse,
      inverseViewProj: inverse,
      projection: inverse,
      perspective: false,
    },
    inverse,
    forward,
  }
  frames.set(rt, held)
  return held
}

/** The record `rt`'s images wrote for its volumes forgotten — the pass's inputs, each domain's image,
 *  the clouds' shade, each naming the last image's resources —: the module's stop
 *  (`releaseSampledLights`). Whether it held it. */
export const forgetVolumeFrame = (rt: WebgpuPagesRuntime) => frames.delete(rt)

/** The record of `rt` the frame writes what it gives the volumes into, made at its first image. */
export const volumeFrameInputsOf = (rt: WebgpuPagesRuntime): VolumeFrameInputs => frameOf(rt).inputs

/** The device's programs, made at their first image. */
function programsOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let held = devices.get(device)
  if (!held) {
    held = {
      programs: createVolumePrograms(device, (error) =>
        rt.diag.diagnosticFailure('sampled-lights-program-failed', error),
      ),
    }
    devices.set(device, held)
  }
  return held.programs
}

/** A view's volumes given back (`partOf`'s free). */
const disposeVolumes = ({ volume }: ViewVolumes) => volume.dispose()

/** The volumes of the view being drawn (its record's), made at their first image. */
function volumesOf(rt: WebgpuPagesRuntime, device: GPUDevice): ViewVolumes {
  const record = viewRecord(rt.gpu, device)
  return (
    record.volumes ??
    partOf(
      record,
      'volumes',
      () => ({
        volume: createSampledVolume(device),
        fogGroups: createVolumeGroups(),
        cellGroups: createVolumeGroups(),
      }),
      disposeVolumes,
    )
  )
}

/** The camera matrices a volume is placed by, rewritten each image into `held`'s. */
function cameraOf(held: HeldFrame, cam: EngineCamera) {
  const { camera } = held
  invertMatrix4(held.inverse, cam.viewProjection)
  cameraForward(held.forward, cam.world)
  camera.eye = cam.eye
  camera.viewProj = cam.viewProjection
  camera.projection = cam.projection
  camera.perspective = cam.perspective === 1
  return camera
}

/** The inputs both domains' passes read of the frame, written again at each ask into `held`'s, none while the lights or the light grid are not there; no depth pyramid. */
function passInputs(
  rt: WebgpuPagesRuntime,
  held: HeldFrame,
  withField: boolean,
): VolumePassInputs | undefined {
  const { device, deferred } = rt.gpu
  const direct = directLightResources(rt)
  if (!device || !deferred || !direct.lights) return undefined
  const { passIn, inputs } = held
  passIn.lights = direct.lights
  passIn.tiles = direct.tiles ?? deferred.placeholders.tiles
  passIn.lightPattern =
    lightPatternResources(rt, 'lightPatternDeferred') ?? deferred.placeholders.lightPattern
  passIn.cloudShadow = inputs.cloudShadow
  passIn.hiz = undefined
  passIn.field = withField ? surfaceFieldOf(rt, device) : undefined
  return passIn
}

/** What both domains read of the image alike, written into `into` (`held`'s image of the domain). */
function writeImage(
  into: SampledVolumeImage | SampledTranslucencyImage,
  rt: WebgpuPagesRuntime,
  held: HeldFrame,
  cam: EngineCamera,
  cut: boolean,
) {
  const previous = previousCameraOf(rt)
  const { inputs } = held
  into.settings = followSampledLights(rt)
  into.image = rt.run.frame
  into.frame = noiseFrame(rt)
  into.cut = cut
  into.camera = cameraOf(held, cam)
  into.preExposure = inputs.preExposure
  into.previousViewProjection = (previous.image > 0 ? previous : NO_CAMERA).viewProjection
  into.ratios = powerOf(rt)
  into.sunRank = rt.lights.store.forwardDirectionalSlot
  into.lightCells = inputs.lightCells
  into.width = rt.gpu.targetSize[0]
  into.height = rt.gpu.targetSize[1]
}

/** The fog's medium the sampled volume is drawn over: its range and its anisotropy. */
type SampledMedium = { farEnd: number; startAt: number; anisotropy: number } | undefined

/**
 * Samples, traces and hashes the fog's volume of this image, before the fog is built: where the fog's volume (`medium`) is built, or the translucent light volume lit from the sampled lighting shares the samples. Nothing
 * where the settings leave the lights to the walk of their lists, while the lights are off (`lampsOn`), or while the pipelines compile. What the frame gives it is what it wrote this image into `volumeFrameInputsOf(rt)`. The samples of the translucent light volume's own cells are given back, retired, on every image whose injection does not read them (`sampleTranslucencyCells`): no
 * volume made (`translucentLightVolumeOn`), the volume sharing the fog's samples (`sampledLightsVolumeUnified`), or the fog's volume drawn
 * this image, which the injection reads in their place (`sampledVolumeFog`).
 */
export function encodeSampledVolume(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  medium: SampledMedium,
) {
  holdVolumeFog(rt, undefined)
  const volumeOn = translucentLightVolumeOn(rt.context)
  // The lights off (`lampsOn`): no light to sample, nothing drawn and the volume's samples given back.
  if (!rt.lights.lampsOn) return findRecord(rt.gpu, device)?.volumes?.volume.releaseTranslucency()
  encodeFogSamples(rt, device, encoder, cam, medium, frameOf(rt), volumeOn)
  if (!volumeOn || followSampledLights(rt).sampledLightsVolumeUnified || sampledVolumeFog(rt))
    findRecord(rt.gpu, device)?.volumes?.volume.releaseTranslucency()
}

const VOLUME_PASS: GPUComputePassDescriptor = { label: 'Trillion3D sampled volume' }

/** The fog's volume of this image drawn (`encodeSampledVolume`) and held for its readers
 *  (`holdVolumeFog`), its range reaching the translucent light volume's where `volumeOn` and the volume
 *  shares its samples. */
function encodeFogSamples(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  medium: SampledMedium,
  held: HeldFrame,
  volumeOn: boolean,
) {
  const settings = followSampledLights(rt)
  const sharesWithTranslucency =
    settings.sampledLightsTranslucentLightVolume && settings.sampledLightsVolumeUnified && volumeOn
  if (
    !settings.sampledLights ||
    !settings.sampledLightsVolume ||
    (!medium && !sharesWithTranslucency)
  ) {
    findRecord(rt.gpu, device)?.volumes?.volume.releaseFog()
    return
  }
  const programs = programsOf(rt, device)
  const view = volumesOf(rt, device)
  const inputs = passInputs(rt, held, settings.sampledLightsVolumeWorldSpaceTraces)
  if (!inputs) return
  inputs.hiz = settings.sampledLightsVolumeHzbOcclusionTest ? opaquePyramidOf(rt) : undefined
  if (!volumePassReady(device, programs, inputs, rt.run.gate)) return
  const outer = readSetting(
    TRANSLUCENT_LIGHT_VOLUME_RULES,
    rt.context,
    'translucentLightVolumeOuterDistance',
  )
  const { fogImage } = held
  writeImage(fogImage, rt, held, cam, rt.run.gate.temporalRevision !== view.lastRevision)
  fogImage.near = Math.max(cam.near, medium?.startAt ?? 0)
  fogImage.far = Math.max(medium?.farEnd ?? 0, sharesWithTranslucency ? outer : 0)
  fogImage.anisotropy = medium?.anisotropy ?? 0
  fogImage.lampSoftening = held.inputs.lampSoftening
  const binding = view.volume.prepare(fogImage)
  view.lastRevision = rt.run.gate.temporalRevision
  if (!binding) return
  const pass = encoder.beginComputePass(VOLUME_PASS)
  encodeVolumePass(device, pass, programs, view.fogGroups, inputs, binding)
  pass.end()
  holdVolumeFog(rt, binding)
}

/**
 * Samples, traces and hashes the translucent light volume's own cells into `pass` (the injection's), over the cascades as it placed them, where it does not share the fog's samples. None while the
 * pipelines compile.
 */
export function sampleTranslucencyCells(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  pass: GPUComputePassEncoder,
  cascades: readonly Cascade[],
  dim: number,
): SampledVolumeBinding | undefined {
  const { device } = rt.gpu
  const settings = followSampledLights(rt)
  if (!device || !settings.sampledLights || settings.sampledLightsVolumeUnified) return undefined
  const programs = programsOf(rt, device)
  const view = volumesOf(rt, device)
  // None before the frame gave the volumes what it owns (`encodeSampledVolume`).
  const held = frames.get(rt)
  const inputs = held && passInputs(rt, held, settings.sampledLightsVolumeWorldSpaceTraces)
  if (!held || !inputs || !volumePassReady(device, programs, inputs, rt.run.gate)) return undefined
  const { cellsImage, cascades: cascadesIn } = held
  writeImage(cellsImage, rt, held, cam, false)
  cellsImage.dim = dim
  cascadesIn[0].corner = cascades[0]!.min
  cascadesIn[0].cell = cascades[0]!.voxel
  cascadesIn[1].corner = cascades[1]!.min
  cascadesIn[1].cell = cascades[1]!.voxel
  const binding = view.volume.prepareTranslucency(cellsImage)
  if (!binding) return undefined
  encodeVolumePass(device, pass, programs, view.cellGroups, inputs, binding)
  return binding
}

/** Forgets the programs of a device (the module's stop, a session's close; the views' volumes are
 *  freed with their records, `releaseSampledViewsOf`). Whether it held them. */
export function disposeSampledVolumes(device: GPUDevice) {
  return devices.delete(device)
}
