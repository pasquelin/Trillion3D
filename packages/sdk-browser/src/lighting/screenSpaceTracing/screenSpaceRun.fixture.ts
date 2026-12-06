// The screen passes run in JavaScript from their shipped text (`shaderRun`): an image of `SIDE` pixels a side, the view's
// parameters, the motion to the last image, and the reflections' temporal filter at one pixel.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { STILL, type Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { temporalWgsl } from './temporalWgsl.ts'
import { nearly } from '../../../../math/src/float/near.fixture.ts'

export type V = number[]
export const SIDE = 8
/** The pixel the tests run: its screen position is (-0.375, 0.625), the mirror of it (0.375, -0.625) is well inside the image. */
export const PIXEL = [2, 1]
export const UV = [(PIXEL[0]! + 0.5) / SIDE, (PIXEL[1]! + 0.5) / SIDE]
export const DEPTH = 0.5

export const texture = (load: (at: V) => V | number, size = [SIDE, SIDE]) => ({ size, load })
/** Whether `a` and `b` hold as many lanes, each finite and the two alike within the float tolerance (`nearly`): a lane not a
 *  number, or one more on either side, is no likeness. */
export const sameLanes = (a: V, b: V) =>
  a.length === b.length &&
  a.every((value, i) => Number.isFinite(value) && Number.isFinite(b[i]!) && nearly(value, b[i]!))
/** A plus of black with one white neighbour, right of `PIXEL`: the filtered image and a white history differ. */
export const plus = (at: V) => (at[0] === PIXEL[0]! + 1 ? [1, 1, 1, 1] : [0, 0, 0, 1])
export const sink = () => ({
  stored: [] as V[],
  store(_: V, a: V, b?: V) {
    this.stored.push(b ?? a)
  },
})

const view = (motion: Mat, extra: object = {}) => ({
  size: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
  clipToPrevClip: motion,
  prevClipToWorld: motion,
  clipToWorld: STILL,
  previous: [0.5, -0.5, 0.5, 0.5],
  tiles: [0, 0, 0, 0],
  temporal: [0, 0, 1, 0],
  blur: [1, 0, 1, 0],
  frame: [0, 0, 0, 0],
  depth: [0, 1, 1, 0],
  pixelRadius: [0.01, 0, 0, 0],
  sky: [0, 1, 0, 0],
  camera: [0, 0, 0, 1],
  ...extra,
})

/** The view under the camera's `motion` to the last image (its parameters overridden by `extra`), every pixel's vector word
 *  `word`, its depth `DEPTH`. */
export const scope = (motion: Mat, word: number, extra: object = {}) => ({
  ssView: view(motion, extra),
  colorVectors: texture(() => [word, 0, 0, 0]),
  hizOpaqueDepth: () => DEPTH,
})

/** The reflections' temporal filter's result at `PIXEL` in the view `at`, the new reflections `color` at each pixel, the history
 *  `history` everywhere; stored as it is, not rounded. */
export function temporalFiltered(at: ReturnType<typeof scope>, color: (pixel: V) => V, history: V) {
  const out = sink()
  const { temporalCompute } = shaderRun<{ temporalCompute: (id: V) => void }>(
    temporalWgsl(),
    ['temporalCompute'],
    {
      ...at,
      colorImage: texture(color),
      historyImage: texture(() => history),
      temporalOut: out,
      ditherFloat: (rgb: V) => rgb,
      frameRandom: () => [0, 0],
    },
  )
  temporalCompute([...PIXEL, 0])
  return out.stored[0]!
}
