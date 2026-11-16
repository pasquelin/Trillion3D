import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import type { VolumetricFogValues } from '../../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import type { ResolvedHeightFog } from '../../../../sdk-core/src/scene/core/fogHeight.ts'
import { fogCubemapView, type createFogCubemap } from '../../lighting/fog/cubemapGpu.ts'
import { createFogVolumeGpu, type FogVolumeGpu } from '../../modules/fog/gpu.ts'
import type { FogRead } from '../../lighting/fog/read.ts'
import type { WebgpuGpuState } from '../backend/state/gpu.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { litImageShown } from '../prepare/contractLight.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { frameRecord } from '../frameRecord.ts'
import { clearFogInputs, fogInputsOf } from '../../modules/fog/fogInputs.ts'
import { fogSettingsOf, sceneMedium, sceneShownFog } from './fogSettings.ts'
import { fogHiddenIn, publishFogView } from './fogView.ts'
import { skyLightFogOf, type SkyLightFog } from './skyLightFog.ts'
import { noticeVolumesUnseen } from './volumeFogNotice.ts'

/** What a view holds of the scene's fog beyond the light buffer: the volume's passes, made once a
 *  scene turns the volume on; the cubemap's texture, made for the picture the fog holds; what the
 *  programs read the fog through; and the last image's camera cut. */
export interface FogVolumeState {
  gpu?: FogVolumeGpu
  cube?: { texels: ArrayLike<number>; made: ReturnType<typeof createFogCubemap> }
  /** A new object where one of its resources changed, so that a program keeps its group while it
   *  has not (`FogRead`). */
  read?: FogRead
  /** `read` with the sky light's cube in the place of the fog's own cubemap, while the sky light
   *  lights the fog (`skyLightFogOf`): what the programs of the view read the fog through then. */
  skyRead?: FogRead
  revision?: number
  /** Bytes of the textures the view holds for the fog. */
  readonly bytes: number
}

const newState = (): FogVolumeState => ({
  get bytes() {
    return (this.gpu?.bytes ?? 0) + (this.cube?.made.bytes ?? 0)
  },
})

/** The height fog this image shows over the lit image: the scene's, in a lit view of the lit image —
 *  the unlit view and the views that paint raw values show none. */
function shownFog(rt: WebgpuPagesRuntime): ResolvedHeightFog | undefined {
  return litImageShown(rt) ? sceneShownFog(rt) : undefined
}

/** The medium of the volume this image builds: the scene's (`sceneMedium`), unless the view does not
 *  show the fog (`fogHiddenIn`). */
const volumeMedium = (rt: WebgpuPagesRuntime, fog: ResolvedHeightFog) =>
  fogHiddenIn(rt, fog) ? undefined : sceneMedium(rt, fog)

/** The medium of the volume this image builds, none where it builds none: what the light grid's
 *  cull keeps the lists of the cells behind the surfaces for (`lighting/tiles/cullView.ts`). The run's
 *  settings are not read where the scene has no volume. */
export function fogVolumeMedium(rt: WebgpuPagesRuntime) {
  const fog = shownFog(rt)
  return fog && volumeMedium(rt, fog)
}

/** The medium of the image's fog volume as its pre-light step resolved it
 *  (`resolveImageFogMedium`). */
const imageMedium = frameRecord({ medium: undefined as ReturnType<typeof fogVolumeMedium> })

/** The medium of the volume this image builds (`fogVolumeMedium`), resolved once by the pre-light
 *  step ahead of the passes that stand before the fog's volume (the `beforeFog` point), which read
 *  it as resolved (`imageFogMedium`). */
export function resolveImageFogMedium(rt: WebgpuPagesRuntime) {
  imageMedium.medium = fogVolumeMedium(rt)
  return imageMedium.medium
}

/** The medium the image's pre-light step resolved (`resolveImageFogMedium`): what the passes of the
 *  `beforeFog` point read of it. */
export const imageFogMedium = () => imageMedium.medium

/** Whether this image shows an atmosphere: the scene's, in a lit view of the lit image. */
const airShown = (rt: WebgpuPagesRuntime) =>
  !!rt.lights.store.environment?.atmosphere && litImageShown(rt)

/** The volume's GPU work made where there is none: its pipelines compile off the frame
 *  (`createFogVolumeGpu`). */
function startVolume(rt: WebgpuPagesRuntime, device: GPUDevice, held: FogVolumeState) {
  const failed = (error: unknown) => rt.diag.diagnosticFailure('fog-volume-program-failed', error)
  held.gpu ??= createFogVolumeGpu(
    device,
    failed,
    rt.gpu.deferred!.placeholders.fog,
    rt.setup.localFog,
  )
}

/** Starts the volume's GPU work once a scene turns the volume on, at a frame's entry: the frames
 *  wait for its pipelines. A scene with none makes nothing, and reads no setting; one that holds
 *  volume objects its fog shows nowhere says so (`noticeVolumesUnseen`). */
