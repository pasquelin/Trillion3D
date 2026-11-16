import {
  readHeterogeneousVolumeSetting,
  type HeterogeneousVolumeField,
} from '../../../../sdk-core/src/contracts/heterogeneousVolumeOptions.ts'
import type { ResolvedHeterogeneousVolume } from '../../../../sdk-core/src/scene/heterogeneousVolume/contracts.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { packVolume } from './liveShadingPack.ts'
import { HV_ALL_LIGHTS } from './liveShadingPack.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
/**
 * THE RESOURCES OF THE LIVE SHADING: the buffer of a volume's data (`HvVolume`, `liveShadingWgsl.ts`),
 * the size of its lighting cache, the cache itself, and the downsampled image.
 */

/**
 * The voxels of the lighting cache of a volume of `resolution` voxels: the resolution over the
 * downsample factor — the override when it is above 0, else the volume's own (`lightingDownsample`)
 * —, held to 1 up to 1024, 1024 and 512 a side (`GetLightingCacheResolution`,
 * `HeterogeneousVolumes.cpp:889-901`); the volume's own factor is made coarser by the level of detail's (`lodFactor`, `volumeLod.ts`), the whole
 * held to 1/8 or more. Written into `out`, which a frame holds, making nothing.
 */
export function lightingCacheResolution(
  resolution: readonly [number, number, number],
  override: number,
  lightingDownsample: number,
  lodFactor = 1,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
  const factor = Math.max(override > 0 ? override : lightingDownsample * lodFactor, 0.125)
  out[0] = clamp(Math.trunc(resolution[0] / factor), 1, 1024)
  out[1] = clamp(Math.trunc(resolution[1] / factor), 1, 1024)
  out[2] = clamp(Math.trunc(resolution[2] / factor), 1, 512)
  return out
}

/** The settings that replace each axis of a volume's resolution (`volumeResolutionOf`). */
const RESOLUTION_AXES = [
  'heterogeneousVolumesVolumeResolutionX',
  'heterogeneousVolumesVolumeResolutionY',
  'heterogeneousVolumesVolumeResolutionZ',
] as const

/** The resolution a volume is baked, lit and occluded at: its own, an axis replaced by the setting where above 0, each held to 1 up to 1024
 *  (`GetVolumeResolution`, `HeterogeneousVolumes.cpp:594-612`). Written into `out`, which a frame holds, making nothing. */
export function volumeResolutionOf(
  resolution: readonly [number, number, number],
  settings: (field: HeterogeneousVolumeField) => number,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
  for (let axis = 0; axis < 3; axis++) {
    const set = settings(RESOLUTION_AXES[axis])
    out[axis] = clamp(set > 0 ? set : resolution[axis], 1, 1024)
  }
  return out
}

/** The size of the image of the volumes at `factor` times fewer pixels a side (`GetDownsampledResolution`). */
export const downsampledSize = (size: readonly [number, number], factor: number) =>
  [ceilDiv(size[0], factor), ceilDiv(size[1], factor)] as const

/**
 * The lighting cache: a 3D texture of half floats, one level (the reference allocates mips and reads
 * level 0 alone, `RayMarchSingleScattering`: `SampleLightingCache(uvw, 0)`), written by the cache pass and read, filtered, by the march. The reference holds it in 11, 11 and
 * 10 bits (four half floats on Metal); a storage texture cannot hold that format here, so it is four
 * half floats everywhere.
 */
