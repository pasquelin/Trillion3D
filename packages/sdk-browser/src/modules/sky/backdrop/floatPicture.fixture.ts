import { texture } from '../../../materials/live/index.ts'

/** A picture of `width` × `height` black texels in 32-bit floats. */
export const floatPicture = (width = 4, height = 2) =>
  texture.data(new Float32Array(width * height * 4), width, height, 'rgba32f')
