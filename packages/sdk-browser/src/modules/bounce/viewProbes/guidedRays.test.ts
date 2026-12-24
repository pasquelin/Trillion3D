// The guided rays (`viewProbeGuidedRays`, `guidedWgsl.ts`, run in JavaScript by `shaderRun`): fewer rays a probe, drawn in strata by
// the importance's probabilities mixed with an even share, each weighed by one over its probability times the rays. Over the strata's
// offset the light a probe gathers is, texel by texel, the light every texel's own ray gathers: the estimator is unbiased, whatever the
// probabilities; the rays past the count are cast nowhere, a ray adds no more than the most a ray adds, however heavy its weight, and the
// composite weighs a ray of no weight as it always did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LIGHT, PDF, RAYS, asked, guidedProbe } from './guidedRays.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { equalAreaDecode as decodeWgsl } from '../../../../../math/src/wgsl/octahedral.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { raysShader } from './importanceWgsl.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'

/** The light a probe gathers per texel, `count` guided rays, averaged over `draws` offsets of the strata spread over [0, 1), no ray held. */
function gathered(count: number, draws = 4096) {
  const probe = guidedProbe(PDF, 1e6)
  const sum = new Array<number>(RAYS).fill(0)
  for (let d = 0; d < draws; d++) {
    const { value, added } = probe.image(count, (d + 0.5) / draws, (t) => LIGHT[t]!)
    assert.equal(added.length, count, 'the count’s rays cast, the others nowhere')
    value.forEach((v, t) => (sum[t]! += v))
  }
  return sum.map((s) => s / draws)
}

test('guided rays gather on average the light every texel’s own ray gathers: unbiased over a known radiance map', () => {
  for (const count of [32, 16]) {
    const mean = gathered(count)
    let total = 0,
      uniform = 0
    for (let t = 0; t < RAYS; t++) {
      // A texel no pixel asks, or under the least probability, is left as the merges leave it: no light.
      const expected = asked(PDF, t) ? LIGHT[t]! : 0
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

test('the bright texels take the rays, and a ray’s weight is held by the even share', () => {
  const probe = guidedProbe(PDF, 1e6)
  const hits = new Map<number, number>()
  let heaviest = 0
  for (let lane = 0; lane < 32; lane++) {
    const word = probe.spGuidedRay(lane, 32, 0.37)
    const top = probe.spRayLevel(word) === 1
    const coord = probe.spRayCoord(word).map((c) => (top ? c : c >> 1))
    const t = coord[1]! * 8 + coord[0]!
    hits.set(t, (hits.get(t) ?? 0) + 1)
    heaviest = Math.max(heaviest, probe.spRayWeight(word) * (top ? 1 : 0.25))
  }
  const bright = [...hits.keys()].filter((t) => t % 8 >= 5 && t < 24)
  assert.ok(bright.reduce((n, t) => n + hits.get(t)!, 0) >= 20, 'most rays go where the light is')
  const many = PDF.filter((_, t) => asked(PDF, t)).length
  assert.ok(heaviest <= (4 * many) / 32 + 1e-3, `${heaviest}: one over a quarter of the even share`)
})

test('a small bright source the last image did not show: no ray adds more than the most a ray adds, whatever its weight', () => {
  // The last image saw a dim, even light; this image a source of 40 in one texel. Its rays weigh up to four times the texels over the
  // rays: held only before the weight, one ray added eight times the most a ray adds, a white blotch the strata's turn kept in place.
  const dim = PDF.map((p) => (p < 0 ? p : 0.02))
  const MAX_RAY = 10
  const probe = guidedProbe(dim, MAX_RAY)
  let most = 0
  for (let d = 0; d < 256; d++) {
    const { added } = probe.image(32, (d + 0.5) / 256, (t) => (t === 19 ? 40 : 0.1))
    most = Math.max(most, maxOf(added))
  }
  assert.ok(most <= MAX_RAY * (1 + 1e-6), `a ray added ${most}, over ${MAX_RAY}`)
})

test('a word of no weight weighs one, as every ray did before the guided rays; nothing asked casts nothing', () => {
  const probe = guidedProbe(
    PDF.map(() => -1),
    10,
  )
  assert.equal(probe.spRayWeight(probe.spPackRay([3, 4], 1)), 1)
  assert.ok(probe.spRayNone(probe.spGuidedRay(0, 32, 0.5)))
  // The strata turn with the probes' gather state, not the eight directions' turn: a heavy ray did not stand still every eighth image.
  assert.match(
    raysShader(8, 8, [4, 4], undefined, true),
    /let xi=blueNoiseScalar\(spProbeTile\(index,probePixels\[index\]\),sp\.frames\.x\);/,
  )
  // Off: a ray's light held to the most a ray adds, as before.
  assert.deepEqual(probe.spRayLight([20, 5, 1], 1, 1), [10, 2.5, 0.5])
})

test('under a white sky a flat probe reads one, whatever way it faces, whichever number the noise gives, its ends included', () => {
  const { equalAreaDecode } = shaderRun<{ equalAreaDecode: (uv: number[]) => number[] }>(
    wgslModule(decodeWgsl),
    ['equalAreaDecode'],
    {},
  )
  const random = mulberry32(1663)
  for (let k = 0; k < 24; k++) {
    // A face any way up: the cosine of each texel's direction, none asked under it; the last image's light all in one texel or even.
    const [z, turn, lamp] = [random() * 2 - 1, random() * 2 * Math.PI, Math.floor(random() * RAYS)]
    const r = Math.sqrt(1 - z * z)
    const N = [r * Math.cos(turn), r * Math.sin(turn), z]
    const noise = [random(), random()]
    const pdf = Array.from({ length: RAYS }, (_, t) => {
      const d = equalAreaDecode([((t % 8) + noise[0]!) / 8, (Math.floor(t / 8) + noise[1]!) / 8])
      const cosine = d[0]! * N[0]! + d[1]! * N[1]! + d[2]! * N[2]!
      if (cosine < 0) return -1
      return Math.max((cosine / Math.PI) * (k % 2 ? 1 : t === lamp ? 60 : 0.02), 0.005)
    })
    const probe = guidedProbe(pdf, 1e6)
    const wanted = pdf.filter((p) => p > 0).length
    const sum = new Array<number>(RAYS).fill(0)
    for (let step = 0; step < 256; step++) {
      const { value, added } = probe.image(32, step / 255, () => 1)
      const of = `probe ${k}, noise ${step}/255`
      value.forEach((light, t) => {
        assert.ok(pdf[t]! > 0 || light === 0, `${of}: light in the texel ${t} no pixel asks`)
        sum[t]! += light / 256
      })
      // The even share alone holds a ray's weight: four texels asked for each of its rays.
      const most = maxOf(added)
      assert.ok(most <= (4 * wanted) / 32 + 1e-4, `${of}: a ray of ${most}`)
    }
    const read = sum.reduce((a, b) => a + b, 0) / wanted
    assert.ok(Math.abs(read - 1) < 0.01, `probe ${k} reads ${read}`)
  }
})
