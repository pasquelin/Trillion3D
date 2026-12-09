import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'

/** An engine texture record with the default sampling — clamped, linear, mipmapped, one tap, no
 *  UV transform —, `fields` written over it. */
export const textureRecord = (fields: Partial<Texture> = {}) =>
  ({
    wrapS: 'clamp',
    wrapT: 'clamp',
    magFilter: 'linear',
    minFilter: 'linearMipLinear',
    anisotropy: 1,
    transform: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    ...fields,
  }) as Texture
