import { clamp } from '../../../../math/src/scalar/reals.ts'

/** The history's side and the render grid's: one workgroup of the plain program, ratio one. */
export const SIDE = 8

/** A texture of the grid whose texel at column `x` is `fill(x)`: its texels, a load, a store, and a sample at the texel a
 *  coordinate falls in — the history is read at a texel's centre, where the Catmull-Rom's other taps weigh none. */
export const gridTexture = (fill: (x: number) => number[]) => {
  const texels = Array.from({ length: SIDE * SIDE }, (_, i) => [...fill(i % SIDE)])
  const at = (p: number[]) => {
    const [x, y] = p.map((v) => clamp(v, 0, SIDE - 1))
    return texels[y * SIDE + x]
  }
  return {
    texels,
    size: [SIDE, SIDE],
    load: (p: number[]) => at(p),
    sample: (uv: number[]) => at(uv.map((u) => Math.floor(u * SIDE))),
    store: (p: number[], value: number[]) => void (texels[p[1] * SIDE + p[0]] = [...value]),
  }
}
