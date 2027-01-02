import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { loadingMistOf } from './loadingMist.ts'
import { retireDisposable, retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import type { VolumetricFogValues } from '../../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import type { ResolvedHeightFog } from '../../../../sdk-core/src/scene/core/fogHeight.ts'
import { fogCubemapView, type createFogCubemap } from '../../lighting/fog/cubemapGpu.ts'
import { fogVolumePass, type FogVolumeGpu } from '../../modules/fog/engine.ts'
import type { FogRead } from '../../lighting/fog/read.ts'
import type { WebgpuGpuState } from '../backend/state/gpu.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { litImageShown } from '../prepare/lit.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { frameRecord } from '../frameRecord.ts'
import { fogSettingsOf, sceneMedium, sceneShownFog } from './fogSettings.ts'
import { fogHiddenIn, publishFogView } from './fogView.ts'
import { skyLightFogOf, type SkyLightFog } from './skyLightFog.ts'

/** What a view holds of the scene's fog beyond the light buffer: the volume's passes, made by the
 *  fog's code once a scene turns the volume on (`../../modules/fog/volumePass.ts`); the cubemap's
 *  texture, made for the picture the fog holds; what the programs read the fog through; and the
 *  last image's camera cut. */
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
  /** Bytes the view holds for the fog: its volume's textures and buffers (`FogVolumeGpu.bytes`), and its cubemap. */
  readonly bytes: number
}

const newState = (): FogVolumeState => ({
  get bytes() {
    return (this.gpu?.bytes ?? 0) + (this.cube?.made.bytes ?? 0)
  },
})

/** What the view of `gpu` holds of the scene's fog, made at the first image or ask that needs it. */
export const fogVolumeStateOf = (gpu: Pick<WebgpuGpuState, 'fogVolume'>) =>
  (gpu.fogVolume ??= newState())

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
}

/** The medium the image's pre-light step resolved (`resolveImageFogMedium`): what the passes of the
 *  `beforeFog` point read of it. */
export const imageFogMedium = () => imageMedium.medium

/** Whether this image shows an atmosphere: the scene's, in a lit view of the lit image. */
const airShown = (rt: WebgpuPagesRuntime) =>
  !!rt.lights.store.environment?.atmosphere && litImageShown(rt)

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

/** This image's volume, built in the run `steps` by the fog's code (`fogVolumePass`, lent as its
 *  family loads it) where the scene turns it on, the passes are compiled and the lights are on the
 *  GPU: its integrated view, none otherwise — while the code is absent too, as while its passes
 *  compile —, and the view block then says so. A scene that turns none on lets the volume's
 *  textures go. */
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
  if (!medium) held.gpu?.reset()
  const volume =
    medium && fogVolumePass(rt, device, steps, cam, direct, held, { medium, settings, cubemap })
  if (buffer) publishFogView(rt, device, buffer, cam, volume && held.gpu?.frame, settings, fog, sky)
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
 * (`encodeDirectLights`), whose columns and rows the volume's lights are read from. Where the fog's
 * code has not arrived (`fogVolumePass`), its passes are not compiled yet, or the lights are not on
 * the GPU, the image shows the analytic fog alone.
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
    // The air's haze lies over the surfaces with no fog: the fog's switches reach it all the same,
    // and so does the loading mist where one stands.
    if (rt.lights.buffer && (airShown(rt) || loadingMistOf(rt, cam.eye)))
      publishFogView(rt, device, rt.lights.buffer, cam, undefined, fogSettingsOf(rt), undefined)
    return void (gpu.fogVolume && disposeFogVolume(gpu, device))
  }
  const settings = fogSettingsOf(rt)
  const sky = skyLightFogOf(rt, fog, settings)
  if (!fog.cubemap && !fog.volumetric && !sky) {
    // A height fog alone still starts at the view's clip plane.
    if (rt.lights.buffer)
      publishFogView(rt, device, rt.lights.buffer, cam, undefined, settings, fog)
    return void (gpu.fogVolume && disposeFogVolume(gpu, device))
  }
  const held = fogVolumeStateOf(gpu)
  const cubemap = fogCubemapView(device, held, fog.cubemap)
  const volume = buildVolume(rt, device, steps, cam, direct, held, fog, settings, cubemap, sky)
  const read = readOf(held, gpu.deferred!.placeholders.fog, cubemap, volume)
  held.skyRead = skyReadOf(held.skyRead, read, sky)
}

/** The fog's volume released — its passes, its textures, the cubemap's —, each retired on `device`
 *  with the image that may still name it, its bytes given back to the budget at once; destroyed at
 *  once where there is no device. */
export function disposeFogVolume(
  gpu: Pick<WebgpuGpuState, 'fogVolume'>,
  device: GPUDevice | undefined,
) {
  const state = gpu.fogVolume
  gpu.fogVolume = undefined
  retireDisposable(device, state?.gpu)
  retireOrDestroy(device, state?.cube?.made.texture)
}
