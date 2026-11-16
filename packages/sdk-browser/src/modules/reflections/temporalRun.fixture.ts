import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
/** The last image's drawn size. */
const SIZE = [64, 32]

/** The last view, orthographic, looking along −z as this one: a world point (x, y, z) at device (x / 4 + bx, y / 4 + by), its
 *  depth `depth` − z, so that the pixel's point, the origin, stands at the centre of texel (20, 10) — a still view's read, at rest —,
 *  or half a texel right of it where the view `moved`, read between texels. */
export function orthoView(moved: boolean, depth: number) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  const m = [0.25, 0, 0, 0, 0, 0.25, 0, 0, 0, 0, -1, 0, bx, 1 - 10.5 / 16, depth, 1]
  const inverse = new Mat([...invertMatrix4(new Float64Array(16), m)])
  return { radianceViewProj: new Mat(m), radianceInverse: inverse }
}

/** The stand-ins every run of the reflections' accumulation takes (`temporalPixelOf`'s `scope`): the view the last image was
 *  drawn through (`last`, its stillness bits `word`, the lobe's bias toward a mirror `bias`), the history the texels of which
 *  the test loads (`history`), a still noise, no motion of its own, and the history's texels read as `[light (red), holds,
 *  moment, count, depth, mover, settled]` (the images in a row it stood settled, none where unsaid). The test adds what it
 *  varies: the loads, the hit, the window. */
export function runScope(history: object, last: object, word = 0, bias = 0) {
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

/** The hit's stand-ins of a run (`temporalPixelOf`'s `scope`, after `runScope`): whether a history texel reflected a mover read in its
 *  sixth word (`runScope`'s order), the ray's hit 20 m on, its motion `motion` (still where unsaid), and the box the history is held to
 *  the resolved light's red, 0.5 ± 0.1. A test that draws another box names its own `temporalWindow` after it. */
export function hitScope(motion: { known: boolean; shift: number[]; moves: boolean } = STILL) {
  return {
    historyMover: (t: unknown[]) => t[5],
    freshHit: () => 20,
    temporalHitMotion: () => motion,
    temporalWindow: () => ({
      centre: [0.5, 0, 0],
      extent: [0.1, 0.1, 0.1],
      low: [0.4, -0.1, -0.1],
      high: [0.6, 0.1, 0.1],
    }),
  }
}

/** What a still true mirror at `depth` — or a lobe of `rough` — stores one image on (`temporalPixelOf`) from the history texel `texel`
 *  (`runScope`'s order): its own ray meeting the light `fresh` 20 m off, its hit still, the box its 3 × 3 draws from `fresh` up to
 *  `high`. */
export function stillMirrorImage(
  texel: readonly unknown[],
  depth: number,
  fresh: number,
  high: number,
  rough = 0,
) {
  const history = {}
  return temporalPixelOf(rough, {
    ...runScope(history, orthoView(false, depth)),
    temporalShare: () => [fresh, 0, 0, 1],
    textureLoad: (texture: object) => (texture === history ? texel : [0, 0, 0, 0]),
    ...hitScope(),
    temporalWindow: () => ({
      centre: [fresh, 0, 0],
      extent: [0, 0, 0],
      low: [fresh, 0, 0],
      high: [high, 0, 0],
    }),
  })
}
