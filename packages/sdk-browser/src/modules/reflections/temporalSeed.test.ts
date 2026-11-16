// A restarted history's noise (`temporalRaysSpread`, `temporalPixel`, run in JavaScript by `shaderRun`), #1598: where a mover uncovers a
// rough strip, its pixels restart; seeded with their light alone, their spread none, their history was held at rest within the window's
// extent alone, which the centre of pixels sharing their rays swings past at every image — clamped by more than the extent, its trust a
// quarter, its count held at 4 / 3 and its moment learning nothing of its noise: a grain about a second long behind every place a mover
// left. A restart's moment now holds the spread of the rays round it, each block's own ray, weighed on the pixel's surface.
// Mutants, each red here: in `temporalWgsl.ts`, `moment+=temporalRaysSpread(coord,layer,P,top.w)*saturate(top.w/REFLECTION_MIRROR_ROUGHNESS);`
// as `moment+=0.0;`; `else if(top.w>0.0){` as `else if(true){`; in `temporalWindowWgsl.ts`, `let w=reflectionNeighbourEdge(` as
// `let w=1.0+0.0*reflectionNeighbourEdge(`; `if(!freshValid(t)){continue;}` removed. The last test pins the last filter's law the seed
// feeds (green before: a history of no image is filtered whole whatever its spread).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { hitScope, orthoView, runScope } from '../../lighting/reflections/temporalRun.fixture.ts'
import { filtered, history } from './bilateralTop.fixture.ts'

type Vec2 = [number, number]
/** A ray of one of the 3 × 3 blocks round the pixel: its light (its red, the luminance), whether its block traced, how far its picked
 *  pixel lies off the pixel's plane, its normal. */
type Ray = { light: number; traced?: boolean; off?: number; normal?: number[] }

const FRESH = {}
/** The spread the rays `rays` (row by row, the pixel's own block (10, 5) at the centre, blocks of 2 × 2) tell the pixel (20, 10) of a
 *  plate 10 m off facing the eye, a lobe of `rough`; the grid texels it loads into `loads`. */
function spreadOf(rays: Ray[], rough = 0.3, loads: Vec2[] = []) {
  const ray = (g: Vec2) => rays[(g[1] - 4) * 3 + (g[0] - 9)]!
  return shaderRun<{
    temporalRaysSpread: (coord: Vec2, layer: number, P: number[], rough: number) => number
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalRaysSpread'], {
    reflectionView: { reach: [0, 0, 0, 10000] },
    reflectionBlock: () => [2, 2],
    reflectionViewport: () => [64, 32],
    reflectionPickedPixel: (g: Vec2) => [g[0] * 2, g[1] * 2],
    surfaceLinearDepth: () => 10,
    surfaceNormalAt: (p: Vec2) => [...(ray([p[0] / 2, p[1] / 2]).normal ?? [0, 0, 1]), 0],
    surfacePointAt: (_layer: number, p: Vec2) => [0, 0, 10 + (ray([p[0] / 2, p[1] / 2]).off ?? 0)],
    freshIn: FRESH,
    textureLoad: (texture: object, g: Vec2) => {
      if (texture !== FRESH) return [0, 0]
      loads.push([g[0], g[1]])
      return [ray(g).light, ray(g).traced === false ? 0 : 1]
    },
    freshValid: (t: number[]) => t[1]! > 0,
    texelRadiance: (t: number[]) => [t[0], 0, 0],
    reflectionDenoised: (c: number[]) => c,
    luminance: (c: number[]) => c[0],
  }).temporalRaysSpread([20, 10], 0, [0, 0, 10], rough)
}

