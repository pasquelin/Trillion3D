// The radius of the reflections' last filter (`bilateralRadius`, run in JavaScript by `shaderRun`): the footprint on the screen of
// the lobe a pixel traces, held to the setting's radius, while the pixel's history is young the young reach if wider — the setting's
// radius over √(images + 1), gone once the history holds its images —, none for a true mirror.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  BILATERAL_HIT_NOISY_LIT,
  REFLECTION_BILATERAL_WGSL,
  REFLECTION_YOUNG_FILTER_WGSL,
} from './bilateralWgsl.ts'
import { HIT_LIGHT, hitLightWord } from '../../lighting/rays/hit/constants.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'

/** The hit shading's mode, its shadow mode and bounces set by each test. */
const MODE = {
  shadowMode: 0,
  direct: true,
  skylight: false,
  forceOpaque: false,
  captures: false,
  translucencyMode: 0,
  bounces: 1,
  refractions: 0,
}

/** A perspective and an orthographic projection whose pixel is a millimetre wide, at a unit depth for the first. */
const PERSPECTIVE = [0.001, 0, 0, 1]
const ORTHOGRAPHIC = [0.001, 0, 0, 0]

/** The hits the radii below read. */
const hitsRead: number[] = []
/** The radius of the pixel (32, 16), 10 m deep, whose lobe has the roughness `rough` and whose ray met the scene `hit` metres on,
 *  its history of `frames` images, young (half way to the images its law holds) where `young`, under the projection `slab`, the
 *  setting's radius 8; its resolved hit not read before (`bilateralShare`'s negative). */
const radius = (
  rough: number,
  hit: number,
  young: boolean,
  slab = PERSPECTIVE,
  frames = 3,
  lit = [0, 0],
) =>
  shaderRun<{
    bilateralRadius: (
      coord: number[],
      own: object,
      depth: number,
      share: number,
      frames: number,
      hit: number,
    ) => number
  }>(wgslModule(REFLECTION_BILATERAL_WGSL, BILATERAL_HIT_NOISY_LIT), ['bilateralRadius'], {
    // The hit shading's switches and mode word (`translucent.zw`): none by default.
    reflectionView: { slab, spread: [8, 8, 0, 2], translucent: [0, 0, ...lit] },
    temporalIn: {},
    textureLoad: () => [0, 0],
    freshHit: () => (hitsRead.push(hit), hit),
  }).bilateralRadius([32, 16], { top: rough }, 10, young ? 0.5 : 0, frames, -1)

test('the radius is the lobe’s footprint on the screen: the hit’s distance times 3 r² over a pixel at the depth plus the hit’s distance, held to the setting’s radius', () => {
  // A roughness of 0.05: 3 · 0.0025 = 0.0075 m across a metre on; 10 m on, 0.075 m, over a pixel 20 m away, 0.02 m: 3.75 pixels.
  near(radius(0.05, 10, false), 3.75, 'perspective', 1e-6)
  // Under an orthographic projection a pixel is a millimetre wherever the reflection lies: 0.1 · 0.0075 / 0.001.
  near(radius(0.05, 0.1, false, ORTHOGRAPHIC), 0.75, 'orthographic', 1e-6)
  // A rough lobe whose ray went far spans hundreds of pixels: the setting's 8.
  near(radius(0.5, 1000, false), 8, 'held to the setting', 1e-6)
})

test('a young history is filtered over the setting’s radius over √(images + 1) at least, a true mirror over none', () => {
  // Three images: 8 / 2 = 4 pixels, past a lobe of 0.75 pixel and of 3.75; at none, the setting's whole.
  near(radius(0.05, 0.1, true, ORTHOGRAPHIC), 4, 'a lobe of 0.75 pixel', 1e-6)
  near(radius(0.05, 10, true), 4, 'a footprint of 3.75 pixels', 1e-6)
  near(radius(0.05, 10, true, PERSPECTIVE, 0), 8, 'no image yet', 1e-6)
  near(radius(0.5, 1000, true, PERSPECTIVE, 0), 8, 'held to the setting', 1e-6)
  near(radius(0, 20, true), 0, 'a young mirror', 1e-6)
  near(radius(0, 20, false), 0, 'a settled mirror', 1e-6)
  // A mirror reads no hit, even under an orthographic projection, where a lobe's footprint has no bound.
  hitsRead.length = 0
  near(radius(0, 20, true, ORTHOGRAPHIC), 0, 'an orthographic mirror', 1e-6)
  assert.equal(hitsRead.length, 0)
})