function createLightingCache(
  device: GPUDevice,
  resolution: readonly [number, number, number],
  label: string,
  mips: number,
) {
  return device.createTexture({
    label,
    dimension: '3d',
    mipLevelCount: mips,
    size: [...resolution],
    format: 'rgba16float',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
}

/** The lighting cache of `size` and `mips` levels held under the role `key`, made again where its
 *  size or levels changed, the one before retired (the image being encoded may still name it).
 *  Asked again at its size, it makes nothing. */
export function heldLightingCache(
  caches: Map<string, GPUTexture>,
  device: GPUDevice,
  key: string,
  size: readonly [number, number, number],
  label: string,
  mips = 1,
) {
  let texture = caches.get(key)
  if (
    texture?.width === size[0] &&
    texture.height === size[1] &&
    texture.depthOrArrayLayers === size[2] &&
    texture.mipLevelCount === mips
  )
    return texture
  if (texture) retire(device, texture)
  caches.set(key, (texture = createLightingCache(device, size, label, mips)))
  return texture
}

/** The image of the volumes: radiance in rgb, the transmittance in alpha. */
export function createVolumeImage(
  device: GPUDevice,
  size: readonly [number, number],
  label: string,
  format: GPUTextureFormat = 'rgba16float',
) {
  return device.createTexture({
    label,
    size: [...size],
    format,
    usage:
      GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
  })
}

/** What the words of a volume's uniform are made of, apart from the pass: the settings, the volume and where it is. */
export interface VolumeWordsInputs {
  settings: (field: Parameters<typeof readHeterogeneousVolumeSetting>[1]) => number
  volume: ResolvedHeterogeneousVolume
  toWorld: ArrayLike<number>
  toLocal: ArrayLike<number>
  centre: [number, number, number]
  extent: [number, number, number]
  entry: { resolution: readonly [number, number, number] }
  cacheSize: readonly [number, number, number]
  mode: number
  fogMode: number
  indirectMode: number
  ambientOcclusion: boolean
  holdout: boolean
  existence: boolean
  cameraMap: boolean
  /** Whether the passes read the volume's baked textures in place of its material (`heterogeneousVolumesPreshading`). */
  baked?: boolean
  /** Whether the march walks the hierarchy of boxes built over the sparse voxels. */
  boxes?: boolean
  /** The factor the level of detail makes the march's steps longer by. */
  lodFactor?: number
}

/** The uniform of a volume for the pass of `light`: the last pass applies the emission and the transmittance, a build of a shadow map
 *  steps by its own size (`Shadows.StepSize`) and the others by the shadow rays'. */
export function volumeWords(c: VolumeWordsInputs, light: number, last: boolean, build: boolean) {
  const { settings, volume, mode } = c
  return packVolume({
    localToWorld: Array.from(c.toWorld),
    worldToLocal: Array.from(c.toLocal),
    boundsOrigin: c.centre,
    boundsExtent: c.extent,
    resolution: c.entry.resolution,
    lightKinds:
      (settings('heterogeneousVolumesLightDirectional') ? 1 : 0) |
      (settings('heterogeneousVolumesLightPoint') ? 2 : 0) |
      (settings('heterogeneousVolumesLightSpot') ? 4 : 0) |
      (settings('heterogeneousVolumesLightRect') ? 8 : 0),
    heightFog: !!settings('heterogeneousVolumesHeightFog'),
    volumetricFog: !!settings('heterogeneousVolumesVolumetricFog'),
    cacheResolution: c.cacheSize,
    shadowBiasFactor: volume.shadowBiasFactor,
    step: [
      settings('heterogeneousVolumesStepSize'),
      volume.stepFactor * (c.lodFactor ?? 1),
      build
        ? settings('heterogeneousVolumesShadowsStepSize')
        : settings('heterogeneousVolumesShadowStepSize'),
      build ? 1 : volume.shadowStepFactor * (c.lodFactor ?? 1),
    ],
    limits: [
      settings('heterogeneousVolumesMaxTraceDistance'),
      settings('heterogeneousVolumesMaxShadowTraceDistance'),
      settings('heterogeneousVolumesMaxStepCount'),
      settings('heterogeneousVolumesJitter') ? 1 : 0,
    ],
    flags: [last ? 1 : 0, 1, mode, c.fogMode],
    lightRank: mode === 1 ? light : HV_ALL_LIGHTS,
    indirectMode: c.indirectMode,
    indirectFactor: settings('heterogeneousVolumesIndirectLighting'),
    ambientOcclusion: c.ambientOcclusion,
    holdout: c.holdout,
    existence: c.existence,
    cameraMap: c.cameraMap,
    baked: c.baked,
    boxes: c.boxes,
    bakedMip: settings('heterogeneousVolumesPreshadingMipLevel'),
  })
}