/** The variance of `lights`, each weighing one. */
const variance = (lights: number[]) => {
  const mean = lights.reduce((a, b) => a + b, 0) / lights.length
  return lights.reduce((a, b) => a + b * b, 0) / lights.length - mean * mean
}
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} against ${b}`)

/** Nine rays of a rough plate, a light of 0.5 ± 0.3 round the pixel's own of 0.5. */
const PLATE = [0.2, 0.8, 0.2, 0.8, 0.5, 0.8, 0.2, 0.8, 0.2]
const plate = (): Ray[] => PLATE.map((light) => ({ light }))

test('a restarted pixel measures its noise on the rays of the 3 × 3 blocks round its own, each a block’s own ray: their spread of luminance', () => {
  const loads: Vec2[] = []
  near(spreadOf(plate(), 0.3, loads), variance(PLATE), 'the plate’s nine rays')
  near(variance(PLATE), 0.08, 'their variance')
  assert.equal(loads.length, 9, 'one load a block')
})

test('nothing across an edge: a ray whose pixel lies off the plane, or whose normal turns past the lobe, or a block that traced none, weighs nothing', () => {
  for (const [what, odd] of [
    ['off the plane, 5 m behind', { light: 5, off: 5 }],
    ['a crease, its normal at a right angle', { light: 5, normal: [1, 0, 0] }],
    ['a block that traced no ray', { light: 5, traced: false }],
  ] as [string, Ray][]) {
    const rays = plate()
    rays[0] = odd
    near(spreadOf(rays), variance(PLATE.slice(1)), what)
  }
})

test('one ray alone tells no spread', () => {
  const rays = plate().map((r, k) => (k === 4 ? r : { ...r, traced: false }))
  near(spreadOf(rays), 0, 'the pixel’s own block alone')
})

const DEPTH = 10
const ROUGH = 0.3

/** What a lobe of `rough` stores where no history is kept — a restart —, the rays round it telling the spread `spread`, and the calls
 *  that asked it; or, given `texel` (`runScope`'s order), the history it then keeps, its resolved light `fresh` in a window centred on
 *  it whose extent is 0.05 — the resolved pixels share their rays. */
function written(rough: number, spread: number, texel?: unknown[], fresh = 0.5) {
  const HISTORY = {}
  const asked: unknown[] = []
  const stored = temporalPixelOf(rough, {
    ...runScope(HISTORY, orthoView(false, DEPTH)),
    textureLoad: (texture: object) => (texture === HISTORY && texel ? texel : [0, 0, 0, 0]),
    ...hitScope(),
    temporalShare: () => [fresh, 0, 0, 1],
    temporalWindow: () => ({
      centre: [fresh, 0, 0],
      extent: [0.05, 0.05, 0.05],
      low: [fresh - 0.05, -0.05, -0.05],
      high: [fresh + 0.05, 0.05, 0.05],
    }),
    temporalRaysSpread: (...args: unknown[]) => (asked.push(args), spread),
  })
  return { stored, asked: asked.length }
}

test('a restart’s moment holds its light’s square and its rays’ spread, a rough lobe’s whole, a true mirror’s none, half a mirror’s half', () => {
  const rough = written(ROUGH, 0.09)
  near(rough.stored.moment, 0.25 + 0.09, 'a rough lobe')
  assert.equal(rough.stored.count, 0)
  assert.equal(rough.asked, 1)
  const mirror = written(0, 0.09)
  near(mirror.stored.moment, 0.25, 'a true mirror: its rays carry no lobe’s noise')
  assert.equal(mirror.asked, 0, 'a mirror asks no ray')
  near(written(0.025, 0.09).stored.moment, 0.25 + 0.09 / 2, 'half the mirror roughness of 0.05')
})

test('a kept history asks no ray: its moment is its own', () => {
  const kept = written(ROUGH, 0.09, [0.45, 1, 0.45 ** 2, 5, DEPTH, false])
  assert.equal(kept.asked, 0)
})

test('the image after a restart, at rest, the window’s centre swung 0.2 past the extent: the history is blended in as an image, not clamped', () => {
  // Image one: a restart at 0.5, its rays spread by 0.3.
  const first: Stored = written(ROUGH, 0.09).stored
  // Image two: the resolved light 0.7, the window centred on it, 0.05 wide. The history's own noise (0.3) holds it: kept whole, its
  // count two, its light the mean of both. Seeded with its light alone (red before), it was clamped to 0.65, its trust a quarter: a
  // count of 1.25, its light 0.69 — this image's, near enough.
  const texel = [first.light[0], 1, first.moment, first.count, DEPTH, false]
  const second = written(ROUGH, 0, texel, 0.7).stored
  assert.equal(second.count, 2)
  near(second.light[0]!, 0.6, 'the mean of the two images')
})

test('a restarted texel whose rays are noisy, among settled ones, reads the settled mean within their noise from its first image', () => {
  // Its light 1.6 of a plate whose settled histories hold 1.0, their samples spread by 0.3 over twelve images: its moment's spread
  // 0.9 (its rays') is past half its light, so the filter weighs the settled ones whole, at the young reach.
  const value = filtered({ own: history(1.6, 0.9, 0), other: history(1, 0.3, 12) })
  assert.ok(
    Math.abs(value - 1) < 0.3 / Math.sqrt(12),
    `${value} within the settled mean's noise of 1.0`,
  )
})
