import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'

/**
 * The sampler a backdrop's picture is read with, in the image behind the surfaces and by the sky
 * light's copy of it: trilinear, repeating around the horizon, clamped at the poles, sharp at a slant
 * (the rows near a pole are read along their length). Once a device.
 */
export const backdropSampler = oncePerDevice((device: GPUDevice) =>
  device.createSampler({
    label: 'Trillion3D backdrop',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'clamp-to-edge',
    maxAnisotropy: 8,
  }),
)
