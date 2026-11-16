/**
 * THE SAMPLED LIGHTING'S VOLUMES IN THE FRAME: the fog's volume is sampled, traced and hashed once an image (`encodeSampledVolume`) by a pass of its own, before the fog is built and apart from it, whenever the fog or the
 * translucency volume sharing its samples needs it; the fog's scatter (`sampledVolumeFog`, `./sampledOutputs.ts`) and the translucency volume's injection read it. Where the translucency volume has samples of its own
 * (`sampledLightsVolumeUnified` off) they are drawn in the injection's compute pass, over its cascades as it placed them (`sampleTranslucencyCells`).
 * An image makes nothing: what it hands the volumes is written into records held here.
 */
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { TRANSLUCENCY_VOLUME_RULES } from '../../../../sdk-core/src/contracts/translucencyVolumeOptions.ts'
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { cameraForward } from '../../camera/forward.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { NO_CAMERA, previousCameraOf } from '../../frame/backend/state/previousCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { directLightResources } from '../../frame/prepare/contractLight.ts'
import type { CloudShadowSet } from '../../lighting/atmosphere/cloudShadowRead.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import { lightFunctionResources } from '../lightFunctions/engine.ts'
import { opaquePyramidOf } from '../../lighting/reflections/frame.ts'
import { surfaceHitReads } from '../../lighting/surfaceCache/frame.ts'
import type { Cascade } from '../translucencyVolume/engine.ts'
import { translucencyVolumeOn } from '../translucencyVolume/world/engine.ts'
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
 * What the frame gives the volumes that other modules of the frame own, written by the frame before the fog's volume is drawn (`volumeFrameInputsOf`, `encodeSampledVolume`) and read again by the translucency
 * volume's injection after it: the columns and rows of the light grid, the pre-exposure, the clouds' shade, and the fog's scale of the inverse square's bias per cell.
 */
export interface VolumeFrameInputs {
  readonly lightCells: [number, number]
  preExposure: number
  cloudShadow: CloudShadowSet
  lampSoftening: number
}
const shared = new WeakMap<WebgpuPagesRuntime, VolumeFrameInputs>()

/** The record of `rt` the frame writes what it gives the volumes into, made at its first image. */
export function volumeFrameInputsOf(rt: WebgpuPagesRuntime): VolumeFrameInputs {
  let held = shared.get(rt)
  if (!held)
    shared.set(
      rt,
      (held = {
        lightCells: [0, 0],
        preExposure: 0,
        cloudShadow: undefined as unknown as CloudShadowSet,
        lampSoftening: 0,
      }),
    )
  return held
}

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

/** The camera matrices a volume is placed by, rewritten each image. */
const inverse = new Float64Array(16)
const forward = new Float64Array(3)
const camera: SampledVolumeImage['camera'] = {
  eye: inverse,
  forward,
  viewProj: inverse,
  inverseViewProj: inverse,
  projection: inverse,
  perspective: false,
}
function cameraOf(cam: EngineCamera) {
  invertMatrix4(inverse, cam.viewProjection)
  cameraForward(forward, cam.world)
  camera.eye = cam.eye
  camera.viewProj = cam.viewProjection
  camera.projection = cam.projection
  camera.perspective = cam.perspective === 1
  return camera
}

/** The inputs both domains' passes read of the frame, written again at each ask. */
const passIn: VolumePassInputs = {
  lights: undefined as unknown as GPUBuffer,
  tiles: undefined as unknown as GPUBuffer,
  lightFunction: undefined as unknown as GPUTextureView,
  cloudShadow: undefined as unknown as CloudShadowSet,
}

/** The inputs both domains' passes read of the frame, none while the lights or the light grid are not there; no depth pyramid. */
function passInputs(
  rt: WebgpuPagesRuntime,
  withField: boolean,
  inputs: VolumeFrameInputs,
): VolumePassInputs | undefined {
  const { device, deferred } = rt.gpu
  const direct = directLightResources(rt)
  if (!device || !deferred || !direct.lights) return undefined
  passIn.lights = direct.lights
  passIn.tiles = direct.tiles ?? deferred.placeholders.tiles
  passIn.lightFunction =
    lightFunctionResources(rt, 'lightFunctionDeferred') ?? deferred.placeholders.lightFunction
  passIn.cloudShadow = inputs.cloudShadow
  passIn.hiz = undefined
  passIn.field = withField ? surfaceHitReads(rt, device).field : undefined
  return passIn
}

