/** A cube of `size` texels a face, every channel of every texel `value`. */
export const uniformCube = (size: number, value = 0.5) => ({
  size,
  texels: new Float32Array(6 * size * size * 3).fill(value),
})
