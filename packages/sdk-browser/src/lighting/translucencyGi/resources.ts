import { gpuAllocator } from '../../gpu/core/resourceAllocator.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import {
  TRANSLUCENCY_GI_FRAME,
  TRANSLUCENCY_GI_VOLUME_FORMAT,
  traceExtent,
  translucencyGiVolumeFormat,
  volumeExtent,
  type TranslucencyGiGrid,
} from './layout.ts'

/** What a view holds of the volume at the size of a grid: the frame's uniform, the textures of the cones' light (the trace writes one, the
 *  filter's passes take turns between the two), the two volumes the surfaces read, each the ambient and the directional light stacked, that take turns (the one written is the next image's history) and the
 *  fog's volume, this image's light before its history and its intensity. */
export interface GiResources {
  /** What the textures were made for: the grid's cells, the cones a cell side and the cones' format (`coneFormat`). */
  readonly x: number
  readonly y: number
  readonly z: number
  readonly tracing: number
  /** The format of the cones' light (`translucencyGiConeFormat`). */
  readonly coneFormat: GPUTextureFormat
  readonly frame: GPUBuffer
  readonly cones: readonly [GPUTextureView, GPUTextureView]
  readonly volumes: readonly [GPUTextureView, GPUTextureView]
  readonly fogVolume: GPUTextureView
  readonly bytes: number
  /** Destroys the textures and the buffer at once: given back through `retireDisposable`, which
   *  retires them whole with the image that may still name them, their bytes declared. */
  dispose(): void
}

/** Whether `resources` are those a grid and `tracing` cones a cell side of light in the format `coneFormat` ask for: compared as
 *  numbers, nothing built. */
export const resourcesFit = (
  resources: GiResources,
  grid: TranslucencyGiGrid,
  tracing: number,
  coneFormat: GPUTextureFormat,
) =>
  resources.x === grid.x &&
  resources.y === grid.y &&
  resources.z === grid.z &&
  resources.tracing === tracing &&
  resources.coneFormat === coneFormat

/** The resources for a grid and `tracing` cones a cell side, their light in the format `coneFormat`. */
export function createGiResources(
  device: GPUDevice,
  grid: TranslucencyGiGrid,
  tracing: number,
  coneFormat: GPUTextureFormat,
): GiResources {
  const a = gpuAllocator(device, 'Trillion3D translucency GI')
  const cone = (name: string) =>
    a.texture(name, traceExtent(grid, tracing), coneFormat, { dimension: '3d' })
  const volumeFormat = translucencyGiVolumeFormat(coneFormat, device.features)
  const volume = (name: string) =>
    a.texture(name, volumeExtent(grid), volumeFormat, { dimension: '3d' })
  const resources = {
    x: grid.x,
    y: grid.y,
    z: grid.z,
    tracing,
    coneFormat,
    frame: a.buffer('frame', TRANSLUCENCY_GI_FRAME.words, 'uniform'),
    cones: [cone('cones 0'), cone('cones 1')] as const,
    volumes: [volume('volume 0'), volume('volume 1')] as const,
    fogVolume: a.texture('fog volume', volumeExtent(grid), TRANSLUCENCY_GI_VOLUME_FORMAT, {
      dimension: '3d',
    }),
    bytes: a.bytes(),
    dispose: () => a.destroy(),
  }
  return resources
}

/** The sampler the volume is read through, by the surfaces and by the integration's history: trilinear, the edge held. */
export const giSampler = oncePerDevice((device: GPUDevice) =>
  device.createSampler({
    label: 'Trillion3D translucency GI sampler',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
    addressModeW: 'clamp-to-edge',
  }),
)