export function askFogVolume(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { gpu } = rt
  noticeVolumesUnseen(rt)
  if (gpu.deferred && fogVolumeMedium(rt)) startVolume(rt, device, (gpu.fogVolume ??= newState()))
}

/** What the programs read the fog through this image: the held object where nothing changed. */
function readOf(
  held: FogVolumeState,
  none: FogRead,
  cubemap?: GPUTextureView,
  volume?: GPUTextureView,
) {
  const { read } = held
  const next = { cubemap: cubemap ?? none.cubemap, volume: volume ?? none.volume }
  if (read?.cubemap === next.cubemap && read.volume === next.volume) return read
  return (held.read = { ...next, sampler: none.sampler, tiles: none.tiles })
}

/** `read` with the sky light's cube in the place of the fog's own cubemap (`FogVolumeState.skyRead`):
 *  the object `held` where nothing changed, none where no sky light lights the fog. */
function skyReadOf(held: FogRead | undefined, read: FogRead, sky: SkyLightFog | undefined) {
  if (!sky) return undefined
  const same =
    held?.cubemap === sky.cube &&
    held.volume === read.volume &&
    held.sampler === read.sampler &&
    held.tiles === read.tiles
  return same ? held : { ...read, cubemap: sky.cube }
}

/** This image's volume, built in the run `steps` where the scene turns it on, the passes are compiled and
 *  the lights are on the GPU: its integrated view, none otherwise — the view block then says so. */
function buildVolume(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  cam: EngineCamera,
  direct: ArrayLike<number>,
  held: FogVolumeState,
  fog: ResolvedHeightFog,
  settings: VolumetricFogValues,
  cubemap: GPUTextureView | undefined,
  sky: SkyLightFog | undefined,
) {
  const medium = volumeMedium(rt, fog)
  const buffer = rt.lights.buffer
  if (medium) startVolume(rt, device, held)
  if (!medium || !buffer || !held.gpu?.ready) {
    held.gpu?.reset()
    if (buffer) publishFogView(rt, device, buffer, cam, undefined, settings, fog, sky)
    return undefined
  }
  const cut = rt.run.gate.temporalRevision !== held.revision
  held.revision = rt.run.gate.temporalRevision
  const inputs = fogInputsOf(rt, cam, direct, device, buffer, { medium, settings, cubemap }, cut)
  let volume: GPUTextureView | undefined
  try {
    volume = held.gpu.encode(steps, inputs)
  } finally {
    clearFogInputs()
  }
  publishFogView(rt, device, buffer, cam, volume && held.gpu.frame, settings, fog, sky)
  return volume
}

/**
 * The fog's volume for this image, built before the lighting resolve, the blends and the sky read
 * it: the cubemap's texture, the volume's three passes where the scene turns the volume on, the
 * view block that tells a surface where its cell lies, whether the view shows the fog and the sky
 * light that lights it, and what the programs read the fog through (`FogRead`,
 * `directLightResources`), and the view's clip plane, which the fog is measured from. A scene with
 * no cubemap, no volume and no sky light on the fog makes nothing and its programs read the
 * stand-ins; one that had them and no longer does lets them go. While the sky light lights the fog
 * the programs read its cube in the place of the fog's own cubemap (`FogVolumeState.skyRead`).
 * `direct` is what the light lists encoded
 * (`encodeDirectLights`), whose columns and rows the volume's lights are read from. Where the
 * passes are not compiled yet, or the lights are not on the GPU, the image shows the analytic fog
 * alone.
 */
export function encodeFogVolume(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  cam: EngineCamera,
  direct: ArrayLike<number>,
) {
  const { gpu } = rt
  const fog = shownFog(rt)
  if (!fog) {
    // The air's haze lies over the surfaces with no fog: the fog's switches reach it all the same.
    if (rt.lights.buffer && airShown(rt))
      publishFogView(rt, device, rt.lights.buffer, cam, undefined, fogSettingsOf(rt), undefined)
    return void (gpu.fogVolume && disposeFogVolume(gpu))
  }
  const settings = fogSettingsOf(rt)
  const sky = skyLightFogOf(rt, fog, settings)
  if (!fog.cubemap && !fog.volumetric && !sky) {
    // A height fog alone still starts at the view's clip plane.
    if (rt.lights.buffer)
      publishFogView(rt, device, rt.lights.buffer, cam, undefined, settings, fog)
    return void (gpu.fogVolume && disposeFogVolume(gpu))
  }
  const held = (gpu.fogVolume ??= newState())
  const cubemap = fogCubemapView(device, held, fog.cubemap)
  const volume = buildVolume(rt, device, steps, cam, direct, held, fog, settings, cubemap, sky)
  const read = readOf(held, gpu.deferred!.placeholders.fog, cubemap, volume)
  held.skyRead = skyReadOf(held.skyRead, read, sky)
}

/** The fog's volume released: its passes, its textures, the cubemap's. */
export function disposeFogVolume(gpu: Pick<WebgpuGpuState, 'fogVolume'>) {
  gpu.fogVolume?.gpu?.dispose()
  gpu.fogVolume?.cube?.made.destroy()
  gpu.fogVolume = undefined
}
