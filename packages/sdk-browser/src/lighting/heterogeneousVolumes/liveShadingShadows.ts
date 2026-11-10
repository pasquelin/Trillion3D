import { encodePack, packedWordsOf, packResourcesOf } from './beerShadowMapPack.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { HeterogeneousVolumeField } from '../../../../sdk-core/src/contracts/heterogeneousVolumeOptions.ts'
import {
  boundingSphere,
  HV_SHADOW_BYTES,
  shadowLightSettingOf,
  shadowLightsOf,
  writeShadowUniforms,
  type BeerBind,
} from './beerShadowMapGpu.ts'
import { AVSM_BLOCK_MARK, avsmSettingsOf, packAvsmMaps } from './liveShadingAvsm.ts'
import { bufferOf, stepImage, type State } from './liveShadingState.ts'
import { fitAvsmResolution } from './volumetricShadow/avsmBlockPlan.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** The volumes placed in the image, as their shadows read them. */
type ShadowPlaced = readonly {
  toWorld: ArrayLike<number>
  centre: readonly number[]
  extent: readonly number[]
}[]

/** The resolution of the maps' faces: the setting's, halved where the maps keep lists of samples
 *  until their lists and blocks fit the device's largest binding. */
function shadowResolution(
  device: GPUDevice,
  settings: (field: HeterogeneousVolumeField) => number,
  lights: ReturnType<typeof shadowLightsOf>,
  adaptive: boolean,
) {
  const requested = settings('heterogeneousVolumesShadowsResolution')
  // The voxel grids' shadows are lists of samples too, whichever map they are kept in.
  const listed = adaptive || settings('heterogeneousVolumesShadowsPipeline') === 1
  return listed
    ? fitAvsmResolution(
        requested,
        lights.map((light) => light.faces),
        avsmSettingsOf(settings).maxSampleCount,
        device.limits.maxStorageBufferBindingSize,
        2 + Math.max(maxOf(lights.map((light) => light.slice)), 0),
      )
    : requested
}

/** What one image holds for the maps of the volumes' shadows: the lights that have one, the size of their faces, how to reach the
 *  uniform and the images of a light, the count of volumes built into each, and the binding of a pass that builds none. The
 *  uniforms are written here (`placed` is given in the `shadows` phase only). */
export function shadowSetup(
  held: State,
  device: GPUDevice,
  rt: WebgpuPagesRuntime,
  placed: ShadowPlaced | undefined,
  settings: (field: HeterogeneousVolumeField) => number,
  beerFormat: GPUTextureFormat,
  /** Whether the device can bind the program that builds the adaptive map for every volume placed; else the maps are the Beer maps. */
  adaptiveFits = true,
) {
  // No light has a map to make while the volumes cast no shadows (the grids of the voxel-grid pipeline are still built, `ShouldBuildVoxelGrids`).
  const lights =
    placed && settings('heterogeneousVolumesShadows')
      ? shadowLightsOf(rt.lights.store, (kind) => !!settings(shadowLightSettingOf(kind)))
      : []
  // The adaptive maps keep samples a texel: their resolution is halved until their lists and blocks fit the device's largest binding.
  const adaptive = adaptiveFits && settings('heterogeneousVolumesShadowsType') === 0
  const resolution = shadowResolution(device, settings, lights, adaptive)
  const uniformOf = (rank: number) =>
    bufferOf(
      held,
      device,
      `beer map ${rank}`,
      HV_SHADOW_BYTES,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    )
  const imageOf = (key: string, size: readonly [number, number]) =>
    stepImage(held, device, key, size, beerFormat)
  if (placed)
    writeShadowUniforms(device, lights, uniformOf, {
      resolution,
      sphere: boundingSphere(placed),
      near: settings('heterogeneousVolumesShadowsNearClippingDistance'),
      precision: adaptive ? AVSM_BLOCK_MARK : settings('heterogeneousVolumesShadowsPrecision'),
    })
  const stand: BeerBind = {
    uniform: bufferOf(held, device, 'beer map stand-in', HV_SHADOW_BYTES, GPUBufferUsage.UNIFORM),
    previous: held.scene.standBeer!.createView(),
    out: held.scene.standBeerOut.get(beerFormat)!.createView(),
  }
  const jobOf = (rank: number) =>
    bufferOf(
      held,
      device,
      `beer map pack ${rank}`,
      16,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    )
  return {
    lights,
    resolution,
    adaptive,
    uniformOf,
    imageOf,
    jobOf,
    built: new Map<number, number>(),
    stand,
  }
}

/** Packs the maps the image built into the buffer the lit passes read (`heterogeneousShadowBufferOf`); none left where there are none. */
export function packShadowMaps(
  held: State,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  precision: number,
  jobOf: (rank: number) => GPUBuffer,
) {
  if (!held.maps.length) {
    held.packedMaps = undefined
    return
  }
  held.pack ??= packResourcesOf(device)
  held.packedMaps = bufferOf(
    held,
    device,
    'beer maps packed',
    packedWordsOf(held.maps, precision) * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  )
  encodePack({
    device,
    encoder,
    resources: held.pack,
    packed: held.packedMaps,
    maps: held.maps,
    precision,
    jobOf,
  })
}

/** Packs the adaptive maps the image built into the buffer the lit passes read (`packAvsmMaps`); none left where there are none. */
export function packAdaptiveMaps(
  held: State,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  shadow: ReturnType<typeof shadowSetup>,
  settings: (field: HeterogeneousVolumeField) => number,
) {
  held.maps = []
  held.packedMaps = packAvsmMaps({
    held,
    device,
    encoder,
    settings,
    resolution: shadow.resolution,
    lights: shadow.lights,
    built: shadow.built,
    uniformOf: shadow.uniformOf,
  })
}
