import { BLOCK_STRIDE } from './layout.ts'
import type { SkyLightInputs } from './captureInputs.ts'

/** The inputs of a sky light capture with a clear lower hemisphere and the default air, over what a test sets of its own. */
export function skyLightInput(device: GPUDevice, own: object): SkyLightInputs {
  const view = device
    .createTexture({
      size: { width: 4, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  return {
    part: {
      light: {
        lowerHemisphereIsSolidColor: false,
        lowerHemisphereColor: [0, 0, 0],
        lowerHemisphereCoverage: 1,
      },
      quality: { skyLightAlwaysClear: false, skyLightShadowFromOpaque: false },
    },
    preExposure: 1,
    frame: 0,
    air: {
      resolved: { planetRadius: 6360, groundHeight: 0, groundPosition: [0, 0] },
      buffer: device.createBuffer({ size: BLOCK_STRIDE, usage: GPUBufferUsage.STORAGE }),
      transmittance: view,
      multiScatter: view,
      sampler: device.createSampler(),
    },
    ...own,
  } as unknown as SkyLightInputs
}
