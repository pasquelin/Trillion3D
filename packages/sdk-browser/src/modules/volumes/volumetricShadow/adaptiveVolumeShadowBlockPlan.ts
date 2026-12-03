import { alignUp } from '../../../../../math/src/scalar/integers.ts'
import { atlasWordsPerTexel, paddedTexels } from './volumetricShadowEncode.ts'

/** The words a block of the pack starts at a multiple of: what a storage binding's offset is aligned to (256 bytes). */
export const ADAPTIVE_VOLUME_SHADOW_BLOCK_ALIGN = 64

/** The layout of the block of an adaptive volumetric shadow map of `resolution` texels a side, `faces` and at most `maxSampleCount` samples a texel:
 *  the words of the indirection entries, where the atlas starts and the words in all. */
export function adaptiveVolumeShadowBlockLayout(
  resolution: number,
  faces: number,
  maxSampleCount: number,
) {
  const texels = paddedTexels([resolution, resolution]) * faces
  // The words of a block before its indirection entries are the header of the shadow struct, padded to the alignment.
  const atlas = alignUp(
    ADAPTIVE_VOLUME_SHADOW_BLOCK_ALIGN + texels * 4,
    ADAPTIVE_VOLUME_SHADOW_BLOCK_ALIGN,
  )
  return {
    texels,
    indirectionBytes: texels * 16,
    atlasStart: atlas,
    atlasBytes: texels * atlasWordsPerTexel(maxSampleCount) * 4,
    words: atlas + texels * atlasWordsPerTexel(maxSampleCount),
  }
}

/** The bytes the lists of a light's map take: a run of `maxSampleCount` entries of two words a texel. */
export const adaptiveVolumeShadowListBytes = (
  resolution: number,
  faces: number,
  maxSampleCount: number,
) => resolution * resolution * faces * maxSampleCount * 8

/**
 * The resolution the adaptive maps are made at: the requested one, halved while the lists of a light or the pack of all the lights' blocks
 * (`lightFaces` the faces of each light, `headerWords` the words before the first block) would not fit the largest binding the device allows.
 */
export function fitAdaptiveVolumeShadowResolution(
  requested: number,
  lightFaces: readonly number[],
  maxSampleCount: number,
  maxBytes: number,
  headerWords: number,
) {
  let resolution = requested
  const fits = (r: number) =>
    lightFaces.every(
      (faces) => adaptiveVolumeShadowListBytes(r, faces, maxSampleCount) <= maxBytes,
    ) &&
    (alignUp(headerWords, ADAPTIVE_VOLUME_SHADOW_BLOCK_ALIGN) +
      lightFaces.reduce(
        (sum, faces) => sum + adaptiveVolumeShadowBlockLayout(r, faces, maxSampleCount).words,
        0,
      )) *
      4 <=
      maxBytes
  while (resolution > 16 && !fits(resolution)) resolution = Math.floor(resolution / 2)
  return resolution
}
