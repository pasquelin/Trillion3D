import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const IDENTITY = new Mat(Array.from(IDENTITY_MATRIX4))
/** The last image's drawn size. */
const SIZE = [64, 32]

/** The last view, orthographic, looking along −z as this one: a world point (x, y, z) at device (x / 4 + lean · z + bx, y / 4 + by),
 *  its depth `depth` − z, so that the pixel's point, the origin, stands at the centre of texel (20, 10) — a still view's read, at rest —,
 *  or half a texel right of it where the view `moved`, read between texels. A `lean` leans the rays of that view along (−4 · lean, 0, 1):
 *  the camera turned since the last image, a point off the pixel's plane seen across it (none by default). */
export function orthoView(moved: boolean, depth: number, lean = 0) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  const m = [0.25, 0, 0, 0, 0, 0.25, 0, 0, lean, 0, -1, 0, bx, 1 - 10.5 / 16, depth, 1]
  const inverse = new Mat([...invertMatrix4(new Float64Array(16), m)])
  return { radianceViewProj: new Mat(m), radianceInverse: inverse }
}

/** What the history texels the test reads hold: one texel wherever it is read, or the texel read at `at`. */
type Held = readonly unknown[] | ((at: number[]) => readonly unknown[])

/** What a run varies beside its view: its stillness bits `word`, the lobe's bias toward a mirror `bias`, the list each history read
 *  goes to (`loads`), and the layers' motion the last image drew at the pixel (`drawn`, `frontMotion`: none read where unsaid). */
interface RunOptions {
  word?: number
  bias?: number
  loads?: number[][]
  drawn?: readonly number[]
}

/** The stand-ins every run of the reflections' accumulation takes (`temporalPixelOf`'s `scope`): the view the last image was
 *  drawn through (`last`), the history whose texels hold `held`, read as `[light (red), holds, moment, count, depth, mover,
 *  settled]` (the images in a row it stood settled, none where unsaid), a still noise, no motion of its own, and `options`. The
 *  test adds what it varies: the hit, the window. */
export function runScope(
  held: Held,
  last: object,
  { word = 0, bias = 0, loads, drawn }: RunOptions = {},
) {
  const history = {}
  const frontMotion = {}
  return {
    reflectionView: {
      traced: [1, 0, 0, 0],
      temporal: [0, 0, 0, word],
      denoise: [12, 1, 0.03, 10],
      forgetImages: imagesToForget(12),
      radiance: [...SIZE, 0, 0],
      jitter: [0, 0, 0, 0],
      slab: [0.01, 0, 1, 0],
      lobe: [0, 0, 0, bias],
      viewProj: IDENTITY,
      ...last,
    },
    historyIn: history,
    ...(drawn && { frontMotion }),
    textureLoad: (texture: object, at: number[]) => {
      if (drawn && texture === frontMotion) return [...drawn, 0, 1]
      if (texture !== history) return [0, 0, 0, 0]
      loads?.push([at[0]!, at[1]!])
      return typeof held === 'function' ? held(at) : held
    },
    reflectionDone: () => true,
    view: { preExposure: [1, 0, 0, 0], viewport: [...SIZE, 0, 0] },
    interleavedGradientNoise: () => 0.5,
    temporalOwnMotion: () => [0, 0],
    temporalOwnDepth: () => 0,
    temporalIn: {},
    historyValid: (t: number[]) => t[1]! > 0,
    texelRadiance: (t: number[]) => [t[0], 0, 0],
    historyMoment: (t: number[]) => t[2],
    historyCount: (t: number[]) => t[3],
    historySettled: (t: number[]) => t[6] ?? 0,
    historyDepth: (t: number[]) => t[4],
    reflectionDenoised: (c: number[]) => c,
    reflectionBlock: () => [1, 1],
    reflectionJitter: () => [0, 0],
  }
}

/** A hit that stands still: known, no shift, nothing of it moving by itself. */
const STILL = { known: true, shift: [0, 0, 0], moves: false }

/** The box the history is held to (`temporalWindow`): round `centre` in red, `extent` in red and `side` in the other channels, its
 *  least and most red `low` and `high` (the box's own bounds where unsaid). */
export const windowOf =
  (centre: number, extent: number, side = extent, low = centre - extent, high = centre + extent) =>
  () => ({
    centre: [centre, 0, 0],
    extent: [extent, side, side],
    low: [low, -side, -side],
    high: [high, side, side],
  })

/** The hit's stand-ins of a run (`temporalPixelOf`'s `scope`, after `runScope`): whether a history texel reflected a mover read in its
 *  sixth word (`runScope`'s order), the ray's hit 20 m on, its motion `motion` (still where unsaid), and the box the history is held to
 *  the resolved light's red, 0.5 ± 0.1. A test that draws another box names its own `temporalWindow` after it. */
export function hitScope(motion: { known: boolean; shift: number[]; moves: boolean } = STILL) {
  return {
    historyMover: (t: unknown[]) => t[5],
    freshHit: () => 20,
    temporalHitMotion: () => motion,
    temporalWindow: windowOf(0.5, 0.1),
  }
}

/** What a still true mirror at `depth` — or a lobe of `rough` — stores one image on (`temporalPixelOf`) from the history texel `texel`
 *  (`runScope`'s order): its own ray meeting the light `fresh` 20 m off, its hit still, the box its 3 × 3 draws from `fresh` up to
 *  `high`. */
function stillMirrorImage(
  texel: readonly unknown[],
  depth: number,
  fresh: number,
  high: number,
  rough = 0,
) {
  return temporalPixelOf(rough, {
    ...runScope(texel, orthoView(false, depth)),
    temporalShare: () => [fresh, 0, 0, 1],
    ...hitScope(),
    temporalWindow: windowOf(fresh, 0, 0, fresh, high),
  })
}

/** A still pixel's history image after image (`stillMirrorImage`, its box up to `high`): from the light `light`, moment `moment` and
 *  count `count` at `depth`, over `images` images, its own ray meeting `fresh`; the leftover over `fresh` it ends with and the count of
 *  each image. The images it stood settled are carried where `settles`, none otherwise. */
export function stillImages(
  start: { light: number; moment: number; count: number; depth: number },
  images: number,
  fresh: number,
  high: number,
  { rough = 0, settles = false } = {},
) {
  let { light, moment, count } = start
  let settled = 0
  const counts: number[] = []
  for (let k = 0; k < images; k++) {
    const stored = stillMirrorImage(
      [light, 1, moment, count, start.depth, false, settled],
      start.depth,
      fresh,
      high,
      rough,
    )
    ;[light, moment, count] = [stored.light[0]!, stored.moment, stored.count]
    if (settles) settled = stored.settled
    counts.push(count)
  }
  return { left: light - fresh, counts }
}

/** The images a history holds at most (`temporalMostImages`) for a lobe of `rough` traced a ray a block `block` of pixels, the image
 *  `still` or not, its light a mover's where `mover`; the setting twelve images. */
export const mostImages = (rough: number, block: number[], still = false, mover = false) =>
  shaderRun<{ temporalMostImages: (rough: number, still: boolean, mover: boolean) => number }>(
    wgslModule(REFLECTION_TEMPORAL_WGSL),
    ['temporalMostImages'],
    { reflectionView: { denoise: [12, 1, 0.03, 10] }, reflectionBlock: () => block },
  ).temporalMostImages(rough, still, mover)
