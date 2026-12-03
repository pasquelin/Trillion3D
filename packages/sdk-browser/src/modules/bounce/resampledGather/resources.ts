import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { texelBytesOf } from '../../../gpu/core/textureBytes.ts'
import { FRAMES_FORMAT, LIGHT_FORMAT } from './commonWgsl.ts'
import { PARAM_SLOT, PARAM_SLOT_BYTES, RESERVOIR_VECTORS } from './params.ts'

/** The bytes of a reservoir: four `vec4f`. */
const RESERVOIR_BYTES = RESERVOIR_VECTORS * 16

/** The bytes of one pool of reservoirs over an image of `width` × `height` reduced by `factor`: two sets of each texel's. */
const poolBytesOf = (width: number, height: number, factor: number) =>
  ceilDiv(width, factor) * ceilDiv(height, factor) * RESERVOIR_BYTES * 2

/** Whether the pools of an image of `width` × `height` reduced by `factor` fit the device's largest storage buffer. */
export const reservoirPoolsFit = (
  device: GPUDevice,
  width: number,
  height: number,
  factor: number,
) => poolBytesOf(width, height, factor) <= device.limits.maxStorageBufferBindingSize

/** The light sets' textures of an image: eight of light (the upsampling's, the two of each history, the filter's) and two of frames
 *  (the histories'). */
const LIGHT_TEXTURES = 8,
  FRAMES_TEXTURES = 2

/** The bytes the gather's resources hold for an image of `width` × `height` reduced by `factor` (`createReservoirResources`): the two
 *  pools, the parameters and the light sets' textures. What the budget is asked for them, and what the view's bytes count of them. */
export const reservoirBytes = (width: number, height: number, factor: number) =>
  poolBytesOf(width, height, factor) * 2 +
  PARAM_SLOT_BYTES * PARAM_SLOT.count +
  width *
    height *
    (LIGHT_TEXTURES * texelBytesOf(LIGHT_FORMAT) + FRAMES_TEXTURES * texelBytesOf(FRAMES_FORMAT))

/** One image-sized texture of the pixel kernels. */
const textureOf = (
  device: GPUDevice,
  size: readonly [number, number],
  format: GPUTextureFormat,
  label: string,
) =>
  device.createTexture({
    label: `Trillion3D reservoir ${label}`,
    size: [...size],
    format,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })

/** The textures of a pixel's light: its colour (and, in the alpha, whether it answered), its rough specular (and the variance) and, where they are a history, the frames it holds and its depth. */
export interface LightSet {
  readonly light: GPUTextureView
  readonly rest: GPUTextureView
  readonly frames?: GPUTextureView
}

/**
 * WHAT THE RESAMPLED GATHER KEEPS between images and within one, for an image of `size` reduced by `factor`: the two pools of reservoirs (the first rays' and the spatial passes' sets; the two sets the
 * last image's history alternates between), the upsampling's pair of textures, the two sets of the accumulation (the history alternates between them) and the bilateral filter's pair, and the parameters
 * of its dispatches. Made again, the old given back, when the size or the reduction moves; the history then starts over. The pools must
 * fit the device's largest storage buffer (`reservoirPoolsFit`). What they weigh (`reservoirBytes`), as the budget admits them and the
 * view's bytes count them.
 */
export function createReservoirResources(
  device: GPUDevice,
  size: readonly [number, number],
  factor: number,
) {
  const reduced = [ceilDiv(size[0], factor), ceilDiv(size[1], factor)] as const
  const poolBytes = poolBytesOf(size[0], size[1], factor)
  const pool = (label: string) =>
    device.createBuffer({
      label: `Trillion3D reservoir pool ${label}`,
      size: poolBytes,
      usage: GPUBufferUsage.STORAGE,
    })
  const textures: GPUTexture[] = []
  const lightSet = (label: string, frames: boolean): LightSet => {
    const light = textureOf(device, size, LIGHT_FORMAT, `${label} light`)
    const rest = textureOf(device, size, LIGHT_FORMAT, `${label} rough specular`)
    textures.push(light, rest)
    if (!frames) return { light: light.createView(), rest: rest.createView() }
    const kept = textureOf(device, size, FRAMES_FORMAT, `${label} frames`)
    textures.push(kept)
    return { light: light.createView(), rest: rest.createView(), frames: kept.createView() }
  }
  const pools = [pool('rays'), pool('history')] as const
  const params = device.createBuffer({
    label: 'Trillion3D reservoir parameters',
    size: PARAM_SLOT_BYTES * PARAM_SLOT.count,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  return {
    size,
    factor,
    reduced,
    pools,
    params,
    upsampled: lightSet('upsampled', false),
    history: [lightSet('history 0', true), lightSet('history 1', true)] as const,
    filtered: lightSet('filtered', false),
    bytes: reservoirBytes(size[0], size[1], factor),
    // Each retired with its bytes: the image being encoded may still name it.
    dispose() {
      for (const buffer of pools) retire(device, buffer)
      retire(device, params)
      for (const texture of textures) retire(device, texture)
    },
  }
}
export type ReservoirResources = ReturnType<typeof createReservoirResources>