test('a true mirror whose hit’s light draws on the image’s noise — soft shadows, paths past a bounce — is filtered while young as any lobe; lit hard and once, it keeps its one ray', () => {
  const on = HIT_LIGHT.on
  const soft = hitLightWord({ ...MODE, shadowMode: 2 })
  const paths = hitLightWord({ ...MODE, shadowMode: 1, bounces: 2 })
  const hard = hitLightWord({ ...MODE, shadowMode: 1, bounces: 1 })
  near(radius(0, 20, true, PERSPECTIVE, 3, [on, soft]), 4, 'soft shadows: 8 / √4', 1e-6)
  near(radius(0, 20, true, PERSPECTIVE, 3, [on, paths]), 4, 'paths', 1e-6)
  near(radius(0, 20, true, PERSPECTIVE, 3, [on, hard]), 0, 'hard shadows, one bounce', 1e-6)
  near(radius(0, 20, true, PERSPECTIVE, 3, [0, soft]), 0, 'the hit shading off', 1e-6)
  near(radius(0, 20, false, PERSPECTIVE, 3, [on, soft]), 0, 'settled', 1e-6)
})

test('one law of a last filter’s young history, the reflections’ and the traced translucency’s: its share young against the images its law holds, its radius and its taps by its images', () => {
  const law = shaderRun<{
    reflectionYoungShare: (frames: number, law: number, noisy: boolean) => number
    reflectionFilterRadius: (lobe: number, exact: boolean, share: number, frames: number) => number
    reflectionFilterTaps: (share: number, frames: number) => number
  }>(
    wgslModule(REFLECTION_YOUNG_FILTER_WGSL),
    ['reflectionYoungShare', 'reflectionFilterRadius', 'reflectionFilterTaps'],
    { reflectionView: { spread: [8, 8, 0, 2], denoise: [12, 1, 0.03, 10], taps: [5, 4, 1024, 0] } },
  )
  // A law of six images, a noisy history: young at one minus its images over six, none from six on.
  for (const frames of [0, 1, 2, 3, 4, 5])
    near(law.reflectionYoungShare(frames, 6, true), 1 - frames / 6, `${frames}`, 1e-6)
  assert.equal(law.reflectionYoungShare(6, 6, true), 0)
  assert.equal(law.reflectionYoungShare(11, 12, true), 1 - 11 / 12, 'twelve')
  near(law.reflectionYoungShare(1, 2, true), 0.5, 'a true mirror’s two', 1e-6)
  // The radius: the lobe's term, the young reach if wider while young, the setting's at most, none for an exact answer.
  assert.equal(law.reflectionFilterRadius(0.3, false, 0, 12), 0.3, 'its lobe’s, settled')
  near(law.reflectionFilterRadius(0.3, false, 0.5, 3), 4, 'young, three images: 8 / √4', 1e-6)
  assert.equal(law.reflectionFilterRadius(20, false, 0.5, 0), 8, 'the setting’s at most')
  assert.equal(law.reflectionFilterRadius(20, true, 1, 0), 0, 'an exact answer')
  // The taps: the setting's four, eight at no image, ⌈8 / 1.5⌉ = 6 at half an image, four from one on.
  const taps = [
    [0, 0],
    [1, 0],
    [0.9, 0.5],
    [0.5, 1],
  ].map(([share, frames]) => law.reflectionFilterTaps(share!, frames!))
  assert.deepEqual(taps, [4, 8, 6, 4])
})
