import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { CUBE_FACES } from '../../modules/sky/read/engine.ts'
import type { CubeCaptureReadSet } from './compositeWgsl.ts'
import { CAPTURE_BLOCK_WORDS, CAPTURE_DISTANCE_FORMAT } from './layout.ts'

/**
 * WHAT THE LIGHTING READS OF THE CUBE CAPTURES, held once a device: the captures module (`../../modules/cubeCaptures/capture.ts`) holds the set it made (`holdCubeCaptureRead`), and the
 * groups that bind the captures read the set held, or a stand-in of no capture — a one-texel cube, a one-texel cube of distances as far as
 * a half float holds and a block that counts none — until
 * one is held, so that every group is made whatever the scene holds.
 */
const held = new WeakMap<GPUDevice, CubeCaptureReadSet>()

/** The largest half float, 65504, as its bits: the stand-in's distance, past any box. */
const HALF_MAX_BITS = 0x7bff

/** The stand-in set of a device: no capture. */
export const noCubeCaptureRead = oncePerSharedDevice((device: GPUDevice): CubeCaptureReadSet => {
  const texture = device.createTexture({
    label: 'Trillion3D cube captures stand-in',
    size: { width: 1, height: 1, depthOrArrayLayers: CUBE_FACES },
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const distance = device.createTexture({
    label: 'Trillion3D cube capture distances stand-in',
    size: { width: 1, height: 1, depthOrArrayLayers: CUBE_FACES },
    format: CAPTURE_DISTANCE_FORMAT,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  device.queue.writeTexture(
    { texture: distance },
    new Uint16Array(CUBE_FACES).fill(HALF_MAX_BITS),
    { bytesPerRow: 2, rowsPerImage: 1 },
    { width: 1, height: 1, depthOrArrayLayers: CUBE_FACES },
  )
  const block = device.createBuffer({
    label: 'Trillion3D cube captures stand-in records',
    size: CAPTURE_BLOCK_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM,
  })
  return {
    cube: texture.createView({ dimension: 'cube-array' }),
    distance: distance.createView({ dimension: 'cube-array' }),
    distanceSampler: postSamplers(device).point,
    sampler: postSamplers(device).mipped,
    block,
  }
})

/** The set the captures of `device` hold, or the stand-in of none. */
export const cubeCaptureReadOf = (device: GPUDevice) =>
  held.get(device) ?? noCubeCaptureRead(device)

/** The captures of `device` hold `set`, or none (`undefined`). */
export function holdCubeCaptureRead(device: GPUDevice, set: CubeCaptureReadSet | undefined) {
  if (set) held.set(device, set)
  else held.delete(device)
}

/** The stand-in's cubes, which a capture module shows before its first cube array is made. */
export const cubeCaptureStandInCubes = (device: GPUDevice) => {
  const { cube, distance } = noCubeCaptureRead(device)
  return { cube, distance }
}
