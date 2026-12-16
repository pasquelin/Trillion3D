import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { standInBuffer, standInTexture } from '../../gpu/core/standIns.ts'

/**
 * THE AIR OF A SCENE WITH NO ATMOSPHERE, as the clouds and the sky meshes' capture read it: what a program that binds the air's
 * tables finds where the scene has none. The transmittance table is white (the light reaches the
 * medium whole), the multiple-scattering table and the buffer of the haze's volumes are empty, the
 * sampler is the tables'. The lights' share of it is the light buffer's own (`packAtmosphere`, the
 * lights of the air with no air); its frame, written at each image, is the session's
 * (`writeAirlessFrame`).
 *
 * Stand-ins every session binds alike and none writes: made once in the device's tenure
 * (`oncePerSharedDevice`), which destroys them at its end; a scene with neither clouds nor sky meshes
 * never asks them.
 */
export interface AirlessAir {
  readonly transmittance: GPUTextureView
  readonly multiScatter: GPUTextureView
  readonly sampler: GPUSampler
  /** The haze's volumes: none is read, there is no haze. */
  readonly volumes: GPUBuffer
}

/** The bytes of the volumes' stand-in: one `vec2u`. */
const VOLUMES_BYTES = 8

export const airlessAirOf = oncePerSharedDevice((device: GPUDevice): AirlessAir => {
  const white = standInTexture(device, 'Trillion3D no air transmittance', 'rgba8unorm', {
    fill: 255,
  })
  const none = standInTexture(device, 'Trillion3D no air scattering', 'rgba8unorm')
  return {
    transmittance: white.createView(),
    multiScatter: none.createView(),
    sampler: postSamplers(device).clamped,
    volumes: standInBuffer(
      device,
      'Trillion3D no air volumes',
      VOLUMES_BYTES,
      GPUBufferUsage.STORAGE,
    ),
  }
})
