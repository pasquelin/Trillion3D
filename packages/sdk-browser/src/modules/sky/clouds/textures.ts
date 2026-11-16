import { createLightningVolume } from './lightning.ts'
import { createGlobalMask } from './mask.ts'
import { createNoiseVolume } from './noiseVolume.ts'
import { createLayoutPattern } from './pattern.ts'
import { createHeightProfile } from './profile.ts'

/**
 * THE CLOUD MATERIAL'S TEXTURES, made once when the clouds part starts: the noise volume (3D, 128
 * texels a side, `rgba8unorm-srgb`), the layout pattern (1024², `rgba16float`), the height profile
 * (256²), the global mask (1024²) and the lightning volume (3D, 64 texels a side), all `rgba16float`
 * but the noise volume. Each has the mip chain its import setting names: the pattern the first blur
 * (`mipsWgsl.ts`), the profile, the mask and the lightning volume the average of the group's filter,
 * the noise volume none (level 0 alone).
 */

/** The one sampler the material reads every cloud texture through: repeating on u, v and w, the
 *  world group's anisotropic filter (a linear filter, the level between two levels blended), taking
 *  at most `maxAnisotropy` samples along the footprint's long side (`textureMaxAnisotropy`), its
 *  level range open. The reads that name a level (the noise, the profile, the lightning volume's
 *  fill) take it as it is; the pattern, the mask and the lightning volume's core take the level of the
 *  screen footprint of the ray's sample (`cloudMaterialAt`). */
export const cloudSampler = (maxAnisotropy: number): GPUSamplerDescriptor => ({
  label: 'Trillion3D cloud textures',
  magFilter: 'linear',
  minFilter: 'linear',
  mipmapFilter: 'linear',
  addressModeU: 'repeat',
  addressModeV: 'repeat',
  addressModeW: 'repeat',
  maxAnisotropy,
})

/** The five textures, made. Each is handed to `landed` as it is made, before the others: the
 *  caller owns it from then on and gives it back, the textures already made included where the
 *  material is let go while the others are still made or one failed (a file that does not arrive or
 *  is of another size), whose first failure is thrown. */
export async function createCloudTextures(
  device: GPUDevice,
  landed: (texture: GPUTexture) => void,
) {
  const handed = (texture: GPUTexture) => (landed(texture), texture)
  const made = await Promise.allSettled([
    createNoiseVolume(device).then(handed),
    createLayoutPattern(device).then(handed),
    createHeightProfile(device).then(handed),
    createGlobalMask(device).then(handed),
    createLightningVolume(device).then(handed),
  ])
  const textures = made.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  if (textures.length < made.length)
    throw made.find((result) => result.status === 'rejected')?.reason
  const [noise, pattern, profile, mask, lightning] = textures
  return { noise, pattern, profile, mask, lightning }
}