/** What an image hands each domain, written again at each image (`writeImage`, then the domain's own). */
const fogImage = {} as SampledVolumeImage
const cascadesIn: SampledTranslucencyImage['cascades'] = [
  { corner: inverse, cell: 0 },
  { corner: inverse, cell: 0 },
]
const cellsImage = { cascades: cascadesIn } as SampledTranslucencyImage

/** What both domains read of the image alike, written into `into`. */
function writeImage(
  into: SampledVolumeImage | SampledTranslucencyImage,
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  cut: boolean,
  inputs: VolumeFrameInputs,
) {
  const previous = previousCameraOf(rt)
  into.settings = followSampledLights(rt)
  into.image = rt.run.frame
  into.frame = noiseFrame(rt)
  into.cut = cut
  into.camera = cameraOf(cam)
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
 * Samples, traces and hashes the fog's volume of this image, before the fog is built: where the fog's volume (`medium`) is built, or the translucency volume lit from the sampled lighting shares the samples. Nothing
 * where the settings leave the lights to the walk of their lists, or while the pipelines compile. What the frame gives it is what it wrote this image into `volumeFrameInputsOf(rt)`. The samples of the translucency
 * volume's own cells are given back, retired, on every image whose injection does not read them (`sampleTranslucencyCells`): no
 * volume made (`translucencyVolumeOn`), the volume sharing the fog's samples (`sampledLightsVolumeUnified`), or the fog's volume drawn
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
  const volumeOn = translucencyVolumeOn(rt.context)
  encodeFogSamples(rt, device, encoder, cam, medium, volumeFrameInputsOf(rt), volumeOn)
  if (!volumeOn || followSampledLights(rt).sampledLightsVolumeUnified || sampledVolumeFog(rt))
    findRecord(rt.gpu, device)?.volumes?.volume.releaseTranslucency()
}

const VOLUME_PASS: GPUComputePassDescriptor = { label: 'Trillion3D sampled volume' }

/** The fog's volume of this image drawn (`encodeSampledVolume`) and held for its readers
 *  (`holdVolumeFog`), its range reaching the translucency volume's where `volumeOn` and the volume
 *  shares its samples. */
function encodeFogSamples(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  medium: SampledMedium,
  frameInputs: VolumeFrameInputs,
  volumeOn: boolean,
) {
  const settings = followSampledLights(rt)
  const sharesWithTranslucency =
    settings.sampledLightsTranslucencyVolume && settings.sampledLightsVolumeUnified && volumeOn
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
  const inputs = passInputs(rt, settings.sampledLightsVolumeWorldSpaceTraces, frameInputs)
  if (!inputs) return
  inputs.hiz = settings.sampledLightsVolumeHzbOcclusionTest ? opaquePyramidOf(rt) : undefined
  if (!volumePassReady(programs, inputs)) return
  const outer = readSetting(
    TRANSLUCENCY_VOLUME_RULES,
    rt.context,
    'translucencyVolumeOuterDistance',
  )
  writeImage(fogImage, rt, cam, rt.run.gate.temporalRevision !== view.lastRevision, frameInputs)
  fogImage.near = Math.max(cam.near, medium?.startAt ?? 0)
  fogImage.far = Math.max(medium?.farEnd ?? 0, sharesWithTranslucency ? outer : 0)
  fogImage.anisotropy = medium?.anisotropy ?? 0
  fogImage.lampSoftening = frameInputs.lampSoftening
  const binding = view.volume.prepare(fogImage)
  view.lastRevision = rt.run.gate.temporalRevision
  if (!binding) return
  const pass = encoder.beginComputePass(VOLUME_PASS)
  encodeVolumePass(device, pass, programs, view.fogGroups, inputs, binding)
  pass.end()
  holdVolumeFog(rt, binding)
}

/**
 * Samples, traces and hashes the translucency volume's own cells into `pass` (the injection's), over the cascades as it placed them, where it does not share the fog's samples. None while the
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
  const frameInputs = shared.get(rt)
  const inputs =
    frameInputs && passInputs(rt, settings.sampledLightsVolumeWorldSpaceTraces, frameInputs)
  if (!frameInputs || !inputs || !volumePassReady(programs, inputs)) return undefined
  writeImage(cellsImage, rt, cam, false, frameInputs)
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
