// The guided rays leave some texels of a probe with no ray at an image: their light, zero, is part of the estimate the weights of the
// others make unbiased. The spatial filter takes a texel whose code says no ray fell in it as a hole its neighbours fill
// (`spGatherNeighbour`): a guided probe's empty texel is not a hole, so its lane's word says it is asked (`SP_RAY_ASKED`) and the
// composite counts it as gathered, at zero, with a code that names no hit (`SP_ASKED_CODE`). Counted as holes, the texels that took a ray
// stood for the whole probe at their weights: the light grew by one over the share of texels a ray fell in. A probe that reuses the last
// image's light (`viewProbeAmortizedTracing`) copies it, each lane its own texel, whole, whatever its guided word: drawn again through the
// guided weights it stayed unbiased, but its error multiplied from image to image and the light of a still view sank.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { LIGHT, PDF, RAYS, asked, guidedProbe } from './guidedRays.fixture.ts'
import { spatialFilterShader } from './spatialWgsl.ts'
import { SIDE, spread, stillProbes, type Hit } from './stillProbes.fixture.ts'

const probe = guidedProbe(PDF, 1e6)

test('every texel a guided probe asks counts as gathered at every image, at zero where no ray fell: the filter reads no hole', () => {
  for (let d = 0; d < 256; d++) {
    const { landed } = probe.image(32, (d + 0.5) / 256, (t) => LIGHT[t]!)
    for (let t = 0; t < RAYS; t++) assert.equal(landed[t], asked(PDF, t), `image ${d}, texel ${t}`)
  }
})

/** Probabilities that ask every texel: a bright patch, a dim floor. */
const EVERY = Array.from({ length: RAYS }, (_, t) => (t % SIDE >= 5 && t < 3 * SIDE ? 4 : 0.05))
/** The end of each lane of a probe of thirty-two guided rays, its light the texel's it is drawn in, its hit `end`. */
const guidedTrace = (ofTexel: (t: number) => Hit, pdf: readonly number[] = EVERY) => {
  const { spGuidedRay, spRayNone, spRayCoord, spRayLevel } = guidedProbe(pdf, 1e6)
  return (lane: number, image: number, p: number): Hit => {
    const word = spGuidedRay(lane, 32, (0.5 + 0.6180339887 * (image * 9 + p)) % 1)
    if (spRayNone(word)) return { light: 0, distance: 0, word }
    const [x, y] = spRayCoord(word).map((k) => (spRayLevel(word) === 1 ? k : k >> 1))
    return { ...ofTexel(y! * SIDE + x!), word }
  }
}
/** The end `end` with the texel's light of `LIGHT`. */
const lit =
  (end: Omit<Hit, 'light' | 'word'>) =>
  (t: number): Hit => ({ light: LIGHT[t]!, ...end })
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length

test('reused and guided together hold, over a still view, the light of the texels’ own rays', () => {
  const held = (period: number) => {
    const images: number[] = []
    const still = stillProbes(guidedTrace(lit({ distance: 3 })), undefined, { guided: true })
    still.run(
      period,
      200,
      (image, texels) => {
        if (image >= 40) images.push(mean(texels.map((texel) => texel[0]!)))
      },
      5,
    )
    return mean(images)
  }
  const own = mean(LIGHT)
  for (const period of [1, 4]) {
    const light = held(period)
    assert.ok(Math.abs(light / own - 1) < 0.04, `period ${period}: ${light} for ${own}`)
  }
})

test('a small near lamp before a dim far wall gives the light of its own rays, guided, reused or both, through the filter’s three passes', () => {
  const LAMP = 3 * SIDE + 3
  const bright = (t: number): Hit => ({
    light: t === LAMP ? 20 : 0.1,
    distance: t === LAMP ? 1.2 : 6,
  })
  // The importance leads the rays to the lamp and to the four texels its light spread into.
  const pdf = Array.from({ length: RAYS }, (_, t) =>
    [LAMP, LAMP + 1, LAMP - 1, LAMP + SIDE, LAMP - SIDE].includes(t) ? 6 : 0.6,
  )
  const seen = (period: number, guided: boolean) => {
    const images: number[] = []
    const trace = guided ? guidedTrace(bright, pdf) : bright
    stillProbes(trace, spread, { guided, passes: 3 }).run(
      period,
      60,
      (image, texels) => {
        if (image >= 12) images.push(mean(texels.map((texel) => texel[0]!)))
      },
      3,
    )
    return mean(images)
  }
  const off = seen(1, false)
  for (const [period, guided] of [
    [10, false],
    [1, true],
    [4, true],
  ] as const) {
    const light = seen(period, guided)
    assert.ok(Math.abs(light / off - 1) < 0.08, `${period}, ${guided}: ${light} for ${off}`)
  }
})

test('a ray a mesh answered is landed at its guided weight, and says nothing moves: only a reused ray is copied', () => {
  for (const [period, guided] of [
    [1, true],
    [4, true],
    [4, false],
  ] as const) {
    const played = (mesh: boolean) => {
      const end = lit({ distance: 3, mesh })
      const still = stillProbes(guided ? guidedTrace(end) : end, undefined, { guided })
      const images: number[] = []
      still.run(period, 12, (_, texels) => void images.push(mean(texels.map((t) => t[0]!))))
      return { light: mean(images), moving: [...still.moving] }
    }
    assert.deepEqual(played(true), played(false), `period ${period}, guided ${guided}`)
  }
})

test('a texel no guided ray fell in opens no occlusion: a corner of hits at 0.3 m reads 0.3 in every texel', () => {
  stillProbes(guidedTrace(lit({ distance: 0.3 }))).run(4, 6, (image, texels, ao) => {
    assert.ok(
      texels.some((texel) => texel[3] === 1),
      'some texels are asked and take no ray',
    )
    ao.forEach(([open], t) => assert.ok(Math.abs(open! - 0.3) < 0.16, `${image}, ${t}: ${open}`))
  })
})

test('guided rays that all meet what moves say the whole probe moves', () => {
  const still = stillProbes(guidedTrace(lit({ distance: 3, moving: true })))
  still.run(4, 6, () =>
    still.moving.forEach((share) => assert.ok(share > 0.9, `${share} of the light moves`)),
  )
})

test('a guided probe’s texel no ray fell in and its neighbour weigh each other both ways by the one hit they name', () => {
  const kept = { texel: [0, 0, 0, 0] }
  const { spGatherNeighbour } = shaderRun<{
    spGatherNeighbour: (...args: unknown[]) => { light: number[] }
  }>(spatialFilterShader(SIDE, [4, 2], false, false, true), ['spGatherNeighbour'], {
    sp: { spatial: [0, 0.5, 0, 0] },
    gatherIn: { load: () => kept.texel },
  })
  /** The weight of a neighbour a metre aside whose texel holds the code `code`, for a texel of hit `hit`. */
  const weight = (code: number, hit: number) => {
    kept.texel = [1, 1, 1, code]
    const own = { P: [0, 0, 0] }
    return spGatherNeighbour([1, 0], [0, 0], own, [0, 0, 1], hit, false, [1, 0, 0, 1]).light[3]!
  }
  const NONE = -2
  assert.equal(weight(1, NONE), 1)
  assert.ok(weight(8, NONE) < 0.1, 'by the one hit the two name, whichever names it')
  assert.ok(weight(1, 30) > 0.9 && weight(1, 30) < 1, 'by the hit of the texel itself')
  assert.ok(weight(8, 30) < 0.1, 'a near hit seen from aside, as before')
})
