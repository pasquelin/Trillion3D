// The guided rays (`viewProbeGuidedRays`, `guidedWgsl.ts`, run in JavaScript by `shaderRun`): fewer rays a probe, drawn in strata by
// the importance's probabilities mixed with an even share, each weighed by one over its probability times the rays. Over the strata's
// offset the light a probe gathers is, texel by texel, the light every texel's own ray gathers: the estimator is unbiased, whatever the
// probabilities; the rays past the count are cast nowhere, and the composite weighs a ray of no weight as it always did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { raysShader } from './importanceWgsl.ts'
import { compositeShader } from './compositeWgsl.ts'

const SIDE = 8
const RAYS = SIDE * SIDE
const PROGRAM = raysShader(SIDE, SIDE, [4, 4])
/** The least probability traced (`viewProbeMinPdfToTrace`): a texel under it is the merges', none of the guided rays'. */
const MIN_PDF = 0.005

type Guided = {
  spGuidedRay: (lane: number, count: number, xi: number) => number
  spPackRay: (coord: number[], level: number) => number
  spRayCoord: (word: number) => number[]
  spRayLevel: (word: number) => number
  spRayWeight: (word: number) => number
  spRayNone: (word: number) => boolean
}

/** The importance's probability of each texel: a bright patch, a dim floor, a few under the least probability, a row no pixel asks. */
const PDF = Array.from({ length: RAYS }, (_, t) => {
  const x = t % SIDE,
    y = Math.floor(t / SIDE)
  if (y === 7) return -1
  if (x === 0 && y < 3) return 0.001
  return x >= 5 && y <= 2 ? 3 + x : 0.02 + 0.01 * y
})
/** A known radiance by texel. */
const LIGHT = Array.from({ length: RAYS }, (_, t) => 0.25 + ((t * 37) % 11) / 4)

/** The inclusive sums the scan leaves (`spGuidedScan`): the probabilities of the texels asked, and their count. */
function sumsOf(pdf: readonly number[]) {
  let mass = 0,
    asked = 0
  return pdf.map((p) => {
    if (p >= MIN_PDF) {
      mass += p
      asked += 1
    }
    return [mass, asked]
  })
}

const run = (sums: number[][]) =>
  shaderRun<Guided>(
    PROGRAM,
    ['spGuidedRay', 'spPackRay', 'spRayCoord', 'spRayLevel', 'spRayWeight', 'spRayNone'],
    { sp: { weights: [0, 0, MIN_PDF, 10] }, guidedSums: sums },
  )

/** The light a probe gathers per texel, `count` guided rays, averaged over `draws` offsets of the strata spread over [0, 1): each ray's
 *  light (its texel's, a quarter's ray of the same texel) times its weight and its share of the sphere (a quarter for a quarter). */
function gathered(count: number, draws = 4096) {
  const g = run(sumsOf(PDF))
  const sum = new Array<number>(RAYS).fill(0)
  for (let d = 0; d < draws; d++) {
    const xi = (d + 0.5) / draws
    let cast = 0
    for (let lane = 0; lane < RAYS; lane++) {
      const word = g.spGuidedRay(lane, count, xi)
      if (g.spRayNone(word)) continue
      cast++
      const top = g.spRayLevel(word) === 1
      const coord = g.spRayCoord(word).map((c) => (top ? c : c >> 1))
      const t = coord[1]! * SIDE + coord[0]!
      sum[t]! += LIGHT[t]! * g.spRayWeight(word) * (top ? 1 : 0.25)
    }
    assert.equal(cast, count, 'the count’s rays cast, the others nowhere')
  }
  return sum.map((s) => s / draws)
}

test('guided rays gather on average the light every texel’s own ray gathers: unbiased over a known radiance map', () => {
  for (const count of [32, 16]) {
    const mean = gathered(count)
    let total = 0,
      uniform = 0
    for (let t = 0; t < RAYS; t++) {
      const asked = PDF[t]! >= MIN_PDF
      // A texel no pixel asks, or under the least probability, is left as the merges leave it: no light.
      const expected = asked ? LIGHT[t]! : 0
      assert.ok(
        Math.abs(mean[t]! - expected) <= 0.003 * Math.max(expected, 1),
        `${count} rays, texel ${t}: ${mean[t]} for ${expected}`,
      )
      total += mean[t]!
      uniform += expected
    }
    assert.ok(Math.abs(total - uniform) <= 1e-3 * uniform, `${count}: ${total} for ${uniform}`)
  }
})

test('the bright texels take the rays: a texel of probability p takes ⌊K·p⌋ or ⌈K·p⌉ of them, and a weight held by the even share', () => {
  const g = run(sumsOf(PDF))
  const hits = new Map<number, number>()
  let heaviest = 0
  for (let lane = 0; lane < 32; lane++) {
    const word = g.spGuidedRay(lane, 32, 0.37)
    const top = g.spRayLevel(word) === 1
    const coord = g.spRayCoord(word).map((c) => (top ? c : c >> 1))
    const t = coord[1]! * SIDE + coord[0]!
    hits.set(t, (hits.get(t) ?? 0) + 1)
    heaviest = Math.max(heaviest, g.spRayWeight(word) * (top ? 1 : 0.25))
  }
  const bright = [...hits.keys()].filter((t) => t % SIDE >= 5 && t < 3 * SIDE)
  assert.ok(bright.reduce((n, t) => n + hits.get(t)!, 0) >= 20, 'most rays go where the light is')
  const asked = PDF.filter((p) => p >= MIN_PDF).length
  assert.ok(
    heaviest <= (4 * asked) / 32 + 1e-3,
    `${heaviest}: one over a quarter of the even share`,
  )
})

test('a word of no weight weighs one, as every ray did before the guided rays; nothing asked casts nothing', () => {
  const g = run(sumsOf(PDF.map(() => -1)))
  assert.equal(g.spRayWeight(g.spPackRay([3, 4], 1)), 1)
  assert.ok(g.spRayNone(g.spGuidedRay(0, 32, 0.5)))
  const { spShareRays } = shaderRun<{ spShareRays: () => number }>(
    compositeShader(SIDE, SIDE, [4, 4]),
    ['spShareRays'],
    { spFlag: () => false },
  )
  assert.equal(spShareRays(), RAYS, 'off: the fixed point of every ray as before')
})
