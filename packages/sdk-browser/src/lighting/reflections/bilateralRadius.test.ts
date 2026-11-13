// The radius of the reflections' last filter (`bilateralRadius`, run in JavaScript by `shaderRun`): the footprint on the screen of
// the lobe a pixel traces, held to the setting's radius, a pixel at least while the pixel's history is young, none for a true mirror.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_BILATERAL_WGSL, REFLECTION_FILTER_RADIUS_WGSL } from './bilateralWgsl.ts'

/** A perspective and an orthographic projection whose pixel is a millimetre wide, at a unit depth for the first. */
const PERSPECTIVE = [0.001, 0, 0, 1]
const ORTHOGRAPHIC = [0.001, 0, 0, 0]

/** The hits the radii below read. */
const hitsRead: number[] = []
/** The radius of the pixel (32, 16), 10 m deep, whose lobe has the roughness `rough` and whose ray met the scene `hit` metres on,
 *  `young` whether its history is, under the projection `slab`, the setting's radius 8. */
const radius = (rough: number, hit: number, young: boolean, slab = PERSPECTIVE) =>
  shaderRun<{
    bilateralRadius: (coord: number[], own: object, depth: number, young: boolean) => number
  }>(wgslModule(REFLECTION_BILATERAL_WGSL), ['bilateralRadius'], {
    reflectionView: { slab, spread: [8, 8, 0, 2] },
    temporalIn: {},
    textureLoad: () => [0, 0],
    freshHit: () => (hitsRead.push(hit), hit),
  }).bilateralRadius([32, 16], { top: rough }, 10, young)
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} against ${b}`)

test('the radius is the lobe’s footprint on the screen: the hit’s distance times 3 r² over a pixel at the depth plus the hit’s distance, held to the setting’s radius', () => {
  // A roughness of 0.05: 3 · 0.0025 = 0.0075 m across a metre on; 10 m on, 0.075 m, over a pixel 20 m away, 0.02 m: 3.75 pixels.
  near(radius(0.05, 10, false), 3.75, 'perspective')
  // Under an orthographic projection a pixel is a millimetre wherever the reflection lies: 0.1 · 0.0075 / 0.001.
  near(radius(0.05, 0.1, false, ORTHOGRAPHIC), 0.75, 'orthographic')
  // A rough lobe whose ray went far spans hundreds of pixels: the setting's 8.
  near(radius(0.5, 1000, false), 8, 'held to the setting')
})

test('a young history is filtered over a pixel at least, a true mirror over none', () => {
  near(radius(0.05, 0.1, true, ORTHOGRAPHIC), 1, 'a lobe of 0.75 pixel')
  near(radius(0.05, 10, true), 3.75, 'a footprint past a pixel')
  near(radius(0, 20, true), 0, 'a young mirror')
  near(radius(0, 20, false), 0, 'a settled mirror')
  // A mirror reads no hit, even under an orthographic projection, where a lobe's footprint has no bound.
  hitsRead.length = 0
  near(radius(0, 20, true, ORTHOGRAPHIC), 0, 'an orthographic mirror')
  assert.equal(hitsRead.length, 0)
})

test('one rule of a last filter’s radius, the reflections’ and the traced translucency’s: a lobe’s term, a pixel at least while young, the setting’s at most, none for a true mirror', () => {
  const { reflectionFilterRadius } = shaderRun<{
    reflectionFilterRadius: (lobe: number, rough: number, young: boolean) => number
  }>(wgslModule(REFLECTION_FILTER_RADIUS_WGSL), ['reflectionFilterRadius'], {
    reflectionView: { spread: [8, 8, 0, 2] },
  })
  assert.equal(reflectionFilterRadius(0.3, 0.01, false), 0.3, 'its lobe’s, settled')
  assert.equal(reflectionFilterRadius(0.3, 0.01, true), 1, 'a pixel, young')
  assert.equal(reflectionFilterRadius(20, 0.3, true), 8, 'the setting’s at most')
  assert.equal(reflectionFilterRadius(20, 0, true), 0, 'a true mirror')
})
